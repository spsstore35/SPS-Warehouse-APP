// Read-only iCalendar (ICS) feed per store team, plus one combined feed for the full admin.
//
// A phone calendar app cannot log in, so each feed URL carries a token. The token is an
// HMAC of the team id keyed with a server secret: it cannot be guessed, it is not in the
// repo, and it stays the same across deploys, so a subscription keeps working.
//
// Two ways to call this endpoint:
//   GET /api/team-calendar?team=<teamId>&token=<token>      -> that team's .ics file
//   GET /api/team-calendar            (Authorization: Bearer <supabase access token>)
//                                                          -> JSON with the feed links this
//                                                             person is allowed to subscribe to
//
// Server environment (Vercel):
//   SUPABASE_SERVICE_ROLE_KEY  required. Server-side read of calendar_events, which the
//                              browser cannot do for an anonymous feed.
//   CALENDAR_FEED_SECRET       optional. Key for the feed tokens. Defaults to the service
//                              role key, so the only thing to set is the service role key.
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
const FEED_KEY = FEED_SECRET || SB_SERVICE_KEY;

const PRODID = '-//SPS Warehouse//Team Calendar//EN';
const TIME_ZONE = 'Africa/Cairo';
const ALL_TEAMS = 'all';

// Same six teams as src/utils/security.ts (VALID_STORE_TEAM_IDS) and the `teams` table.
const TEAM_LABELS = {
  purchases: 'Purchases',
  troops: 'Scout Fera2',
  inventory: 'Inventory',
  calendar: 'Calendar',
  marketing: 'Marketing',
  budgeting: 'Budgeting',
};
const TEAM_IDS = Object.keys(TEAM_LABELS);

const EVENT_COLUMNS = [
  'id',
  'title',
  'item_type',
  'start_date',
  'end_date',
  'start_time',
  'end_time',
  'all_day',
  'completed',
  'team',
  'location',
  'notes',
  'assigned_to_name',
  'troop_group',
  'created_by_name',
  'updated_at',
  // Added with the Google Calendar sync. A database that has not run that SQL
  // yet falls back to the same list without it (see fetchCalendarRows).
  'visibility',
].join(',');

/* ------------------------------------------------------------------ tokens */

function teamToken(teamId) {
  return crypto
    .createHmac('sha256', FEED_KEY)
    .update(`sps-team-calendar:${teamId}`)
    .digest('hex')
    .slice(0, 32);
}

function tokenMatches(teamId, given) {
  const expected = Buffer.from(teamToken(teamId), 'utf8');
  const actual = Buffer.from(String(given || ''), 'utf8');
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

/* ------------------------------------------------------------------- dates */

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

// How far the clock in Cairo is from UTC at a given instant (ms).
function zoneOffsetMs(utcMs) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const p = {};
  for (const part of parts) if (part.type !== 'literal') p[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second)
  );
  return asUtc - utcMs;
}

// A wall-clock time in Cairo (what the team typed in the app) as a UTC instant.
// Correct on both sides of Egypt's daylight-saving switch.
function wallTimeToUtcMs(dateKey, time24) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = String(time24 || '09:00').split(':');
  const naive = Date.UTC(y, m - 1, d, Number(hh) || 0, Number(mm) || 0, 0);
  let offset = zoneOffsetMs(naive);
  offset = zoneOffsetMs(naive - offset);
  return naive - offset;
}

function utcStamp(ms) {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`
  );
}

/* -------------------------------------------------------------- ICS text */

function icsEscape(value) {
  return String(value == null ? '' : value)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// RFC 5545: lines are at most 75 octets, continuation lines start with a space.
function foldLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const out = [];
  let start = 0;
  let size = 75;
  while (start < bytes.length) {
    let end = Math.min(start + size, bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
    out.push((start === 0 ? '' : ' ') + bytes.slice(start, end).toString('utf8'));
    start = end;
    size = 74;
  }
  return out.join('\r\n');
}

/* -------------------------------------------------------------- the feed */

function rowScope(row) {
  const raw = String(row.team || '').trim().toLowerCase();
  if (raw === ALL_TEAMS) return { all: true, teams: [] };
  return {
    all: false,
    teams: raw
      .split(',')
      .map((value) => value.trim())
      .filter((value) => TEAM_IDS.includes(value)),
  };
}

// Same visibility the app gives a team member (utils/security.ts canUserSeeCalendarItem):
// all-teams items are for everyone, team items for that team, and items with no team at
// all stay with the Calendar team.
function inFeed(row, teamId) {
  // "Admins only" items (the full admin's own Google calendars) never go into a
  // phone feed: the link is a bearer token anyone holding it can read.
  if (String(row.visibility || '') === 'admins') return false;
  const scope = rowScope(row);
  if (scope.all) return true;
  if (scope.teams.length === 0) return teamId === 'calendar' || teamId === ALL_TEAMS;
  if (teamId === ALL_TEAMS) return true;
  return scope.teams.includes(teamId);
}

function scopeLabel(row) {
  const scope = rowScope(row);
  if (scope.all) return 'All teams';
  if (scope.teams.length === 0) return 'Team: Calendar';
  return `Team: ${scope.teams.map((id) => TEAM_LABELS[id] || id).join(', ')}`;
}

function buildEvent(row, nowMs) {
  const title = String(row.title || '').trim();
  if (!title) return null;

  const isTask = String(row.item_type || '') === 'task';
  // Finished tasks stay out of the phone calendar; open tasks and every event come through.
  if (isTask && row.completed) return null;

  const startDate = toDateKey(row.start_date);
  if (!startDate) return null;
  const endDateRaw = toDateKey(row.end_date);
  const endDate = endDateRaw && endDateRaw >= startDate ? endDateRaw : startDate;
  const allDay = Boolean(row.all_day) || (!row.start_time && !row.end_time);

  const lines = [
    'BEGIN:VEVENT',
    `UID:${icsEscape(`${row.id}@sps-team-calendar`)}`,
    `DTSTAMP:${utcStamp(nowMs)}`,
  ];

  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${startDate.replace(/-/g, '')}`);
    lines.push(`DTEND;VALUE=DATE:${addDaysToDateKey(endDate, 1).replace(/-/g, '')}`);
  } else {
    const startMs = wallTimeToUtcMs(startDate, row.start_time || '09:00');
    let endMs = row.end_time ? wallTimeToUtcMs(endDate, row.end_time) : startMs + 60 * 60 * 1000;
    if (!(endMs > startMs)) endMs = startMs + 60 * 60 * 1000;
    lines.push(`DTSTART:${utcStamp(startMs)}`);
    lines.push(`DTEND:${utcStamp(endMs)}`);
  }

  lines.push(`SUMMARY:${icsEscape(`${isTask ? '[Task] ' : ''}${title}`)}`);

  const description = [];
  if (row.notes) description.push(String(row.notes));
  if (row.assigned_to_name) description.push(`Assigned to: ${row.assigned_to_name}`);
  if (row.troop_group) description.push(`Scout branch: ${row.troop_group}`);
  if (row.created_by_name) description.push(`Added by: ${row.created_by_name}`);
  description.push(scopeLabel(row));
  description.push('SPS Warehouse team calendar');
  lines.push(`DESCRIPTION:${icsEscape(description.join('\n'))}`);

  if (row.location) lines.push(`LOCATION:${icsEscape(String(row.location))}`);
  lines.push('STATUS:CONFIRMED');
  lines.push('TRANSP:OPAQUE');
  if (isTask) lines.push('CATEGORIES:Task');
  lines.push('END:VEVENT');

  return { uid: String(row.id), lines };
}

function buildFeed(teamId, rows) {
  const label = teamId === ALL_TEAMS ? 'All teams' : TEAM_LABELS[teamId] || teamId;
  const nowMs = Date.now();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(`SPS Warehouse - ${label}`)}`,
    `X-WR-TIMEZONE:${TIME_ZONE}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  const seen = new Set();
  for (const row of rows) {
    if (!row || !inFeed(row, teamId)) continue;
    const event = buildEvent(row, nowMs);
    if (!event || seen.has(event.uid)) continue;
    seen.add(event.uid);
    lines.push(...event.lines);
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/* ------------------------------------------------------------ supabase I/O */

async function sbGet(path, key, extraHeaders) {
  const response = await fetch(`${SB_URL}${path}`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      ...(extraHeaders || {}),
    },
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Supabase ${path} failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }
  return response.json();
}

async function fetchCalendarRows() {
  try {
    const rows = await sbGet(
      `/rest/v1/calendar_events?select=${EVENT_COLUMNS}&order=start_date.asc`,
      SB_SERVICE_KEY
    );
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    // The Google Calendar sync SQL has not been applied to this database yet,
    // so the visibility column does not exist. Serve the feed as before.
    const legacy = EVENT_COLUMNS.split(',').filter((column) => column !== 'visibility').join(',');
    const rows = await sbGet(
      `/rest/v1/calendar_events?select=${legacy}&order=start_date.asc`,
      SB_SERVICE_KEY
    );
    return Array.isArray(rows) ? rows : [];
  }
}

/* --------------------------------------------------------------- the links */

function parseStringArray(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed.map(String);
      } catch {
        /* not JSON, fall through */
      }
    }
    return text
      .replace(/[{}"']/g, '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}

function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

function feedUrl(req, teamId) {
  const base = baseUrl(req);
  return `${base}/api/team-calendar?team=${encodeURIComponent(teamId)}&token=${teamToken(teamId)}`;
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

async function sendLinks(req, res) {
  const user = await callerFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in again to see the team calendar links.' });
    return;
  }

  const profiles = await sbGet(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=id,role,status,assigned_teams`,
    SB_SERVICE_KEY
  );
  const profile = Array.isArray(profiles) ? profiles[0] : null;
  if (!profile || String(profile.status || 'active') !== 'active') {
    res.status(403).json({ error: 'This account cannot use the team calendar feeds.' });
    return;
  }

  const isFullAdmin = String(profile.role || '').toLowerCase().includes('full');
  let teams = [];

  if (isFullAdmin) {
    teams = TEAM_IDS.slice();
  } else {
    const rows = await sbGet(
      `/rest/v1/user_teams?user_id=eq.${encodeURIComponent(user.id)}&select=team_id`,
      SB_SERVICE_KEY
    );
    teams = (Array.isArray(rows) ? rows : [])
      .map((row) => String(row.team_id || ''))
      .filter((id) => TEAM_IDS.includes(id));
    if (teams.length === 0) {
      teams = parseStringArray(profile.assigned_teams).filter((id) => TEAM_IDS.includes(id));
    }
    teams = Array.from(new Set(teams));
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    isFullAdmin,
    teams: teams.map((id) => ({ id, name: TEAM_LABELS[id], url: feedUrl(req, id) })),
    allTeams: isFullAdmin
      ? { id: ALL_TEAMS, name: 'All teams', url: feedUrl(req, ALL_TEAMS) }
      : null,
  });
}

/* ------------------------------------------------------------- the handler */

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  if (!SB_SERVICE_KEY) {
    res.status(503).json({
      error:
        'Team calendar feeds are not switched on yet: the server is missing SUPABASE_SERVICE_ROLE_KEY.',
    });
    return;
  }

  let url;
  try {
    url = new URL(req.url, `${baseUrl(req) || 'http://localhost'}`);
  } catch {
    res.status(400).json({ error: 'Bad request.' });
    return;
  }

  const team = String(url.searchParams.get('team') || '').trim().toLowerCase();
  const token = url.searchParams.get('token') || '';
  const asDownload = ['1', 'true', 'yes'].includes(
    String(url.searchParams.get('download') || '').toLowerCase()
  );

  try {
    // No team in the URL: the signed-in app asks which links this person may use.
    if (!team) {
      await sendLinks(req, res);
      return;
    }

    if (team !== ALL_TEAMS && !TEAM_IDS.includes(team)) {
      res.status(404).json({ error: 'Unknown team.' });
      return;
    }

    if (!tokenMatches(team, token)) {
      res.status(404).json({ error: 'This calendar link is not valid.' });
      return;
    }

    const rows = await fetchCalendarRows();
    const ics = buildFeed(team, rows);

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    // A calendar app subscribing by URL wants the feed inline; a "download" click wants a file.
    res.setHeader(
      'Content-Disposition',
      `${asDownload ? 'attachment' : 'inline'}; filename="sps-${team}-calendar.ics"`
    );
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.status(200).send(ics);
  } catch (error) {
    res.status(502).json({ error: error && error.message ? error.message : 'The calendar could not be read.' });
  }
}
