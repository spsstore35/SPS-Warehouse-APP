-- Fix: public order numbers were reused after an order was deleted, and two
-- orders placed at the same moment could collide on the UNIQUE constraint
-- (bookings_booking_number_key). The generator computed max(suffix)+1 from the
-- bookings table. It now uses a persistent per-day counter: the upsert takes a
-- row lock, so numbers are atomic, never reused, and never collide.

create table if not exists public.public_order_seq (
  day date primary key,
  last int not null default 0
);
alter table public.public_order_seq enable row level security;
revoke all on public.public_order_seq from public, anon, authenticated;

-- Seed today's counter from existing orders so numbering continues where it is.
insert into public.public_order_seq (day, last)
select (now() at time zone 'Africa/Cairo')::date,
       coalesce(max(substring(booking_number from 11)::int), 0)
from public.bookings
where booking_number like 'SPS-' || to_char(now() at time zone 'Africa/Cairo','DDMMYY') || '%'
  and substring(booking_number from 11) ~ '^[0-9]+$'
on conflict (day) do nothing;

create or replace function public.public_order_create(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p->>'name',''));
  v_phone text := btrim(coalesce(p->>'phone',''));
  v_ash text := btrim(coalesce(p->>'ashira',''));
  v_team text := btrim(coalesce(p->>'team',''));
  v_pay text := lower(btrim(coalesce(p->>'payment','')));
  v_open boolean;
  v_it jsonb; v_var record; v_pct int; v_qty int; v_n int := 0;
  v_id text; v_num text; v_prefix text; v_seq int;
  v_sub numeric := 0; v_req numeric := 0; v_line numeric; v_rows jsonb := '[]'::jsonb; r jsonb;
begin
  select orders_open into v_open from sale_settings where id = 1;
  if not coalesce(v_open,false) then raise exception 'closed' using errcode='P0001'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'bad_name' using errcode='P0001'; end if;
  v_phone := public.normalize_egypt_phone(v_phone);
  if v_phone is null or v_phone !~ '^[0-9+]{8,16}$' then raise exception 'bad_phone' using errcode='P0001'; end if;
  if v_ash not in ('3ashera 1','3ashera 2') then raise exception 'bad_ashira' using errcode='P0001'; end if;
  if v_pay not in ('cash','instapay') then raise exception 'bad_payment' using errcode='P0001'; end if;
  if length(v_team) < 2 or length(v_team) > 60 then raise exception 'bad_team' using errcode='P0001'; end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 15 then
    raise exception 'bad_items' using errcode='P0001'; end if;
  for v_it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (v_it->>'quantity')::int;
    if v_qty is null or v_qty < 1 or v_qty > 10 then raise exception 'bad_qty' using errcode='P0001'; end if;
    select v.*, pr.name pname, pr.sku psku, pr.price pprice, pr.image_url pimg, s.required_pct rp
      into v_var
      from product_variants v join products pr on pr.id = v.product_id
      join public_sale_items s on s.product_id = pr.id and s.is_open
     where v.id = (v_it->>'variant_id') and pr.status = 'active';
    if not found or v_var.pprice is null or v_var.pprice <= 0 then raise exception 'bad_item' using errcode='P0001'; end if;
    v_line := v_var.pprice * v_qty;
    v_sub := v_sub + v_line;
    v_req := v_req + round(v_line * v_var.rp / 100.0, 2);
    v_rows := v_rows || jsonb_build_object('var', to_jsonb(v_var), 'qty', v_qty, 'line', v_line);
  end loop;
  v_prefix := 'SPS-' || to_char(now() at time zone 'Africa/Cairo','DDMMYY');
  insert into public.public_order_seq (day, last) values ((now() at time zone 'Africa/Cairo')::date, 1)
    on conflict (day) do update set last = public_order_seq.last + 1
    returning last into v_seq;
  v_num := v_prefix || lpad(v_seq::text,2,'0');
  v_id := 'bk_' || (extract(epoch from clock_timestamp())*1000)::bigint::text || floor(random()*1000)::int::text;
  insert into bookings (id, booking_number, client_name, client_phone, notes, subtotal, discount, total,
    deposit_rate, deposit_percentage, deposit_required, deposit_paid, deposit_paid_amount, status, inventory_deducted,
    created_by_id, created_by_name, created_by_role, troop_group, assigned_fare2, source, team_name, payment_method)
  values (v_id, v_num, v_name, v_phone, 'Public order link | ' || v_ash || ' | Team: ' || v_team || ' | Payment: ' || v_pay,
    v_sub, 0, v_sub, round(v_req / v_sub, 4), round(v_req / v_sub * 100)::int, v_req, false, 0, 'pending', false,
    (select id from profiles where role='full_admin' order by created_at limit 1), 'Public order link', 'worker', v_ash, v_ash, 'public_link', v_team, v_pay);
  for r in select * from jsonb_array_elements(v_rows) loop
    v_n := v_n + 1;
    insert into booking_items (id, booking_id, product_id, product_name, product_sku, product_image, variant_id, size,
      color_name, color_hex, quantity, unit_price, total_price, available_stock, deficit_quantity, min_threshold, required_pct)
    values (v_id || '_i' || v_n, v_id, r->'var'->>'product_id', r->'var'->>'pname', r->'var'->>'psku', null,
      r->'var'->>'id', r->'var'->>'size', r->'var'->>'color_name', r->'var'->>'color_hex', (r->>'qty')::int,
      (r->'var'->>'pprice')::numeric, (r->>'line')::numeric, (r->'var'->>'quantity')::bigint,
      greatest(0, (r->>'qty')::int - (r->'var'->>'quantity')::bigint), coalesce((r->'var'->>'min_threshold')::int,5),
      (r->'var'->>'rp')::int);
  end loop;
  return jsonb_build_object('order_number', v_num, 'total', v_sub, 'required', v_req);
end $$;
