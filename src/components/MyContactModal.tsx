import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { UserCog, X, Loader2, CheckCircle2 } from 'lucide-react';
import { User } from '../types/inventory';
import { normalizeUsername } from '../utils/security';
import { supabase } from '../services/supabaseClient';
import { PhoneField } from './PhoneField';
import { ChangePasswordSection } from './ChangePasswordSection';
import { PasskeySection } from './PasskeySection';
import { splitStoredPhone, validatePhone } from '../utils/phoneCountries';

interface Props {
  isOpen: boolean;
  currentUser: User;
  onClose: () => void;
  onSaved: (patch: { email?: string; phone?: string; username?: string; avatarUrl?: string }) => void;
}

const isPlaceholder = (e?: string | null) => !e || /@noemail\.sps\.local$/i.test(e);

/** Resize a chosen picture to a square JPEG data URL (center crop). Starts at 512px and steps down only if the result is over the database limit (60000 characters). */
function resizeToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.width, img.height);
      const attempts: Array<[number, number]> = [[512, 0.82], [512, 0.7], [448, 0.7], [384, 0.7], [320, 0.7], [256, 0.7], [192, 0.7]];
      for (const [size, q] of attempts) {
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        if (!ctx) return reject(new Error('no canvas'));
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        const out = c.toDataURL('image/jpeg', q);
        if (out.length <= 58000) return resolve(out);
      }
      reject(new Error('too big'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

/** A user edits their OWN email and phone. Same rules as the admin edit: Egypt 11 digits, unique email, email cannot be removed. */
export const MyContactModal: React.FC<Props> = ({ isOpen, currentUser, onClose, onSaved }) => {
  const sp = splitStoredPhone(currentUser.phone);
  const origEmail = isPlaceholder(currentUser.email) ? '' : (currentUser.email || '').toLowerCase();
  const [email, setEmail] = useState(origEmail);
  const [country, setCountry] = useState(sp.country);
  const [phone, setPhone] = useState(sp.national);
  const origUsername = currentUser.username || '';
  const [username, setUsername] = useState(origUsername);
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined); // undefined = unchanged, null = remove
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
    const patch: Record<string, string | null> = {};
    const un = normalizeUsername(username);
    if (origUsername && !un) return setErr('The username cannot be empty.');
    if (un && un !== origUsername && !/^[a-z0-9._-]{3,30}$/.test(un)) return setErr('Username: 3 to 30 letters, numbers, dot, dash or underscore.');
    if (un && un !== origUsername) patch.username = un;
    if (avatar !== undefined) patch.avatar_url = avatar;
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
      if (m.includes('profiles_username_unique_idx')) return setErr('This username is already used by another account.');
      if (m.includes('avatar_url')) return setErr('Photo upload is not switched on yet. Ask the admin.');
      if (m.includes('profiles_phone_unique_idx')) return setErr('This phone number is already used by another account.');
      return setErr('Could not save. Please try again.');
    }
    onSaved({ email: patch.email || undefined, phone: patch.phone || undefined, username: patch.username || undefined, ...(avatar !== undefined ? { avatarUrl: avatar || undefined } : {}) } as any);
    setDone(true);
  };

  const close = () => {
    setErr('');
    setDone(false);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm max-h-[92vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <UserCog className="w-4 h-4 text-amber-600" /> My profile
          </h2>
          <button type="button" onClick={close} aria-label="Close">
            <X className="w-4 h-4 text-slate-500" />
          </button>
        </div>
        {done ? (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="text-sm text-slate-700">Saved. You can log in with your username, email or phone and your password.</p>
            <button type="button" onClick={close} className="w-full rounded-lg py-2 text-sm font-bold text-white" style={{ background: '#566524' }}>
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl overflow-hidden flex items-center justify-center text-xl font-black text-white shrink-0" style={{ backgroundColor: currentUser.avatarColor || '#0284c7' }}>
                {(avatar === undefined ? currentUser.avatarUrl : avatar) ? <img src={(avatar === undefined ? currentUser.avatarUrl : avatar) as string} alt="" className="w-full h-full object-cover" /> : (currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U')}
              </div>
              <div className="space-y-1">
                <label className="inline-block cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  Choose photo
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = '';
                    if (!f) return;
                    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return setErr('Photo must be JPG, PNG or WebP.');
                    if (f.size > 8 * 1024 * 1024) return setErr('Photo is too big (max 8 MB).');
                    try { setErr(''); setAvatar(await resizeToAvatar(f)); } catch { setErr('Could not read this photo.'); }
                  }} />
                </label>
                {(avatar === undefined ? currentUser.avatarUrl : avatar) && (
                  <button type="button" onClick={() => setAvatar(null)} className="block text-xs text-slate-500 underline">Remove photo</button>
                )}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Username</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" autoCapitalize="none" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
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
        {!done && <ChangePasswordSection />}
        {!done && <PasskeySection />}
      </div>
    </div>,
    document.body
  );
};
