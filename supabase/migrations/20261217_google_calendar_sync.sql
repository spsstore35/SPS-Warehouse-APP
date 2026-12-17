-- SPS Warehouse: two-way Google Calendar sync for the team calendar.
--
-- Safe and idempotent: run it twice and nothing changes.
--
-- What it adds:
--   1. google_connections  one row per connected Google account (refresh token, server-side only)
--   2. google_calendars    one row per connected calendar + the visibility the admin chose
--   3. calendar_events     new columns that mark where an item came from
--   4. cal_select          staff never see "admins only" items (full admin only)
--   5. a guard trigger      a row that came from Google cannot be edited or deleted from the app
--
-- Nothing here changes an existing row's meaning: every current item becomes
-- source = 'sps' and visibility = 'team', which is exactly how it behaves today.

-- ---------------------------------------------------------------------------
-- 1. Connected Google accounts (secrets: service role only, no policies)
-- ---------------------------------------------------------------------------
create table if not exists public.google_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  google_email text,
  refresh_token text not null,
  scopes text,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_error text,
  revoked_at timestamptz
);

create unique index if not exists google_connections_one_active_per_user
  on public.google_connections(user_id)
  where revoked_at is null;

alter table public.google_connections enable row level security;
-- No policies on purpose: the browser can never read a refresh token.
-- Only the server (service role) touches this table.

-- ---------------------------------------------------------------------------
-- 2. Connected calendars and the visibility the admin picked for each one
-- ---------------------------------------------------------------------------
create table if not exists public.google_calendars (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.google_connections(id) on delete cascade,
  google_calendar_id text not null,
  summary text,
  background_color text,
  access_role text,
  -- off    = not shown in the app at all
  -- team   = this team only (two-way when the calendar is writable)
  -- all    = every team (holidays and reference calendars)
  -- admins = full admin only (never in any phone feed)
  scope text not null default 'off' check (scope in ('off', 'team', 'all', 'admins')),
  team_id text check (
    team_id is null
    or team_id in ('purchases', 'troops', 'inventory', 'calendar', 'marketing', 'budgeting')
  ),
  sync_token text,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, google_calendar_id)
);

create index if not exists idx_google_calendars_connection
  on public.google_calendars(connection_id);

alter table public.google_calendars enable row level security;
-- No policies: the app talks to these through /api/google-calendar only.

-- ---------------------------------------------------------------------------
-- 3. Where a calendar item came from
-- ---------------------------------------------------------------------------
alter table if exists public.calendar_events
  add column if not exists source text not null default 'sps',
  add column if not exists visibility text not null default 'team',
  add column if not exists source_calendar_id text,
  add column if not exists source_event_id text,
  add column if not exists source_etag text,
  add column if not exists source_updated_at timestamptz,
  add column if not exists last_synced_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'calendar_events_source_check'
  ) then
    alter table public.calendar_events
      add constraint calendar_events_source_check check (source in ('sps', 'google'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'calendar_events_visibility_check'
  ) then
    alter table public.calendar_events
      add constraint calendar_events_visibility_check check (visibility in ('team', 'all', 'admins'));
  end if;
end $$;

-- One row per Google event, so a repeated sync can never duplicate an item.
-- A plain unique index (not partial) because ON CONFLICT needs one; NULLs stay
-- distinct in Postgres, so every ordinary app row is unaffected.
create unique index if not exists calendar_events_google_unique
  on public.calendar_events(source_calendar_id, source_event_id);

create index if not exists idx_calendar_events_visibility
  on public.calendar_events(visibility);

-- ---------------------------------------------------------------------------
-- 4. Staff never see "admins only" items; the full admin sees everything
-- ---------------------------------------------------------------------------
drop policy if exists cal_select on public.calendar_events;
create policy cal_select on public.calendar_events for select to authenticated
  using (
    public.app_is_staff_or_above()
    and public.app_cal_can_see(team, created_by_id, assigned_to_id)
    and (visibility <> 'admins' or public.app_is_full_admin())
  );

-- ---------------------------------------------------------------------------
-- 5. What the app may do with a row that came from Google.
--    Edit: no, Google is the owner, so the app refuses.
--    Delete: yes, and the delete is queued here so the sync removes the Google
--    event on its next run (an event that came from Google can be deleted from
--    either side).
-- ---------------------------------------------------------------------------
create table if not exists public.google_event_deletions (
  id uuid primary key default gen_random_uuid(),
  calendar_id text not null,
  event_id text not null,
  created_at timestamptz not null default now(),
  unique (calendar_id, event_id)
);

alter table public.google_event_deletions enable row level security;
-- No policies: only the trigger below and the server touch this table.
create or replace function public.app_cal_guard_google_rows() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_service boolean := false;
begin
  begin
    is_service := (current_setting('request.jwt.claims', true)::jsonb ->> 'role') = 'service_role';
  exception when others then
    is_service := false;
  end;

  if is_service then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    -- An event that came from Google can be deleted here; queue the Google side.
    if old.source = 'google' and old.source_calendar_id is not null and old.source_event_id is not null then
      insert into public.google_event_deletions (calendar_id, event_id)
      values (old.source_calendar_id, old.source_event_id)
      on conflict (calendar_id, event_id) do nothing;
    end if;
    return old;
  end if;

  if old.source = 'google' then
    raise exception 'This item comes from Google Calendar, so it can only be changed there.';
  end if;
  return new;
end $$;

drop trigger if exists cal_guard_google_rows on public.calendar_events;
create trigger cal_guard_google_rows
  before update or delete on public.calendar_events
  for each row execute function public.app_cal_guard_google_rows();
