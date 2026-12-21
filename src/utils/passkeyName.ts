/**
 * Names a new passkey after the device it was added on, so nobody has to type a name.
 * Kept free of imports so it can be tested on its own.
 */

/** "iPhone", "iPad", "Android", "Windows PC", "Mac", "Linux" — from the browser's user agent. */
export function deviceNameFromUserAgent(userAgent: string, maxTouchPoints = 0): string {
  const ua = userAgent || '';
  if (/iPad/i.test(ua)) return 'iPad';
  // iPadOS 13 and later report a Mac user agent; a "Mac" that reports touch points is an iPad.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return 'iPad';
  if (/iPhone|iPod/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return 'Android';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Linux|X11|CrOS/i.test(ua)) return 'Linux';
  return 'This device';
}

/** "iPhone", then "iPhone 2", "iPhone 3" ... when the account already has one with that name. */
export function uniquePasskeyName(base: string, existingNames: Array<string | undefined | null>): string {
  const taken = new Set(
    existingNames
      .map((n) => String(n || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

/**
 * Where the "add Face ID" offer belongs: phones and tablets, plus a Mac. Never on Windows or
 * Linux computers, and never on a browser we cannot place.
 */
export function offersPasskeyHere(deviceName: string): boolean {
  return deviceName === 'iPhone' || deviceName === 'iPad' || deviceName === 'Android' || deviceName === 'Mac';
}
