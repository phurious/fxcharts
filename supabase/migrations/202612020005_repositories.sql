begin;
-- Workspace components are mutated through one transactional owner-derived
-- facade; browser table writes cannot create a second editable copy.
revoke insert,update,delete on public.workspaces,public.drawings,public.pine_scripts,public.pine_script_versions,public.chart_script_instances from authenticated;
revoke insert,update on public.chart_layouts from authenticated;
create function public.save_chart_layout(p_id text,p_name text,p_payload jsonb,p_workspace jsonb,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare owner uuid:=auth.uid(); layout_id text; now_ms bigint:=(extract(epoch from clock_timestamp())*1000)::bigint; record public.chart_layouts; result jsonb;
begin
  if owner is null then raise exception 'Sign in required'; end if;
  if length(p_name) not between 1 and 60 then raise exception 'Invalid layout name'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text,0));
  if p_id is null then
    if (select count(*) from public.chart_layouts where owner_id=owner)>=20 then raise exception 'Maximum 20 saved layouts'; end if;
    layout_id:=gen_random_uuid()::text;
    insert into public.chart_layouts(owner_id,id,name,payload,created_at,updated_at) values(owner,layout_id,p_name,p_payload,now_ms,now_ms);
  else
    layout_id:=p_id;
    update public.chart_layouts set name=p_name,payload=p_payload,updated_at=now_ms where owner_id=owner and id=layout_id;
    if not found then raise exception 'Layout not found'; end if;
  end if;
  if p_workspace is not null then
    if p_expected_version is null then raise exception 'Workspace version required'; end if;
    result:=private.write_workspace(owner,p_workspace||jsonb_build_object('selectedLayoutId',layout_id),p_expected_version,now_ms);
  else result:='{}'; end if;
  select * into record from public.chart_layouts where owner_id=owner and id=layout_id;
  return result||jsonb_build_object('layout',jsonb_build_object('id',record.id,'name',record.name,'config',record.payload,'createdAt',record.created_at,'updatedAt',record.updated_at));
end $body$;
create function public.create_alert_rule(p_value jsonb) returns jsonb language plpgsql security definer set search_path='' as $body$
declare owner uuid:=auth.uid(); record public.alert_rules;
begin
  if owner is null then raise exception 'Sign in required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text,1));
  if (select count(*) from public.alert_rules where owner_id=owner)>=100 then raise exception 'Maximum 100 alerts'; end if;
  insert into public.alert_rules(owner_id,id,symbol,metric,condition,target,mode,created_at)
  values(owner,gen_random_uuid()::text,p_value->>'symbol',coalesce(p_value->>'metric','price'),p_value->>'condition',(p_value->>'target')::numeric,p_value->>'mode',(extract(epoch from clock_timestamp())*1000)::bigint) returning * into record;
  return to_jsonb(record);
end $body$;
revoke all on function public.save_chart_layout(text,text,jsonb,jsonb,bigint),public.create_alert_rule(jsonb) from public,anon;
grant execute on function public.save_chart_layout(text,text,jsonb,jsonb,bigint),public.create_alert_rule(jsonb) to authenticated;
create function public.worker_heartbeat(p_id text,p_error text) returns void language sql security definer set search_path='' as $body$
  insert into private.worker_status(id,heartbeat,error) values(p_id,(extract(epoch from clock_timestamp())*1000)::bigint,p_error)
  on conflict(id) do update set heartbeat=excluded.heartbeat,error=excluded.error;
$body$;
create function public.worker_status(p_id text) returns jsonb language sql stable security definer set search_path='' as $body$
  select coalesce((select jsonb_build_object('heartbeat',heartbeat,'error',error) from private.worker_status where id=p_id),jsonb_build_object('heartbeat',null,'error',null));
$body$;
create function public.evaluate_alert(p_owner uuid,p_id text,p_price numeric,p_now bigint) returns boolean language plpgsql security definer set search_path='' as $body$
declare rule public.alert_rules; matched boolean;
begin
  select * into rule from public.alert_rules where owner_id=p_owner and id=p_id and active for update;
  if not found then return false; end if;
  matched:=case rule.condition when 'above' then p_price>rule.target when 'below' then p_price<rule.target when 'cross_up' then rule.last_price<=rule.target and p_price>rule.target when 'cross_down' then rule.last_price>=rule.target and p_price<rule.target else false end;
  if matched then
    insert into public.alert_events(owner_id,id,alert_id,symbol,metric,price,target,condition,mode,created_at)
    values(p_owner,gen_random_uuid()::text,rule.id,rule.symbol,rule.metric,p_price,rule.target,rule.condition,rule.mode,p_now) on conflict(owner_id,alert_id) do nothing;
    update public.alert_rules set active=false,triggered_at=p_now,last_price=p_price where owner_id=p_owner and id=p_id;
  else update public.alert_rules set last_price=p_price where owner_id=p_owner and id=p_id; end if;
  return coalesce(matched,false);
end $body$;
create function public.vault_list(p_owner uuid) returns jsonb language sql stable security definer set search_path='' as $body$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc),'[]') from (select id,provider,label,sandbox::integer,created_at,updated_at from private.exchange_credentials where owner_id=p_owner) x;
$body$;
create function public.vault_get(p_owner uuid,p_id text) returns jsonb language sql stable security definer set search_path='' as $body$
  select to_jsonb(x) from (select id,provider,label,encrypted_payload,sandbox::integer,created_at,updated_at from private.exchange_credentials where owner_id=p_owner and id=p_id) x;
$body$;
create function public.vault_save(p_owner uuid,p_row jsonb) returns void language sql security definer set search_path='' as $body$
  insert into private.exchange_credentials(owner_id,id,provider,label,encrypted_payload,sandbox,created_at,updated_at)
  values(p_owner,p_row->>'id',p_row->>'provider',p_row->>'label',p_row->>'encrypted_payload',(p_row->>'sandbox')::boolean,(p_row->>'created_at')::bigint,(p_row->>'updated_at')::bigint)
  on conflict(owner_id,provider,label) do update set encrypted_payload=excluded.encrypted_payload,sandbox=excluded.sandbox,updated_at=excluded.updated_at;
$body$;
create function public.vault_delete(p_owner uuid,p_id text) returns boolean language plpgsql security definer set search_path='' as $body$
begin delete from private.exchange_credentials where owner_id=p_owner and id=p_id; return found; end $body$;
revoke all on function public.worker_heartbeat(text,text),public.worker_status(text),public.evaluate_alert(uuid,text,numeric,bigint),public.vault_list(uuid),public.vault_get(uuid,text),public.vault_save(uuid,jsonb),public.vault_delete(uuid,text) from public,anon,authenticated;
grant execute on function public.worker_heartbeat(text,text),public.worker_status(text),public.evaluate_alert(uuid,text,numeric,bigint),public.vault_list(uuid),public.vault_get(uuid,text),public.vault_save(uuid,jsonb),public.vault_delete(uuid,text) to service_role;
insert into private.schema_migrations(version) values('202612020005_repositories');
commit;
