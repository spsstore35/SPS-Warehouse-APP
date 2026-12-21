import React, { useEffect, useState } from 'react';
import { Fingerprint, Loader2, X, CheckCircle2 } from 'lucide-react';
import {
  addPasskeyOnThisDevice,
  checkPasskeySupport,
  listMyPasskeys,
} from '../services/passkeyService';
import { deviceNameFromUserAgent, offersPasskeyHere } from '../utils/passkeyName';
import {
  hidePasskeyPromptForSession,
  localPasskeyIds,
  passkeyPromptHiddenThisSession,
  signedInWithPasskeyThisSession,
} from '../utils/passkeyDeviceStore';

type Lang = 'en' | 'ar';

/** The app's language: English unless it has been switched to Arabic (same setting the order page uses). */
function currentLang(): Lang {
  try {
    return localStorage.getItem('sps_order_lang') === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

const TEXT = {
  en: {
    question: 'Sign in faster with Face ID / fingerprint — add it now?',
    add: 'Add it now',
    notNow: 'Not now',
    close: 'Close',
    added: (name?: string) => (name ? `Done. Added ${name}.` : 'Done. This device is added.'),
    failed: 'Sorry, we could not add it. You can add it from My profile.',
  },
  ar: {
    question: 'تسجيل الدخول بفيس آي دي أو بصمة أسرع — ضيفها دلوقتي؟',
    add: 'ضيفها دلوقتي',
    notNow: 'مش دلوقتي',
    close: 'إغلاق',
    added: (name?: string) => (name ? `تم. ضفنا ${name}.` : 'تم. ضفنا البصمة على الجهاز ده.'),
    failed: 'معلش، معرفناش نضيفها. تقدر تضيفها من صفحة حسابي.',
  },
} as const;

/**
 * Offers Face ID / fingerprint in place, without blocking anything, for as long as this device has
 * no passkey of its own: it comes back every time the app is opened, and only goes away for the
 * current session when the person closes it. It lives inside BottomStack so it never covers a toast.
 */
export const PasskeyPrompt: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [lang] = useState<Lang>(currentLang);
  const text = TEXT[lang];

  useEffect(() => {
    let alive = true;

    const decide = async () => {
      // Closed for this session, or signed in with a passkey here: nothing to offer.
      if (passkeyPromptHiddenThisSession()) return;
      if (signedInWithPasskeyThisSession()) return;

      // Phones and tablets only, plus a Mac. No offer on Windows or Linux computers.
      const device = deviceNameFromUserAgent(navigator.userAgent || '', navigator.maxTouchPoints || 0);
      if (!offersPasskeyHere(device)) return;

      const support = await checkPasskeySupport();
      if (!support.supported || !support.platformDevice) return;

      const saved = await listMyPasskeys().catch(() => null);
      if (saved === null) return; // cannot tell what the account has: stay quiet
      const mine = localPasskeyIds();
      if (saved.some((p) => mine.includes(p.id))) return; // this device already has one

      if (!alive) return;
      setVisible(true);
    };

    decide();
    return () => {
      alive = false;
    };
  }, []);

  if (!visible) return null;

  // The card never closes by itself: it goes away when a passkey is added, or when the person
  // closes it here, which lasts until the app is opened again.
  const close = () => {
    hidePasskeyPromptForSession();
    setVisible(false);
  };

  const notNow = () => {
    hidePasskeyPromptForSession();
    setVisible(false);
  };

  const add = async () => {
    setError('');
    setBusy(true);
    try {
      const added = await addPasskeyOnThisDevice();
      setDone(text.added(added.friendlyName));
      setBusy(false);
      window.setTimeout(() => setVisible(false), 4000);
    } catch {
      setBusy(false);
      setError(text.failed);
    }
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="pointer-events-auto w-full rounded-2xl bg-white border border-slate-200 shadow-xl p-3.5 space-y-2.5 animate-in slide-in-from-bottom-2 fade-in duration-200"
    >
      <div className="flex items-start gap-2.5">
        <div className="shrink-0 w-8 h-8 rounded-full bg-[#566524]/10 flex items-center justify-center">
          <Fingerprint className="w-4 h-4 text-[#566524]" />
        </div>
        <p className="flex-1 text-sm font-semibold text-slate-800 leading-relaxed pt-0.5">{text.question}</p>
        <button
          type="button"
          onClick={close}
          aria-label={text.close}
          title={text.close}
          className="shrink-0 text-slate-400 hover:text-slate-600"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {done ? (
        <p className="text-sm text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {done}
        </p>
      ) : (
        <>
          {error && <p className="text-xs text-rose-700">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={add}
              disabled={busy}
              className="flex-1 rounded-xl py-2 text-sm font-bold text-white disabled:opacity-60 flex items-center justify-center gap-2"
              style={{ background: '#566524' }}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
              {text.add}
            </button>
            <button
              type="button"
              onClick={notNow}
              disabled={busy}
              className="flex-1 rounded-xl py-2 text-sm font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-60"
            >
              {text.notNow}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
