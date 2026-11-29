-- Product photo requests (2026-11-29). NOT applied until the owner says so. Rollback notes at the bottom.
-- Rule: Inventory staff and Marketing staff cannot change a product (photos, colors, description) directly.
-- They send a request (team_change_requests, entity_type 'product_media'). Inventory admin, Marketing admin or a
-- full admin approves; either team's admin can approve either team's requests.

-- 1) Direct product / variant changes: admins only (before: any Marketing member, including staff).
drop policy if exists products_update on public.products;
create policy products_update on public.products for update to authenticated
  using (public.app_admin_of_any(array['inventory','marketing']))
  with check (public.app_admin_of_any(array['inventory','marketing']));

drop policy if exists variants_update on public.product_variants;
create policy variants_update on public.product_variants for update to authenticated
  using (public.app_admin_of_any(array['inventory','marketing']))
  with check (public.app_admin_of_any(array['inventory','marketing']));

-- 2) Photo requests: staff of Inventory or Marketing may send them; the admins of those two teams read and decide them.
drop policy if exists tcr_select on public.team_change_requests;
create policy tcr_select on public.team_change_requests for select to authenticated
  using (
    requested_by_id = auth.uid()::text
    or public.app_is_team_admin(team_scope)
    or (entity_type = 'product_media' and public.app_admin_of_any(array['inventory','marketing']))
  );

drop policy if exists tcr_insert on public.team_change_requests;
create policy tcr_insert on public.team_change_requests for insert to authenticated
  with check (
    public.app_is_staff_or_above()
    and requested_by_id = auth.uid()::text
    and (
      (entity_type <> 'product_media' and public.app_member_of_any(array[team_scope]))
      or (entity_type = 'product_media' and team_scope in ('inventory','marketing')
          and public.app_member_of_any(array['inventory','marketing']))
    )
    and (status = 'pending' or public.app_is_team_admin(team_scope))
  );

drop policy if exists tcr_update on public.team_change_requests;
create policy tcr_update on public.team_change_requests for update to authenticated
  using (
    public.app_is_team_admin(team_scope)
    or (entity_type = 'product_media' and public.app_admin_of_any(array['inventory','marketing']))
  )
  with check (
    public.app_is_team_admin(team_scope)
    or (entity_type = 'product_media' and public.app_admin_of_any(array['inventory','marketing']))
  );

create or replace function public.guard_request_decision() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_team text;
begin
  if v_uid is null then return new; end if;
  v_team := case when tg_table_name = 'team_change_requests' then to_jsonb(old)->>'team_scope' else 'inventory' end;
  if new.status::text is distinct from old.status::text then
    if old.status::text <> 'pending' then
      raise exception 'This request was already decided.' using errcode = '42501';
    end if;
    if not (
      public.app_is_team_admin(v_team)
      or (tg_table_name = 'team_change_requests'
          and to_jsonb(old)->>'entity_type' = 'product_media'
          and public.app_admin_of_any(array['inventory','marketing']))
    ) then
      raise exception 'Only a full_admin or the team_admin of this team can decide requests.' using errcode = '42501';
    end if;
    if tg_table_name = 'team_change_requests' then
      new.reviewed_by_id := v_uid::text; new.reviewed_at := now();
    else
      new.admin_id := v_uid::text; new.reviewed_at := now();
    end if;
  end if;
  return new;
end $$;

-- Rollback (exact old rules):
--   products_update / variants_update: using and with check (app_admin_of_any(array['inventory']) OR app_member_of_any(array['marketing']))
--   tcr_select: using (requested_by_id = auth.uid()::text or public.app_is_team_admin(team_scope))
--   tcr_insert: with check (app_is_staff_or_above() and requested_by_id = auth.uid()::text and app_member_of_any(array[team_scope])
--               and (status = 'pending' or app_is_team_admin(team_scope)))
--   tcr_update: using / with check (app_is_team_admin(team_scope))
--   guard_request_decision: same function without the product_media clause (see 20261202_auth_rls_v3.sql).
