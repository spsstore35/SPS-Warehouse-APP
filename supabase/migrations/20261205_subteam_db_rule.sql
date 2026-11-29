-- Sub-team rule in the database (before: app screen only). A user who has sub-team(s) set cannot change or delete
-- an order of ANOTHER sub-team. Full admins, users with no sub-team, and orders with no known sub-team are not affected.
-- Rollback: re-create guard_booking_update/guard_booking_delete/guard_booking_items from 20261204 / 20261202 and drop the helper.
create or replace function public.app_subteam_blocked(p_troop text, p_assigned text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_mine text[]; v_known text[] := array['ashbal','zahrat','kashafeen','morshedat','3ashera 1','3ashera 2'];
  tg text := lower(btrim(coalesce(p_troop,''))); af text := lower(btrim(coalesce(p_assigned,''))); bt text;
begin
  if auth.uid() is null or public.app_is_full_admin() then return false; end if;
  select coalesce(array_agg(lower(btrim(x))), '{}') into v_mine
    from public.profiles p, jsonb_array_elements_text(case when jsonb_typeof(p.assigned_fare2::jsonb) = 'array' then p.assigned_fare2::jsonb else '[]'::jsonb end) x
   where p.id = auth.uid();
  if coalesce(array_length(v_mine,1),0) = 0 then return false; end if;
  bt := case when tg = any(v_known) then tg when af = any(v_known) then af else '' end;
  if bt = '' then return false; end if;
  return not (bt = any(v_mine));
end $$;
revoke all on function public.app_subteam_blocked(text,text) from public, anon;
grant execute on function public.app_subteam_blocked(text,text) to authenticated;

create or replace function public.guard_booking_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_request text[] := array['pending_deposit_percentage','pending_deposit_percentage_by','pending_deposit_percentage_at',
    'payment_verification_requested','payment_verification_requested_by','payment_verification_requested_at',
    'payment_verification_note','updated_at'];
  v_payment text[];
  v_content text[] := array['booking_number','client_name','client_phone','notes','subtotal','discount','total',
    'deposit_rate','deposit_percentage','deposit_required','created_by_id','created_by_name','created_by_role','created_at'];
  v_diff text[];
  v_allowed text[];
begin
  if auth.uid() is null then return new; end if;
  v_payment := v_request || array['status','deposit_paid','deposit_paid_amount','deposit_paid_at',
    'final_paid_amount','final_paid_at','inventory_deducted'];
  select coalesce(array_agg(n.key), '{}') into v_diff
    from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o on o.key = n.key
   where n.value is distinct from o.value;
  if (old.deposit_paid or old.status <> 'pending') and v_diff && v_content then
    raise exception 'This order is locked: payment was already confirmed. Its details cannot be changed.' using errcode = '42501';
  end if;
  if coalesce(current_setting('app.share_ok', true), '') = '1' and v_diff <@ array['shared_with_id','shared_with_name','updated_at'] then
    return new;
  end if;
  if coalesce(current_setting('app.wa_ok', true), '') = '1' and v_diff <@ array['wa_sent_at','wa_sent_by_name','updated_at'] then
    return new;
  end if;
  if public.app_subteam_blocked(old.troop_group, old.assigned_fare2) then
    raise exception 'This order belongs to another sub-team. Only that sub-team or the full admin can change it.' using errcode = '42501';
  end if;
  if public.app_admin_of_any(array['troops']) then return new; end if;
  if public.app_admin_of_any(array['budgeting']) then v_allowed := v_payment;
  elsif public.app_admin_of_any(array['inventory']) then v_allowed := array['stock_check_status','updated_at'];
  elsif public.app_member_of_any(array['troops','budgeting']) then v_allowed := v_request;
  else v_allowed := array['updated_at'];
  end if;
  if not (v_diff <@ v_allowed) then
    raise exception 'You are not allowed to change this on an order.' using errcode = '42501';
  end if;
  return new;
end $function$;

create or replace function public.guard_booking_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return old; end if;
  if old.deposit_paid or old.status <> 'pending' then
    raise exception 'This order is locked: payment was already confirmed. It cannot be deleted.' using errcode = '42501';
  end if;
  if public.app_subteam_blocked(old.troop_group, old.assigned_fare2) then
    raise exception 'This order belongs to another sub-team. Only that sub-team or the full admin can delete it.' using errcode = '42501';
  end if;
  return old;
end $$;

create or replace function public.guard_booking_items() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_b record; v_id text := coalesce(to_jsonb(new)->>'booking_id', to_jsonb(old)->>'booking_id');
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  select deposit_paid, status, created_at, troop_group, assigned_fare2 into v_b from public.bookings where id = v_id;
  if found and (v_b.deposit_paid or v_b.status <> 'pending')
     and not (tg_op = 'INSERT' and v_b.created_at > now() - interval '2 minutes') then
    raise exception 'This order is locked: payment was already confirmed. Its items cannot be changed.' using errcode = '42501';
  end if;
  if found and public.app_subteam_blocked(v_b.troop_group, v_b.assigned_fare2)
     and not (tg_op = 'INSERT' and v_b.created_at > now() - interval '2 minutes') then
    raise exception 'This order belongs to another sub-team. Only that sub-team or the full admin can change its items.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
