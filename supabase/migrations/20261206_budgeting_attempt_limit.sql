-- Budgeting passcode: 5 wrong attempts within 60 seconds from the same address lock that address for 5 minutes.
-- Called by the server function api/budgeting/verify (public key). Rollback: drop the two functions and two tables.
create table if not exists public.budgeting_fail_log (id bigserial primary key, k text not null, at timestamptz not null default now());
create index if not exists budgeting_fail_log_k_at on public.budgeting_fail_log (k, at desc);
create table if not exists public.budgeting_locks (k text primary key, locked_until timestamptz not null);
alter table public.budgeting_fail_log enable row level security;
alter table public.budgeting_locks enable row level security;
revoke all on public.budgeting_fail_log, public.budgeting_locks from anon, authenticated;

-- seconds left in the lock for this key (0 = not locked)
create or replace function public.budgeting_lock_left(p_key text) returns integer
language sql security definer set search_path = public as $$
  select coalesce((select greatest(0, ceil(extract(epoch from (locked_until - now())))::int) from public.budgeting_locks where k = left(coalesce(p_key,'?'), 80)), 0)
$$;

-- record one wrong attempt; returns seconds locked (0 = not locked yet)
create or replace function public.budgeting_record_fail(p_key text) returns integer
language plpgsql security definer set search_path = public as $$
declare v_k text := left(coalesce(p_key,'?'), 80); v_n int;
begin
  delete from public.budgeting_fail_log where at < now() - interval '1 day';
  insert into public.budgeting_fail_log(k) values (v_k);
  select count(*) into v_n from public.budgeting_fail_log where k = v_k and at > now() - interval '60 seconds';
  if v_n >= 5 then
    insert into public.budgeting_locks(k, locked_until) values (v_k, now() + interval '5 minutes')
      on conflict (k) do update set locked_until = excluded.locked_until;
  end if;
  return public.budgeting_lock_left(v_k);
end $$;

revoke all on function public.budgeting_lock_left(text), public.budgeting_record_fail(text) from public;
grant execute on function public.budgeting_lock_left(text), public.budgeting_record_fail(text) to anon, authenticated;
