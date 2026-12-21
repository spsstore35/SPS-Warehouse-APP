/**
 * Whether the Face ID / fingerprint offer was closed for this session.
 * Best effort: private mode or a full storage just turns the offer off.
 */

const HIDDEN_KEY = 'sps_passkey_prompt_hidden';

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

const session = () => (typeof window === 'undefined' ? undefined : window.sessionStorage);

/** The person closed the offer (× or "Not now"): stay out of the way until the app is opened again. */
export function hidePasskeyPromptForSession() {
  write(session(), HIDDEN_KEY, '1');
}

export function passkeyPromptHiddenThisSession(): boolean {
  return read(session(), HIDDEN_KEY) === '1';
}
