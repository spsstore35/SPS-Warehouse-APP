import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { UserCog, X, Loader2, CheckCircle2 } from 'lucide-react';
import { User } from '../types/inventory';
import { supabase } from '../services/supabaseClient';
import { PhoneField } from './PhoneField';
import { splitStoredPhone, validatePhone } from '../utils/phoneCountries';

interface Props {
  isOpen: boolean;
  currentUser: User;
  onClose: () => void;
  onSaved: (patch: { email?: string; phone?: string }) => void;
}

const isPlaceholder = (e?: string | null) => !e || /@noemail\.sps\.local$/i.test(e);

/** A user edits their OWN email and phone. Same rules as the admin edit: Egypt 11 digits, unique email, email cannot be removed. */
export const MyContactModal: React.FC<Props> = ({ isOpen, currentUser, onClose, onSaved }) => {
  const sp = splitStoredPhone(currentUser.phone);
  const origEmail = isPlaceholder(currentUser.email) ? '' : (currentUser.email || '').toLowerCase();
  const [email, setEmail] = useState(origEmail);
  const [country, setCountry] = useState(sp.country);
  const [phone, setPhone] = useState(sp.national);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!isOpen) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const em = email.trim().toLowerCase();
    if (origEmail && !em) return setErr('The email cannot be removed once it is added. You can change it to another one.');
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return setErr('Please enter a valid email address.');
    const patch: Record<string, string> = {};
    if (em && em !== origEmail) patch.email = em;
    if (phone.trim()) {
      const check = validatePhone(country, phone);
      if (!check.ok) return setErr(check.error);
      if (check.value !== (currentUser.phone || '')) patch.phone = check.value;
    } else if (currentUser.phone) {
      return setErr('The phone number cannot be empty. Enter the correct number.');
    }
    if (!Object.keys(patch).length) return setErr('Nothing changed.');
    setBusy(true);
    const { error } = await supabase.from('profiles').update(patch).eq('id', currentUser.id);
    setBusy(false);
    if (error) {
      const m = error.message || '';
      if (m.includes('profiles_email_key')) return setErr('This email is already used by another account.');
      if (m.includes('profiles_phone_unique_idx')) return setErr('This phone number is already used by another account.');
      return setErr('Could not save. Please try again.');
    }
    onSaved(patch);
    setDone(true);
  };

  const close = () => {
    setErr('');
    setDone(false);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <UserCog className="w-4 h-4 text-amber-600" /> My email &amp; phone
          </h2>
          <button type="button" onClick={close} aria-label="Close">
            <X className="w-4 h-4 text-slate-500" />
          </button>
        </div>
        {done ? (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm text-slate-700">Saved. You can log in with your email or phone and your password.</p>
            <button type="button" onClick={close} className="w-full rounded-lg py-2 text-sm font-bold text-white" style={{ background: '#566524' }}>
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-600">Email {origEmail ? '' : '(optional, add it later)'}</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Phone</label>
              <PhoneField country={country} national={phone} onChange={(c, n) => { setCountry(c); setPhone(n); }} />
            </div>
            {err && <p className="text-sm text-red-600">{err}</p>}
            <button type="submit" disabled={busy} className="w-full rounded-lg py-2 text-sm font-bold text-white disabled:opacity-60 flex items-center justify-center gap-2" style={{ background: '#566524' }}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};
