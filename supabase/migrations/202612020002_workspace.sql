begin;
create function private.write_workspace(p_owner uuid,p_payload jsonb,p_expected bigint,p_time bigint)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare current_version bigint; next_version bigint; base jsonb; presence jsonb; item jsonb; chart jsonb;
  doc jsonb; script_key text; scope text; position integer; version_id uuid; hash_value text; instance jsonb;
begin
  if jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1500000 then raise exception 'Invalid workspace payload'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
  select version into current_version from public.workspaces where owner_id=p_owner for update;
  current_version:=coalesce(current_version,0);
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

create function private.read_workspace(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare row public.workspaces; result jsonb; charts jsonb;
begin
  select * into row from public.workspaces where owner_id=p_owner;
  if not found then return jsonb_build_object('workspace',null,'updatedAt',null,'version',0); end if;
  result:=row.payload||jsonb_build_object('drawings',coalesce((select jsonb_agg(payload order by position) from public.drawings where owner_id=p_owner),'[]'));
  if (row.presence->>'pineScripts')::boolean then
    result:=result||jsonb_build_object('pineScripts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'source',source,'updatedAt',updated_at) order by position) from public.pine_scripts where owner_id=p_owner and library),'[]'));
  end if;
  if (row.presence->>'pineIndicators')::boolean then
    result:=result||jsonb_build_object('pineIndicators',coalesce((select jsonb_agg(i.payload||jsonb_build_object('source',v.source) order by i.position) from public.chart_script_instances i join public.pine_script_versions v on (v.owner_id,v.script_id,v.id)=(i.owner_id,i.script_id,i.version_id) where i.owner_id=p_owner and chart_scope='root'),'[]'));
  end if;
  if result#>'{multiChart,charts}' is not null then
    select jsonb_agg(case when coalesce((row.presence#>>array['chartPine',c.value->>'id'])::boolean,false) then
      c.value||jsonb_build_object('pineIndicators',coalesce((select jsonb_agg(i.payload||jsonb_build_object('source',v.source) order by i.position) from public.chart_script_instances i join public.pine_script_versions v on (v.owner_id,v.script_id,v.id)=(i.owner_id,i.script_id,i.version_id) where i.owner_id=p_owner and chart_scope='chart:'||(c.value->>'id')),'[]')) else c.value end order by c.ordinality)
    into charts from jsonb_array_elements(result#>'{multiChart,charts}') with ordinality c;
    result:=jsonb_set(result,'{multiChart,charts}',coalesce(charts,'[]'));
  end if;
  return jsonb_build_object('workspace',result,'updatedAt',row.updated_at,'version',row.version);
end $body$;
revoke all on function private.write_workspace(uuid,jsonb,bigint,bigint),private.read_workspace(uuid) from public,anon,authenticated;

create function public.load_workspace() returns jsonb language plpgsql stable security definer set search_path='' as $body$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  return private.read_workspace(auth.uid());
end $body$;
create function public.save_workspace(p_payload jsonb,p_expected_version bigint) returns jsonb language plpgsql security definer set search_path='' as $body$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  return private.write_workspace(auth.uid(),p_payload,p_expected_version,(extract(epoch from clock_timestamp())*1000)::bigint);
end $body$;
revoke all on function public.load_workspace(),public.save_workspace(jsonb,bigint) from public,anon;
grant execute on function public.load_workspace(),public.save_workspace(jsonb,bigint) to authenticated;
create function public.admin_load_workspace(p_owner uuid) returns jsonb language sql stable security definer set search_path='' as $body$
  select private.read_workspace(p_owner);
$body$;
create function public.import_workspace(p_owner uuid,p_payload jsonb,p_updated_at bigint) returns jsonb language sql security definer set search_path='' as $body$
  select private.write_workspace(p_owner,p_payload,null,p_updated_at);
$body$;
revoke all on function public.admin_load_workspace(uuid),public.import_workspace(uuid,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.admin_load_workspace(uuid),public.import_workspace(uuid,jsonb,bigint) to service_role;
insert into private.schema_migrations(version) values('202612020002_workspace');
commit;
