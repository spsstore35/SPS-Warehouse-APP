import { useEffect, useRef } from 'react';

/** Warehouse app: sign a person out after this many minutes with no activity. */
export const IDLE_SIGNOUT_MINUTES = 30;

/** Set right before an idle sign-out, so the login screen can explain what happened. */
export const IDLE_SIGNOUT_FLAG = 'sps_idle_signout_at';

const ACTIVITY_EVENTS = [
  'mousedown',
  'mousemove',
  'keydown',
  'touchstart',
  'scroll',
  'wheel',
  'visibilitychange',
] as const;

/** Leaves a short-lived note for the login screen: "you were signed out for being idle". */
export function markIdleSignOut() {
  try {
    sessionStorage.setItem(IDLE_SIGNOUT_FLAG, String(Date.now()));
  } catch {
    /* private mode: nothing to remember, the sign-out itself still happens */
  }
}

/**
 * Signs the signed-in person out after `minutes` of no taps, typing or scrolling.
 * Runs in the app shell only; the POS is a separate app and is untouched.
 */
export function useIdleSignOut(active: boolean, onIdle: () => void, minutes: number = IDLE_SIGNOUT_MINUTES) {
  const handler = useRef(onIdle);
  handler.current = onIdle;

  useEffect(() => {
    if (!active) return;
    const limit = Math.max(1, minutes) * 60 * 1000;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => handler.current(), limit);
    };
    arm();
    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, arm, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, arm));
    };
  }, [active, minutes]);
}
