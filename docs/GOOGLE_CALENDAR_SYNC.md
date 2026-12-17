# Google Calendar sync (two-way)

The team calendar works both ways: an event added in SPS Warehouse shows up in the
connected Google calendar, an event added in Google shows up in the app, and deleting
it on either side deletes it on both.

## What the full admin does

1. Calendar page -> **Google Calendar sync (two-way)** -> **Connect Google Calendar**.
2. Sign in with the **store's** Google account (not a personal one) and approve.
3. Each calendar now has a dropdown:
   - **a team** (Purchases, Scout Fera2, Inventory, Calendar, Marketing, Budgeting):
     that team sees the events, and events created in the app for that team go back
     into this calendar.
   - **All teams**: for holidays and reference calendars everyone should see.
   - **Admins only**: for the admin's own calendars. Nobody but the full admin sees
     these, and they never appear in any phone calendar link.
   - **Off**: not shown.
4. **Sync now** runs a sync immediately. Otherwise a sync runs every 15 minutes.

## Rules

- An item that came from Google is read-only inside the app: edit or delete it in
  Google. The app says so instead of quietly doing nothing.
- An item created in the app is pushed into the Google calendar of its first team that
  has a connected, writable calendar. If none of its teams has one, it stays in the app
  only.
- Deleting depends on who owns the event:
  - an event **created in the app** can be deleted in the app, and that removes the Google
    copy too. If it is deleted in Google instead, the app keeps it and pushes it back on
    the next sync, so a Google delete cannot remove an app-owned event;
  - an event **created in Google** can be deleted from Google or from the app, and either
    one removes it on both sides.
  A calendar that cannot be written to (a subscribed calendar, for example) is view-only,
  and its items come back if deleted here.
- Tasks stay inside the app; only events are pushed to Google.
- A Google event marked **private** on a calendar shared with teams is skipped, so a
  private appointment never leaks to a team. On an "Admins only" calendar it comes in.

## Server environment (Vercel, Production)

| Variable | Needed | What it is |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | already set for the team calendar feeds |
| `GOOGLE_CLIENT_ID` | yes | Google Cloud -> APIs & Services -> Credentials -> OAuth client |
| `GOOGLE_CLIENT_SECRET` | yes | same screen |
| `GOOGLE_REDIRECT_URI` | optional | defaults to `https://sps-warehouse.vercel.app/api/google-calendar?action=callback` |
| `CRON_SECRET` | yes, for the schedule | the scheduled sync is authorized by this value; Vercel sends it as `Authorization: Bearer <CRON_SECRET>` |
| `GOOGLE_SYNC_SECRET` | optional | a second bearer token, for a manual trigger from outside Vercel |
| `CALENDAR_FEED_SECRET` | optional | reused to sign the OAuth state; defaults to the service role key |

## Database

`supabase/migrations/20261217_google_calendar_sync.sql` adds:

- `google_connections` and `google_calendars` (row level security on, no policies, so
  only the server can read a refresh token),
- `source`, `visibility`, `source_calendar_id`, `source_event_id`, `source_etag`,
  `source_updated_at`, `last_synced_at` on `calendar_events`, plus a unique index so a
  repeated sync can never duplicate an item,
- a `cal_select` policy that hides `visibility = 'admins'` items from everyone except
  the full admin,
- a guard trigger so a Google-owned row can only be changed by the sync.

Run it in the Supabase SQL editor once. It is idempotent. Until it runs, the app and the
phone feeds keep working exactly as they do now (the feed falls back to the old column
list).

## Sync schedule

`vercel.json` carries a static schedule (`schedules.google-calendar-sync`) that calls:

```
GET https://sps-warehouse.vercel.app/api/google-calendar?action=sync
Authorization: Bearer <CRON_SECRET>
```

Vercel adds that header itself once `CRON_SECRET` is set on the project, so the value
never has to be written into the repository. Every 15 minutes is enough, and a path
target on the Hobby plan can run every 15 minutes.

The route accepts exactly two things for a sync: a request carrying the bearer secret,
or a signed-in full admin (the "Sync now" button). It does not trust any header a
caller can set on its own, such as `x-vercel-cron`, because anyone can send that.
Without `CRON_SECRET` set, the schedule gets a 401 and only the button works.

Each run is a handful of Google API calls (incremental sync tokens), well inside the
free Calendar API quota.
