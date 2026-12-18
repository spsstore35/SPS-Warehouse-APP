import React, { useState } from 'react';
import {
  CalendarPlus,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Smartphone,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';

interface TeamCalendarFeedsProps {
  /** Teams this person may subscribe to (already scoped by the page). */
  teams: Array<{ id: string; label: string }>;
  isFullAdmin: boolean;
  onShowToast?: (msg: string) => void;
}

interface FeedLink {
  id: string;
  name: string;
  url: string;
}

interface FeedLinksResponse {
  isFullAdmin?: boolean;
  teams?: FeedLink[];
  allTeams?: FeedLink | null;
  error?: string;
}

// Google's add-by-URL link (calendar/render?cid=) refuses a feed URL that starts with
// https and answers "Unable to add calendar. Check the URL."; the same feed works when
// the link carries it as webcal://. So the Google button sends the webcal form.
const webcalUrl = (icsUrl: string) => `webcal://${icsUrl.replace(/^https?:\/\//i, '')}`;

const googleCalendarUrl = (icsUrl: string) =>
  `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalUrl(icsUrl))}`;

const appleCalendarUrl = (icsUrl: string) => webcalUrl(icsUrl);

const downloadUrl = (icsUrl: string) => `${icsUrl}${icsUrl.includes('?') ? '&' : '?'}download=1`;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the older method */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * One small card inside the existing Calendar page: the per-team calendar feeds.
 * A team member sees only his own team's link; a full admin sees every team plus a
 * combined feed. No new page, and nothing is stored in the database.
 */
export const TeamCalendarFeeds: React.FC<TeamCalendarFeedsProps> = ({
  teams,
  isFullAdmin,
  onShowToast,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [feeds, setFeeds] = useState<FeedLink[]>([]);
  const [allTeamsFeed, setAllTeamsFeed] = useState<FeedLink | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const labelFor = (id: string) => teams.find((team) => team.id === id)?.label || id;

  const loadFeeds = async () => {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError('Your session expired. Sign in again to see the calendar links.');
        return;
      }

      const response = await fetch('/api/team-calendar', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload: FeedLinksResponse = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(payload.error || 'The calendar links could not be loaded.');
        return;
      }

      const list = (payload.teams || []).map((feed) => ({
        ...feed,
        name: labelFor(feed.id),
      }));
      setFeeds(list);
      setAllTeamsFeed(payload.allTeams || null);
      setLoaded(true);
    } catch {
      setError('The calendar links could not be loaded. Check the connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !loaded) loadFeeds();
  };

  const handleCopy = async (feed: FeedLink) => {
    const ok = await copyText(feed.url);
    if (ok) {
      setCopiedId(feed.id);
      setTimeout(() => setCopiedId(''), 2000);
      onShowToast?.(`${feed.name} calendar link copied — paste it into your phone calendar.`);
    } else {
      onShowToast?.('Could not copy automatically. Select the link and copy it.');
    }
  };

  const hasNothing = loaded && feeds.length === 0 && !allTeamsFeed;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <button
        type="button"
        onClick={handleToggle}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-black text-slate-900 truncate">
              Team calendar on your phone
            </span>
            <span className="block text-[11px] text-slate-500 truncate">
              Subscribe once and your team's events update by themselves
            </span>
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3">
          {loading && <p className="text-xs text-slate-500">Loading the calendar links…</p>}

          {!loading && error && (
            <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {!loading && !error && hasNothing && (
            <p className="text-xs text-slate-500">
              You are not in a store team yet, so there is no team calendar for you. A full admin
              can put you in a team.
            </p>
          )}

          {!loading && !error && feeds.length > 0 && (
            <div className="space-y-2">
              {feeds.map((feed) => (
                <div
                  key={feed.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900">{feed.name}</span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {isFullAdmin ? 'Team feed' : 'Your team'}
                    </span>
                  </div>

                  <input
                    type="text"
                    readOnly
                    value={feed.url}
                    onFocus={(event) => event.currentTarget.select()}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-[11px] font-mono text-slate-700 focus:outline-none focus:border-blue-500"
                    aria-label={`${feed.name} calendar link`}
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(feed)}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedId === feed.id ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === feed.id ? 'Copied' : 'Copy link'}</span>
                    </button>
                    <a
                      href={googleCalendarUrl(feed.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white hover:bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Google Calendar</span>
                    </a>
                    <a
                      href={appleCalendarUrl(feed.url)}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      <span>iPhone</span>
                    </a>
                    <a
                      href={downloadUrl(feed.url)}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download .ics</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !error && allTeamsFeed && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-indigo-950">All teams (combined)</span>
                <span className="text-[10px] font-semibold text-indigo-700">Full admin only</span>
              </div>
              <input
                type="text"
                readOnly
                value={allTeamsFeed.url}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full px-2.5 py-2 rounded-lg border border-indigo-200 bg-white text-[11px] font-mono text-slate-700 focus:outline-none focus:border-indigo-500"
                aria-label="All teams calendar link"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopy(allTeamsFeed)}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedId === allTeamsFeed.id ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === allTeamsFeed.id ? 'Copied' : 'Copy link'}</span>
                </button>
                <a
                  href={googleCalendarUrl(allTeamsFeed.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white hover:bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Google Calendar</span>
                </a>
                <a
                  href={downloadUrl(allTeamsFeed.url)}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .ics</span>
                </a>
              </div>
            </div>
          )}

          <p className="text-[11px] leading-relaxed text-slate-500 flex items-start gap-1.5">
            <Link2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" />
            <span>
              iPhone / iPad: tap <strong>iPhone</strong>, or Settings → Calendar → Accounts → Add
              Account → Other → Add Subscribed Calendar and paste the link. Android: open{' '}
              <strong>Google Calendar</strong>. The calendar refreshes by itself; a link is private,
              so only share it with people who may see that team.
            </span>
          </p>
        </div>
      )}
    </div>
  );
};
