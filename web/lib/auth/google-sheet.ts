/**
 * Sign in with Google in the browser's own account sheet, from Salapi's own button (owner guide "Masuk dengan Google
 * tanpa pindah halaman", section 8b, Option D: the way Catatu does it). The page asks FedCM for an ID token straight
 * from Google's config, the same request Google's own button script makes for its button (read from
 * accounts.google.com/gsi/client on 11 Dec 2026), and `supabase.auth.signInWithIdToken` turns it into the session.
 *
 * Google does not document calling this endpoint without its script, so it can change without notice. Option B
 * (lib/auth/google-own-domain) therefore stays behind it: where the sheet cannot run, the same tap opens Google's page,
 * and after a second close or any failure the next tap does. Closing the sheet is the person saying no, never an
 * error; every other failure is reported (name only) to the page error log, so a change on Google's side shows up.
 *
 * One nonce per attempt, in memory only: Google receives its SHA-256, Supabase the raw value. The ID token goes only
 * to signInWithIdToken: never stored, logged or put in a URL.
 */

import { makeGoogleNonce, type GoogleNonce } from "./google-identity.ts";
import type { GooglePhase } from "./google-own-domain.ts";

/** The config Google's button script sends for its FedCM button (`fedcm_active_config_url`). */
export const GOOGLE_SHEET_CONFIG_URL = "https://accounts.google.com/gsi/fedcm/config/active.json";
/** A sheet left open this long counts as closed. */
export const GOOGLE_SHEET_CEILING_MS = 90_000;
/** Asked this long ago and still no answer: Sign in offers "Other way to sign in with Google" beside the wait, since a
 *  sheet that never came up would otherwise hold the button until the ceiling. */
export const GOOGLE_SHEET_SLOW_MS = 5_000;
/** Refused faster than this, nobody saw a sheet: no person closes one this fast. The browser has no sheet to show. */
export const GOOGLE_SHEET_INSTANT_MS = 1_000;

type SheetWindow = { navigator: Navigator & { userAgentData?: { brands?: { brand: string }[] } } };

/**
 * Whether this browser shows the sheet for a button: Google Chrome with FedCM's active mode (desktop and Android).
 * Chrome is told apart by its `Google Chrome` brand, not by `Chrome/` in the user agent: Edge, Opera, Samsung Internet,
 * Electron apps (the Claude desktop browser pane), Playwright's Chromium and other forks all say `Chrome/` too, have
 * FedCM, and refuse Google's sheet at once (Claude pane, 14 Dec 2026: NetworkError in 5 ms). Chrome reads
 * `identity.mode` only where it supports active mode, so the getter runs during the call. iOS, Firefox, Safari and
 * Android WebViews have no such sheet.
 */
export function detectGoogleSheet(win: SheetWindow & object): boolean {
  let supported = false;
  try {
    const { credentials, userAgentData } = win.navigator;
    const chrome = userAgentData?.brands?.some(({ brand }) => brand === "Google Chrome") === true;
    if (!chrome || !("IdentityCredential" in win) || !credentials) return false;
    const probe = Object.defineProperty({}, "mode", { get() { supported = true; return undefined; } });
    credentials.get({ identity: probe } as unknown as CredentialRequestOptions).catch(() => {});
  } catch { /* No sheet here. */ }
  return supported;
}

let detected: boolean | null = null;
/** detectGoogleSheet, once per page. */
export function googleSheetSupported(win: SheetWindow & object = window): boolean {
  detected ??= detectGoogleSheet(win);
  return detected;
}

/** The FedCM request: active mode, Google's button config, the nonce's hash (Google wants it in `params` too). */
export function googleSheetRequest(clientId: string, origin: string, hashedNonce: string, signal: AbortSignal): CredentialRequestOptions {
  return {
    signal,
    mediation: "required",
    identity: {
      context: "signin",
      mode: "active",
      providers: [{
        configURL: GOOGLE_SHEET_CONFIG_URL,
        clientId,
        nonce: hashedNonce,
        params: { response_type: "id_token", scope: "email profile openid", ss_domain: origin, nonce: hashedNonce },
        fields: ["name", "email", "picture"],
      }],
    },
  } as unknown as CredentialRequestOptions;
}

/** Google answers with a bare JWT or with JSON {"id_token": …}; Google's script reads it the same way. */
export function readSheetToken(credential: unknown): string | null {
  const raw = (credential as { token?: unknown } | null)?.token;
  let token = typeof raw === "string" ? raw : "";
  try {
    const parsed: unknown = JSON.parse(token);
    const inner = (parsed as { id_token?: unknown } | null)?.id_token;
    token = typeof inner === "string" ? inner : "";
  } catch { /* A bare JWT. */ }
  return /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) ? token : null;
}

/** "signed-in": navigation has begun. "again": closed once, the next tap offers the sheet again. "page": closed again
 *  or failed, the next tap opens Google's page (Option B). "page-now": refused before anyone saw a sheet, so this tap
 *  goes on to Google's page. null: nothing to say (not ready, or the screen is gone). */
export type SheetOutcome = "signed-in" | "again" | "page" | "page-now" | null;
export type SheetHandlers = {
  /** signInWithIdToken, the post-login steps and the replace to the destination. Rejects on failure. */
  exchange(token: string, rawNonce: string): Promise<void>;
  onPhase(phase: GooglePhase): void;
  /** A failure worth knowing about: a short reason with error names only, never a message or the token. */
  log(reason: string): void;
};
type Credentials = { get(options: CredentialRequestOptions): Promise<unknown> };

const errorName = (error: unknown) => (error && typeof error === "object" && typeof (error as { name?: unknown }).name === "string" ? (error as { name: string }).name : "Error");

/**
 * The sheet behind Salapi's own Google button. `prepare` makes the nonce before the button can be pressed; `run` is
 * called inside the click with no await before the request, so the sheet keeps the user's activation.
 */
export function createGoogleSheet(
  options: { clientId: string; origin: string },
  deps: { credentials: Credentials; makeNonce?: () => Promise<GoogleNonce>; ceilingMs?: number; now?: () => number },
  handlers: SheetHandlers,
) {
  const makeNonce = deps.makeNonce ?? (() => makeGoogleNonce());
  const now = deps.now ?? Date.now;
  let nonce: GoogleNonce | null = null;
  let controller: AbortController | null = null;
  let closedOnce = false;
  let off = false;
  let done = false;
  let disposed = false;
  let waiting = false; // Chrome was asked and has not answered yet.
  let generation = 0;

  async function prepare(): Promise<boolean> {
    const mine = ++generation;
    try {
      const fresh = await makeNonce();
      if (disposed || mine !== generation) return false;
      nonce = fresh;
      return true;
    } catch { return false; }
  }

  async function run(): Promise<SheetOutcome> {
    const attempt = nonce;
    if (!attempt || controller || done || off || disposed) return null;
    nonce = null; // One nonce, one attempt, whatever the outcome.
    const mine = new AbortController();
    controller = mine;
    const timer = setTimeout(() => mine.abort(), deps.ceilingMs ?? GOOGLE_SHEET_CEILING_MS);
    let step = "sheet";
    const asked = now();
    handlers.onPhase("opening");
    waiting = true;
    try {
      const credential = await deps.credentials.get(googleSheetRequest(options.clientId, options.origin, attempt.hashed, mine.signal));
      waiting = false;
      clearTimeout(timer);
      if (off) return null; // skip() went to Google's page: an account chosen that late is not used.
      step = "token";
      const token = readSheetToken(credential);
      if (!token) throw Object.assign(new Error("No ID token"), { name: "EmptyToken" });
      if (disposed) return null;
      step = "exchange";
      handlers.onPhase("signing");
      // No ceiling here: the exchange cannot be taken back, so the button stays locked until it ends.
      await handlers.exchange(token, attempt.raw);
      done = true; // Navigation has begun: stay locked.
      return "signed-in";
    } catch (error) {
      waiting = false;
      if (disposed || off) return null;
      handlers.onPhase("idle");
      const name = errorName(error);
      // Refused at once: this browser has no sheet (a Chromium fork that passed as Chrome, third-party sign-in blocked).
      // Nobody closed anything, so the same tap goes on to Google's page; logged, since Google may have changed.
      if (step === "sheet" && now() - asked < GOOGLE_SHEET_INSTANT_MS) {
        handlers.log(`Google sign-in sheet failed: sheet:${name}`);
        off = true;
        return "page-now";
      }
      // Chrome reports a closed sheet as NetworkError; AbortError is the ceiling. Neither is an error.
      if (step === "sheet" && (name === "NetworkError" || name === "AbortError")) {
        if (!closedOnce) { closedOnce = true; return "again"; }
      } else {
        handlers.log(`Google sign-in sheet failed: ${step}:${name}`);
      }
      off = true;
      return "page";
    } finally {
      clearTimeout(timer);
      if (controller === mine) controller = null;
      if (!done && !disposed && !off) void prepare();
    }
  }

  return {
    prepare,
    run,
    /** Whether the next tap asks for the sheet. False: Option B in the same tap. */
    ready: () => !!nonce && !controller && !done && !off && !disposed,
    /** The sheet never came up and the person takes Google's page instead: let go of the request, say nothing, and leave
     *  the button free for Option B in this same tap. Once Chrome has answered there is nothing left to skip. */
    skip() {
      if (!waiting) return;
      waiting = false;
      off = true;
      handlers.onPhase("idle");
      controller?.abort();
    },
    /** The screen is gone: close the sheet; its outcome is ignored. */
    dispose() {
      disposed = true;
      generation++;
      controller?.abort();
    },
  };
}
