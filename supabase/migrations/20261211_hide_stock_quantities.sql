-- ============================================================================
-- Stock numbers are visible to the full admin and to EVERY team member (Inventory, Marketing,
-- Troops, Purchases, Budgeting, ...). Leaders and workers who are in no team never receive a
-- stock number from the database: they read sizes/colours from a view with no quantity.
-- Purchases and Budgeting only VIEW: they cannot send a "count adjustment" request
-- (only full admin, Inventory, Marketing and Troops can).
--
-- To change who may see stock later: edit app_can_see_stock() below (and canSeeStockQuantities
-- in src/utils/security.ts). Safe to run twice. Nothing is deleted or moved.
-- ============================================================================

-- 1. "May this user see stock numbers?"  (full admin, or a worker/admin that is in at least one team)
create or replace function public.app_can_see_stock() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_is_full_admin()
      or (public.app_role() in ('worker', 'admin')
          and exists (select 1 from public.user_teams ut where ut.user_id = auth.uid()))
$$;
revoke all on function public.app_can_see_stock() from public, anon;
grant execute on function public.app_can_see_stock() to authenticated;

-- 2. The table with the quantities: only those users can read it.
drop policy if exists variants_select on public.product_variants;
create policy variants_select on public.product_variants for select to authenticated
  using (public.app_can_see_stock());

-- 3. Everyone else reads sizes/colours/SKU from this view (NO quantity, NO alert level).
--    Staff see all products (including their own pending ones); leaders only active products.
create or replace view public.variants_basic as
  select v.id, v.product_id, v.size, v.color_name, v.color_hex, v.sku
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where public.app_is_staff_or_above()
     or (public.app_is_leader() and coalesce(to_jsonb(p)->>'status', 'active') = 'active');
revoke all on public.variants_basic from public, anon;
grant select on public.variants_basic to authenticated;

-- 4. Count-adjustment requests: only full admin, Inventory, Marketing and Troops may send them.
drop policy if exists adj_insert on public.adjustment_requests;
create policy adj_insert on public.adjustment_requests for insert to authenticated
  with check (
    public.app_is_staff_or_above()
    and public.app_member_of_any(array['inventory','marketing','troops'])
    and worker_id = (auth.uid())::text
    and (status::text = 'pending' or public.app_is_team_admin('inventory'))
  );
