/** When this device last asked a signed-in account to choose a username: Home's popup (components/UsernameOnHome.tsx) or
 *  the step at the end of a sign-in (`/username?signin=1`). Home asks at most once in 24 hours (Ariq, 23 Dec 2026). */
const KEY = "salapi.username-asked.v1";
export const ASK_AGAIN_MS = 24 * 60 * 60_000;
/** Asked since this page loaded: with storage blocked or full, still only once a visit. */
let asked = false;

/** Written when the question shows, not when it is closed: it counts however the person leaves it (Not now, the arrow,
 *  the phone's own Back), and another tab on Home never asks beside this one. */
export function noteUsernameAsked(now = Date.now()): void {
  asked = true;
  try { window.localStorage.setItem(KEY, String(now)); } catch { /* This page still knows. */ }
}

export function usernameAskedToday(now = Date.now()): boolean {
  if (asked) return true;
  try {
    const at = Number(window.localStorage.getItem(KEY));
    // Either side of now: a clock set back later never puts the question off for longer than a day.
    return at > 0 && Math.abs(now - at) < ASK_AGAIN_MS;
  } catch { return false; }
}
