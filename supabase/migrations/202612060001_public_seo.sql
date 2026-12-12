begin;
create or replace function private.script_publication_seo_projection(r jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object(
  'id',r->'id','author',r->'author','title',r->'title','description',r->'description',
  'privacy',r->'privacy','access',r->'access','categories',r->'categories','tags',r->'tags',
  'createdAt',r->'createdAt','updatedAt',r->'updatedAt','currentVersion',r->'currentVersion','status',r->'status',
  'chart',(r->'chart')-'image','boostCount',jsonb_array_length(coalesce(r->'boosts','[]'::jsonb)),
  'commentCount',(select count(*) from jsonb_array_elements(coalesce(r->'comments','[]'::jsonb)) c where coalesce((c->>'deleted')::boolean,false)=false),
  'owned',false,'boosted',false,'favorite',false,'canUse',r->>'access'<>'invite-only',
  'instructions',r->'instructions','license',r->'license','selectedVersion',r->'currentVersion',
  'revision',r->'revision','canEdit',false,'canDelete',false,'moderator',false,'comments','[]'::jsonb,
  'versions',coalesce((select jsonb_agg(v-'source'-'sourceHash') from jsonb_array_elements(coalesce(r->'versions','[]'::jsonb)) v),'[]'::jsonb)
 ) || case when r->>'access'='open' then jsonb_build_object('source',(select v->'source' from jsonb_array_elements(r->'versions') v where v->'number'=r->'currentVersion' limit 1)) else '{}'::jsonb end
 where r->>'privacy'='public' and r->>'status'='published';
$$;
revoke all on function private.script_publication_seo_projection(jsonb) from public,anon,authenticated;
create or replace function public.script_publication_seo_read(p_id uuid) returns jsonb language sql security definer set search_path='' as $$
 select coalesce((select case
  when record->>'status'='deleted' then jsonb_build_object('visibility','missing')
  when record->>'status'='hidden' then jsonb_build_object('visibility','hidden')
  when record->>'privacy'<>'public' then jsonb_build_object('visibility','unlisted')
  else jsonb_build_object('visibility','public','publication',private.script_publication_seo_projection(record)) end
  from private.script_publications where id=p_id),jsonb_build_object('visibility','missing'));
$$;
create or replace function public.script_publication_seo_list(p_filter jsonb) returns jsonb language sql security definer set search_path='' as $$
 with selected as (
  select record,row_number() over(order by case when p_filter->>'sort'='popular' then jsonb_array_length(record->'boosts') else 0 end desc,(record->>'updatedAt')::bigint desc,id) as n
  from private.script_publications
  where record->>'privacy'='public' and record->>'status'='published'
   and (coalesce(p_filter->>'author','')='' or record->'author'->>'username'=p_filter->>'author')
   and (coalesce(p_filter->>'access','')='' or record->>'access'=p_filter->>'access')
   and (coalesce(p_filter->>'category','')='' or record->'categories' ? (p_filter->>'category'))
   and (coalesce(p_filter->>'query','')='' or position(lower(left(p_filter->>'query',100)) in lower(concat(record->>'title',' ',record->>'description',' ',record->'author'->>'username')))>0)
  order by n limit 25 offset least(1000,greatest(0,coalesce((p_filter->>'page')::int,0)))*24
 ), numbered as(select record,row_number() over(order by n) as item from selected)
 select jsonb_build_object('scripts',coalesce((select jsonb_agg((private.script_publication_seo_projection(record)-'source'-'versions'-'comments'-'instructions') order by item) from numbered where item<=24),'[]'::jsonb),'hasMore',(select count(*)>24 from selected));
$$;
create index if not exists script_publications_public_id on private.script_publications(id) where record->>'privacy'='public' and record->>'status'='published';
create or replace function public.script_publication_seo_sitemap(p_page integer default 0) returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('rows',coalesce((select jsonb_agg(item order by id) from (
  select id,jsonb_build_object('id',id,'updatedAt',(record->>'updatedAt')::bigint,'author',record->'author'->>'username') as item
  from private.script_publications where record->>'privacy'='public' and record->>'status'='published'
  order by id limit 1000 offset least(49999,greatest(0,p_page))*1000
 ) selected),'[]'::jsonb),'count',(select count(*) from private.script_publications where record->>'privacy'='public' and record->>'status'='published'));
$$;
revoke all on function public.script_publication_seo_read(uuid),public.script_publication_seo_list(jsonb),public.script_publication_seo_sitemap(integer) from public,anon,authenticated;
grant execute on function public.script_publication_seo_read(uuid),public.script_publication_seo_list(jsonb),public.script_publication_seo_sitemap(integer) to service_role;
insert into private.schema_migrations(version) values('202612060001_public_seo') on conflict do nothing;
commit;
