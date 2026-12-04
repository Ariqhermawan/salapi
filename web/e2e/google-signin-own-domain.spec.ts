import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";

// Salapi's own Google button (owner guide, Option B) on an iPhone 15 in WebKit: Google's chooser names our domain and
// sends the browser back to /auth/google/callback with an ID token in the fragment. accounts.google.com, the Auth
// token endpoint and the post-login Server Action are mocked; nothing reaches Google or Supabase. The dev/CI harness
// (`salapi_e2e_google=1` with `salapi_e2e_google_own=1`, lib/server/e2eHarness) lets this local origin stand in for
// https://salapi.app.
// The app's service worker would carry the page's fetches past Playwright's routes in WebKit (the Auth call then
// goes to the real network); blocking it keeps every mocked request inside the test.
test.use({ ...devices["iPhone 15"], serviceWorkers: "block" });

const CLIENT_ID = "000000000000-e2eharnessclient00000000000000000.apps.googleusercontent.com";
const AUTH_ORIGIN = "https://e2e-harness.supabase.co";
const TOKEN = "mock-google-id-token-for-own-domain-e2e";
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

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

/** Turns the harness on for every page of the context (the Google tab too) and mocks Google, Auth and Server Actions. */
async function harness(context: BrowserContext, baseURL: string, answers: Record<string, unknown> = {}) {
  await context.addCookies([
    { name: "salapi_e2e_google", value: "1", url: baseURL },
    { name: "salapi_e2e_google_own", value: "1", url: baseURL },
  ]);
  const google: string[] = [];
  await context.route("https://accounts.google.com/**", route => {
    const url = route.request().url();
    google.push(url);
    return new URL(url).pathname === "/o/oauth2/v2/auth"
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: MOCK_GOOGLE })
      : route.fulfill({ status: 404, body: "" });
  });
  const tokens: TokenRequest[] = [];
  const cors = { "access-control-allow-origin": new URL(baseURL).origin, "access-control-allow-methods": "GET, POST, OPTIONS" };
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
  // The callback's own URL once its document has parsed, in whichever tab it opens.
  const callbackUrls: string[] = [];
  await context.exposeBinding("__e2eCallbackUrl", (_source, href: string) => { callbackUrls.push(href); });
  await context.addInitScript(() => {
    if (location.pathname !== "/auth/google/callback") return;
    document.addEventListener("DOMContentLoaded", () => (window as unknown as { __e2eCallbackUrl(href: string): void }).__e2eCallbackUrl(location.href));
  });
  return { google, tokens, actions, callbackUrls };
}

const ownButton = (page: Page) => page.locator('[data-google-signin="own"]').getByRole("button", { name: "Continue with Google" });

function expectGoogleRequest(url: string, origin: string) {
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

test.beforeEach(async ({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The sign-in harness runs only on a local dev or CI server");
});

test("iPhone Safari tab: Google opens in a new tab that signs in, reports and closes, and Sign in goes on to the destination", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mocks = await harness(context, baseURL!, { completeGoogleSignIn: { ok: true, destination: "/privacy" } });
  const urls: string[] = [];
  context.on("request", request => urls.push(request.url()));
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  await expect(ownButton(page)).toBeEnabled();
  // No GIS script on iPhone: the own button is the control.
  expect(urls.filter(url => url.includes("accounts.google.com/gsi"))).toEqual([]);

  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  const choose = popup.getByRole("button", { name: "Mock Google: choose account" });
  await expect(choose).toBeVisible();
  const params = expectGoogleRequest(popup.url(), origin);
  // The Sign in page stays where it is while Google is open.
  await expect(page).toHaveURL(/\/signin\?next=%2Flearn$/);

  const closed = popup.waitForEvent("close");
  await choose.click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);

  expect(mocks.tokens).toHaveLength(1);
  expect(new URL(mocks.tokens[0].url).searchParams.get("grant_type")).toBe("id_token");
  expect(mocks.tokens[0].body).toMatchObject({ provider: "google", id_token: TOKEN });
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  expect(mocks.actions[0].body).not.toContain(TOKEN);
  // The token was in the callback's address bar only until its <head> ran, and never in a request.
  expect(mocks.callbackUrls).toEqual([`${origin}/auth/google/callback`]);
  expect(urls.filter(url => url.includes(TOKEN))).toEqual([]);
  expect(page.url()).not.toContain(TOKEN);
  // Sign in was replaced: Back returns to where it was opened from.
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});

test("iPhone Safari tab: cancelling at Google closes the tab quietly and Sign in stays usable", async ({ page, context, baseURL }) => {
  const mocks = await harness(context, baseURL!);
  await page.goto("/signin?next=%2Flearn");
  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Mock Google: cancel" }).click();
  await closed;
  await expect(page).toHaveURL(/\/signin\?next=%2Flearn$/);
  await expect(page.locator("#app-content").getByRole("alert")).toHaveCount(0);
  await expect(ownButton(page)).toBeEnabled();
  expect(mocks.tokens).toEqual([]);
  expect(mocks.actions).toEqual([]);
});

test.describe("iOS home-screen app", () => {
  test.beforeEach(async ({ context }) => {
    // Safari's standalone flag, as on a home-screen app: a popup there would open in Safari's separate storage.
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { configurable: true, get: () => true }));
  });

  test("goes to Google full page and back; the destination replaces the callback and Back never shows the token", async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const mocks = await harness(context, baseURL!, { completeGoogleSignIn: { ok: true, destination: "/privacy" } });
    let popups = 0;
    context.on("page", () => popups++);
    await page.goto("/terms");
    await page.goto("/signin?next=%2Flearn");
    await ownButton(page).click();
    await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    const params = expectGoogleRequest(page.url(), origin);

    await page.getByRole("button", { name: "Mock Google: choose account" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    expect(popups).toBe(0);
    expect(mocks.tokens).toHaveLength(1);
    expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
    expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
    expect(mocks.actions[0].body).toContain("/learn");
    expect(mocks.actions[0].body).not.toContain(TOKEN);
    expect(mocks.callbackUrls).toEqual([`${origin}/auth/google/callback`]);
    expect(page.url()).not.toContain(TOKEN);

    // Back goes to Google's chooser (where Sign in was), never to the callback with its token, then to where Sign in
    // was opened from.
    await page.goBack();
    await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
    expect(page.url()).not.toContain(TOKEN);
    await page.goBack();
    await expect(page).toHaveURL(/\/terms$/);
  });

  test("cancelling at Google returns quietly to Sign in", async ({ page, context, baseURL }) => {
    const mocks = await harness(context, baseURL!);
    await page.goto("/signin?next=%2Flearn");
    await ownButton(page).click();
    await page.getByRole("button", { name: "Mock Google: cancel" }).click();
    await expect(page).toHaveURL(/\/signin\?next=%2Flearn$/);
    await expect(page.locator("#app-content").getByRole("alert")).toHaveCount(0);
    await expect(ownButton(page)).toBeEnabled();
    expect(mocks.tokens).toEqual([]);
    expect(mocks.actions).toEqual([]);
  });
});

test("a callback this browser did not start is refused without signing in", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mocks = await harness(context, baseURL!);
  await page.goto(`/auth/google/callback#${new URLSearchParams({ state: "f".repeat(32), id_token: TOKEN })}`);
  const main = page.locator("#app-content");
  await expect(main.getByRole("alert")).toHaveText("This sign-in request wasn't recognized. Start again from Salapi.");
  await expect(main.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/signin");
  expect(page.url()).toBe(`${origin}/auth/google/callback`);
  await expect(page.locator("body")).not.toContainText(TOKEN);
  expect(mocks.tokens).toEqual([]);
  expect(mocks.actions).toEqual([]);
  // Never indexed, never a referrer.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
});
