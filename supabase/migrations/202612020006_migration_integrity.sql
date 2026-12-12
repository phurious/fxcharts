begin;
create or replace function private.write_workspace(p_owner uuid,p_payload jsonb,p_expected bigint,p_time bigint)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare current_version bigint; next_version bigint; base jsonb; presence jsonb; item jsonb; chart jsonb;
  doc jsonb; script_key text; scope text; position integer; version_id uuid; hash_value text; instance jsonb;
begin
  if jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1500000 then raise exception 'Invalid workspace payload'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  select version into current_version from public.workspaces where owner_id=p_owner for update;
  current_version:=coalesce(current_version,0);
  if current_version>0 and (private.read_workspace(p_owner)->'workspace')=p_payload then
    return jsonb_build_object('version',current_version,'updatedAt',(select updated_at from public.workspaces where owner_id=p_owner));
  end if;
  if p_expected is not null and current_version<>p_expected then raise exception using errcode='40001',message='Workspace changed on another device. Reload before saving.'; end if;
  next_version:=current_version+1;
  presence:=jsonb_build_object('pineScripts',p_payload?'pineScripts','pineIndicators',p_payload?'pineIndicators','chartPine','{}'::jsonb);
  base:=p_payload-'drawings'-'pineScripts'-'pineIndicators';
  if jsonb_array_length(coalesce(p_payload->'pineScripts','[]'))>10 then raise exception 'Maximum 10 saved scripts'; end if;
  if jsonb_array_length(coalesce(p_payload->'drawings','[]'))>500 then raise exception 'Maximum 500 drawings'; end if;
  delete from public.drawings where owner_id=p_owner;
  for item,position in select value,ordinality::integer from jsonb_array_elements(coalesce(p_payload->'drawings','[]')) with ordinality loop
    insert into public.drawings(owner_id,id,symbol,chart_id,layout_id,position,payload)
    values(p_owner,item->>'id',item->>'symbol',item->>'chartId',item->>'layoutId',position,item);
  end loop;
  update public.pine_scripts set library=false where owner_id=p_owner;
  for doc,position in select value,ordinality::integer from jsonb_array_elements(coalesce(p_payload->'pineScripts','[]')) with ordinality loop
    insert into public.pine_scripts(owner_id,id,name,source,updated_at,library,position)
    values(p_owner,doc->>'id',doc->>'name',doc->>'source',(doc->>'updatedAt')::bigint,true,position)
    on conflict(owner_id,id) do update set name=excluded.name,source=excluded.source,updated_at=excluded.updated_at,library=true,position=excluded.position;
    insert into public.pine_script_versions(owner_id,script_id,source,source_hash,created_at)
    values(p_owner,doc->>'id',doc->>'source',encode(extensions.digest(doc->>'source','sha256'),'hex'),p_time)
    on conflict(owner_id,script_id,source_hash) do nothing;
  end loop;
  delete from public.chart_script_instances where owner_id=p_owner;
  -- Root and individual chart attachments are separate snapshots. Older
  -- instance source can legitimately differ from the latest saved document.
  for scope,instance,position in
    select 'root',value,ordinality::integer from jsonb_array_elements(coalesce(p_payload->'pineIndicators','[]')) with ordinality
    union all
    select 'chart:'||(c.value->>'id'),i.value,i.ordinality::integer
      from jsonb_array_elements(coalesce(p_payload#>'{multiChart,charts}','[]')) c,
      lateral jsonb_array_elements(coalesce(c.value->'pineIndicators','[]')) with ordinality i
  loop
    if position>5 then raise exception 'Maximum 5 script instances per chart'; end if;
    script_key:=instance->>'scriptId';
    insert into public.pine_scripts(owner_id,id,name,source,updated_at,library)
      values(p_owner,script_key,instance->>'name',instance->>'source',p_time,false) on conflict(owner_id,id) do nothing;
    hash_value:=encode(extensions.digest(instance->>'source','sha256'),'hex');
    insert into public.pine_script_versions(owner_id,script_id,source,source_hash,created_at)
      values(p_owner,script_key,instance->>'source',hash_value,p_time) on conflict(owner_id,script_id,source_hash) do nothing;
    select v.id into version_id from public.pine_script_versions v where v.owner_id=p_owner and v.script_id=script_key and v.source_hash=hash_value;
    insert into public.chart_script_instances(owner_id,chart_scope,id,script_id,version_id,position,payload)
      values(p_owner,scope,instance->>'id',script_key,version_id,position,instance-'source');
  end loop;
  if p_payload#>'{multiChart,charts}' is not null then
    for chart in select value from jsonb_array_elements(p_payload#>'{multiChart,charts}') loop
      presence:=jsonb_set(presence,array['chartPine',chart->>'id'],to_jsonb(chart?'pineIndicators'));
    end loop;
    base:=jsonb_set(base,'{multiChart,charts}',coalesce((select jsonb_agg(value-'pineIndicators' order by ordinality) from jsonb_array_elements(p_payload#>'{multiChart,charts}') with ordinality),'[]'));
  end if;
  insert into public.workspaces(owner_id,payload,presence,version,updated_at) values(p_owner,base,presence,next_version,p_time)
  on conflict(owner_id) do update set payload=excluded.payload,presence=excluded.presence,version=excluded.version,updated_at=excluded.updated_at;
  return jsonb_build_object('version',next_version,'updatedAt',p_time);
end $body$;

create or replace function public.claim_staged_user(p_legacy_id uuid,p_auth_id uuid) returns void language plpgsql security definer set search_path='' as $body$
declare staged private.legacy_user_imports; profile public.profiles; item jsonb;
begin
  select * into staged from private.legacy_user_imports where legacy_id=p_legacy_id for update;
  if not found then raise exception 'No staged user'; end if;
  if staged.auth_id is not null and staged.auth_id<>p_auth_id then raise exception 'Staged data belongs to a different Auth user'; end if;
  select * into profile from public.profiles where id=p_auth_id;
  if not found or profile.username<>staged.username then raise exception 'Auth account does not match the staged owner'; end if;
  if staged.migrated_at is not null then return; end if;
  if exists(select 1 from public.workspaces where owner_id=p_auth_id) then raise exception 'Destination workspace already exists; refusing to overwrite'; end if;
  if staged.payload->'workspace'<>'null'::jsonb then perform private.write_workspace(p_auth_id,staged.payload->'workspace',0,(staged.payload->>'updatedAt')::bigint); end if;
  for item in select value from jsonb_array_elements(coalesce(staged.payload->'layouts','[]')) loop
    insert into public.chart_layouts(owner_id,id,name,payload,created_at,updated_at) values(p_auth_id,item->>'id',item->>'name',(item->>'payload')::jsonb,(item->>'created_at')::bigint,(item->>'updated_at')::bigint);
  end loop;
  for item in select value from jsonb_array_elements(coalesce(staged.payload->'alerts','[]')) loop
    insert into public.alert_rules(owner_id,id,symbol,metric,condition,target,mode,active,created_at,triggered_at,last_price)
    values(p_auth_id,item->>'id',item->>'symbol',coalesce(item->>'metric','price'),item->>'condition',(item->>'target')::numeric,item->>'mode',(item->>'active')::integer<>0,(item->>'created_at')::bigint,(item->>'triggered_at')::bigint,(item->>'last_price')::numeric);
  end loop;
  for item in select value from jsonb_array_elements(coalesce(staged.payload->'events','[]')) loop
    insert into public.alert_events(owner_id,id,alert_id,symbol,metric,price,target,condition,mode,created_at,read)
    values(p_auth_id,item->>'id',item->>'alert_id',item->>'symbol',coalesce(item->>'metric','price'),(item->>'price')::numeric,(item->>'target')::numeric,item->>'condition',item->>'mode',(item->>'created_at')::bigint,(item->>'read')::integer<>0);
  end loop;
  for item in select value from jsonb_array_elements(coalesce(staged.payload->'credentials','[]')) loop
    insert into private.exchange_credentials(owner_id,id,provider,label,encrypted_payload,sandbox,created_at,updated_at)
    values(p_auth_id,item->>'id',item->>'provider',item->>'label',item->>'encrypted_payload',(item->>'sandbox')::integer<>0,(item->>'created_at')::bigint,(item->>'updated_at')::bigint);
  end loop;
  if staged.payload->>'createdAt' is not null then update public.profiles set created_at=(staged.payload->>'createdAt')::bigint where id=p_auth_id; end if;
  update private.legacy_user_imports set auth_id=p_auth_id,migrated_at=(extract(epoch from clock_timestamp())*1000)::bigint where legacy_id=p_legacy_id;
end $body$;
alter table private.legacy_user_imports drop constraint legacy_user_imports_auth_id_fkey;
alter table private.legacy_user_imports add constraint legacy_user_imports_auth_id_fkey foreign key(auth_id) references auth.users(id) on delete cascade;
revoke delete on public.profiles from anon,authenticated;
create function public.verify_history_batch(p_table text,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $body$
declare joins text; matched bigint;
begin
  if jsonb_array_length(p_rows)>5000 then raise exception 'Verification batches are limited to 5,000 rows'; end if;
  joins:=case p_table when 'candles' then 'a.symbol=e.symbol and a.interval=e.interval and a.time=e.time' when 'market_observations' then 'a.symbol=e.symbol and a.time=e.time' when 'market_trades' then 'a.symbol=e.symbol and a.trade_id=e.trade_id' when 'history_windows' then 'a.symbol=e.symbol and a.interval=e.interval and a.start=e.start and a."end"=e."end"' when 'archive_targets' then 'a.symbol=e.symbol and a.interval=e.interval' end;
  if joins is null then raise exception 'Invalid history table'; end if;
  execute format('select count(*) from jsonb_populate_recordset(null::public.%I,$1) e join public.%I a on %s where to_jsonb(a)=to_jsonb(e)',p_table,p_table,joins) into matched using p_rows;
  return jsonb_build_object('matches',matched,'expected',jsonb_array_length(p_rows));
end $body$;
revoke all on function public.verify_history_batch(text,jsonb) from public,anon,authenticated;
grant execute on function public.verify_history_batch(text,jsonb) to service_role;
insert into private.schema_migrations(version) values('202612020006_migration_integrity');
commit;
