begin;
create function public.merge_market_observation(p_symbol text,p_time bigint,p_value jsonb,p_fetched_at bigint)
returns void language sql security definer set search_path='' as $body$
  insert into public.market_observations(symbol,time,funding_rate,open_interest,open_interest_value,mark_price,index_price,long_short_ratio,fetched_at)
  values(p_symbol,p_time,(p_value->>'funding_rate')::numeric,(p_value->>'open_interest')::numeric,(p_value->>'open_interest_value')::numeric,(p_value->>'mark_price')::numeric,(p_value->>'index_price')::numeric,(p_value->>'long_short_ratio')::numeric,p_fetched_at)
  on conflict(symbol,time) do update set funding_rate=coalesce(excluded.funding_rate,market_observations.funding_rate),open_interest=coalesce(excluded.open_interest,market_observations.open_interest),open_interest_value=coalesce(excluded.open_interest_value,market_observations.open_interest_value),mark_price=coalesce(excluded.mark_price,market_observations.mark_price),index_price=coalesce(excluded.index_price,market_observations.index_price),long_short_ratio=coalesce(excluded.long_short_ratio,market_observations.long_short_ratio),fetched_at=excluded.fetched_at;
$body$;
create function public.admin_staged_user(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $body$
  select jsonb_build_object('legacy_id',legacy_id,'username',username,'payload',payload) from private.legacy_user_imports where legacy_id=p_id;
$body$;
revoke all on function public.merge_market_observation(text,bigint,jsonb,bigint),public.admin_staged_user(uuid) from public,anon,authenticated;
grant execute on function public.merge_market_observation(text,bigint,jsonb,bigint),public.admin_staged_user(uuid) to service_role;
grant all on all tables in schema public to service_role;
insert into private.schema_migrations(version) values('202612020003_history');
commit;
