import React, { useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { PhoneField } from './PhoneField';
import { DEFAULT_PHONE_COUNTRY, validatePhone } from '../utils/phoneCountries';

interface Props {
  userId: string;
  name: string;
  username?: string;
  onSaved: (phone: string) => void;
  onLogout: () => void;
}

/** Step after the first password change: ask for a phone number so phone login works later. */
export const PhoneAfterPasswordScreen: React.FC<Props> = ({ userId, name, username, onSaved, onLogout }) => {
  const [country, setCountry] = useState(DEFAULT_PHONE_COUNTRY);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [savedPhone, setSavedPhone] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const check = validatePhone(country, phone);
    if (!check.ok) return setErr(check.error);
    const clean = check.value;
    setBusy(true);
    const { error } = await supabase.from('profiles').update({ phone: clean }).eq('id', userId);
    if (error) {
      setBusy(false);
      setErr(
        error.message?.includes('profiles_phone_unique_idx')
          ? 'This phone number is already used by another account. Check the number or ask the admin.'
          : 'Could not save the number. Please try again.'
      );
      return;
    }
    await supabase.auth.updateUser({ data: { must_add_phone: false } }).catch(() => {});
    setBusy(false);
    setSavedPhone(clean);
  };

  const card = 'w-full max-w-sm bg-white rounded-2xl shadow p-6 space-y-4';
  if (savedPhone) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className={card}>
          <img src="/sps-logo.png?v=4" alt="SPS" className="h-12 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900 text-center">Phone number saved</h1>
          <p className="text-sm text-slate-600 text-center">
            You can now log in with your {username ? 'username or ' : ''}phone number ({savedPhone}) and the new
            password you just set.
          </p>
          <button
            type="button"
            onClick={() => onSaved(savedPhone)}
            className="w-full rounded-lg py-2 text-sm font-bold text-white"
            style={{ background: '#566524' }}
          >
            Continue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <form onSubmit={submit} className={card}>
        <img src="/sps-logo.png?v=4" alt="SPS" className="h-12 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900 text-center">Add your phone number</h1>
        <p className="text-sm text-slate-600 text-center">
          {name}, please enter your mobile number. You will be able to log in with it later.
        </p>
        <PhoneField
          country={country}
          national={phone}
          onChange={(c, n) => {
            setCountry(c);
            setPhone(n);
          }}
        />
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg py-2 text-sm font-bold text-white disabled:opacity-60"
          style={{ background: '#566524' }}
        >
          {busy ? 'Saving...' : 'Save phone number'}
        </button>
        <button type="button" onClick={onLogout} className="w-full text-xs text-slate-500 underline">
          Log out
        </button>
      </form>
    </div>
  );
};
