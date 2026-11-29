import React, { useState } from 'react';
import { supabase } from '../services/supabaseClient';

interface Props {
  name: string;
  /** True when the account already has a phone number saved (then the phone step is skipped). */
  hasPhone?: boolean;
  onDone: (needsPhone: boolean) => void;
  onLogout: () => void;
}

/** Shown after a login with an admin-issued temporary password, until the user sets their own. */
export const ForcePasswordScreen: React.FC<Props> = ({ name, hasPhone, onDone, onLogout }) => {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (pw.length < 8) return setErr('Password must be at least 8 characters.');
    if (pw.length > 128) return setErr('Password is too long.');
    if (pw !== pw2) return setErr('The two passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw, data: { must_change_password: false, must_add_phone: !hasPhone } });
    setBusy(false);
    if (error) {
      setErr(/different/i.test(error.message) ? 'Choose a password different from the temporary one.' : error.message);
      return;
    }
    onDone(!hasPhone);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-2xl shadow p-6 space-y-4">
        <img src="/sps-logo.png?v=4" alt="SPS" className="h-12 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900 text-center">Set your own password</h1>
        <p className="text-sm text-slate-600 text-center">
          Hi {name}, you signed in with a temporary password. Choose your own password to continue.
        </p>
        <input
          type="password"
          autoComplete="new-password"
          placeholder="New password (8+ characters)"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
        />
        <input
          type="password"
          autoComplete="new-password"
          placeholder="Repeat new password"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
        />
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg py-2 text-sm font-bold text-white disabled:opacity-60"
          style={{ background: '#566524' }}
        >
          {busy ? 'Saving...' : 'Save password'}
        </button>
        <button type="button" onClick={onLogout} className="w-full text-xs text-slate-500 underline">
          Log out
        </button>
      </form>
    </div>
  );
};
