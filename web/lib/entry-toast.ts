/** One short confirmation at a time, inside the phone frame (source `state/toast.tsx`). A toast raised right
 *  before a navigation, including a full page load, is shown on the next screen: it waits in this tab's
 *  sessionStorage for a few seconds. Navigation-only text: never put account, payment or auth data here. */
export const TOAST_EVENT = "salapi:toast";
const TOAST_KEY = "salapi.toast.v1";
const SIGNIN_KEY = "salapi.signin-pending.v1";
const TOAST_TTL_MS = 10_000;
const SIGNIN_TTL_MS = 15 * 60_000;
const HANDLE = /^[a-z0-9_]{3,32}$/;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

/** Raise a toast. It shows at once on a mounted host, or on the next page if this one is about to unload. */
export function showToast(text: string, now = Date.now()) {
  const clean = text.trim().slice(0, 200);
  if (!clean) return;
  try { storage()?.setItem(TOAST_KEY, JSON.stringify({ text: clean, at: now })); } catch { /* Shown on this page only. */ }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: clean }));
}

/** The toast waiting from a moment ago, once. */
export function takeQueuedToast(now = Date.now(), from: Storage | null = storage()): string | null {
  try {
    const raw = from?.getItem(TOAST_KEY);
    from?.removeItem(TOAST_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { text?: unknown; at?: unknown };
    return typeof value.text === "string" && value.text.trim() && typeof value.at === "number"
      && now - value.at >= 0 && now - value.at <= TOAST_TTL_MS ? value.text.trim().slice(0, 200) : null;
  } catch { return null; }
}

/** Set by Sign in just before it leaves for Google (or reloads after email sign-in). The app says "Signed in"
 *  when it comes back with a session. `by` is the inviter shown on Sign in, never a claim that the join counted. */
export function markSignInPending(by: string | null, now = Date.now(), to: Storage | null = storage()) {
  try { to?.setItem(SIGNIN_KEY, JSON.stringify({ at: now, by: by && HANDLE.test(by) ? by : null })); } catch { /* No toast then. */ }
}

export function takeSignInPending(now = Date.now(), from: Storage | null = storage()): { by: string | null } | null {
  try {
    const raw = from?.getItem(SIGNIN_KEY);
    if (!raw) return null;
    from?.removeItem(SIGNIN_KEY);
    const value = JSON.parse(raw) as { at?: unknown; by?: unknown };
    if (typeof value.at !== "number" || now - value.at < 0 || now - value.at > SIGNIN_TTL_MS) return null;
    return { by: typeof value.by === "string" && HANDLE.test(value.by) ? value.by : null };
  } catch { return null; }
}
