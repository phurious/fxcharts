begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,32}$'),
  display_name text not null check (length(display_name) between 1 and 60),
  preferences jsonb not null default '{}'::jsonb,
  created_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint
);
create table public.workspaces (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  payload jsonb not null, presence jsonb not null default '{}',
  version bigint not null default 1, updated_at bigint not null
);
create table public.drawings (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  id text not null, symbol text not null, chart_id text, layout_id text,
  position integer not null, payload jsonb not null, primary key(owner_id,id)
);
create index drawings_market on public.drawings(owner_id,symbol,chart_id,layout_id);
create table public.pine_scripts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  id text not null, name text not null, source text not null check (length(source) between 1 and 20000),
  updated_at bigint not null, library boolean not null default true, position integer not null default 0,
  primary key(owner_id,id)
);
create table public.pine_script_versions (
  id uuid not null default gen_random_uuid(), owner_id uuid not null, script_id text not null,
  source text not null check (length(source) between 1 and 20000), source_hash text not null,
  created_at bigint not null, primary key(owner_id,script_id,id),
  unique(owner_id,script_id,source_hash),
  foreign key(owner_id,script_id) references public.pine_scripts(owner_id,id) on delete cascade
);
create table public.chart_script_instances (
  owner_id uuid not null, chart_scope text not null, id text not null, script_id text not null,
  version_id uuid not null, position integer not null, payload jsonb not null,
  primary key(owner_id,chart_scope,id),
  foreign key(owner_id) references public.profiles(id) on delete cascade,
  foreign key(owner_id,script_id,version_id) references public.pine_script_versions(owner_id,script_id,id)
);
create table public.chart_layouts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  id text not null, name text not null, payload jsonb not null, created_at bigint not null, updated_at bigint not null,
  primary key(owner_id,id)
);
create unique index chart_layout_names on public.chart_layouts(owner_id,lower(name));
create table public.alert_rules (
  owner_id uuid not null references public.profiles(id) on delete cascade, id text not null,
  symbol text not null, metric text not null default 'price', condition text not null,
  target numeric not null, mode text not null, active boolean not null default true,
  created_at bigint not null, triggered_at bigint, last_price numeric, primary key(owner_id,id)
);
create table public.alert_events (
  owner_id uuid not null, id text not null, alert_id text not null,
  symbol text not null, metric text not null default 'price', price numeric not null, target numeric not null,
  condition text not null, mode text not null, created_at bigint not null, read boolean not null default false,
  primary key(owner_id,id), unique(owner_id,alert_id),
  foreign key(owner_id) references public.profiles(id) on delete cascade
);
create table private.exchange_credentials (
  owner_id uuid not null references public.profiles(id) on delete cascade, id text not null,
  provider text not null, label text not null, encrypted_payload text not null, sandbox boolean not null,
  created_at bigint not null, updated_at bigint not null, primary key(owner_id,id), unique(owner_id,provider,label)
);
create table private.legacy_user_imports (
  legacy_id uuid primary key, username text not null unique, display_name text not null,
  payload jsonb not null, imported_at bigint not null,
  auth_id uuid unique references auth.users(id), migrated_at bigint
);
create table private.migration_runs (
  id text primary key, manifest jsonb not null, updated_at bigint not null
);

create table public.candles (
  symbol text not null, interval text not null, time bigint not null,
  open numeric not null, high numeric not null, low numeric not null, close numeric not null,
  volume numeric not null, fetched_at bigint not null, primary key(symbol,interval,time)
);
create table public.market_observations (
  symbol text not null, time bigint not null, funding_rate numeric, open_interest numeric,
  open_interest_value numeric, mark_price numeric, index_price numeric, long_short_ratio numeric,
  fetched_at bigint not null, primary key(symbol,time)
);
create table public.market_trades (
  symbol text not null, trade_id text not null, time bigint not null, price numeric not null,
  amount numeric not null, side text, fetched_at bigint not null, primary key(symbol,trade_id)
);
create index market_trades_cursor on public.market_trades(symbol,time,trade_id);
create table public.history_windows (
  symbol text not null, interval text not null, start bigint not null, "end" bigint not null,
  checked_at bigint not null, limit_reason text, primary key(symbol,interval,start,"end")
);
create table public.archive_targets (
  symbol text not null, interval text not null, enabled boolean not null,
  worker_updated bigint, worker_error text, primary key(symbol,interval)
);
create table private.worker_status (id text primary key, heartbeat bigint not null, error text);

alter table public.profiles enable row level security;
create policy profile_owner on public.profiles to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()));
grant select,insert,update on public.profiles to authenticated;
do $policies$
declare name text;
begin
  foreach name in array array['workspaces','drawings','pine_scripts','pine_script_versions','chart_script_instances','chart_layouts','alert_rules','alert_events'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('create policy owner_only on public.%I to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',name);
    execute format('grant select,insert,update,delete on public.%I to authenticated',name);
  end loop;
  foreach name in array array['candles','market_observations','market_trades','history_windows','archive_targets'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on public.%I from anon,authenticated',name);
    execute format('grant all on public.%I to service_role',name);
  end loop;
end $policies$;
revoke update on public.pine_script_versions from authenticated;
revoke all on all tables in schema private from anon,authenticated;
grant usage on schema private to service_role;
grant all on all tables in schema private to service_role;

-- Service-only staging has no password hashes, session tokens or decrypted keys.
create function public.stage_legacy_user(p_id uuid,p_username text,p_display_name text,p_payload jsonb,p_imported_at bigint)
returns void language sql security definer set search_path='' as $body$
  insert into private.legacy_user_imports(legacy_id,username,display_name,payload,imported_at)
  values(p_id,p_username,p_display_name,p_payload,p_imported_at)
  on conflict(legacy_id) do update set payload=excluded.payload,imported_at=excluded.imported_at
  where private.legacy_user_imports.migrated_at is null;
$body$;
revoke all on function public.stage_legacy_user(uuid,text,text,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.stage_legacy_user(uuid,text,text,jsonb,bigint) to service_role;

create function public.history_archive_info(p_symbol text,p_interval text)
returns jsonb language sql stable security definer set search_path='' as $body$
  with stats as (select count(*) as count,min(time) as earliest,max(time) as latest from public.candles where symbol=p_symbol and interval=p_interval),
  gaps as (select count(*) as count from (select time,lag(time) over(order by time) as prev from public.candles where symbol=p_symbol and interval=p_interval) x where prev is not null and time > case when p_interval ~ '^[0-9]+M$' then extract(epoch from ((to_timestamp(prev) at time zone 'UTC') + (left(p_interval,-1)||' months')::interval)) else prev+p_interval::numeric*60 end),
  target as (select * from public.archive_targets where symbol=p_symbol and interval=p_interval)
  select jsonb_build_object('count',stats.count,'earliest',stats.earliest,'latest',stats.latest,'gaps',gaps.count,'tracking',coalesce(target.enabled,false),'workerUpdated',target.worker_updated,'workerError',target.worker_error)
  from stats cross join gaps left join target on true;
$body$;
create function public.set_archive_tracking(p_symbol text,p_interval text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $body$
begin
  perform pg_advisory_xact_lock(9283701);
  if p_enabled and not coalesce((select enabled from public.archive_targets where symbol=p_symbol and interval=p_interval),false)
    and (select count(*) from public.archive_targets where enabled)>=12 then raise exception 'Up to 12 market/timeframe archives can collect continuously.'; end if;
  insert into public.archive_targets(symbol,interval,enabled) values(p_symbol,p_interval,p_enabled)
  on conflict(symbol,interval) do update set enabled=excluded.enabled;
  return public.history_archive_info(p_symbol,p_interval);
end $body$;
revoke all on function public.history_archive_info(text,text),public.set_archive_tracking(text,text,boolean) from public,anon,authenticated;
grant execute on function public.history_archive_info(text,text),public.set_archive_tracking(text,text,boolean) to service_role;

create table private.schema_migrations(version text primary key,applied_at timestamptz not null default now());
insert into private.schema_migrations(version) values('202612020001_foundation');
commit;
