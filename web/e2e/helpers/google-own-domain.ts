import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, type BrowserContext, type Page } from "@playwright/test";

// Salapi's own Google button (owner guide, Option B) against a mocked accounts.google.com, a mocked Auth origin and
// mocked post-login Server Actions; nothing reaches Google or Supabase. The dev/CI harness (`salapi_e2e_google=1` with
// `salapi_e2e_google_own=1`, lib/server/e2eHarness) lets this local origin stand in for https://salapi.app.

export const CLIENT_ID = "000000000000-e2eharnessclient00000000000000000.apps.googleusercontent.com";
export const AUTH_ORIGIN = "https://e2e-harness.supabase.co";
export const TOKEN = "mock-google-id-token-for-own-domain-e2e";
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
/** lib/auth/google-own-domain: the attempt kept across the trip to Google, and a popup's one-time result. */
export const PENDING_KEY = "salapi.google-signin.pending.v1";
export const RESULT_KEY = "salapi.google-signin.result.v1";

// Google's account chooser as far as Salapi uses it: on a press it sends the browser to redirect_uri with the answer in
// the fragment, as Google's implicit flow does.
const MOCK_GOOGLE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mock Google</title></head><body>
<button id="choose" type="button">Mock Google: choose account</button>
<button id="deny" type="button">Mock Google: cancel</button>
<script>
  const request = new URLSearchParams(location.search);
  const answer = (values) => location.assign(request.get("redirect_uri") + "#" + new URLSearchParams({ state: request.get("state") || "", ...values, authuser: "0", prompt: "consent" }));
  document.getElementById("choose").onclick = () => answer({ id_token: ${JSON.stringify(TOKEN)} });
  document.getElementById("deny").onclick = () => answer({ error: "access_denied" });
</script></body></html>`;

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

type TokenRequest = { url: string; body: { provider?: string; id_token?: string; nonce?: string } };
export type HarnessOptions = {
  /** Server Action results by exported name. */
  answers?: Record<string, unknown>;
  /** A Cross-Origin-Opener-Policy on the mocked Google page (one that cuts the popup off from Sign in). */
  googleCoop?: string;
};

/**
 * Turns the harness on for every page of the context (the Google tab too) and mocks Google, Auth and Server Actions.
 * With the harness cookie, proxy.ts sends production's Google headers, COOP included: the callback, which keeps it,
 * lands in its own browsing context group and reports back over BroadcastChannel as on salapi.app.
 */
export async function harness(context: BrowserContext, baseURL: string, { answers = {}, googleCoop }: HarnessOptions = {}) {
  const origin = new URL(baseURL).origin;
  await context.addCookies([
    { name: "salapi_e2e_google", value: "1", url: baseURL },
    { name: "salapi_e2e_google_own", value: "1", url: baseURL },
  ]);
  const google: string[] = [];
  await context.route("https://accounts.google.com/**", route => {
    const url = route.request().url();
    google.push(url);
    return new URL(url).pathname === "/o/oauth2/v2/auth"
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: MOCK_GOOGLE, headers: googleCoop ? { "cross-origin-opener-policy": googleCoop } : {} })
      : route.fulfill({ status: 404, body: "" });
  });
  const tokens: TokenRequest[] = [];
  const cors = { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS" };
  await context.route(`${AUTH_ORIGIN}/**`, async route => {
    const request = route.request();
    // WebKit does not let "*" cover Authorization: name the headers the client asked for.
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...cors,
      "access-control-allow-headers": request.headers()["access-control-request-headers"] ?? "authorization, apikey, content-type, x-client-info, x-supabase-api-version" } });
    if (new URL(request.url()).pathname !== "/auth/v1/token") return route.fulfill({ status: 404, headers: cors, json: {} });
    tokens.push({ url: request.url(), body: request.postDataJSON() });
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ headers: cors, json: {
      access_token: "mock-access-token", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "mock-refresh-token",
      user: { id: "00000000-0000-4000-8000-0000000000e3", aud: "authenticated", role: "authenticated", email: "e2e@example.invalid",
        app_metadata: { provider: "google" }, user_metadata: {}, is_anonymous: false, created_at: "2026-12-04T00:00:00Z" },
    } });
  });
  // Registered last, so it sees every request first and passes everything but Server Actions on.
  const actions: { name: string; body: string }[] = [];
  await context.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    actions.push({ name, body: request.postData() ?? "" });
    const result = Object.hasOwn(answers, name) ? answers[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  // The callback's own URL once its document has parsed, and whether it still had an opener, in whichever tab it opens.
  const callbackUrls: string[] = [];
  const callbackOpeners: boolean[] = [];
  await context.exposeBinding("__e2eCallbackUrl", (_source, href: string, opener: boolean) => { callbackUrls.push(href); callbackOpeners.push(opener); });
  await context.addInitScript(() => {
    if (location.pathname !== "/auth/google/callback") return;
    document.addEventListener("DOMContentLoaded", () => (window as unknown as { __e2eCallbackUrl(href: string, opener: boolean): void }).__e2eCallbackUrl(location.href, !!window.opener));
  });
  return { google, tokens, actions, callbackUrls, callbackOpeners };
}

/**
 * Every window.open call in any document of the context, and every page opened after this call (the test's own page
 * is already open). On iOS Google must run full page in the same tab: both stay empty.
 */
export async function watchTabs(context: BrowserContext) {
  const tabs = { opened: [] as string[], pages: 0 };
  context.on("page", () => { tabs.pages++; });
  await context.exposeBinding("__e2eWindowOpen", (_source, url: string) => { tabs.opened.push(url); });
  await context.addInitScript(() => {
    const open = window.open.bind(window);
    window.open = (url?: string | URL, target?: string, features?: string) => {
      void (window as unknown as { __e2eWindowOpen(url: string): Promise<void> }).__e2eWindowOpen(String(url ?? ""));
      return open(url, target, features);
    };
  });
  return tabs;
}

/** A JWT-shaped token: the sheet passes nothing else on. */
export const SHEET_TOKEN = "mock-sheet.id-token.for-own-domain-e2e";
export type SheetCall = { context: string; mode: string; mediation: string; providers: { configURL: string; clientId: string; nonce: string; params: Record<string, string> }[] };

/**
 * Chrome's sheet as Sign in sees it: Google Chrome's brand (Playwright's Chromium has only "Chromium") and FedCM with
 * active mode, answering each request in turn with a token, a close (Chrome's NetworkError, after a person's 1.2 s) or
 * "refuse" (NetworkError at once, as a Chromium fork without Google's sheet answers), or "never" (no sheet and no answer
 * until the page lets go). Requests and errors sent to
 * window.reportError (the page error log) are recorded here, so they survive the page leaving for the destination.
 * Each document gets the same answers from the start.
 */
export async function chromeSheet(context: BrowserContext, answers: string[]) {
  const log = { calls: [] as SheetCall[], reported: [] as string[] };
  await context.exposeBinding("__e2eSheet", (_source, kind: "call" | "report", value: string) => {
    if (kind === "call") log.calls.push(JSON.parse(value)); else log.reported.push(value);
  });
  await context.addInitScript((queue: string[]) => {
    const send = (window as unknown as { __e2eSheet(kind: string, value: string): Promise<void> }).__e2eSheet;
    window.reportError = (error: unknown) => { void send("report", error instanceof Error ? error.message : String(error)); };
    Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { brands: [{ brand: "Google Chrome", version: "143" }, { brand: "Chromium", version: "143" }], mobile: false, platform: "Windows" } });
    Object.defineProperty(navigator.credentials, "get", { configurable: true, value(options: { mediation?: string; identity?: { mode?: string; providers?: unknown[] } }) {
      const identity = options?.identity;
      void identity?.mode; // Chrome reads it where it supports active mode.
      if (!identity?.providers) return Promise.reject(new TypeError("providers required"));
      void send("call", JSON.stringify({ ...identity, mediation: options.mediation }));
      const answer = queue.shift() ?? "close";
      const networkError = () => new DOMException("Error retrieving a token.", "NetworkError");
      if (answer === "refuse") return Promise.reject(networkError());
      if (answer === "never") return new Promise((_, reject) => (options as CredentialRequestOptions).signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      if (answer === "close") return new Promise((_, reject) => setTimeout(() => reject(networkError()), 1_200));
      return Promise.resolve({ token: answer });
    } });
  }, answers);
  return log;
}
export const sheetButton = (page: Page) => page.locator('[data-google-signin="sheet"]').getByRole("button", { name: "Continue with Google" });
export const SHEET_AGAIN = "Google's account list closed. Tap Continue with Google to choose an account again.";
export const SHEET_PAGE = "Google's account list closed or didn't finish. Tap Continue with Google again to continue on Google's page.";

export const ownButton = (page: Page) => page.locator('[data-google-signin="own"]').getByRole("button", { name: "Continue with Google" });

export function expectGoogleRequest(url: string, origin: string) {
  const request = new URL(url);
  expect(`${request.origin}${request.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect([...request.searchParams.keys()]).toEqual(["client_id", "redirect_uri", "response_type", "scope", "nonce", "state", "prompt"]);
  expect(Object.fromEntries(request.searchParams)).toMatchObject({
    client_id: CLIENT_ID, redirect_uri: `${origin}/auth/google/callback`, response_type: "id_token", scope: "openid email profile", prompt: "select_account",
  });
  expect(request.searchParams.get("nonce")).toMatch(/^[0-9a-f]{64}$/);
  expect(request.searchParams.get("state")).toMatch(/^[0-9a-f]{32}$/);
  return request.searchParams;
}

export const localTarget = (baseURL: string | undefined) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname);
