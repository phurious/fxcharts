begin;
create function public.stage_legacy_quarantine(p_payload jsonb) returns void language sql security definer set search_path='' as $body$
  insert into private.migration_runs(id,manifest,updated_at) values('legacy-quarantine',p_payload,(extract(epoch from clock_timestamp())*1000)::bigint)
  on conflict(id) do update set manifest=excluded.manifest,updated_at=excluded.updated_at;
$body$;
create function public.admin_legacy_quarantine() returns jsonb language sql stable security definer set search_path='' as $body$
  select manifest from private.migration_runs where id='legacy-quarantine';
$body$;
revoke all on function public.stage_legacy_quarantine(jsonb),public.admin_legacy_quarantine() from public,anon,authenticated;
grant execute on function public.stage_legacy_quarantine(jsonb),public.admin_legacy_quarantine() to service_role;
insert into private.schema_migrations(version) values('202612020007_quarantine');
commit;
