begin;
create function private.create_user_profile() returns trigger language plpgsql security definer set search_path='' as $body$
declare username text; display_name text;
begin
  username:=lower(coalesce(new.raw_user_meta_data->>'username','user_'||left(replace(new.id::text,'-',''),20)));
  display_name:=coalesce(nullif(new.raw_user_meta_data->>'display_name',''),username);
  insert into public.profiles(id,username,display_name) values(new.id,username,display_name) on conflict(id) do nothing;
  return new;
end $body$;
create trigger firstchartview_profile_created after insert on auth.users for each row execute function private.create_user_profile();
create function public.claim_staged_user(p_legacy_id uuid,p_auth_id uuid) returns void language plpgsql security definer set search_path='' as $body$
declare staged private.legacy_user_imports; profile public.profiles;
begin
  select * into staged from private.legacy_user_imports where legacy_id=p_legacy_id for update;
  if not found then raise exception 'No staged user'; end if;
  if staged.auth_id is not null and staged.auth_id<>p_auth_id then raise exception 'Staged data belongs to a different Auth user'; end if;
  select * into profile from public.profiles where id=p_auth_id;
  if not found or profile.username<>staged.username then raise exception 'Auth account does not match the staged owner'; end if;
  if staged.migrated_at is not null then return; end if;
  if exists(select 1 from public.workspaces where owner_id=p_auth_id) then raise exception 'Destination workspace already exists; refusing to overwrite'; end if;
  if staged.payload->'workspace'<>'null'::jsonb then perform private.write_workspace(p_auth_id,staged.payload->'workspace',0,(staged.payload->>'updatedAt')::bigint); end if;
  update private.legacy_user_imports set auth_id=p_auth_id,migrated_at=(extract(epoch from clock_timestamp())*1000)::bigint where legacy_id=p_legacy_id;
end $body$;
revoke all on function private.create_user_profile(),public.claim_staged_user(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_staged_user(uuid,uuid) to service_role;
insert into private.schema_migrations(version) values('202612020004_auth');
commit;
