/**
 * Sign in with Google without leaving the page (owner guide "Masuk dengan Google tanpa pindah halaman", Option A).
 * The official Google Identity Services (GIS) button, with FedCM where the browser has it, hands an ID token to this
 * page, and `supabase.auth.signInWithIdToken` turns it into the cookie session. The redirect flow
 * (`signInWithOAuth` → /auth/callback) stays the fallback wherever this path cannot run.
 *
 * The ID token is passed to signInWithIdToken only: never stored, logged or put in a URL. One nonce per attempt, in
 * memory only: Google receives its SHA-256 (lowercase hex), Supabase receives the raw value and compares the two.
 */

import type { Locale } from "@/lib/i18n/config";

export const GIS_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
const GIS_TIMEOUT_MS = 8000;
// A Google OAuth Web client id. Anything else (an empty value, a pasted secret) leaves the feature off.
const CLIENT_ID = /^\d{6,20}-[a-z0-9]{16,64}\.apps\.googleusercontent\.com$/;
const RAW_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID;

/** The public Google Web client id, or "" when the feature is off. The id is public; the client secret never is. */
export function googleWebClientId(value: string | undefined = RAW_CLIENT_ID): string {
  const id = (value ?? "").trim();
  return CLIENT_ID.test(id) ? id : "";
}

/** GIS button language for the app locale (Tagalog is Google's "fil"). */
export function gisLocale(locale: Locale): string {
  return locale === "tl" ? "fil" : locale;
}

const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|MessengerForiOS|MicroMessenger|\bLine\/|Snapchat|LinkedInApp|musical_ly|BytedanceWebview|TikTok|Twitter|Zalo|KAKAOTALK/;
const ANDROID_WEBVIEW = /Android[^)]*;\s*wv\)/;
// Chrome, Firefox, Edge and Opera for iOS name themselves even when they ask for the desktop site.
const IOS_BROWSER = /\b(?:CriOS|FxiOS|EdgiOS|OPiOS)\//;

/**
 * Which Google path this browser can use. Google does not support sign-in inside app browsers and WebViews
 * ("Open in Chrome or Safari"), and requires redirect mode on iOS/iPadOS, where every browser is WebKit (an iPad, or
 * an iPhone asking for the desktop site, says Macintosh but has touch points).
 */
export function googleSignInPath(userAgent: string, maxTouchPoints = 0): "identity" | "redirect" | "in-app" {
  if (IN_APP_BROWSER.test(userAgent) || ANDROID_WEBVIEW.test(userAgent)) return "in-app";
  if (/iP(?:hone|ad|od)/.test(userAgent) || IOS_BROWSER.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "redirect";
  return "identity";
}

export type GoogleNonce = { raw: string; hashed: string };
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** A fresh raw nonce and its SHA-256 in lowercase hex: `hashed` goes to Google, `raw` to Supabase. */
export async function makeGoogleNonce(cryptoApi: Crypto = globalThis.crypto): Promise<GoogleNonce> {
  const raw = hex(cryptoApi.getRandomValues(new Uint8Array(32)));
  const hashed = hex(await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  return { raw, hashed };
}

type CredentialResponse = { credential?: unknown };
export type GoogleIdentityApi = {
  initialize(config: Record<string, unknown>): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
  cancel?(): void;
};
type GisWindow = Window & { google?: { accounts?: { id?: GoogleIdentityApi } } };

let loading: Promise<GoogleIdentityApi> | null = null;

/** Loads the GIS client once per page. Rejects (and may be retried later) when it is blocked or too slow. */
export function loadGoogleIdentity(win: Window = window, src = GIS_SCRIPT_SRC, timeoutMs = GIS_TIMEOUT_MS): Promise<GoogleIdentityApi> {
  const ready = () => (win as GisWindow).google?.accounts?.id;
  if (loading) return loading;
  loading = new Promise<GoogleIdentityApi>((resolve, reject) => {
    const existing = ready();
    if (existing) return resolve(existing);
    const script = win.document.createElement("script");
    script.src = src;
    script.async = true;
    const fail = (reason: string) => { win.clearTimeout(timer); script.remove(); reject(new Error(reason)); };
    const timer = win.setTimeout(() => fail("gis_timeout"), timeoutMs);
    script.onload = () => {
      win.clearTimeout(timer);
      const api = ready();
      if (api) resolve(api); else fail("gis_missing");
    };
    script.onerror = () => fail("gis_blocked");
    win.document.head.appendChild(script);
  });
  loading.catch(() => { loading = null; });
  return loading;
}

/** `theme`: "outline" (white, Light) or "filled_black" (Dark); both are Google's own button themes. */
export type GoogleButtonOptions = { clientId: string; locale: string; theme?: "outline" | "filled_black"; width?: number };
export type GoogleButtonHandlers = {
  /** Exchange the token for the session and continue. Resolves once navigation has begun; rejects on failure. */
  exchange(token: string, rawNonce: string): Promise<void>;
  onBusy(busy: boolean): void;
  onError(): void;
};

/**
 * One rendered GIS button. `render` makes a fresh nonce, then initializes GIS with its hash and draws the button,
 * with no await between the two, so the button can only be pressed with a nonce ready and the stored raw value
 * always matches the hash GIS holds (the last initialize wins). Closing the account sheet or popup never calls
 * back, so the unused nonce stays and the button stays usable: that is not an error.
 */
export function createGoogleButton(
  api: GoogleIdentityApi,
  container: HTMLElement,
  options: GoogleButtonOptions,
  handlers: GoogleButtonHandlers,
  makeNonce: () => Promise<GoogleNonce> = makeGoogleNonce,
) {
  let nonce: GoogleNonce | null = null;
  let busy = false;
  let disposed = false;
  let generation = 0;

  async function render(): Promise<boolean> {
    const mine = ++generation;
    const fresh = await makeNonce();
    if (disposed || mine !== generation) return false;
    nonce = fresh;
    api.initialize({
      client_id: options.clientId,
      callback: (response: CredentialResponse) => void handle(response),
      nonce: fresh.hashed,
      use_fedcm_for_button: true,
      auto_select: false,
      ux_mode: "popup",
      context: "signin",
    });
    container.replaceChildren();
    api.renderButton(container, {
      type: "standard", theme: options.theme ?? "outline", size: "large", text: "continue_with", shape: "pill", logo_alignment: "left",
      locale: options.locale, ...(options.width ? { width: Math.round(Math.min(Math.max(options.width, 200), 400)) } : {}),
    });
    return true;
  }

  async function handle(response: CredentialResponse) {
    // Double-tap guard: one sign-in at a time, and none after this button is gone.
    if (busy || disposed) return;
    const attempt = nonce;
    nonce = null; // One nonce, one attempt, whatever the outcome.
    const token = typeof response?.credential === "string" ? response.credential : "";
    if (!attempt || !token) { await render(); return; }
    busy = true;
    handlers.onBusy(true);
    try {
      await handlers.exchange(token, attempt.raw);
      // Navigation has begun: stay locked so nothing else starts on this page.
    } catch {
      busy = false;
      handlers.onBusy(false);
      if (disposed) return;
      handlers.onError();
      await render();
    }
  }

  return {
    render,
    /** Test and teardown seam: what GIS calls with the credential. */
    handle,
    dispose() {
      disposed = true;
      generation++;
      try { api.cancel?.(); } catch { /* Nothing to close. */ }
    },
  };
}
