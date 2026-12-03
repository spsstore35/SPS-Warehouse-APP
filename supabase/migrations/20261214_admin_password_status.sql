-- Admin view of who has set their own password. Read-only. Rollback: 20261203_admin_password_status_ROLLBACK.sql
-- Returns, per account: the "must change password" flag and the last sign-in time. No passwords, no hashes.
-- Only an active full_admin can call it.
create or replace function public.admin_password_status()
returns table (user_id uuid, must_change boolean, last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'full_admin' and p.status = 'active') then
    raise exception 'Only a full admin can see this' using errcode = '42501';
  end if;
  return query
    select u.id,
           case u.raw_user_meta_data->>'must_change_password' when 'true' then true when 'false' then false else null end,
           u.last_sign_in_at
      from auth.users u;
end $$;
revoke all on function public.admin_password_status() from public, anon;
grant execute on function public.admin_password_status() to authenticated;
