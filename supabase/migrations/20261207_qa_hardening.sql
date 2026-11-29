-- QA hardening (2026-11-29). Rollback notes at the bottom.
-- 1) Two old functions callable by anyone with the public key and with no login check. The app does not use them.
revoke all on function public.set_user_role(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_change_booking_troop(text, text, uuid) from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

-- 2) Calendar: the database now hides other teams' items (before: only the screen hid them) and only the admin of
--    the item's team (or the creator / the assigned person / a full admin) can change or delete it.
--    A calendar item "team" is a comma list, 'all', or empty (same rules as canUserSeeCalendarItem in the app).
create or replace function public.app_cal_teams(p_team text) returns text[]
language sql immutable as $$
  select coalesce(array_remove(string_to_array(regexp_replace(lower(coalesce(p_team,'')), '\s', '', 'g'), ','), ''), '{}')
$$;

create or replace function public.app_cal_can_see(p_team text, p_creator text, p_assignee text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare t text[] := public.app_cal_teams(p_team);
begin
  if auth.uid() is null then return false; end if;
  if public.app_is_full_admin() then return true; end if;
  if p_creator = auth.uid()::text or p_assignee = auth.uid()::text then return true; end if;
  if 'all' = any(t) then return true; end if;
  if coalesce(array_length(t,1),0) = 0 then return public.app_member_of_any(array['calendar']); end if;
  return public.app_member_of_any(t);
end $$;

create or replace function public.app_cal_can_manage(p_team text, p_creator text, p_assignee text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare t text[] := public.app_cal_teams(p_team);
begin
  if auth.uid() is null then return false; end if;
  if public.app_is_full_admin() then return true; end if;
  if p_creator = auth.uid()::text or p_assignee = auth.uid()::text then return true; end if;
  if 'all' = any(t) or coalesce(array_length(t,1),0) = 0 then return public.app_is_any_team_admin(); end if;
  return public.app_admin_of_any(t);
end $$;
revoke all on function public.app_cal_teams(text) from public, anon;
revoke all on function public.app_cal_can_see(text,text,text) from public, anon;
revoke all on function public.app_cal_can_manage(text,text,text) from public, anon;
grant execute on function public.app_cal_teams(text) to authenticated;
grant execute on function public.app_cal_can_see(text,text,text) to authenticated;
grant execute on function public.app_cal_can_manage(text,text,text) to authenticated;

drop policy if exists cal_select on public.calendar_events;
drop policy if exists cal_update on public.calendar_events;
drop policy if exists cal_delete on public.calendar_events;
create policy cal_select on public.calendar_events for select to authenticated
  using (public.app_is_staff_or_above() and public.app_cal_can_see(team, created_by_id, assigned_to_id));
create policy cal_update on public.calendar_events for update to authenticated
  using (public.app_cal_can_manage(team, created_by_id, assigned_to_id))
  with check (public.app_cal_can_manage(team, created_by_id, assigned_to_id));
create policy cal_delete on public.calendar_events for delete to authenticated
  using (public.app_cal_can_manage(team, created_by_id, assigned_to_id));

-- 3) Stock audit log: only full admins and inventory admins can read it (before: any team admin).
drop policy if exists audit_select on public.stock_audit_logs;
create policy audit_select on public.stock_audit_logs for select to authenticated
  using (public.app_admin_of_any(array['inventory']));

-- Rollback: recreate cal_select (app_is_staff_or_above()), cal_update/cal_delete
-- (app_is_any_team_admin() OR created_by_id = auth.uid()::text [OR assigned_to_id for update]) and audit_select
-- (app_is_any_team_admin()); grant execute on set_user_role / admin_change_booking_troop back only if really needed.
