// Two-way Google Calendar sync for the SPS team calendar.
//
// One endpoint, several actions:
//   GET  /api/google-calendar?action=start          -> sends the admin to Google to approve access
//   GET  /api/google-calendar?action=callback       -> Google sends him back here; we store the connection
//   GET  /api/google-calendar?action=status         -> the card: connection + his calendars + what each one maps to
//   POST /api/google-calendar?action=calendars      -> save one calendar's visibility (team / all / admins / off)
//   POST /api/google-calendar?action=disconnect     -> forget the connection and revoke the token at Google
//   GET  /api/google-calendar?action=sync           -> run the sync (the schedule with its bearer secret, or the "Sync now" button)
//
// Who may do what: everything except ?action=callback and the scheduled form of ?action=sync
// needs a signed-in full admin (the same check api/team-calendar.js uses). The sync
// itself writes with the service role, so the app's own row-level security still
// decides what people can see and edit.
//
// The scheduled sync is the only action a caller can reach without a login, and it
// needs the bearer secret: the schedule sends "Authorization: Bearer <CRON_SECRET>"
// (Vercel does that automatically once CRON_SECRET is set on the project), and we
// compare it in constant time. Nothing in a request header alone can authorize it,
// because a header a caller can set proves nothing.
//
// Server environment (Vercel):
//   SUPABASE_SERVICE_ROLE_KEY  required (already set for the team calendar feeds)
//   GOOGLE_CLIENT_ID           required, from the Google Cloud OAuth client
//   GOOGLE_CLIENT_SECRET       required, same place
//   GOOGLE_REDIRECT_URI        optional, defaults to <this site>/api/google-calendar?action=callback
//   CRON_SECRET                required for the scheduled sync; Vercel sends it as a bearer token
//   GOOGLE_SYNC_SECRET         optional, a second bearer token for a manual trigger
//   CALENDAR_FEED_SECRET       optional, key for signing the OAuth state (defaults to the service role key)
import crypto from 'node:crypto';

const SB_URL = (
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://tvlfxyfbyhotqgigurec.supabase.co'
).replace(/\/+$/, '');
const SB_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR2bGZ4eWZieWhvdHFnaWd1cmVjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5NTg3MjAsImV4cCI6MjEwODUzNDcyMH0.st0wVPcahaEhl1pA0MslvyduQZSo9Bu_rMWboG1LGJo';
const SB_SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const FEED_SECRET = (process.env.CALENDAR_FEED_SECRET || '').trim();
const STATE_KEY = FEED_SECRET || SB_SERVICE_KEY;

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const GOOGLE_CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const GOOGLE_REDIRECT_URI = (process.env.GOOGLE_REDIRECT_URI || '').trim();
const SYNC_SECRET = (process.env.GOOGLE_SYNC_SECRET || '').trim();
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'openid',
  'email',
];

const TZ = 'Africa/Cairo';
const TEAM_IDS = ['purchases', 'troops', 'inventory', 'calendar', 'marketing', 'budgeting'];
const SCOPE_VALUES = ['off', 'team', 'all', 'admins'];
const APP_URL = 'https://sps-warehouse.vercel.app';

/* ------------------------------------------------------------------ dates */

const pad2 = (n) => String(n).padStart(2, '0');

function toDateKey(value) {
  const text = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function addDaysToDateKey(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

function dayKeyFromNow(days) {
  const now = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const p = cairoParts(now);
  return p.date;
}

// A Google dateTime (with offset or Z) as the wall clock the team reads in Cairo.
function cairoParts(date) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hour = String(parts.hour === '24' ? '00' : parts.hour).padStart(2, '0');
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${hour}:${String(parts.minute).padStart(2, '0')}`,
  };
}

/* -------------------------------------------------------------- supabase IO */

async function sb(path, options = {}) {
  const method = options.method || 'GET';
  const headers = {
    apikey: SB_SERVICE_KEY,
    Authorization: `Bearer ${SB_SERVICE_KEY}`,
    Accept: 'application/json',
    ...(options.headers || {}),
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.prefer) headers.Prefer = options.prefer;

  const response = await fetch(`${SB_URL}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(
      `Supabase ${method} ${path} failed (${response.status})${detail ? `: ${detail.slice(0, 300)}` : ''}`
    );
  }
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/* ------------------------------------------------------------- google calls */

async function googleFetch(accessToken, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (response.status === 204) return null;
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const message = (data && data.error && (data.error.message || data.error)) || `HTTP ${response.status}`;
    const error = new Error(typeof message === 'string' ? message : JSON.stringify(message));
    error.status = response.status;
    throw error;
  }
  return data;
}

async function refreshAccessToken(refreshToken) {
  const body = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !data.access_token) {
    const reason = (data && (data.error_description || data.error)) || `HTTP ${response.status}`;
    throw new Error(`Google refused the token: ${reason}`);
  }
  return data.access_token;
}

function calendarListUrl() {
  return 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250&minAccessRole=reader';
}

function eventsUrl(calendarId, params) {
  const query = new URLSearchParams(params);
  return `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${query}`;
}

function eventUrl(calendarId, eventId) {
  return `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`;
}

/* --------------------------------------------------------------- callers */

function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

function redirectUri(req) {
  return GOOGLE_REDIRECT_URI || `${baseUrl(req)}/api/google-calendar?action=callback`;
}

async function callerFromRequest(req) {
  const header = String(req.headers.authorization || '');
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  const response = await fetch(`${SB_URL}/auth/v1/user`, {
    headers: { apikey: SB_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  return user && user.id ? user : null;
}

async function requireFullAdmin(req, res) {
  const user = await callerFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in again to manage the Google Calendar connection.' });
    return null;
  }
  const rows = await sb(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=id,role,status`
  );
  const profile = Array.isArray(rows) ? rows[0] : null;
  if (!profile || String(profile.status || 'active') !== 'active') {
    res.status(403).json({ error: 'This account cannot manage the Google Calendar connection.' });
    return null;
  }
  if (!String(profile.role || '').toLowerCase().includes('full')) {
    res.status(403).json({ error: 'Only the full admin can connect Google Calendar.' });
    return null;
  }
  return { user, profile };
}

/* ------------------------------------------------------- oauth state token */

function stateFor(userId) {
  const issued = Date.now();
  const payload = `${userId}.${issued}`;
  const sig = crypto.createHmac('sha256', STATE_KEY).update(`sps-google-oauth:${payload}`).digest('hex');
  return `${payload}.${sig}`;
}

function userFromState(state) {
  const parts = String(state || '').split('.');
  if (parts.length !== 3) return null;
  const [userId, issued, sig] = parts;
  const expected = crypto
    .createHmac('sha256', STATE_KEY)
    .update(`sps-google-oauth:${userId}.${issued}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() - Number(issued) > 15 * 60 * 1000) return null;
  return userId;
}

/* --------------------------------------------------------------- the card */

async function activeConnection() {
  const rows = await sb(
    '/rest/v1/google_connections?revoked_at=is.null&select=*&order=connected_at.desc&limit=1'
  );
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function sendStatus(req, res) {
  const admin = await requireFullAdmin(req, res);
  if (!admin) return;

  const connection = await activeConnection();
  if (!connection) {
    res.status(200).json({ connected: false, calendars: [], canConnect: Boolean(GOOGLE_CLIENT_ID) });
    return;
  }

  const calendars = await sb(
    `/rest/v1/google_calendars?connection_id=eq.${connection.id}&select=*&order=summary.asc`
  );

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    connected: true,
    email: connection.google_email,
    connectedAt: connection.connected_at,
    lastSyncedAt: connection.last_synced_at,
    lastError: connection.last_error,
    calendars: (Array.isArray(calendars) ? calendars : []).map((row) => ({
      googleCalendarId: row.google_calendar_id,
      summary: row.summary,
      backgroundColor: row.background_color,
      accessRole: row.access_role,
      writable: isWritable(row.access_role),
      scope: row.scope,
      teamId: row.team_id,
      lastSyncAt: row.last_sync_at,
      lastError: row.last_error,
    })),
  });
}

function isWritable(accessRole) {
  return ['owner', 'writer'].includes(String(accessRole || '').toLowerCase());
}

/* ----------------------------------------------------------- connect flow */

async function handleCallback(req, res, url) {
  const code = url.searchParams.get('code') || '';
  const userId = userFromState(url.searchParams.get('state'));
  const failure = url.searchParams.get('error');

  if (failure) {
    res.redirect(302, `${APP_URL}/?google=denied`);
    return;
  }
  if (!code || !userId) {
    res.status(400).json({ error: 'This Google sign-in link is not valid or has expired. Start again from the calendar page.' });
    return;
  }

  const body = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri(req),
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !data.access_token) {
    const reason = (data && (data.error_description || data.error)) || `HTTP ${response.status}`;
    res.status(502).json({ error: `Google did not complete the sign-in: ${reason}` });
    return;
  }

  let email = '';
  try {
    const me = await googleFetch(data.access_token, 'https://www.googleapis.com/oauth2/v3/userinfo');
    email = String((me && me.email) || '');
  } catch {
    email = '';
  }

  const existing = await sb(
    `/rest/v1/google_connections?user_id=eq.${encodeURIComponent(userId)}&revoked_at=is.null&select=id,refresh_token`
  );
  const current = Array.isArray(existing) && existing.length > 0 ? existing[0] : null;
  const refreshToken = String(data.refresh_token || (current && current.refresh_token) || '');
  if (!refreshToken) {
    res.status(502).json({ error: 'Google did not send a long-lived token. Remove SPS Warehouse from your Google account permissions and connect again.' });
    return;
  }

  const payload = {
    user_id: userId,
    google_email: email || null,
    refresh_token: refreshToken,
    scopes: SCOPES.join(' '),
    last_error: null,
  };

  if (current) {
    await sb(`/rest/v1/google_connections?id=eq.${current.id}`, { method: 'PATCH', body: payload });
  } else {
    await sb('/rest/v1/google_connections', { method: 'POST', body: payload });
  }

  await refreshCalendarList().catch(() => null);
  res.redirect(302, `${APP_URL}/?google=connected`);
}

/* ------------------------------------------------- his list of calendars */

async function refreshCalendarList() {
  const connection = await activeConnection();
  if (!connection) return [];
  const access = await refreshAccessToken(connection.refresh_token);
  const list = await googleFetch(access, calendarListUrl());
  const items = (list && Array.isArray(list.items) ? list.items : []).filter(
    (item) => item && item.id && !item.deleted
  );

  const existing = await sb(
    `/rest/v1/google_calendars?connection_id=eq.${connection.id}&select=google_calendar_id,scope`
  );
  const known = new Map(
    (Array.isArray(existing) ? existing : []).map((row) => [row.google_calendar_id, row.scope])
  );

  for (const item of items) {
    // Only the descriptive fields go in the payload, so a mapping the admin already
    // chose (scope, team_id, sync_token) is never overwritten by a refresh.
    const row = {
      connection_id: connection.id,
      google_calendar_id: item.id,
      summary: String(item.summaryOverride || item.summary || item.id).slice(0, 200),
      background_color: item.backgroundColor || null,
      access_role: item.accessRole || null,
    };
    await sb('/rest/v1/google_calendars?on_conflict=connection_id,google_calendar_id', {
      method: 'POST',
      body: row,
      prefer: 'resolution=merge-duplicates',
    });
  }

  const seen = new Set(items.map((item) => item.id));
  for (const [calendarId, scope] of known.entries()) {
    if (!seen.has(calendarId) && scope !== 'off') {
      await sb(
        `/rest/v1/google_calendars?connection_id=eq.${connection.id}&google_calendar_id=eq.${encodeURIComponent(calendarId)}`,
        { method: 'PATCH', body: { scope: 'off', updated_at: new Date().toISOString() } }
      );
    }
  }

  return items;
}

async function saveMapping(req, res) {
  const admin = await requireFullAdmin(req, res);
  if (!admin) return;

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const calendarId = String(body.googleCalendarId || '').trim();
  const scope = String(body.scope || '').trim();
  const teamId = body.teamId ? String(body.teamId).trim() : null;

  if (!calendarId || !SCOPE_VALUES.includes(scope)) {
    res.status(400).json({ error: 'Send a calendar and one of: off, team, all, admins.' });
    return;
  }
  if (scope === 'team' && !TEAM_IDS.includes(String(teamId || ''))) {
    res.status(400).json({ error: 'Choose which team this calendar belongs to.' });
    return;
  }

  const connection = await activeConnection();
  if (!connection) {
    res.status(409).json({ error: 'No Google account is connected.' });
    return;
  }

  const patch = {
    scope,
    team_id: scope === 'team' ? teamId : null,
    updated_at: new Date().toISOString(),
  };
  await sb(
    `/rest/v1/google_calendars?connection_id=eq.${connection.id}&google_calendar_id=eq.${encodeURIComponent(calendarId)}`,
    { method: 'PATCH', body: patch }
  );

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ ok: true, googleCalendarId: calendarId, scope: patch.scope, teamId: patch.team_id });
}

async function disconnect(req, res) {
  const admin = await requireFullAdmin(req, res);
  if (!admin) return;

  const connection = await activeConnection();
  if (!connection) {
    res.status(200).json({ ok: true, connected: false });
    return;
  }

  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(connection.refresh_token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  } catch {
    /* revoking is best effort; the local row is what stops the sync */
  }

  await sb(`/rest/v1/google_connections?id=eq.${connection.id}`, {
    method: 'PATCH',
    body: { revoked_at: new Date().toISOString(), refresh_token: 'revoked' },
  });
  await sb(`/rest/v1/google_calendars?connection_id=eq.${connection.id}`, {
    method: 'PATCH',
    body: { scope: 'off', updated_at: new Date().toISOString() },
  });

  res.status(200).json({ ok: true, connected: false });
}

/* ------------------------------------------------------------- the sync */

function googleRowId(calendarId, eventId) {
  return `gcal-${crypto.createHash('sha1').update(`${calendarId}|${eventId}`).digest('hex').slice(0, 24)}`;
}

function rowFromGoogleEvent(event, calendar, nowIso) {
  const allDay = Boolean(event.start && event.start.date);
  let startDate = '';
  let startTime = null;
  let endDate = '';
  let endTime = null;

  if (allDay) {
    startDate = toDateKey(event.start.date);
    const rawEnd = toDateKey(event.end && event.end.date);
    // Google's all-day end date is exclusive.
    endDate = rawEnd ? addDaysToDateKey(rawEnd, -1) : startDate;
  } else {
    const start = event.start && event.start.dateTime ? cairoParts(new Date(event.start.dateTime)) : null;
    const end = event.end && event.end.dateTime ? cairoParts(new Date(event.end.dateTime)) : null;
    startDate = start ? start.date : '';
    startTime = start ? start.time : null;
    endDate = end ? end.date : startDate;
    endTime = end ? end.time : null;
  }

  if (!startDate) return null;

  const scope = calendar.scope;
  const visibility = scope === 'admins' ? 'admins' : scope === 'all' ? 'all' : 'team';
  const team = scope === 'team' ? calendar.team_id : scope === 'all' ? 'all' : null;

  return {
    id: googleRowId(calendar.google_calendar_id, event.id),
    title: String(event.summary || '(No title)').slice(0, 200),
    item_type: 'event',
    start_date: startDate,
    end_date: endDate || startDate,
    start_time: allDay ? null : startTime,
    end_time: allDay ? null : endTime,
    all_day: allDay,
    completed: false,
    board_status: 'upcoming',
    team,
    visibility,
    location: event.location ? String(event.location).slice(0, 300) : null,
    notes: event.description ? String(event.description).slice(0, 4000) : null,
    created_by_id: null,
    created_by_name: 'Google Calendar',
    updated_at: nowIso,
    source: 'google',
    source_calendar_id: calendar.google_calendar_id,
    source_event_id: event.id,
    source_etag: event.etag || null,
    source_updated_at: event.updated || null,
    last_synced_at: nowIso,
  };
}

function patchFromGoogleEvent(event, nowIso) {
  const row = rowFromGoogleEvent(event, { scope: 'team', team_id: null, google_calendar_id: '' }, nowIso);
  if (!row) return null;
  return {
    title: row.title,
    start_date: row.start_date,
    end_date: row.end_date,
    start_time: row.start_time,
    end_time: row.end_time,
    all_day: row.all_day,
    location: row.location,
    notes: row.notes,
    source_etag: event.etag || null,
    source_updated_at: event.updated || null,
    last_synced_at: nowIso,
    updated_at: nowIso,
  };
}

async function listEvents(access, calendar, syncToken) {
  const items = [];
  let pageToken = null;
  let nextSyncToken = null;
  const first = {
    singleEvents: 'true',
    showDeleted: 'true',
    maxResults: '250',
    timeZone: TZ,
  };
  if (syncToken) first.syncToken = syncToken;
  else {
    first.timeMin = `${dayKeyFromNow(-30)}T00:00:00Z`;
    first.timeMax = `${dayKeyFromNow(365)}T00:00:00Z`;
  }

  do {
    const params = { ...first };
    if (pageToken) params.pageToken = pageToken;
    const page = await googleFetch(access, eventsUrl(calendar.google_calendar_id, params));
    if (Array.isArray(page.items)) items.push(...page.items);
    pageToken = page.nextPageToken || null;
    if (!pageToken) nextSyncToken = page.nextSyncToken || null;
  } while (pageToken);

  return { items, nextSyncToken };
}

async function pullCalendar(connection, calendar, access, nowIso, counters, pendingDeletions) {
  let syncToken = calendar.sync_token || null;
  let result;

  try {
    result = await listEvents(access, calendar, syncToken);
  } catch (error) {
    if (error.status === 410 && syncToken) {
      // The token expired: drop what we imported from this calendar and start again.
      await sb(
        `/rest/v1/calendar_events?source=eq.google&source_calendar_id=eq.${encodeURIComponent(calendar.google_calendar_id)}`,
        { method: 'DELETE' }
      );
      await sb(`/rest/v1/google_calendars?id=eq.${calendar.id}`, { method: 'PATCH', body: { sync_token: null } });
      counters.deleted += 1;
      result = await listEvents(access, calendar, null);
    } else {
      throw error;
    }
  }

  for (const event of result.items) {
    if (!event || !event.id) continue;
    const ownId = event.extendedProperties && event.extendedProperties.private
      ? event.extendedProperties.private.sps_item_id
      : null;

    if (event.status === 'cancelled') {
      if (ownId) {
        // The app owns this event, so a delete in Google cannot remove it here:
        // drop the link and the push step below puts it back into Google.
        await sb(`/rest/v1/calendar_events?id=eq.${encodeURIComponent(ownId)}&source=eq.sps`, {
          method: 'PATCH',
          body: {
            source_calendar_id: null,
            source_event_id: null,
            source_etag: null,
            source_updated_at: null,
            last_synced_at: null,
          },
        });
        counters.restored += 1;
      } else {
        // Google owns this one, so deleting it in Google removes it here too.
        await sb(
          `/rest/v1/calendar_events?source_calendar_id=eq.${encodeURIComponent(calendar.google_calendar_id)}&source_event_id=eq.${encodeURIComponent(event.id)}`,
          { method: 'DELETE' }
        );
        counters.deleted += 1;
      }
      continue;
    }

    if (ownId) {
      // Our own event coming back: apply Google's edit only if Google changed it
      // after the last time we wrote to it.
      const rows = await sb(`/rest/v1/calendar_events?id=eq.${encodeURIComponent(ownId)}&select=*`);
      const local = Array.isArray(rows) ? rows[0] : null;
      if (!local) {
        if (isWritable(calendar.access_role)) {
          await googleFetch(access, eventUrl(calendar.google_calendar_id, event.id), { method: 'DELETE' });
          counters.deleted += 1;
        }
        continue;
      }
      const googleUpdated = Date.parse(event.updated || '') || 0;
      const lastSynced = Date.parse(local.last_synced_at || '') || 0;
      if (googleUpdated > lastSynced) {
        const patch = patchFromGoogleEvent(event, nowIso);
        if (patch) {
          await sb(`/rest/v1/calendar_events?id=eq.${encodeURIComponent(ownId)}`, { method: 'PATCH', body: patch });
          counters.pulled += 1;
        }
      }
      continue;
    }

    // A delete started in the app and not yet finished at Google: do not re-import it.
    if (pendingDeletions.has(`${calendar.google_calendar_id}|${event.id}`)) continue;

    // A private event on a shared calendar stays out of the teams' view.
    if (String(event.visibility || '') === 'private' && calendar.scope !== 'admins') continue;

    const row = rowFromGoogleEvent(event, calendar, nowIso);
    if (!row) continue;
    await sb('/rest/v1/calendar_events?on_conflict=source_calendar_id,source_event_id', {
      method: 'POST',
      body: row,
      prefer: 'resolution=merge-duplicates',
    });
    counters.pulled += 1;
  }

  await sb(`/rest/v1/google_calendars?id=eq.${calendar.id}`, {
    method: 'PATCH',
    body: {
      sync_token: result.nextSyncToken || null,
      last_sync_at: nowIso,
      last_error: null,
      updated_at: nowIso,
    },
  });
}

function targetCalendarFor(row, maps) {
  const raw = String(row.team || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'all') return maps.all || null;
  const teams = raw.split(',').map((value) => value.trim()).filter((value) => TEAM_IDS.includes(value));
  for (const teamId of teams) {
    if (maps.byTeam.has(teamId)) return maps.byTeam.get(teamId);
  }
  return null;
}

function googleEventBody(row) {
  const allDay = Boolean(row.all_day);
  const startTime = row.start_time || '09:00';
  let endTime = row.end_time || '';
  if (!allDay && !endTime) {
    const [hh, mm] = String(startTime).split(':').map(Number);
    endTime = `${pad2((hh + 1) % 24)}:${pad2(mm || 0)}`;
  }
  const body = {
    summary: String(row.title || '').slice(0, 200),
    location: row.location || undefined,
    description: row.notes || undefined,
  };
  if (allDay) {
    body.start = { date: row.start_date };
    body.end = { date: addDaysToDateKey(String(row.end_date || row.start_date), 1) };
  } else {
    body.start = { dateTime: `${row.start_date}T${startTime}:00`, timeZone: TZ };
    body.end = { dateTime: `${row.end_date || row.start_date}T${endTime}:00`, timeZone: TZ };
  }
  return body;
}

async function pushRow(row, calendar, access, nowIso, counters) {
  const body = googleEventBody(row);
  if (!row.source_event_id) {
    const created = await googleFetch(
      access,
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar.google_calendar_id)}/events?sendUpdates=none`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          extendedProperties: { private: { sps_item_id: String(row.id) } },
          source: { title: 'SPS Warehouse', url: APP_URL },
        }),
      }
    );
    await sb(`/rest/v1/calendar_events?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      body: {
        source_calendar_id: calendar.google_calendar_id,
        source_event_id: created.id,
        source_etag: created.etag || null,
        source_updated_at: created.updated || null,
        last_synced_at: nowIso,
      },
    });
    counters.pushed += 1;
    return;
  }

  if (row.source_calendar_id && row.source_calendar_id !== calendar.google_calendar_id) {
    // The item moved to another team whose calendar is connected: move the event.
    await googleFetch(access, eventUrl(row.source_calendar_id, row.source_event_id), { method: 'DELETE' }).catch(
      () => null
    );
    await sb(`/rest/v1/calendar_events?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      body: { source_calendar_id: null, source_event_id: null, last_synced_at: null },
    });
    counters.pushed += 1;
    return;
  }

  const updated = await googleFetch(access, eventUrl(calendar.google_calendar_id, row.source_event_id), {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  await sb(`/rest/v1/calendar_events?id=eq.${encodeURIComponent(row.id)}`, {
    method: 'PATCH',
    body: {
      source_etag: (updated && updated.etag) || null,
      source_updated_at: (updated && updated.updated) || null,
      last_synced_at: nowIso,
    },
  });
  counters.pushed += 1;
}

// A delete the app asked for: remove the Google copy, then forget the request.
async function processDeletions(access, counters, errors) {
  const rows = await sb('/rest/v1/google_event_deletions?select=*&order=created_at.asc&limit=200');
  const pending = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    pending.add(`${row.calendar_id}|${row.event_id}`);
    try {
      await googleFetch(access, eventUrl(row.calendar_id, row.event_id), { method: 'DELETE' });
      await sb(`/rest/v1/google_event_deletions?id=eq.${row.id}`, { method: 'DELETE' });
      counters.deleted += 1;
    } catch (error) {
      if (error.status === 404 || error.status === 410) {
        await sb(`/rest/v1/google_event_deletions?id=eq.${row.id}`, { method: 'DELETE' });
      } else {
        errors.push(`delete ${row.event_id}: ${String(error.message || error)}`);
      }
    }
  }
  return pending;
}

async function runSync() {
  if (!SB_SERVICE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing on the server.');
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    throw new Error('GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing on the server.');
  }

  const nowIso = new Date().toISOString();
  const counters = { pulled: 0, pushed: 0, deleted: 0, restored: 0 };
  const errors = [];

  const connection = await activeConnection();
  if (!connection) {
    return { connected: false, ...counters, errors: ['No Google account is connected.'] };
  }

  let access;
  try {
    access = await refreshAccessToken(connection.refresh_token);
  } catch (error) {
    await sb(`/rest/v1/google_connections?id=eq.${connection.id}`, {
      method: 'PATCH',
      body: { last_error: String(error.message || error).slice(0, 500) },
    });
    return { connected: true, ...counters, errors: [String(error.message || error)] };
  }

  const calendars = await sb(
    `/rest/v1/google_calendars?connection_id=eq.${connection.id}&scope=neq.off&select=*`
  );
  const active = Array.isArray(calendars) ? calendars : [];

  const maps = { byTeam: new Map(), all: null };
  for (const calendar of active) {
    if (!isWritable(calendar.access_role)) continue;
    if (calendar.scope === 'team' && calendar.team_id) maps.byTeam.set(calendar.team_id, calendar);
    if (calendar.scope === 'all') maps.all = calendar;
  }

  // Deletes started in the app go to Google first, so the pull below sees them as done.
  const pendingDeletions = await processDeletions(access, counters, errors);

  for (const calendar of active) {
    try {
      await pullCalendar(connection, calendar, access, nowIso, counters, pendingDeletions);
    } catch (error) {
      errors.push(`${calendar.summary || calendar.google_calendar_id}: ${String(error.message || error)}`);
      await sb(`/rest/v1/google_calendars?id=eq.${calendar.id}`, {
        method: 'PATCH',
        body: { last_error: String(error.message || error).slice(0, 500) },
      });
    }
  }

  // Push what the app owns, but only events (tasks stay inside the app) and only
  // into a calendar the admin mapped and can write to.
  const from = dayKeyFromNow(-30);
  const localRows = await sb(
    `/rest/v1/calendar_events?source=eq.sps&item_type=eq.event&start_date=gte.${from}&select=*&limit=2000`
  );
  for (const row of Array.isArray(localRows) ? localRows : []) {
    const calendar = targetCalendarFor(row, maps);
    if (!calendar) continue;
    const changedHere = !row.source_event_id
      ? true
      : (Date.parse(row.updated_at || '') || 0) > (Date.parse(row.last_synced_at || '') || 0);
    if (!changedHere) continue;
    try {
      await pushRow(row, calendar, access, nowIso, counters);
    } catch (error) {
      errors.push(`${row.title || row.id}: ${String(error.message || error)}`);
    }
  }

  await sb(`/rest/v1/google_connections?id=eq.${connection.id}`, {
    method: 'PATCH',
    body: {
      last_synced_at: nowIso,
      last_error: errors.length > 0 ? errors.slice(0, 3).join(' | ').slice(0, 500) : null,
    },
  });

  return { connected: true, ...counters, errors };
}

function sameSecret(given, expected) {
  if (!expected || !given || given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  } catch {
    return false;
  }
}

// The scheduled sync is authorized only by the bearer secret Vercel sends when
// CRON_SECRET is set on the project. Any other caller has to be a signed-in full
// admin, exactly like the "Sync now" button.
async function runSyncRoute(req, res) {
  const header = String(req.headers.authorization || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(header);
  const token = bearer ? bearer[1].trim() : '';
  const fromSchedule = sameSecret(token, CRON_SECRET) || sameSecret(token, SYNC_SECRET);

  if (!fromSchedule) {
    const admin = await requireFullAdmin(req, res);
    if (!admin) return;
  }

  const result = await runSync();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(result);
}

/* ------------------------------------------------------------- the handler */

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  let url;
  try {
    url = new URL(req.url, `${baseUrl(req) || 'http://localhost'}`);
  } catch {
    res.status(400).json({ error: 'Bad request.' });
    return;
  }

  const action = String(url.searchParams.get('action') || 'status').trim().toLowerCase();

  try {
    if (action === 'start') {
      const admin = await requireFullAdmin(req, res);
      if (!admin) return;
      if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
        res.status(503).json({
          error:
            'Google Calendar is not switched on yet: the server is missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.',
        });
        return;
      }
      const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      target.searchParams.set('client_id', GOOGLE_CLIENT_ID);
      target.searchParams.set('redirect_uri', redirectUri(req));
      target.searchParams.set('response_type', 'code');
      target.searchParams.set('access_type', 'offline');
      target.searchParams.set('prompt', 'consent');
      target.searchParams.set('include_granted_scopes', 'true');
      target.searchParams.set('scope', SCOPES.join(' '));
      target.searchParams.set('state', stateFor(String(admin.user.id)));
      // The card asks for this with its login token and then navigates the browser here,
      // because a plain page navigation cannot carry the Authorization header.
      res.status(200).json({ url: target.toString() });
      return;
    }

    if (action === 'callback') {
      await handleCallback(req, res, url);
      return;
    }

    if (action === 'status') {
      await sendStatus(req, res);
      return;
    }

    if (action === 'calendars') {
      if (req.method === 'POST') {
        await saveMapping(req, res);
        return;
      }
      const admin = await requireFullAdmin(req, res);
      if (!admin) return;
      await refreshCalendarList();
      await sendStatus(req, res);
      return;
    }

    if (action === 'disconnect') {
      await disconnect(req, res);
      return;
    }

    if (action === 'sync') {
      await runSyncRoute(req, res);
      return;
    }

    res.status(404).json({ error: 'Unknown action.' });
  } catch (error) {
    res.status(502).json({ error: String((error && error.message) || 'The Google sync failed.') });
  }
}
