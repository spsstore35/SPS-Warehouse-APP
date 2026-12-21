/**
 * Sign in with Face ID / fingerprint (passkeys).
 *
 * A passkey is a key that stays on the person's phone or computer and is unlocked with Face ID,
 * the fingerprint or the device PIN. Supabase Auth keeps only the public half, so there is no
 * password to type and nothing useful to steal from the database.
 *
 * The password login is untouched: this is something a person adds on top of it, from My profile,
 * and they can remove it again at any time.
 */
import { supabase, SUPABASE_CONFIG, SUPABASE_PUBLISHABLE_KEY } from './supabaseClient';
import { clearDeviceHasPasskey, markDeviceHasPasskey } from '../utils/passkeyDeviceStore';
import { deviceNameFromUserAgent, uniquePasskeyName } from '../utils/passkeyName';
import type { User } from '../types/inventory';

export interface PasskeySupport {
  /** The browser can do WebAuthn at all. */
  supported: boolean;
  /** This device can create and use a Face ID / fingerprint passkey itself (not just a security key). */
  platformDevice: boolean;
  /** A phone or tablet: there is no "scan a QR code with your other phone" fallback worth offering. */
  mobile: boolean;
}

export interface MyPasskey {
  id: string;
  friendly_name?: string;
  created_at: string;
  last_used_at?: string;
}

/** What the browser on this device can do. Never throws. */
export async function checkPasskeySupport(): Promise<PasskeySupport> {
  const none: PasskeySupport = { supported: false, platformDevice: false, mobile: false };
  try {
    if (typeof window === 'undefined' || !window.isSecureContext) return none;
    const pkc = (window as unknown as { PublicKeyCredential?: any }).PublicKeyCredential;
    if (!pkc) return none;
    let platformDevice = false;
    try {
      if (typeof pkc.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
        platformDevice = Boolean(await pkc.isUserVerifyingPlatformAuthenticatorAvailable());
      }
    } catch {
      platformDevice = false;
    }
    const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
    return { supported: true, platformDevice, mobile };
  } catch {
    return none;
  }
}

export class PasskeyError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const codeOf = (err: any): string => String(err?.code || err?.error_code || '');

/** Turn a Supabase / browser passkey error into one short sentence a staff member understands. */
function messageFor(err: any, where: 'signin' | 'register'): string {
  const code = codeOf(err);
  const raw = String(err?.message || '');
  if (code === 'ERROR_CEREMONY_ABORTED' || /abort|not allowed|cancel/i.test(raw) || /NotAllowedError/i.test(raw)) {
    return 'Face ID was cancelled. You can try again or sign in with your password.';
  }
  if (code === 'session_missing' || /auth session missing/i.test(raw)) {
    return 'You are signed out. Sign in again, then add this device.';
  }
  if (code === 'passkey_disabled') {
    return 'Face ID sign-in is not switched on yet. Sign in with your password for now.';
  }
  if (code === 'webauthn_credential_not_found') {
    return 'There is no Face ID saved for SPS Warehouse on this device. Sign in with your password once, then add it from My profile.';
  }
  if (code === 'webauthn_challenge_expired') {
    return 'That took too long. Tap the button again.';
  }
  if (code === 'webauthn_credential_exists' || code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
    return 'This device is already added to your account.';
  }
  if (code === 'ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT' || code === 'ERROR_AUTO_REGISTER_USER_VERIFICATION_FAILURE') {
    return 'This device cannot confirm it is you. Add a screen lock (PIN, Face ID or fingerprint) in the phone settings and try again.';
  }
  if (code === 'too_many_passkeys') {
    return 'You have reached the limit of saved devices. Remove one first.';
  }
  if (code === 'email_not_confirmed' || code === 'phone_not_confirmed') {
    return 'Your account is not confirmed yet. Ask the admin to check it.';
  }
  if (code === 'user_banned') {
    return 'This account is blocked. Ask the admin.';
  }
  if (code === 'webauthn_verification_failed') {
    return 'That did not match. Try again, or sign in with your password.';
  }
  if (code === 'ERROR_INVALID_RP_ID' || code === 'ERROR_INVALID_DOMAIN') {
    return 'Face ID only works on the site address it was added on. Sign in with your password.';
  }
  if (/no credentials|not found|no passkey/i.test(raw)) {
    return where === 'signin'
      ? 'There is no Face ID saved for SPS Warehouse on this device. Sign in with your password once, then add it from My profile.'
      : 'This device could not be added. Try again, or ask the admin.';
  }
  if (/not supported|NotSupportedError/i.test(raw)) {
    return 'This browser cannot use Face ID / fingerprint. Use Safari or Chrome on your phone, or sign in with your password.';
  }
  return where === 'signin'
    ? 'Face ID sign-in did not work. You can sign in with your password.'
    : 'Could not add this device. You can still sign in with your password.';
}

/**
 * Sign in with a passkey and run the same checks the password login runs.
 * Throws a PasskeyError with a ready-to-show message when anything fails.
 */
export async function signInWithPasskey(): Promise<User> {
  let result: Awaited<ReturnType<typeof supabase.auth.signInWithPasskey>>;
  try {
    result = await supabase.auth.signInWithPasskey();
  } catch (err: any) {
    throw new PasskeyError(codeOf(err) || 'failed', messageFor(err, 'signin'));
  }
  if (result.error) {
    throw new PasskeyError(codeOf(result.error) || 'failed', messageFor(result.error, 'signin'));
  }
  // Same door as the password login: the account must still be active.
  const { loadSessionUser } = await import('./authService');
  const user = await loadSessionUser();
  if (!user) {
    await supabase.auth.signOut().catch(() => undefined);
    throw new PasskeyError('not_active', 'Your account is not active yet. Ask the admin to approve it.');
  }
  // Signing in with a passkey proves this device holds one: never offer to add it here.
  markDeviceHasPasskey();
  void logPasskeySignIn();
  return user;
}

/**
 * Put one line in the admin's security log, the same log the password login writes to.
 * Fire and forget: if the auth-gate function is not updated yet, nothing breaks.
 */
async function logPasskeySignIn(): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return;
    await fetch(`${SUPABASE_CONFIG.url}/functions/v1/auth-gate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'passkey-login' }),
    });
  } catch {
    /* the sign-in itself already succeeded; the log line is best effort */
  }
}

/**
 * Add this phone / computer to the account. Must be signed in.
 * The device names itself ("iPhone", "Android 2"), so nobody has to type a name; rename is still there.
 */
export async function addPasskeyOnThisDevice(): Promise<{ id: string; friendlyName?: string }> {
  let result: Awaited<ReturnType<typeof supabase.auth.registerPasskey>>;
  try {
    result = await supabase.auth.registerPasskey();
  } catch (err: any) {
    throw new PasskeyError(codeOf(err) || 'failed', messageFor(err, 'register'));
  }
  if (result.error) {
    throw new PasskeyError(codeOf(result.error) || 'failed', messageFor(result.error, 'register'));
  }

  const id = result.data.id;
  const existing = await listMyPasskeys().catch(() => [] as MyPasskey[]);
  const base = deviceNameFromUserAgent(
    typeof navigator === 'undefined' ? '' : navigator.userAgent,
    typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints || 0
  );
  const name = uniquePasskeyName(base, existing.map((p) => p.friendly_name));
  // A passkey now exists on this device: the offer has done its job here.
  markDeviceHasPasskey();
  try {
    await supabase.auth.passkey.update({ passkeyId: id, friendlyName: name });
    return { id, friendlyName: name };
  } catch {
    // The device is added either way; keep whatever name the phone suggested.
    return { id, friendlyName: result.data.friendly_name };
  }
}

/** The passkeys saved on this account (any device). */
export async function listMyPasskeys(): Promise<MyPasskey[]> {
  const { data, error } = await supabase.auth.passkey.list();
  if (error) throw new PasskeyError(codeOf(error) || 'failed', 'Could not load your saved devices.');
  return (data || []) as MyPasskey[];
}

export async function renameMyPasskey(passkeyId: string, friendlyName: string): Promise<void> {
  const name = friendlyName.trim().slice(0, 120);
  if (!name) throw new PasskeyError('empty', 'Give the device a name first.');
  const { error } = await supabase.auth.passkey.update({ passkeyId, friendlyName: name });
  if (error) throw new PasskeyError(codeOf(error) || 'failed', 'Could not rename this device.');
}

export async function removeMyPasskey(passkeyId: string): Promise<void> {
  const { error } = await supabase.auth.passkey.delete({ passkeyId });
  if (error) throw new PasskeyError(codeOf(error) || 'failed', 'Could not remove this device.');
  // If that was the last passkey on the account, this device has none left either.
  const left = await listMyPasskeys().catch(() => null);
  if (left && left.length === 0) clearDeviceHasPasskey();
}
