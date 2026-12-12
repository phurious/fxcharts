begin;
set local lock_timeout = '10s';

-- Market history is source-only. Prevent older web/collector deployments from
-- recreating database archives after the application has been updated.
revoke insert, update, delete, truncate on
  public.candles, public.market_observations, public.market_trades,
  public.history_windows, public.archive_targets
  from service_role;

-- Old metadata requests must not run count/window scans over market history.
create or replace function public.history_archive_info(p_symbol text, p_interval text)
returns jsonb language sql stable security definer set search_path = '' as $body$
  select jsonb_build_object('count', 0, 'earliest', null, 'latest', null,
    'gaps', 0, 'tracking', false, 'workerUpdated', null, 'workerError', null,
    'storage', 'disabled');
$body$;
create or replace function public.set_archive_tracking(p_symbol text, p_interval text, p_enabled boolean)
returns jsonb language sql security definer set search_path = '' as $body$
  select public.history_archive_info(p_symbol, p_interval);
$body$;
create or replace function public.merge_market_observation(p_symbol text, p_time bigint, p_value jsonb, p_fetched_at bigint)
returns void language plpgsql security definer set search_path = '' as $body$
begin
  return;
end;
$body$;

-- These tables contain public market history only. Preserve user-owned data.
truncate table public.candles, public.market_observations, public.market_trades,
  public.history_windows, public.archive_targets;
insert into private.schema_migrations(version)
values ('202612050001_source_only_market_history') on conflict do nothing;
commit;
