-- ============================================================================
-- Stock quantities are visible ONLY to: full admin, Inventory team, Marketing team and
-- Troops team (staff and admins). Everyone else (Purchases, Budgeting, workers without a
-- team, leaders) never receives a stock number from the database.
--
-- Budgeting still sees "short by N" (what an order is missing) through checked functions
-- and can still take stock for an order, without seeing the stock. Purchases get no
-- shortage counts.
-- To change who may see stock later: edit app_can_see_stock() below (and the matching
-- list in src/utils/security.ts, canSeeStockQuantities).
-- Safe to run twice. Nothing is deleted: old order-line snapshots are MOVED to a
-- new table that only the stock roles can read.
-- ============================================================================

-- 1. "May this user see stock numbers?"
create or replace function public.app_can_see_stock() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_member_of_any(array['inventory','marketing','troops'])
$$;
revoke all on function public.app_can_see_stock() from public, anon;
grant execute on function public.app_can_see_stock() to authenticated;

-- 2. The table with the quantities: only the stock roles can read it.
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

-- 4. Order lines used to store a snapshot of the stock at order time. Move the snapshot to a
--    table only the stock roles can read, and keep zeros in booking_items.
create table if not exists public.booking_item_stock (
  item_id text primary key,
  available_stock bigint not null default 0,
  min_threshold integer,
  recommended_production bigint default 0
);
alter table public.booking_item_stock enable row level security;
revoke all on public.booking_item_stock from public, anon, authenticated;
grant select on public.booking_item_stock to authenticated;
drop policy if exists bis_select on public.booking_item_stock;
create policy bis_select on public.booking_item_stock for select to authenticated
  using (public.app_member_of_any(array['inventory','troops']));

create or replace function public.hide_item_stock_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.available_stock, 0) <> 0 or coalesce(new.min_threshold, 0) <> 0 or coalesce(new.recommended_production, 0) <> 0 then
    insert into public.booking_item_stock(item_id, available_stock, min_threshold, recommended_production)
    values (new.id, coalesce(new.available_stock, 0), new.min_threshold, coalesce(new.recommended_production, 0))
    on conflict (item_id) do update
      set available_stock = excluded.available_stock, min_threshold = excluded.min_threshold,
          recommended_production = excluded.recommended_production;
    new.available_stock := 0;
    new.min_threshold := 0;
    new.recommended_production := 0;
  end if;
  return new;
end $$;
drop trigger if exists zz_hide_item_stock_snapshot on public.booking_items;
create trigger zz_hide_item_stock_snapshot before insert or update on public.booking_items
  for each row execute function public.hide_item_stock_snapshot();

-- Move what is already stored (runs once; the second run finds only zeros).
insert into public.booking_item_stock(item_id, available_stock, min_threshold, recommended_production)
  select id, coalesce(available_stock, 0), min_threshold, coalesce(recommended_production, 0)
    from public.booking_items
   where coalesce(available_stock, 0) <> 0 or coalesce(min_threshold, 0) <> 0 or coalesce(recommended_production, 0) <> 0
on conflict (item_id) do nothing;
update public.booking_items set available_stock = 0, min_threshold = 0, recommended_production = 0
 where coalesce(available_stock, 0) <> 0 or coalesce(min_threshold, 0) <> 0 or coalesce(recommended_production, 0) <> 0;

-- 5. "Short by N" for Budgeting (and the stock roles): how many pieces the order
--    is missing, never the stock itself. p_lines = [{"variant_id": "...", "qty": 3}, ...]
create or replace function public.stock_short_by(p_lines jsonb)
returns table (variant_id text, short_by integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_member_of_any(array['troops','budgeting','inventory','marketing']) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select l.vid, greatest(0, l.need - greatest(coalesce(v.quantity, 0), 0))::integer
      from (select x->>'variant_id' as vid, sum(coalesce((x->>'qty')::integer, 0))::integer as need
              from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x group by 1) l
      left join public.product_variants v on v.id = l.vid;
end $$;
revoke all on function public.stock_short_by(jsonb) from public, anon;
grant execute on function public.stock_short_by(jsonb) to authenticated;

-- 6. Take stock for an order WITHOUT the app knowing the stock: takes what exists (never below
--    zero) and returns how many pieces are still owed. Same permission rule as order_deduction.
create or replace function public.take_order_stock(p_ref text, p_variant_id text, p_qty integer)
returns integer
language plpgsql security definer set search_path = public as $$
declare v_cur integer; v_take integer;
begin
  if not public.app_admin_of_any(array['budgeting','troops','inventory']) then
    raise exception 'Only an admin of the orders team can take stock for an order.' using errcode = '42501';
  end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Nothing to take.'; end if;
  select quantity into v_cur from public.product_variants where id = p_variant_id for update;
  if not found then raise exception 'Unknown item.'; end if;
  v_take := least(p_qty, greatest(v_cur, 0));
  if v_take > 0 then
    perform public.apply_stock_change(p_variant_id, -v_take, 'order_deduction', p_ref);
  end if;
  return p_qty - v_take;
end $$;
revoke all on function public.take_order_stock(text, text, integer) from public, anon;
grant execute on function public.take_order_stock(text, text, integer) to authenticated;

-- 7. Shortage and reserved counts: not for Purchases, not for stock-less roles.
drop policy if exists owed_select on public.order_stock_owed;
create policy owed_select on public.order_stock_owed for select to authenticated
  using (public.app_member_of_any(array['troops','budgeting','inventory']));

create or replace function public.list_order_shortages()
returns table (booking_id text, booking_number text, client_name text, product_id text, variant_id text,
               product_name text, size text, color_name text, owed integer, has_batch boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_member_of_any(array['troops','budgeting','inventory']) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select o.booking_id::text, b.booking_number::text, b.client_name::text, bi.product_id::text, o.variant_id::text,
           bi.product_name::text, bi.size::text, bi.color_name::text, o.owed::integer,
           exists (select 1 from public.production_batches pb
                    where (pb.linked_booking_id = o.booking_id or o.booking_id = any(pb.extra_booking_ids)) and (pb.variant_id = o.variant_id or pb.variant_qty ? o.variant_id) and pb.status = 'in_progress')
      from public.order_stock_owed o
      join public.bookings b on b.id = o.booking_id
      join lateral (select * from public.booking_items i where i.booking_id = o.booking_id and i.variant_id = o.variant_id limit 1) bi on true
     order by b.created_at desc;
end $$;
revoke all on function public.list_order_shortages() from public, anon;
grant execute on function public.list_order_shortages() to authenticated;

create or replace function public.stock_reserved_all()
returns table (variant_id text, reserved integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.app_can_see_stock() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select q.vid::text, sum(greatest(0, q.qty - coalesce(o.owed, 0)))::integer
      from (select b.id as bid, i.variant_id as vid, sum(i.quantity)::integer as qty
              from public.bookings b join public.booking_items i on i.booking_id = b.id
             where b.status = 'preparing' and b.inventory_deducted
             group by b.id, i.variant_id) q
      left join public.order_stock_owed o on o.booking_id = q.bid and o.variant_id = q.vid
     group by q.vid
    having sum(greatest(0, q.qty - coalesce(o.owed, 0))) > 0;
end $$;
revoke all on function public.stock_reserved_all() from public, anon;
grant execute on function public.stock_reserved_all() to authenticated;

-- 8. Receiving a purchase: Purchases admins no longer get the shortage preview or the new
--    stock number back (only stock roles do). The receiving itself works as before.
create or replace function public.batch_receive_preview(p_batch_id text, p_variant_id text, p_qty integer)
returns table (reserved integer, booking_number text, client_name text, owed integer)
language plpgsql security definer set search_path = public as $$
begin
  if not public.app_can_see_stock() or not public.app_admin_of_any(array['inventory']) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return query
    select least(sum(o.owed), greatest(p_qty, 0))::integer,
           string_agg(b.booking_number::text, ', ' order by b.booking_number)::text,
           string_agg(b.client_name::text, ', ' order by b.booking_number)::text,
           sum(o.owed)::integer
      from public.production_batches pb
      join public.order_stock_owed o on o.variant_id = p_variant_id
           and (o.booking_id = pb.linked_booking_id or o.booking_id = any(pb.extra_booking_ids))
      join public.bookings b on b.id = o.booking_id
     where pb.id = p_batch_id
    having count(*) > 0;
end $$;
revoke all on function public.batch_receive_preview(text, text, integer) from public, anon;
grant execute on function public.batch_receive_preview(text, text, integer) to authenticated;

-- 9. Stock-changing functions keep working but only return the new stock number to the stock roles.
create or replace function public.apply_stock_change(p_variant_id text, p_delta integer, p_kind text, p_ref text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_new integer; v_ok boolean := false; v_allowed integer; v_cur integer; v_adj integer; v_left integer; v_give integer; r record;
begin
  if not public.app_is_staff_or_above() then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'Nothing to change.'; end if;
  if p_kind = 'order_deduction' then
    -- caller is a full_admin or team_admin of budgeting / troops / inventory, delta is negative,
    -- and the order really contains that variant with at least that quantity.
    if p_delta > 0 or not public.app_admin_of_any(array['budgeting','troops','inventory']) then
      raise exception 'Only an admin of the orders team can take stock for an order.' using errcode = '42501';
    end if;
    -- If the order's items are already saved, the amount must fit them. (A brand-new order is
    -- saved a moment AFTER its stock is taken, so with no items yet we accept it.)
    if exists (select 1 from public.booking_items where booking_id = p_ref) then
      select coalesce(sum(quantity), 0) into v_allowed from public.booking_items where booking_id = p_ref and variant_id = p_variant_id;
      if v_allowed < -p_delta then raise exception 'That order does not contain that much of this item.' using errcode = '42501'; end if;
    end if;
    v_ok := true;
  elsif p_kind = 'batch_stock_in' then
    if p_delta < 0 or not public.app_admin_of_any(array['purchases','inventory']) then
      raise exception 'Only an admin of the purchases team can add received stock.' using errcode = '42501';
    end if;
    if to_regclass('public.production_batches') is null
       or not exists (select 1 from public.production_batches where id = p_ref) then
      raise exception 'Unknown purchase/production batch.' using errcode = '42501';
    end if;
    v_ok := true;
  elsif p_kind = 'inventory_adjust' then
    if not public.app_admin_of_any(array['inventory']) then
      raise exception 'Only inventory admins can adjust stock.' using errcode = '42501';
    end if;
    v_ok := true;
  end if;
  if not v_ok then raise exception 'Unknown stock change type.'; end if;
  v_adj := p_delta;
  if p_kind = 'inventory_adjust' then
    select quantity into v_cur from public.product_variants where id = p_variant_id for update;
    if v_cur is null then raise exception 'Unknown item.'; end if;
    if p_delta > 0 then
      -- Pieces found by hand go FIRST to orders of this size that still wait (earliest deposit first).
      v_left := p_delta;
      for r in select o.booking_id, o.owed from public.order_stock_owed o
                 join public.bookings b on b.id = o.booking_id
                where o.variant_id = p_variant_id and b.status not in ('delivered','done')
                order by coalesce(b.deposit_paid_at, b.created_at), o.booking_id
                for update of o loop
        exit when v_left <= 0;
        v_give := least(r.owed, v_left);
        if v_give >= r.owed then
          delete from public.order_stock_owed where booking_id = r.booking_id and variant_id = p_variant_id;
        else
          update public.order_stock_owed set owed = owed - v_give where booking_id = r.booking_id and variant_id = p_variant_id;
        end if;
        v_left := v_left - v_give;
      end loop;
      v_adj := v_left;
    elsif v_cur + p_delta < 0 then
      -- Less stock than even the free stock: the shortage lands on the LATEST paid orders that are not
      -- delivered yet (their owed grows, the delivered lock comes back). Delivered orders are never touched.
      v_left := -(v_cur + p_delta);
      v_adj := -v_cur;
      for r in select b.id as booking_id, sum(i.quantity)::integer as cap
                 from public.bookings b join public.booking_items i on i.booking_id = b.id and i.variant_id = p_variant_id
                where b.status = 'preparing' and b.inventory_deducted
                group by b.id, b.deposit_paid_at, b.created_at
                order by coalesce(b.deposit_paid_at, b.created_at) desc, b.id loop
        exit when v_left <= 0;
        v_give := least(r.cap - coalesce((select owed from public.order_stock_owed where booking_id = r.booking_id and variant_id = p_variant_id), 0), v_left);
        if v_give > 0 then
          insert into public.order_stock_owed(booking_id, variant_id, owed) values (r.booking_id, p_variant_id, v_give)
          on conflict (booking_id, variant_id) do update set owed = public.order_stock_owed.owed + excluded.owed;
          v_left := v_left - v_give;
        end if;
      end loop;
    end if;
  end if;
  perform set_config('app.stock_fn', 'on', true);
  update public.product_variants set quantity = greatest(0, quantity + v_adj), updated_at = now()
   where id = p_variant_id returning quantity into v_new;
  perform set_config('app.stock_fn', 'off', true);
  if v_new is null then raise exception 'Unknown item.'; end if;
  if not public.app_can_see_stock() then return null; end if;
  return v_new;
end $$;
revoke all on function public.apply_stock_change(text, integer, text, text) from public, anon;
grant execute on function public.apply_stock_change(text, integer, text, text) to authenticated;

create or replace function public.receive_batch_stock(p_batch_id text, p_variant_id text, p_qty integer)
returns table (new_quantity integer, reserved integer)
language plpgsql security definer set search_path = public as $$
declare v_primary text; v_extra text[]; v_total integer := 0; v_take integer := 0; v_new integer; v_left integer; r record; v_give integer;
begin
  if not public.app_is_staff_or_above() or not public.app_admin_of_any(array['purchases','inventory']) then
    raise exception 'Only an admin of the purchases team can add received stock.' using errcode = '42501';
  end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Nothing to receive.'; end if;
  select linked_booking_id, extra_booking_ids into v_primary, v_extra from public.production_batches where id = p_batch_id;
  if not found then raise exception 'Unknown purchase/production batch.' using errcode = '42501'; end if;
  perform 1 from public.order_stock_owed
   where variant_id = p_variant_id
     and (booking_id = v_primary or booking_id = any(coalesce(v_extra, '{}')))
   for update;
  select coalesce(sum(owed), 0) into v_total from public.order_stock_owed
   where variant_id = p_variant_id
     and (booking_id = v_primary or booking_id = any(coalesce(v_extra, '{}')));
  if v_total > 0 then
    if p_qty < v_total then
      raise exception 'This purchase is for orders that still need % pcs in total: the quantity made must be at least that (you entered %).', v_total, p_qty
        using errcode = '42501';
    end if;
    v_take := v_total;
    delete from public.order_stock_owed
     where variant_id = p_variant_id
       and (booking_id = v_primary or booking_id = any(coalesce(v_extra, '{}')));
  end if;
  -- Pieces beyond what the linked orders needed go FIRST to other orders of the same size that still
  -- wait (earliest confirmed deposit first), so a later order cannot grab them from stock.
  v_left := p_qty - v_take;
  if v_left > 0 then
    for r in select o.booking_id, o.owed from public.order_stock_owed o
               join public.bookings b on b.id = o.booking_id
              where o.variant_id = p_variant_id
                and not (o.booking_id = v_primary or o.booking_id = any(coalesce(v_extra, '{}')))
              order by coalesce(b.deposit_paid_at, b.created_at), o.booking_id
              for update of o loop
      exit when v_left <= 0;
      v_give := least(r.owed, v_left);
      if v_give >= r.owed then
        delete from public.order_stock_owed where booking_id = r.booking_id and variant_id = p_variant_id;
      else
        update public.order_stock_owed set owed = owed - v_give where booking_id = r.booking_id and variant_id = p_variant_id;
      end if;
      v_left := v_left - v_give;
    end loop;
  end if;
  perform set_config('app.stock_fn', 'on', true);
  update public.product_variants set quantity = greatest(0, quantity + v_left), updated_at = now()
   where id = p_variant_id returning quantity into v_new;
  perform set_config('app.stock_fn', 'off', true);
  if v_new is null then raise exception 'Unknown item.'; end if;
  if public.app_can_see_stock() then return query select v_new, v_take; else return query select null::integer, null::integer; end if;
end $$;
revoke all on function public.receive_batch_stock(text, text, integer) from public, anon;
grant execute on function public.receive_batch_stock(text, text, integer) to authenticated;
