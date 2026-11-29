import React, { useState } from 'react';
import { KeyRound, Loader2, CheckCircle2, Eye, EyeOff } from 'lucide-react';

/** Password field with an eye button to show or hide what was typed. */
const PasswordInput: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}> = ({ label, value, onChange, autoComplete }) => {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="text-xs font-semibold text-slate-600">{label}</label>
      <div className="relative mt-1">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          className="w-full rounded-lg border border-slate-300 ps-3 pe-10 py-2 text-sm"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          title={show ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 end-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};

/** "Change password" block inside My profile. Same rules as before: re-check the current password, new one at least 8 characters, typed twice. */
export const ChangePasswordSection: React.FC = () => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDone, setIsDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsDone(false);
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    const cleanNew = newPassword.trim();
    if (cleanNew.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (cleanNew !== confirmPassword.trim()) {
      setError('New passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const { supabase } = await import('../services/supabaseClient');
      // Re-check the current password with the live account, then set the new one in Supabase Auth.
      const { data: me } = await supabase.auth.getUser();
      const authEmail = me?.user?.email;
      if (!authEmail) throw new Error('You are signed out. Please sign in again.');
      const { error: reauthErr } = await supabase.auth.signInWithPassword({ email: authEmail, password: currentPassword });
      if (reauthErr) {
        setError('Current password is incorrect.');
        setIsSubmitting(false);
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({ password: cleanNew });
      if (updateErr) throw updateErr;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setIsDone(true);
    } catch (err: any) {
      setError(err?.message || 'Unable to update the password. Please try again.');
    }
    setIsSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 pt-4 border-t border-slate-200">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700">
        <KeyRound className="w-4 h-4" /> Change password
      </div>
      <PasswordInput label="Current password" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
      <PasswordInput label="New password (min 8 characters)" value={newPassword} onChange={setNewPassword} autoComplete="new-password" />
      <PasswordInput label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {isDone && (
        <p className="text-sm text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" /> Password updated. Use it the next time you log in.
        </p>
      )}
      <button type="submit" disabled={isSubmitting} className="w-full rounded-lg py-2 text-sm font-bold text-white disabled:opacity-60 flex items-center justify-center gap-2" style={{ background: '#566524' }}>
        {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />} Update password
      </button>
    </form>
  );
};
