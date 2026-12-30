// Google Analytics 4 (gtag.js), the Meta Pixel (fbevents.js) and the X Pixel (uwt.js), behind one helper.
//
// Off unless NEXT_PUBLIC_GA_MEASUREMENT_ID / NEXT_PUBLIC_META_PIXEL_ID / NEXT_PUBLIC_X_PIXEL_ID is set: with none,
// nothing loads and no request leaves the browser. Also off in the local preview (its data is a demo, never a result).
//
// Privacy, by construction (GA and Meta; for X see the last point):
//   - Page views carry a path only: no hash, and the segments that name a person or a transaction (usernames,
//     receipts, tx hashes, invite codes, rooms…) are replaced with ":id". /admin and /auth/* are never tracked. GA's
//     page_location, page_referrer and page_title are always set to that sanitized path. The one part of a query
//     kept is the ad and campaign parameters (CAMPAIGN_KEYS: UTM tags and the Google, Meta and X click ids, with
//     id-like values), so an ad click is credited to its ad; every other query parameter is dropped.
//   - Events take only the allowlisted parameters below (value, currency, asset, method). No email, username,
//     wallet address, user id, tx hash or cause id is ever passed.
//   - GA: Google Signals and ad personalization off. The Google tag always sends one page_view when it starts
//     (Enhanced measurement "Page loads" is locked on in GA admin, and `send_page_view: false` does not stop it), with
//     the page fields set before its "js" command; everything after that, including Enhanced measurement events,
//     uses the fields from the latest "set". So the sanitized page is set before "js": that automatic hit is the
//     first page view, and each later client navigation sends one page_view here.
//   - Meta: no advanced matching, autoConfig (automatic button/metadata collection) off, its own history-change
//     PageView off. fbevents.js reads the address bar itself, so a Meta event is never sent while the address bar
//     holds a hash, a personal segment or any query parameter besides the campaign ones: it waits for the next page
//     view at a clean address.
//   - X: no email or phone (user parameters) is ever passed, and events take only value and currency. uwt.js cannot
//     be held like fbevents.js: it sends the full address bar with every request, including its own automatic events
//     (seen Dec 2026: `auto_long_site_dwell`, on its own timer). So X receives the full URL of the pages a visitor
//     opens, query and personal segments included. Owner decision (Ariq, 2026-12-09), taken knowing this.
//   - NEXT_PUBLIC_ANALYTICS_CONSENT_MODE=denied-until-consent loads nothing until grantAnalyticsConsent() is called.

import { READY_PATH } from "./ready-path.ts";

export type ConsentMode = "granted" | "denied-until-consent";
export type AnalyticsConfig = {
  gaId: string; pixelId: string; consentMode: ConsentMode;
  /** The X Pixel id, and the X event id ("tw-<pixel>-<event>", created in X Events Manager) of each conversion. */
  xPixelId?: string; xEvents?: Partial<Record<AnalyticsEvent, string>>;
};

/** The four conversions. Each fires only after the outcome is confirmed (a confirmed Testnet tx or a server ok). */
export type AnalyticsEvent = "sign_up" | "donate" | "create_cause" | "send";
export type AnalyticsParams = { value?: number; currency?: "USD"; asset?: "USDC" | "XLM"; method?: string };

const GA_ID = /^G-[A-Z0-9]{4,20}$/;
const PIXEL_ID = /^\d{6,20}$/;
export const X_PIXEL_ID = /^[a-z0-9]{4,12}$/;
const EVENTS: readonly AnalyticsEvent[] = ["sign_up", "donate", "create_cause", "send"];

/** "sign_up=tw-abc12-def34,donate=tw-abc12-ghi56": each conversion's X event id, of this pixel only. */
function xEventIds(pixelId: string, list = ""): Partial<Record<AnalyticsEvent, string>> {
  const events: Partial<Record<AnalyticsEvent, string>> = {};
  for (const pair of list.split(",")) {
    const [name, id] = pair.split("=").map(part => part.trim());
    if (EVENTS.includes(name as AnalyticsEvent) && new RegExp(`^tw-${pixelId}-[a-z0-9]{4,12}$`).test(id ?? "")) {
      events[name as AnalyticsEvent] = id;
    }
  }
  return events;
}

export function analyticsConfig(env: {
  ga?: string; pixel?: string; x?: string; xEvents?: string; consent?: string; localPreview?: boolean;
}): AnalyticsConfig | null {
  if (env.localPreview) return null;
  const gaId = (env.ga ?? "").trim();
  const pixelId = (env.pixel ?? "").trim();
  const xPixelId = (env.x ?? "").trim();
  const config: AnalyticsConfig = {
    gaId: GA_ID.test(gaId) ? gaId : "",
    pixelId: PIXEL_ID.test(pixelId) ? pixelId : "",
    // Unset means granted (GA consent mode v2 defaults); any other value fails closed.
    consentMode: !env.consent?.trim() || env.consent.trim() === "granted" ? "granted" : "denied-until-consent",
    ...(X_PIXEL_ID.test(xPixelId) ? { xPixelId, xEvents: xEventIds(xPixelId, env.xEvents) } : {}),
  };
  return config.gaId || config.pixelId || config.xPixelId ? config : null;
}

// Literal process.env reads, so Next inlines them into the client bundle at build time.
export const ANALYTICS = analyticsConfig({
  ga: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
  pixel: process.env.NEXT_PUBLIC_META_PIXEL_ID,
  x: process.env.NEXT_PUBLIC_X_PIXEL_ID,
  xEvents: process.env.NEXT_PUBLIC_X_EVENT_IDS,
  consent: process.env.NEXT_PUBLIC_ANALYTICS_CONSENT_MODE,
  localPreview: process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1",
});

export const GA_SCRIPT_SRC = (id: string) => `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
export const META_SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";
export const X_SCRIPT_SRC = "https://static.ads-twitter.com/uwt.js";

/**
 * Ad and campaign parameters: UTM tags, Google's click ids (gclid, gbraid, wbraid), Meta's fbclid and X's twclid. The
 * landing page passes the same list on to the app (public/landing/landing.js; analytics.test checks they match).
 */
export const CAMPAIGN_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
  "gclid", "gbraid", "wbraid", "fbclid", "twclid"];
/** An id-like value: no "@", "/", "%" or other punctuation that could carry an address or a path. */
const CAMPAIGN_VALUE = /^[\w .~+-]{1,200}$/;

/**
 * The ad and campaign parameters of a query, as "?key=value&…" ("" when there are none), and whether they are all the
 * query holds (`only`): a page view may then go to a pixel that reads the address bar itself.
 */
export function campaignQuery(search: string): { query: string; only: boolean } {
  const kept = new URLSearchParams();
  let only = true;
  for (const [key, value] of new URLSearchParams(search)) {
    if (CAMPAIGN_KEYS.includes(key) && CAMPAIGN_VALUE.test(value)) kept.append(key, value);
    else only = false;
  }
  const query = kept.toString();
  return { query: query ? "?" + query : "", only };
}

/**
 * Route rules for dynamic segments, matched by their literal segments. "k" keeps a public segment (a cause, a category,
 * a Learn topic, a top-up method), "r*" replaces it and every later segment with ":id". Literal segments are kept. A
 * segment past the rule, or on a route not listed, is kept unless it looks like an id (see `looksPersonal`).
 */
const ROUTES: string[][] = [
  ["activity", "r*"], ["tx", "r*"], ["r", "r*"], ["organizer", "r*"], ["manage", "r*"],
  ["arisan", "funding", "r*"], ["arisan", "scheduled", "r*"],
  ["create", "live", "r*"], ["send", "success", "r*"], ["topup", "success", "r*"], ["withdraw", "success", "r*"], ["topup", "order", "r*"], ["withdraw", "order", "r*"],
  ["vault", "success", "r*"], ["vaults", "rooms", "r*"], ["vaults", "sample", "r*"], ["you", "verify", "preview", "r*"],
  ["topup", "k", "r*"], ["donate", "k"], ["cause", "k"], ["cause-v1", "k"], ["cause-v2", "k"], ["campaign", "k"],
  ["ngo", "k"], ["circles", "k"], ["causes", "k"], ["learn", "k"],
];
const ARISAN_STATIC = new Set(["funding", "join", "new", "preview", "scheduled", "upfront"]);

/** An id-like segment: an @handle or encoded text, something long, or a mix of letters and digits. */
function looksPersonal(segment: string): boolean {
  return /[@%.]/.test(segment) || segment.length >= 20 || (/\d/.test(segment) && segment.length >= 6);
}

/**
 * The path a page view reports, or null for a page that is never tracked (admin, auth callbacks, the empty page Quick
 * donate's frame waits on, which nobody opened: lib/ui/ready-frame.ts). The query string and
 * hash are always dropped.
 */
export function sanitizePath(input: string): string | null {
  const pathname = input.split(/[?#]/)[0] || "/";
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] === "admin" || segments[0] === "auth" || segments[0] === "api" || pathname === READY_PATH) return null;
  // /arisan/<room> is a private room; /arisan/new and the other literal screens are not.
  if (segments[0] === "arisan" && segments[1] && !ARISAN_STATIC.has(segments[1])) return "/arisan/:id";
  const rule = ROUTES.find(parts => parts.every((part, index) => part === "k" || part === "r*" || segments[index] === part)
    && segments.length >= parts.filter(part => part !== "r*").length);
  const restAt = rule ? rule.indexOf("r*") : -1;
  const out = segments.map((segment, index) => {
    if (restAt >= 0 && index >= restAt) return ":id";
    const part = rule?.[index];
    if (part === "k") return /[@%]/.test(segment) || segment.length > 64 ? ":id" : segment;
    if (part !== undefined) return segment;
    return looksPersonal(segment) ? ":id" : segment;
  });
  return "/" + out.join("/");
}

/** Only the allowlisted parameters, with types checked. Anything else is dropped. */
export function safeParams(params: AnalyticsParams = {}): AnalyticsParams {
  const out: AnalyticsParams = {};
  if (typeof params.value === "number" && Number.isFinite(params.value) && params.value >= 0) out.value = Math.round(params.value * 100) / 100;
  if (params.currency === "USD" && out.value !== undefined) out.currency = "USD";
  if (params.asset === "USDC" || params.asset === "XLM") out.asset = params.asset;
  if (typeof params.method === "string" && /^[a-z_]{1,24}$/.test(params.method)) out.method = params.method;
  return out;
}

/** A confirmed donation receipt's value: USD for a USDC gift (exact); an XLM gift sends no value (a quote, not a price). */
export function donationParams(receipt: { amountUsd?: unknown; asset?: unknown }): AnalyticsParams {
  if (receipt.asset !== "USDC") return { asset: "XLM" };
  const value = typeof receipt.amountUsd === "string" && /^\d{1,9}(?:\.\d{1,2})?$/.test(receipt.amountUsd) ? Number(receipt.amountUsd) : NaN;
  return Number.isFinite(value) ? { value, currency: "USD", asset: "USDC" } : { asset: "USDC" };
}

const GA_EVENT: Record<AnalyticsEvent, string> = { sign_up: "sign_up", donate: "donate", create_cause: "create_cause", send: "send_money" };
const META_EVENT: Record<AnalyticsEvent, { standard: boolean; name: string }> = {
  sign_up: { standard: true, name: "CompleteRegistration" },
  donate: { standard: true, name: "Donate" },
  create_cause: { standard: true, name: "SubmitApplication" },
  send: { standard: false, name: "SendMoney" },
};

type Fn = (...args: unknown[]) => void;
type FbqStub = Fn & { callMethod?: Fn; queue: unknown[]; push: unknown; loaded: boolean; version: string;
  disablePushState?: boolean; allowDuplicatePageViews?: boolean };
export type AnalyticsWindow = {
  location: { origin: string; pathname: string; search: string; hash: string };
  document: { referrer: string };
  dataLayer?: unknown[];
  gtag?: Fn;
  fbq?: FbqStub;
  _fbq?: FbqStub;
  twq?: Fn & { exe?: Fn; queue: unknown[]; version: string };
  sessionStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
};

export function createAnalytics(config: AnalyticsConfig | null, getWindow: () => AnalyticsWindow | undefined) {
  let consented = config?.consentMode === "granted";
  let started = false;
  let gaStarted = false;
  let lastPath: string | null = null;
  let lastSent: string | null = null;
  const heldMeta: [AnalyticsEvent, AnalyticsParams][] = [];
  /** GA conversions before the first page view: GA starts only with a sanitized page (see startGa). */
  const heldGa: [string, AnalyticsParams][] = [];
  const listeners = new Set<() => void>();

  /** fbevents.js sends the address bar itself: only while it holds no hash, personal segment or non-campaign query. */
  function metaSafe(win: AnalyticsWindow): boolean {
    if (win.location.hash || !campaignQuery(win.location.search).only) return false;
    if (sanitizePath(win.location.pathname) !== win.location.pathname) return false;
    try {
      const ref = win.document.referrer ? new URL(win.document.referrer) : null;
      if (ref && ref.origin === win.location.origin && (!campaignQuery(ref.search).only || ref.hash || sanitizePath(ref.pathname) !== ref.pathname)) return false;
    } catch { return false; }
    return true;
  }

  function sendMeta(win: AnalyticsWindow, event: AnalyticsEvent, params: AnalyticsParams) {
    const { standard, name } = META_EVENT[event];
    const data: Record<string, unknown> = {};
    if (params.value !== undefined && params.currency) { data.value = params.value; data.currency = params.currency; }
    win.fbq?.(standard ? "track" : "trackCustom", name, data);
  }

  /** A confirmed conversion. A no-op when analytics is off or consent is not given. */
  function track(event: AnalyticsEvent, params?: AnalyticsParams) {
    const win = getWindow();
    if (!config || !win || !consented || !start()) return;
    const clean = safeParams(params);
    if (config.gaId) {
      if (gaStarted) win.gtag?.("event", GA_EVENT[event], clean);
      else if (heldGa.length < 10) heldGa.push([GA_EVENT[event], clean]);
    }
    if (config.pixelId) {
      if (metaSafe(win)) sendMeta(win, event, clean);
      else if (heldMeta.length < 10) heldMeta.push([event, clean]);
    }
    const xEvent = config.xEvents?.[event];
    if (xEvent) win.twq?.("event", xEvent, clean.value !== undefined && clean.currency ? { value: clean.value, currency: clean.currency } : {});
  }

  /** `track`, at most once per key in this tab (a reload or a second status check does not count twice). */
  function trackOnce(key: string, event: AnalyticsEvent, params?: AnalyticsParams) {
    const win = getWindow();
    if (!config || !win || !consented) return;
    const storageKey = `salapi.analytics.${event}.${key}`;
    try {
      if (win.sessionStorage?.getItem(storageKey)) return;
      win.sessionStorage?.setItem(storageKey, "1");
    } catch { /* Storage blocked: counted once per screen by the caller. */ }
    track(event, params);
  }

  /**
   * Sets up the gtag queue (no network) at the first tracked page. The Google tag sends its own page_view when it
   * starts, with the page fields set before "js" (a "set" after "js", or page_location in "config", does not reach
   * it, and consent "denied" still sends it as a cookieless ping with the address bar). So `page` is set first, and
   * that automatic hit is this page's one page view.
   */
  function startGa(win: AnalyticsWindow, gaId: string, page: Record<string, string>) {
    gaStarted = true;
    win.dataLayer = win.dataLayer || [];
    const layer = win.dataLayer;
    // gtag.js reads the Arguments object, not an array.
    // eslint-disable-next-line prefer-rest-params
    win.gtag = win.gtag || function gtag() { layer.push(arguments); };
    win.gtag("consent", "default", { analytics_storage: "granted", ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied" });
    win.gtag("set", page);
    win.gtag("js", new Date());
    win.gtag("config", gaId, { allow_google_signals: false, allow_ad_personalization_signals: false });
    for (const [name, params] of heldGa.splice(0)) win.gtag("event", name, params);
  }

  /** Sets up the fbq and twq queues (no network). Returns whether the scripts may load now. */
  function start(): boolean {
    const win = getWindow();
    if (!config || !win || !consented) return false;
    if (started) return true;
    started = true;
    if (config.pixelId && !win.fbq) {
      const fbq = ((...args: unknown[]) => {
        if (fbq.callMethod) fbq.callMethod(...args); else fbq.queue.push(args);
      }) as FbqStub;
      fbq.push = fbq; fbq.loaded = true; fbq.version = "2.0"; fbq.queue = [];
      // Page views come from pageView() only (once per navigation, at a clean address): fbevents' own history
      // listener is off, and its "same page" filter would drop a return visit that pageView() already counts once.
      fbq.disablePushState = true;
      fbq.allowDuplicatePageViews = true;
      win.fbq = fbq;
      if (!win._fbq) win._fbq = fbq;
      fbq("set", "autoConfig", false, config.pixelId);
      fbq("init", config.pixelId);
    }
    if (config.xPixelId && !win.twq) {
      // X's base code: queued until uwt.js loads. "config" is X's Site Visit (and Landing Page View after an ad
      // click: uwt.js reads twclid from the address bar, then from its first-party cookie).
      // ponytail: one Site Visit per page load; client navigations are not sent to X (uwt.js has no history
      // listener). Send a "Page view" X event from pageView() if X ever needs every screen.
      const twq = ((...args: unknown[]) => {
        if (twq.exe) twq.exe(...args); else twq.queue.push(args);
      }) as NonNullable<AnalyticsWindow["twq"]>;
      twq.version = "1.1"; twq.queue = [];
      win.twq = twq;
      twq("config", config.xPixelId);
    }
    return true;
  }

  return {
    enabled: config !== null,
    config,
    start,
    /** For a future consent UI (decision for Ariq); a no-op in `granted` mode. */
    grantConsent() {
      if (!config || consented) return;
      consented = true;
      listeners.forEach(listener => listener());
    },
    onConsent(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** One page view per client navigation to a new tracked path. Returns whether the scripts may load. */
    pageView(pathname: string): boolean {
      const win = getWindow();
      if (!config || !win || !consented) return false;
      const path = sanitizePath(pathname);
      if (path === null) { lastPath = null; return started; }
      if (path === lastPath) return started;
      if (!start()) return false;
      let referrer = lastSent ? win.location.origin + lastSent : "";
      if (!referrer && win.document.referrer) {
        try {
          const ref = new URL(win.document.referrer);
          referrer = ref.origin === win.location.origin ? ref.origin + (sanitizePath(ref.pathname) ?? "/") : ref.origin + "/";
        } catch { referrer = ""; }
      }
      lastPath = path; lastSent = path;
      if (config.gaId) {
        const campaign = campaignQuery(win.location.search).query;
        const page = { page_location: win.location.origin + path + campaign, page_referrer: referrer, page_title: path };
        if (!gaStarted) startGa(win, config.gaId, page);
        else {
          win.gtag?.("set", page);
          win.gtag?.("event", "page_view", page);
        }
      }
      if (config.pixelId && metaSafe(win)) {
        win.fbq?.("track", "PageView");
        for (const [event, params] of heldMeta.splice(0)) sendMeta(win, event, params);
      }
      return true;
    },
    /** Whether fbevents.js may be added now: it reads the address bar when it arrives. */
    metaMayRead(): boolean {
      const win = getWindow();
      return Boolean(win && metaSafe(win));
    },
    track,
    trackOnce,
    /**
     * A submission from this tab still settling on Stellar: `trackExpected` counts it once it is confirmed. An old
     * receipt opened later (no mark in this tab) is never counted as a new conversion.
     */
    expect(key: string, event: AnalyticsEvent) {
      if (!config) return;
      try { getWindow()?.sessionStorage?.setItem(`salapi.analytics.expect.${event}.${key}`, "1"); } catch { /* Not counted. */ }
    },
    trackExpected(key: string, event: AnalyticsEvent, params?: AnalyticsParams) {
      const win = getWindow();
      if (!config || !win) return;
      const storageKey = `salapi.analytics.expect.${event}.${key}`;
      try {
        if (!win.sessionStorage?.getItem(storageKey)) return;
        win.sessionStorage.removeItem(storageKey);
      } catch { return; }
      trackOnce(key, event, params);
    },
  };
}

export const analytics = createAnalytics(ANALYTICS, () =>
  typeof window === "undefined" ? undefined : window as unknown as AnalyticsWindow);

export const track = (event: AnalyticsEvent, params?: AnalyticsParams) => analytics.track(event, params);
export const trackOnce = (key: string, event: AnalyticsEvent, params?: AnalyticsParams) => analytics.trackOnce(key, event, params);
export const expectConversion = (key: string, event: AnalyticsEvent) => analytics.expect(key, event);
export const trackExpected = (key: string, event: AnalyticsEvent, params?: AnalyticsParams) => analytics.trackExpected(key, event, params);
export const grantAnalyticsConsent = () => analytics.grantConsent();
