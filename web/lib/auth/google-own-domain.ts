/**
 * Sign in with Google with salapi.app on Google's screen (owner guide "Masuk dengan Google tanpa pindah halaman",
 * Option B, sections 8 to 11). Salapi's own button sends Google's account chooser straight back to
 * https://salapi.app/auth/google/callback with an ID token in the URL fragment, and that page turns it into the cookie
 * session with `supabase.auth.signInWithIdToken`. Google's screen names salapi.app, never `*.supabase.co`.
 *
 * - In a browser tab Google opens in a popup (a new tab on iPhone) opened inside the click handler; the Sign in page
 *   stays, and the callback tells it "done" (never the token) before closing itself. A blocked popup, and the iOS
 *   home-screen app (whose popups open in Safari, another storage context), go to Google full page instead and the
 *   callback returns to the destination itself.
 * - The redirect URI is a constant on the canonical origin, never `location.origin`: everywhere else (previews,
 *   localhost, the admin host) this path is off and today's flows stay.
 * - `state` is random and separate from the nonce. The browser that starts the attempt keeps {state, raw nonce, ts,
 *   next, mode} in localStorage; the callback signs in only when the returned state matches that record and it is
 *   fresh, and removes it whatever happens (one attempt, one record). Google receives the SHA-256 of the raw nonce,
 *   Supabase the raw value.
 * - The ID token leaves the address bar and history before any app code runs (GOOGLE_RETURN_BOOT_SCRIPT), and goes
 *   only to signInWithIdToken: never stored, logged, posted to another window or sent anywhere else.
 */

import { googleSignInPath, makeGoogleNonce, type GoogleNonce } from "./google-identity.ts";
import { authRedirectPath } from "../authRedirect.ts";
import { isAdminHost } from "../admin-host.ts";

/** The canonical origin. Google's client lists exactly GOOGLE_CALLBACK_URL as an Authorized redirect URI. */
export const GOOGLE_OWN_ORIGIN = "https://salapi.app";
export const GOOGLE_CALLBACK_PATH = "/auth/google/callback";
export const GOOGLE_CALLBACK_URL = "https://salapi.app/auth/google/callback";
export const GOOGLE_AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_PENDING_KEY = "salapi.google-signin.pending.v1";
export const GOOGLE_PENDING_MAX_AGE_MS = 15 * 60_000;
export const GOOGLE_SIGNIN_CHANNEL = "salapi-google-signin";
export const GOOGLE_POPUP_NAME = "salapi-google-signin";
const GOOGLE_POPUP_FEATURES = "popup,width=480,height=640";
const RETURN_GLOBAL = "__salapiGoogleReturn";

export type GoogleMode = "popup" | "redirect";
export type GoogleAttempt = { state: string; nonce: GoogleNonce };
export type GooglePending = { state: string; raw: string; ts: number; next: string; mode: GoogleMode; by: string | null };
export type KeyStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STATE = /^[0-9a-f]{32}$/;
const RAW = /^[0-9a-f]{64}$/;
const HANDLE = /^[a-z0-9_]{3,32}$/;
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The callback on `ownOrigin`. Production passes nothing: the canonical constant. */
export function googleCallbackUrl(ownOrigin: string = GOOGLE_OWN_ORIGIN): string {
  return ownOrigin === GOOGLE_OWN_ORIGIN ? GOOGLE_CALLBACK_URL : `${ownOrigin}${GOOGLE_CALLBACK_PATH}`;
}

/** Google's OpenID Connect request for an ID token sent to our callback. Exactly these parameters. */
export function googleAuthorizeUrl({ clientId, redirectUri, hashedNonce, state }: { clientId: string; redirectUri: string; hashedNonce: string; state: string }): string {
  return `${GOOGLE_AUTHORIZE_ENDPOINT}?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "id_token",
    scope: "openid email profile",
    nonce: hashedNonce,
    state,
    prompt: "select_account",
  })}`;
}

/** A fresh state (16 random bytes, hex) and nonce pair, made before the button can be pressed. */
export async function prepareGoogleAttempt(cryptoApi: Crypto = globalThis.crypto): Promise<GoogleAttempt> {
  const nonce = await makeGoogleNonce(cryptoApi);
  return { state: hex(cryptoApi.getRandomValues(new Uint8Array(16))), nonce };
}

/** This browser's localStorage, or null where it is blocked. */
export function googlePendingStorage(win: { localStorage?: Storage } | undefined = typeof window === "undefined" ? undefined : window): KeyStore | null {
  try { return win?.localStorage ?? null; } catch { return null; }
}

export function savePending(storage: KeyStore | null, pending: GooglePending): boolean {
  if (!storage) return false;
  try {
    storage.setItem(GOOGLE_PENDING_KEY, JSON.stringify(pending));
    return true;
  } catch { return false; }
}

function readPending(storage: KeyStore | null): GooglePending | null {
  let text: string | null = null;
  try { text = storage?.getItem(GOOGLE_PENDING_KEY) ?? null; } catch { return null; }
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    if (typeof value.state !== "string" || !STATE.test(value.state) || typeof value.raw !== "string" || !RAW.test(value.raw)
      || typeof value.ts !== "number" || !Number.isFinite(value.ts) || (value.mode !== "popup" && value.mode !== "redirect")) return null;
    // Open-redirect guard: only a same-origin path is carried; the server action guards it again.
    const next = typeof value.next === "string" && value.next.length <= 2048 && authRedirectPath(value.next) === value.next ? value.next : "/app";
    const by = typeof value.by === "string" && HANDLE.test(value.by) ? value.by : null;
    return { state: value.state, raw: value.raw, ts: value.ts, next, mode: value.mode, by };
  } catch { return null; }
}

/** The state of the attempt still waiting for Google in this browser, or null once the callback has taken it. */
export function pendingState(storage: KeyStore | null): string | null {
  return readPending(storage)?.state ?? null;
}

/**
 * The callback's one look at the record: it is removed whatever happens, and returned only for the same state,
 * well formed and at most 15 minutes old. A state in a URL proves nothing (anyone can build Google's URL with any
 * state); only a match with what this browser stored does.
 */
export function takePending(storage: KeyStore | null, state: string | null, now = Date.now()): GooglePending | null {
  const pending = readPending(storage);
  try { storage?.removeItem(GOOGLE_PENDING_KEY); } catch { /* Nothing stored, or storage is gone. */ }
  if (!pending || !state || pending.state !== state) return null;
  const age = now - pending.ts;
  return age >= 0 && age <= GOOGLE_PENDING_MAX_AGE_MS ? pending : null;
}

/** The iOS home-screen app (or any installed display), where a popup would open in another storage context. */
export function isStandaloneDisplay(win: { navigator?: Navigator; matchMedia?: (query: string) => MediaQueryList }): boolean {
  try {
    return (win.navigator as Navigator & { standalone?: boolean } | undefined)?.standalone === true
      || win.matchMedia?.("(display-mode: standalone)").matches === true;
  } catch { return false; }
}

export type GoogleEnvironment = { userAgent: string; maxTouchPoints: number; origin: string; standalone: boolean };
export type GooglePlan = {
  /** The main control: the official GIS button, Salapi's own button (Option B), today's control, or the in-app hint. */
  button: "identity" | "own" | "fallback" | "in-app";
  /** How Option B runs on this page, or null where it is off (any origin but the canonical one, in-app browsers). */
  own: GoogleMode | null;
};

/**
 * Which way to Google this page offers (guide section 10). The admin host keeps the Supabase redirect (it always asks
 * which account). iOS/iPadOS (every browser is WebKit, where Google requires redirect mode) gets Option B: a popup tab,
 * or full page in the home-screen app. Everywhere else the GIS button leads, with Option B behind it when GIS is
 * blocked and behind "Other way to sign in with Google". Off the canonical origin, today's flows stay.
 */
export function googleSignInPlan(env: GoogleEnvironment, ownOrigin: string = GOOGLE_OWN_ORIGIN): GooglePlan {
  let hostname = "";
  try { hostname = new URL(env.origin).hostname; } catch { /* Not a URL: no Option B. */ }
  if (isAdminHost(hostname)) return { button: "fallback", own: null };
  const path = googleSignInPath(env.userAgent, env.maxTouchPoints);
  if (path === "in-app") return { button: "in-app", own: null };
  const ios = path === "redirect";
  const own: GoogleMode | null = hostname && env.origin === ownOrigin ? (ios && env.standalone ? "redirect" : "popup") : null;
  if (ios) return { button: own ? "own" : "fallback", own };
  return { button: "identity", own };
}

/**
 * Runs in <head> of every document, before any app script, analytics or the router: on the callback it takes the
 * fragment (the ID token) out of the address bar and history at once and keeps it for one read by the page.
 */
export const GOOGLE_RETURN_BOOT_SCRIPT = `(function(){try{var l=window.location;if(l.pathname!==${JSON.stringify(GOOGLE_CALLBACK_PATH)}||l.hash.length<2)return;var h=l.hash.slice(1);window.history.replaceState(window.history.state,"",l.pathname);Object.defineProperty(window,${JSON.stringify(RETURN_GLOBAL)},{configurable:true,value:function(){var v=h;h="";return v}})}catch(e){}})();`;

type ReturnWindow = { location: { pathname: string; hash: string }; history: { state: unknown; replaceState(data: unknown, unused: string, url?: string): void } };

/** What Google sent to the callback, read once. The boot script normally has it; otherwise strip it here. */
export function takeGoogleReturnFragment(win: ReturnWindow): string {
  const holder = win as ReturnWindow & Record<string, unknown>;
  const take = holder[RETURN_GLOBAL];
  if (typeof take === "function") {
    const value = String((take as () => string)() ?? "");
    try { delete holder[RETURN_GLOBAL]; } catch { /* Read once either way. */ }
    if (value) return value;
  }
  const hash = win.location.hash;
  if (hash.length < 2) return "";
  try { win.history.replaceState(win.history.state, "", win.location.pathname); } catch { /* Nothing more to do. */ }
  return hash.slice(1);
}

export type GoogleOutcome =
  | { kind: "signed-in"; pending: GooglePending }
  | { kind: "cancelled"; pending: GooglePending | null }
  | { kind: "failed"; pending: GooglePending | null }
  /** No matching, fresh attempt in this browser, or no token: never signs in. */
  | { kind: "unknown" };

/**
 * The callback's decision. The pending record is taken (and so removed) first, whatever Google sent. Only a matching
 * fresh state with an ID token reaches `signIn`, once, with the raw nonce; the token goes nowhere else.
 */
export async function finishGoogleReturn({ fragment, storage, now = Date.now(), signIn }: {
  fragment: string;
  storage: KeyStore | null;
  now?: number;
  signIn(token: string, rawNonce: string): Promise<boolean>;
}): Promise<GoogleOutcome> {
  const params = new URLSearchParams(fragment);
  const pending = takePending(storage, params.get("state"), now);
  const error = params.get("error");
  if (error) return error === "access_denied" ? { kind: "cancelled", pending } : { kind: "failed", pending };
  const token = params.get("id_token");
  if (!pending || !token) return { kind: "unknown" };
  let ok = false;
  try { ok = await signIn(token, pending.raw); } catch { ok = false; }
  return ok ? { kind: "signed-in", pending } : { kind: "failed", pending };
}

export type GoogleSignalType = "done" | "cancelled" | "failed";
export type GoogleSignal = { type: GoogleSignalType; state: string };

/** The only thing the callback tells other windows: what happened to which attempt. Never the token or nonce. */
export function googleSignal(type: GoogleSignalType, state: string): GoogleSignal {
  return { type, state };
}

export function readGoogleSignal(data: unknown, state: string | null): GoogleSignalType | null {
  if (!state || !data || typeof data !== "object") return null;
  const { type, state: signalled } = data as Record<string, unknown>;
  return (type === "done" || type === "cancelled" || type === "failed") && signalled === state ? type : null;
}

type ChannelLike = { postMessage(message: unknown): void; close(): void; onmessage: ((event: MessageEvent) => void) | null };
type ChannelConstructor = new (name: string) => ChannelLike;
const defaultChannel = (): ChannelConstructor | undefined => (globalThis as { BroadcastChannel?: ChannelConstructor }).BroadcastChannel;

/**
 * Tell the window that started the attempt. postMessage goes only to the locked origin while the opener survives;
 * Google's opener policy can sever it, so a same-origin BroadcastChannel carries the same signal too.
 */
export function announceGoogleResult(win: { opener?: unknown }, ownOrigin: string, signal: GoogleSignal, Channel: ChannelConstructor | undefined = defaultChannel()) {
  const message = googleSignal(signal.type, signal.state);
  try {
    const opener = win.opener as { postMessage?(message: unknown, targetOrigin: string): void } | null | undefined;
    if (opener && opener !== win) opener.postMessage?.(message, ownOrigin);
  } catch { /* The opener is gone or elsewhere. */ }
  try {
    if (!Channel) return;
    const channel = new Channel(GOOGLE_SIGNIN_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch { /* No channel: the opener's return check still finishes. */ }
}

type OwnWindow = {
  open(url: string, target: string, features: string): unknown;
  location: { replace(url: string): void };
  top?: { location: { replace(url: string): void } } | null;
  document: { visibilityState: string; addEventListener(type: string, listener: () => void): void; removeEventListener(type: string, listener: () => void): void };
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
};
export type GooglePhase = "idle" | "opening" | "signing";
export type OwnDomainHandlers = {
  /** A real (not anonymous) session exists in this browser's cookies. */
  hasSession(): Promise<boolean>;
  /** The post-login steps and the replace to the destination. Resolves once navigation has begun; rejects on failure. */
  complete(next: string, by: string | null): Promise<void>;
  onPhase(phase: GooglePhase): void;
  onError(): void;
};
export type StartResult = "popup" | "redirect" | "not-ready" | "unavailable";

/**
 * Salapi's own Google button on the opener page. `prepare` makes the next attempt ahead of the click; `start` runs
 * inside the click handler with no await before window.open, so the popup keeps the user's activation.
 */
export function createGoogleOwnDomain(
  options: { clientId: string; mode: GoogleMode; ownOrigin: string },
  deps: { win: OwnWindow; storage: KeyStore | null; prepare?: () => Promise<GoogleAttempt>; now?: () => number; Channel?: ChannelConstructor },
  handlers: OwnDomainHandlers,
) {
  const { win, storage } = deps;
  const prepareAttempt = deps.prepare ?? (() => prepareGoogleAttempt());
  const now = deps.now ?? Date.now;
  const Channel = "Channel" in deps ? deps.Channel : defaultChannel();
  let prepared: GoogleAttempt | null = null;
  let current: { state: string; next: string; by: string | null } | null = null;
  let busy = false;
  let disposed = false;
  let generation = 0;

  async function prepare(): Promise<boolean> {
    const mine = ++generation;
    try {
      const attempt = await prepareAttempt();
      if (disposed || mine !== generation) return false;
      prepared = attempt;
      return true;
    } catch { return false; }
  }

  async function finish() {
    const attempt = current;
    if (!attempt || busy || disposed) return;
    current = null;
    busy = true;
    handlers.onPhase("signing");
    try {
      if (!await handlers.hasSession()) throw new Error("No session after Google");
      await handlers.complete(attempt.next, attempt.by);
      // Navigation has begun: stay locked.
    } catch {
      busy = false;
      if (disposed) return;
      handlers.onPhase("idle");
      handlers.onError();
    }
  }

  function signal(type: GoogleSignalType) {
    if (!current || busy) return;
    if (type === "done") { void finish(); return; }
    // Closing Google or saying no is not an error; the popup says what happened.
    current = null;
    if (type === "failed") handlers.onError();
  }

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== options.ownOrigin) return;
    const type = readGoogleSignal(event.data, current?.state ?? null);
    if (type) signal(type);
  };
  // Back from the Google tab without a signal (a dropped channel): once the callback has taken our record and a
  // session is here, finish as the signal would have.
  const onReturn = () => {
    const attempt = current;
    if (!attempt || busy || disposed || win.document.visibilityState === "hidden" || pendingState(storage) === attempt.state) return;
    void handlers.hasSession().then((ok) => { if (ok && current === attempt) void finish(); }).catch(() => {});
  };
  win.addEventListener("message", onMessage as EventListener);
  win.addEventListener("focus", onReturn);
  win.document.addEventListener("visibilitychange", onReturn);
  let channel: ChannelLike | null = null;
  try {
    if (Channel) {
      channel = new Channel(GOOGLE_SIGNIN_CHANNEL);
      channel.onmessage = (event) => {
        if (event.origin && event.origin !== options.ownOrigin) return;
        const type = readGoogleSignal(event.data, current?.state ?? null);
        if (type) signal(type);
      };
    }
  } catch { channel = null; }

  function start(next: string, by: string | null): StartResult {
    if (busy || disposed) return "not-ready";
    const attempt = prepared;
    if (!attempt) return "not-ready";
    prepared = null;
    const url = googleAuthorizeUrl({ clientId: options.clientId, redirectUri: googleCallbackUrl(options.ownOrigin), hashedNonce: attempt.nonce.hashed, state: attempt.state });
    const inviter = by && HANDLE.test(by) ? by : null;
    const record = (mode: GoogleMode) => savePending(storage, { state: attempt.state, raw: attempt.nonce.raw, ts: now(), next, mode, by: inviter });
    if (options.mode === "popup") {
      if (!record("popup")) return "unavailable";
      // Synchronously inside the click: the user's activation lets the popup (a new tab on iPhone) open.
      let popup: unknown = null;
      try { popup = win.open(url, GOOGLE_POPUP_NAME, GOOGLE_POPUP_FEATURES); } catch { popup = null; }
      if (popup) {
        current = { state: attempt.state, next, by: inviter };
        void prepare();
        return "popup";
      }
    }
    // Blocked popup, or the home-screen app: the same attempt full page, back to our callback.
    if (!record("redirect")) return "unavailable";
    busy = true;
    handlers.onPhase("opening");
    // Replace Sign in, so Back from the destination never reopens it. The landing frame hands Google the top window.
    (win.top ?? win).location.replace(url);
    return "redirect";
  }

  return {
    prepare,
    start,
    /** Test seam: what a 'done' signal or the return check runs. */
    finish,
    dispose() {
      disposed = true;
      generation++;
      win.removeEventListener("message", onMessage as EventListener);
      win.removeEventListener("focus", onReturn);
      win.document.removeEventListener("visibilitychange", onReturn);
      try { channel?.close(); } catch { /* Already closed. */ }
    },
  };
}
