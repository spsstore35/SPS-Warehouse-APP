import React, { useEffect, useState } from 'react';
import { Fingerprint, Loader2, CheckCircle2, Trash2, Pencil } from 'lucide-react';
import {
  addPasskeyOnThisDevice,
  checkPasskeySupport,
  listMyPasskeys,
  removeMyPasskey,
  renameMyPasskey,
  type MyPasskey,
  type PasskeySupport,
} from '../services/passkeyService';

const formatDay = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

/** "Sign in with Face ID / fingerprint" block inside My profile. Add this phone, rename it, remove it. */
export const PasskeySection: React.FC = () => {
  const [support, setSupport] = useState<PasskeySupport | null>(null);
  const [items, setItems] = useState<MyPasskey[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const refresh = async () => {
    try {
      setItems(await listMyPasskeys());
    } catch {
      /* the list is only a convenience; the add button still works */
    }
  };

  useEffect(() => {
    let alive = true;
    checkPasskeySupport().then((s) => {
      if (alive) setSupport(s);
    });
    refresh();
    return () => {
      alive = false;
    };
  }, []);

  const add = async () => {
    setError('');
    setDone('');
    setBusy(true);
    try {
      const added = await addPasskeyOnThisDevice();
      setDone(
        added.friendlyName
          ? `Added "${added.friendlyName}". Next time, tap "Sign in with Face ID" on the login screen.`
          : 'Added this device. Next time, tap "Sign in with Face ID" on the login screen.'
      );
      await refresh();
    } catch (err: any) {
      setError(err?.message || 'Could not add this device.');
    }
    setBusy(false);
  };

  const saveName = async (id: string) => {
    setError('');
    setDone('');
    try {
      await renameMyPasskey(id, renameValue);
      setRenamingId(null);
      await refresh();
    } catch (err: any) {
      setError(err?.message || 'Could not rename this device.');
    }
  };

  const remove = async (id: string) => {
    setError('');
    setDone('');
    setBusy(true);
    try {
      await removeMyPasskey(id);
      setConfirmingId(null);
      setDone('Removed. That device can no longer sign in without your password.');
      await refresh();
    } catch (err: any) {
      setError(err?.message || 'Could not remove this device.');
    }
    setBusy(false);
  };

  const canAdd = support?.supported !== false;

  return (
    <div className="space-y-3 pt-4 border-t border-slate-200">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700">
        <Fingerprint className="w-4 h-4" /> Face ID / fingerprint sign-in
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">
        Add this phone to your account and you can sign in with Face ID or your fingerprint instead of typing your
        username and password. Your password still works, and you can remove this at any time.
      </p>

      {support && !support.supported && (
        <p className="text-xs text-slate-600 rounded-lg bg-slate-50 border border-slate-200 p-2.5">
          This browser cannot save a Face ID passkey. Open the site in Safari or Chrome on your phone to add it.
        </p>
      )}

      {support?.supported && !support.platformDevice && (
        <p className="text-xs text-slate-600 rounded-lg bg-slate-50 border border-slate-200 p-2.5">
          {support.mobile
            ? 'This phone has no Face ID, fingerprint or screen lock set up. Turn one on in the phone settings, then try again.'
            : 'This device has no Face ID or fingerprint of its own. Add it on your phone instead.'}
        </p>
      )}

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((p) => (
            <li key={p.id} className="rounded-lg border border-slate-200 p-2.5 space-y-1.5">
              {renamingId === p.id ? (
                <div className="flex items-center gap-2">
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    maxLength={120}
                    className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                    placeholder="Device name"
                  />
                  <button type="button" onClick={() => saveName(p.id)} className="text-xs font-bold text-slate-900">
                    Save
                  </button>
                  <button type="button" onClick={() => setRenamingId(null)} className="text-xs text-slate-500">
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">
                      {p.friendly_name || 'Saved device'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Added {formatDay(p.created_at)}
                      {p.last_used_at ? ` · used ${formatDay(p.last_used_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(p.id);
                        setRenameValue(p.friendly_name || '');
                      }}
                      aria-label="Rename this device"
                      title="Rename"
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingId(p.id)}
                      aria-label="Remove this device"
                      title="Remove"
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
              {confirmingId === p.id && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-rose-700">Remove this device?</span>
                  <button type="button" onClick={() => remove(p.id)} disabled={busy} className="font-bold text-rose-700">
                    Remove
                  </button>
                  <button type="button" onClick={() => setConfirmingId(null)} className="text-slate-500">
                    Cancel
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      {done && (
        <p className="text-sm text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" /> {done}
        </p>
      )}

      <button
        type="button"
        onClick={add}
        disabled={busy || !canAdd}
        className="w-full rounded-lg py-2 text-sm font-bold text-white disabled:opacity-60 flex items-center justify-center gap-2"
        style={{ background: '#566524' }}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
        Add Face ID on this phone
      </button>
    </div>
  );
};
