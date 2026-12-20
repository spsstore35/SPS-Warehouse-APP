/**
 * Small local memories for the Face ID / fingerprint prompt:
 * which passkeys were added on this device, and whether the person said "not now".
 * Everything is best effort: private mode or a full storage just turns the prompt off.
 */

const LOCAL_IDS_KEY = 'sps_passkey_device_ids';
const DISMISSED_AT_KEY = 'sps_passkey_prompt_dismissed_at';
const SHOWN_THIS_SESSION_KEY = 'sps_passkey_prompt_shown';
const PENDING_KEY = 'sps_passkey_prompt_pending';

/** How long "مش دلوقتي" lasts before the offer is made again on a later sign-in. */
export const PROMPT_SNOOZE_DAYS = 7;

const read = (store: Storage | undefined, key: string): string => {
  try {
    return store?.getItem(key) || '';
  } catch {
    return '';
  }
};

const write = (store: Storage | undefined, key: string, value: string) => {
  try {
    store?.setItem(key, value);
  } catch {
    /* ignore */
  }
};

const remove = (store: Storage | undefined, key: string) => {
  try {
    store?.removeItem(key);
  } catch {
    /* ignore */
  }
};

const local = () => (typeof window === 'undefined' ? undefined : window.localStorage);
const session = () => (typeof window === 'undefined' ? undefined : window.sessionStorage);

/** The passkey ids this browser added for the signed-in person. */
export function localPasskeyIds(): string[] {
  const raw = read(local(), LOCAL_IDS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberLocalPasskey(id: string) {
  if (!id) return;
  const ids = localPasskeyIds();
  if (ids.includes(id)) return;
  write(local(), LOCAL_IDS_KEY, JSON.stringify([...ids, id]));
}

export function forgetLocalPasskey(id: string) {
  const ids = localPasskeyIds().filter((x) => x !== id);
  write(local(), LOCAL_IDS_KEY, JSON.stringify(ids));
}

export function dismissPasskeyPrompt() {
  write(local(), DISMISSED_AT_KEY, String(Date.now()));
}

/** True while "not now" is still in force on this device. */
export function passkeyPromptSnoozed(): boolean {
  const at = Number(read(local(), DISMISSED_AT_KEY) || 0);
  if (!at) return false;
  return Date.now() - at < PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

export function passkeyPromptShownThisSession(): boolean {
  return read(session(), SHOWN_THIS_SESSION_KEY) === '1';
}

export function markPasskeyPromptShown() {
  write(session(), SHOWN_THIS_SESSION_KEY, '1');
}

/** Set by the password sign-in, so the offer appears right after it and never after a passkey sign-in. */
export function markPasskeyPromptPending() {
  write(session(), PENDING_KEY, '1');
}

/** Read it once, then forget it: one offer per password sign-in. */
export function takePasskeyPromptPending(): boolean {
  const pending = read(session(), PENDING_KEY) === '1';
  if (pending) remove(session(), PENDING_KEY);
  return pending;
}
