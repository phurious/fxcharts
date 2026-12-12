begin;
create function public.script_publication_run_source(p_id uuid,p_version integer,p_viewer uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; v jsonb;
begin
  select record into r from private.script_publications where id=p_id;
  if r is null or r->>'status'<>'published' then raise exception using errcode='P0002',message='Publication unavailable'; end if;
  if r->>'access'='invite-only' and r->'author'->>'id' is distinct from p_viewer::text and not exists(select 1 from jsonb_array_elements(r->'grants') g where g->>'userId'=p_viewer::text and (g->>'expiresAt' is null or (g->>'expiresAt')::bigint>extract(epoch from clock_timestamp())*1000)) then raise exception using errcode='42501',message='Author approval required'; end if;
  select value into v from jsonb_array_elements(r->'versions') where (value->>'number')::int=p_version;
  if v is null then raise exception using errcode='P0002',message='Version unavailable'; end if;
  return jsonb_build_object('source',v->'source','sourceHash',v->'sourceHash','authorId',r->'author'->'id');
end;
$$;
revoke all on function public.script_publication_run_source(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.script_publication_run_source(uuid,integer,uuid) to service_role;

create function private.claim_script_publications(p_legacy uuid,p_auth uuid) returns void language plpgsql security definer set search_path='' as $$
declare item private.script_publications; updated jsonb; field text; ids jsonb; element jsonb; mapped jsonb; values_json jsonb;
begin
  if p_legacy=p_auth then return; end if;
  if not exists(select 1 from private.legacy_user_imports where legacy_id=p_legacy and auth_id=p_auth and migrated_at is not null) then raise exception 'Verified account migration required'; end if;
  for item in select * from private.script_publications where owner_id=p_legacy or record->'favorites' ? p_legacy::text or record->'boosts' ? p_legacy::text or exists(select 1 from jsonb_array_elements(record->'grants') g where g->>'userId'=p_legacy::text) or exists(select 1 from jsonb_array_elements(record->'comments') c where c->'author'->>'id'=p_legacy::text) or exists(select 1 from jsonb_array_elements(record->'requests') q where q->>'userId'=p_legacy::text) or exists(select 1 from jsonb_array_elements(record->'reports') q where q->>'userId'=p_legacy::text) for update loop
    updated:=item.record;
    if item.owner_id=p_legacy then updated:=jsonb_set(updated,'{author,id}',to_jsonb(p_auth::text)); end if;
    foreach field in array array['favorites','boosts'] loop
      select coalesce(jsonb_agg(distinct case when value=to_jsonb(p_legacy::text) then to_jsonb(p_auth::text) else value end),'[]'::jsonb) into ids from jsonb_array_elements(updated->field);
      updated:=jsonb_set(updated,array[field],ids);
    end loop;
    foreach field in array array['grants','requests','reports','comments'] loop
      values_json:='[]'::jsonb;
      for element in select value from jsonb_array_elements(updated->field) loop
        mapped:=element;
        if field='comments' and element->'author'->>'id'=p_legacy::text then mapped:=jsonb_set(element,'{author,id}',to_jsonb(p_auth::text));
        elsif field<>'comments' and element->>'userId'=p_legacy::text then mapped:=jsonb_set(element,'{userId}',to_jsonb(p_auth::text)); end if;
        values_json:=values_json||jsonb_build_array(mapped);
      end loop;
      updated:=jsonb_set(updated,array[field],values_json);
    end loop;
    updated:=jsonb_set(updated,'{revision}',to_jsonb(item.revision+1));
    update private.script_publications set owner_id=case when item.owner_id=p_legacy then p_auth else item.owner_id end,record=updated,revision=item.revision+1 where id=item.id;
  end loop;
end;
$$;
revoke all on function private.claim_script_publications(uuid,uuid) from public,anon,authenticated;
alter function public.claim_staged_user(uuid,uuid) rename to claim_staged_workspace;
create function public.claim_staged_user(p_legacy_id uuid,p_auth_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.claim_staged_workspace(p_legacy_id,p_auth_id);
  perform private.claim_script_publications(p_legacy_id,p_auth_id);
end;
$$;
revoke all on function public.claim_staged_user(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_staged_user(uuid,uuid) to service_role;
insert into private.schema_migrations(version) values('202612030002_publication_execution_and_claim');
commit;
