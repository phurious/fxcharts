begin;
create table private.script_publications (
  id uuid primary key, owner_id uuid not null, request_id uuid not null,
  revision bigint not null check(revision>0), record jsonb not null,
  unique(owner_id,request_id),
  check ((record->>'id')::uuid=id and (record->'author'->>'id')::uuid=owner_id),
  check (record->>'privacy' in ('public','private')),
  check (record->>'access' in ('open','protected','invite-only')),
  check (record->>'status' in ('published','hidden','deleted'))
);
alter table private.script_publications enable row level security;
revoke all on private.script_publications from public,anon,authenticated;
create index script_publications_owner on private.script_publications(owner_id);
create index script_publications_catalog on private.script_publications((record->>'privacy'),(record->>'status'),((record->>'updatedAt')::bigint));
create index script_publications_author on private.script_publications((record->'author'->>'username'));
create or replace function public.script_publication_read(p_id uuid) returns jsonb language sql security definer set search_path='' as $$
  select record from private.script_publications where id=p_id;
$$;
create or replace function public.script_publication_request(p_owner uuid,p_request_id uuid) returns jsonb language sql security definer set search_path='' as $$
  select record from private.script_publications where owner_id=p_owner and request_id=p_request_id;
$$;
create or replace function public.script_publication_save(p_record jsonb,p_expected bigint) returns void language plpgsql security definer set search_path='' as $$
declare existing private.script_publications; old_versions jsonb; owner uuid:=(p_record->'author'->>'id')::uuid; script_id uuid:=(p_record->>'id')::uuid;
begin
  if octet_length(p_record::text)>5000000 then raise exception 'Publication size limit'; end if;
  if p_expected=0 then
    perform pg_advisory_xact_lock(hashtextextended(owner::text,47));
    if (select count(*) from private.script_publications where owner_id=owner and record->>'status'<>'deleted')>=100 then raise exception 'Publication limit'; end if;
    if (p_record->>'revision')::bigint<>1 then raise exception 'Invalid revision'; end if;
    insert into private.script_publications values(script_id,owner,(p_record->>'requestId')::uuid,1,p_record);
  else
    select * into existing from private.script_publications where id=script_id for update;
    if not found or existing.owner_id<>owner or existing.revision<>p_expected then raise exception using errcode='40001',message='Publication conflict'; end if;
    if (p_record->>'revision')::bigint<>p_expected+1 then raise exception 'Invalid revision'; end if;
    if p_record->>'privacy'<>existing.record->>'privacy' or p_record->>'access'<>existing.record->>'access' or p_record->'createdAt'<>existing.record->'createdAt' or p_record->'requestId'<>existing.record->'requestId' or p_record->'creationHash'<>existing.record->'creationHash' then raise exception 'Immutable publication field'; end if;
    select jsonb_agg(value order by ordinality) into old_versions from jsonb_array_elements(p_record->'versions') with ordinality where ordinality<=jsonb_array_length(existing.record->'versions');
    if old_versions is distinct from existing.record->'versions' or jsonb_array_length(p_record->'versions')>jsonb_array_length(old_versions)+1 then raise exception 'Immutable source history'; end if;
    if existing.record->>'privacy'='public' and extract(epoch from clock_timestamp())*1000 >= (existing.record->>'createdAt')::bigint+900000 and ((p_record->'title',p_record->'description',p_record->'categories',p_record->'tags',p_record->'instructions') is distinct from (existing.record->'title',existing.record->'description',existing.record->'categories',existing.record->'tags',existing.record->'instructions') or p_record->>'status'='deleted') then raise exception 'Public edit window expired'; end if;
    update private.script_publications set record=p_record,revision=p_expected+1 where id=script_id;
  end if;
end;
$$;
create or replace function public.script_publication_list(p_filter jsonb) returns jsonb language sql security definer set search_path='' as $$
  with selected as (
    select r.record from private.script_publications r
    where r.record->>'status'<>'deleted'
      and (r.record->>'status'<>'hidden' or coalesce((p_filter->>'moderator')::boolean,false) or p_filter->>'scope'='mine' and r.owner_id::text=p_filter->>'viewerId')
      and (r.record->>'privacy'='public' or p_filter->>'scope'='mine' and r.owner_id::text=p_filter->>'viewerId' or p_filter->>'scope'='favorites' and r.record->'favorites' ? (p_filter->>'viewerId') or coalesce(p_filter->>'author','')<>'' and r.owner_id::text=p_filter->>'viewerId' or coalesce((p_filter->>'moderator')::boolean,false))
      and (coalesce(p_filter->>'scope','community')<>'mine' or r.owner_id::text=p_filter->>'viewerId')
      and (coalesce(p_filter->>'scope','community')<>'favorites' or r.record->'favorites' ? (p_filter->>'viewerId'))
      and (coalesce(p_filter->>'author','')='' or r.record->'author'->>'username'=p_filter->>'author')
      and (coalesce(p_filter->>'access','')='' or r.record->>'access'=p_filter->>'access')
      and (coalesce(p_filter->>'category','')='' or r.record->'categories' ? (p_filter->>'category'))
      and (coalesce(p_filter->>'query','')='' or position(lower(p_filter->>'query') in lower(concat(r.record->>'title',' ',r.record->>'description',' ',r.record->'tags',' ',r.record->'author'->>'username')))>0)
    order by case when p_filter->>'sort'='popular' then jsonb_array_length(r.record->'boosts') else 0 end desc,(r.record->>'updatedAt')::bigint desc,r.id
    limit 25 offset least(10000,greatest(0,coalesce((p_filter->>'page')::int,0)))*24
  ), numbered as (select record,row_number() over() as n from selected), projected as (
    select jsonb_set(record-'versions'-'comments'-'requests'-'reports','{chart}',(record->'chart')-'image') || jsonb_build_object('commentCount',(select count(*) from jsonb_array_elements(record->'comments') c where coalesce((c->>'deleted')::boolean,false)=false)) as item,n from numbered where n<=24
  ) select jsonb_build_object('records',coalesce((select jsonb_agg(item order by n) from projected),'[]'::jsonb),'hasMore',(select count(*)>24 from selected));
$$;
revoke all on function public.script_publication_read(uuid),public.script_publication_request(uuid,uuid),public.script_publication_save(jsonb,bigint),public.script_publication_list(jsonb) from public,anon,authenticated;
grant execute on function public.script_publication_read(uuid),public.script_publication_request(uuid,uuid),public.script_publication_save(jsonb,bigint),public.script_publication_list(jsonb) to service_role;
insert into private.schema_migrations(version) values('202612030001_script_publications');
commit;
