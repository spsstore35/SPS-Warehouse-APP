/**
 * Per-device memory for the Face ID / fingerprint offer.
 *
 * The web has no way to ask "does this device already hold a passkey for us?" without showing a
 * prompt, so the app remembers it here instead: as soon as a passkey is created on this device,
 * used to sign in on it, or the person says so on the card, this device stops being offered one.
 * Best effort: private mode or a full storage just turns the offer off.
 */

const DEVICE_HAS_PASSKEY_KEY = 'sps_passkey_device_has_one';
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

const remove = (store: Storage | undefined, key: string) => {
  try {
    store?.removeItem(key);
  } catch {
    /* ignore */
  }
};

const local = () => (typeof window === 'undefined' ? undefined : window.localStorage);
const session = () => (typeof window === 'undefined' ? undefined : window.sessionStorage);

/** This device already holds a passkey for the account: never offer to add one here again. */
export function deviceHasPasskey(): boolean {
  return read(local(), DEVICE_HAS_PASSKEY_KEY) === '1';
}

export function markDeviceHasPasskey() {
  write(local(), DEVICE_HAS_PASSKEY_KEY, '1');
}

/** Only when the last passkey on the account was removed: the offer may come back on this device. */
export function clearDeviceHasPasskey() {
  remove(local(), DEVICE_HAS_PASSKEY_KEY);
}

/** The person closed the offer (× or "Not now"): stay out of the way until the app is opened again. */
export function hidePasskeyPromptForSession() {
  write(session(), HIDDEN_KEY, '1');
}

export function passkeyPromptHiddenThisSession(): boolean {
  return read(session(), HIDDEN_KEY) === '1';
}
