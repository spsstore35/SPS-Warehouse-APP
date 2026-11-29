-- Profile photo: a small picture (resized to 160x160 JPEG in the browser, about 6-15 KB) stored as a data URL in profiles.avatar_url.
-- No storage bucket and no new policy: the existing profiles_update policy (self or full admin) and profiles_select (staff see active profiles) already apply.
-- The only change to an existing rule: guard_profile_update lets a user edit avatar_url on their OWN row (same list as name/phone/username/email).
-- Rollback: alter table public.profiles drop column avatar_url;  and re-run the guard_profile_update definition from 20261202_auth_rls_v3.sql.
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles drop constraint if exists profiles_avatar_url_check;
alter table public.profiles add constraint profiles_avatar_url_check
  check (avatar_url is null or (avatar_url like 'data:image/jpeg;base64,%' and length(avatar_url) <= 60000));

create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_self_ok text[] := array['full_name','phone','username','avatar_color','email','avatar_url'];
  v_protected text[] := array['role','status','requested_role','assigned_teams','assigned_fare2','approved_at','approved_by','approved_by_name'];
begin
  if v_uid is null then return new; end if;          -- SQL editor / service role
  if new.id <> old.id then raise exception 'Cannot change the account id'; end if;

  -- RULE: nobody (not even a full_admin) changes their OWN role, status or teams.
  if old.id = v_uid then
    if (select jsonb_object_agg(k, to_jsonb(new)->k) from unnest(v_protected) k)
       is distinct from (select jsonb_object_agg(k, to_jsonb(old)->k) from unnest(v_protected) k) then
      raise exception 'You cannot change your own role, status or teams. Only another full_admin can.' using errcode = '42501';
    end if;
  end if;

  -- Only a full_admin may change anything other than the harmless personal fields.
  if not public.app_is_full_admin() then
    if (to_jsonb(new) - v_self_ok - array['updated_at']) is distinct from (to_jsonb(old) - v_self_ok - array['updated_at']) then
      raise exception 'Only a full_admin can change roles, status or teams.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
