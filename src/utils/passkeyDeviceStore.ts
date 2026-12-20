/**
 * Small local memories for the Face ID / fingerprint offer:
 * which passkeys were added on this device, and whether the offer was closed for this session.
 * Everything is best effort: private mode or a full storage just turns the offer off.
 */

const LOCAL_IDS_KEY = 'sps_passkey_device_ids';
const HIDDEN_KEY = 'sps_passkey_prompt_hidden';
const PASSKEY_SIGNIN_KEY = 'sps_passkey_signed_in_with_passkey';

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

/** The person closed the offer (× or "Not now"): stay out of the way until the app is opened again. */
export function hidePasskeyPromptForSession() {
  write(session(), HIDDEN_KEY, '1');
}

export function passkeyPromptHiddenThisSession(): boolean {
  return read(session(), HIDDEN_KEY) === '1';
}

/** Signing in with a passkey proves this device already has one, so there is nothing to offer. */
export function markPasskeySignIn() {
  write(session(), PASSKEY_SIGNIN_KEY, '1');
}

export function signedInWithPasskeyThisSession(): boolean {
  return read(session(), PASSKEY_SIGNIN_KEY) === '1';
}
