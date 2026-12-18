import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  ChevronDown,
  Link2,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';

interface GoogleCalendarSyncProps {
  /** Teams this admin can map a calendar to. */
  teams: Array<{ id: string; label: string }>;
  isFullAdmin: boolean;
  onShowToast?: (msg: string) => void;
}

interface GoogleCalendarRow {
  googleCalendarId: string;
  summary: string;
  backgroundColor: string | null;
  accessRole: string | null;
  writable: boolean;
  scope: 'off' | 'team' | 'all' | 'admins';
  teamId: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
}

interface StatusResponse {
  connected?: boolean;
  canConnect?: boolean;
  email?: string;
  lastSyncedAt?: string | null;
  lastError?: string | null;
  calendars?: GoogleCalendarRow[];
  error?: string;
}

const selectValue = (row: GoogleCalendarRow) =>
  row.scope === 'team' ? `team:${row.teamId || ''}` : row.scope;

const formatWhen = (iso?: string | null) => {
  if (!iso) return 'not yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'not yet';
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
};

async function callApi(path: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Your session expired. Sign in again.');
  const response = await fetch(path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'The Google Calendar request failed.');
  return payload;
}

/**
 * One card inside the existing Calendar page: connect the store's Google account,
 * pick what each Google calendar maps to, and sync on demand.
 * Full admin only, and no new page.
 */
export const GoogleCalendarSync: React.FC<GoogleCalendarSyncProps> = ({
  teams,
  isFullAdmin,
  onShowToast,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<StatusResponse | null>(null);
  /** True when the status call itself failed: the connection state is unknown, not "not connected". */
  const [statusFailed, setStatusFailed] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  if (!isFullAdmin) return null;

  const load = async (refreshFromGoogle = false) => {
    setLoading(true);
    setError('');
    try {
      const payload = await callApi(
        refreshFromGoogle ? '/api/google-calendar?action=calendars' : '/api/google-calendar?action=status'
      );
      setStatus(payload);
      setStatusFailed(false);
      setSessionExpired(false);
    } catch (err: any) {
      const message = err?.message || 'The Google Calendar connection could not be loaded.';
      setError(message);
      setStatusFailed(true);
      setSessionExpired(/session expired|sign in again/i.test(message));
    } finally {
      setLoading(false);
    }
  };

  const signInAgain = async () => {
    // Same as the app's own sign-out: the auth listener then shows the login screen.
    try {
      await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !status) load(false);
  };

  const connect = async () => {
    setBusy('connect');
    try {
      const payload = await callApi('/api/google-calendar?action=start');
      if (!payload?.url) throw new Error('Google did not answer with a sign-in link.');
      window.location.href = payload.url;
    } catch (err: any) {
      setError(err?.message || 'The Google sign-in could not be started.');
      setBusy('');
    }
  };

  const saveMapping = async (row: GoogleCalendarRow, value: string) => {
    const [scope, teamId] = value.split(':');
    setBusy(row.googleCalendarId);
    try {
      await callApi('/api/google-calendar?action=calendars', {
        method: 'POST',
        body: JSON.stringify({
          googleCalendarId: row.googleCalendarId,
          scope,
          teamId: scope === 'team' ? teamId : null,
        }),
      });
      setStatus((current) => {
        if (!current) return current;
        return {
          ...current,
          calendars: (current.calendars || []).map((item) =>
            item.googleCalendarId === row.googleCalendarId
              ? { ...item, scope: scope as GoogleCalendarRow['scope'], teamId: teamId || null }
              : item
          ),
        };
      });
      onShowToast?.('Google calendar saved.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'Could not save that calendar.');
    } finally {
      setBusy('');
    }
  };

  const syncNow = async () => {
    setBusy('sync');
    try {
      const result = await callApi('/api/google-calendar?action=sync');
      const pulled = result?.pulled ?? 0;
      const pushed = result?.pushed ?? 0;
      const removed = result?.deleted ?? 0;
      onShowToast?.(`Google synced: ${pulled} in, ${pushed} out, ${removed} removed.`);
      const errors = Array.isArray(result?.errors) ? result.errors : [];
      if (errors.length > 0) setError(errors.join(' · '));
      await load(false);
    } catch (err: any) {
      onShowToast?.(err?.message || 'The sync failed.');
    } finally {
      setBusy('');
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect Google Calendar? Events already imported stay, but nothing new will sync.')) {
      return;
    }
    setBusy('disconnect');
    try {
      await callApi('/api/google-calendar?action=disconnect', { method: 'POST' });
      onShowToast?.('Google Calendar disconnected.');
      setStatus({ connected: false, calendars: [] });
    } catch (err: any) {
      onShowToast?.(err?.message || 'Could not disconnect.');
    } finally {
      setBusy('');
    }
  };

  const connected = Boolean(status?.connected);
  const calendars = status?.calendars || [];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <button
        type="button"
        onClick={handleToggle}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-black text-slate-900 truncate">
              Google Calendar sync (two-way)
            </span>
            <span className="block text-[11px] text-slate-500 truncate">
              {statusFailed
                ? sessionExpired
                  ? 'Session expired · sign in again to check the connection'
                  : 'Connection could not be checked · open to retry'
                : connected
                  ? `${status?.email || 'Connected'} · last sync ${formatWhen(status?.lastSyncedAt)}`
                  : 'Connect the store account and choose what each calendar maps to'}
            </span>
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3">
          {loading && <p className="text-xs text-slate-500">Loading…</p>}

          {!loading && error && !statusFailed && (
            <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {!loading && statusFailed && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 space-y-2">
              <p className="flex items-start gap-2 text-xs font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {sessionExpired
                    ? 'Your session expired, so the Google Calendar connection could not be checked. Nothing was changed on Google\'s side.'
                    : 'The Google Calendar connection could not be checked just now, so its state is unknown. Nothing was changed on Google\'s side.'}
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => load(false)}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Try again</span>
                </button>
                {sessionExpired ? (
                  <button
                    type="button"
                    onClick={signInAgain}
                    className="px-3 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Sign in again</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={connect}
                    disabled={busy === 'connect'}
                    className="px-3 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <CalendarCheck className="w-4 h-4" />
                    <span>{busy === 'connect' ? 'Opening Google…' : 'Re-connect Google Calendar'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {!loading && !connected && !statusFailed && (
            <div className="space-y-2">
              <p className="text-xs text-slate-600">
                Connect the store's Google account once. Then every calendar you tick shows inside this
                calendar, and what you add here goes back to Google.
              </p>
              {status?.canConnect === false && (
                <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  Google is not switched on for the site yet: the server still needs its Google client ID
                  and secret.
                </p>
              )}
              <button
                type="button"
                onClick={connect}
                disabled={busy === 'connect'}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>{busy === 'connect' ? 'Opening Google…' : 'Connect Google Calendar'}</span>
              </button>
            </div>
          )}

          {!loading && connected && !statusFailed && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={syncNow}
                  disabled={busy === 'sync'}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />
                  <span>Sync now</span>
                </button>
                <button
                  type="button"
                  onClick={() => load(true)}
                  disabled={loading}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Refresh list</span>
                </button>
                <button
                  type="button"
                  onClick={disconnect}
                  disabled={busy === 'disconnect'}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Unplug className="w-4 h-4" />
                  <span>Disconnect</span>
                </button>
              </div>

              {status?.lastError && (
                <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  {status.lastError}
                </p>
              )}

              {calendars.length === 0 && (
                <p className="text-xs text-slate-500">
                  No calendars came back from Google yet. Press "Refresh list".
                </p>
              )}

              <div className="space-y-2">
                {calendars.map((row) => (
                  <div
                    key={row.googleCalendarId}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.backgroundColor || '#94a3b8' }}
                        />
                        <span className="text-xs font-black text-slate-900 truncate">{row.summary}</span>
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                        {row.writable ? 'Two-way' : 'Read only'}
                      </span>
                    </div>

                    <select
                      value={selectValue(row)}
                      disabled={busy === row.googleCalendarId}
                      onChange={(event) => saveMapping(row, event.target.value)}
                      className="w-full px-2.5 py-2 min-h-[40px] rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value="off">Off — do not show</option>
                      <optgroup label="One team">
                        {teams.map((team) => (
                          <option key={team.id} value={`team:${team.id}`}>
                            {team.label}
                          </option>
                        ))}
                      </optgroup>
                      <option value="all">All teams</option>
                      <option value="admins">Admins only (full admin)</option>
                    </select>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span>Last sync: {formatWhen(row.lastSyncAt)}</span>
                      {!row.writable && (
                        <span className="flex items-center gap-1 text-slate-500">
                          <ShieldCheck className="w-3 h-3" />
                          View only
                        </span>
                      )}
                    </div>
                    {row.lastError && (
                      <p className="text-[10px] font-semibold text-rose-700">{row.lastError}</p>
                    )}
                  </div>
                ))}
              </div>

              <p className="text-[10px] text-slate-500">
                A calendar marked "Admins only" never appears in any phone calendar link, and only the full
                admin sees it here. A subscribed calendar you cannot write to stays view-only.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
