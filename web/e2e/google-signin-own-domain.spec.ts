import { devices, expect, test } from "@playwright/test";
import { PENDING_KEY, RESULT_KEY, TOKEN, expectGoogleRequest, harness, localTarget, ownButton, sha256, watchTabs } from "./helpers/google-own-domain";

// Salapi's own Google button (owner guide, Option B) on an iPhone 15 in WebKit: Google's chooser names our domain and
// sends the browser back to /auth/google/callback with an ID token in the fragment. On iOS this runs full page in the
// same tab (never a popup tab, which iOS will not let close itself and which leaves Sign in waiting in the background):
// Sign in → Google → the callback signs in, runs the post-login steps and replaces itself with the destination.
// accounts.google.com, the Auth token endpoint and the post-login Server Action are mocked (e2e/helpers/google-own-domain);
// nothing reaches Google or Supabase. The app's service worker would carry the page's fetches past Playwright's routes
// in WebKit (the Auth call then goes to the real network); blocking it keeps every mocked request inside the test.
// The desktop popup flow is covered by google-signin-own-domain-desktop(-safari).spec.ts.
test.use({ ...devices["iPhone 15"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

test("iPhone Safari tab: Google opens full page in the same tab, the callback signs in and lands on the destination; Back never shows the callback or the token", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const tabs = await watchTabs(context);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  const urls: string[] = [];
  context.on("request", request => urls.push(request.url()));
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  await expect(ownButton(page)).toBeEnabled();
  // No GIS script on iPhone: the own button is the control.
  expect(urls.filter(url => url.includes("accounts.google.com/gsi"))).toEqual([]);

  await ownButton(page).click();
  // Same tab: Google replaces Sign in. No popup, no new tab.
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  const params = expectGoogleRequest(page.url(), origin);
  expect(tabs.opened).toEqual([]);

  await page.getByRole("button", { name: "Mock Google: choose account" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(tabs.opened).toEqual([]);
  expect(tabs.pages).toBe(0);

  // Signed in: the attempt stored before Google (state, raw nonce, next) was still in localStorage when Google sent this
  // tab back, so the callback exchanged the token with the raw nonce, then ran the post-login steps for `next`.
  expect(mocks.tokens).toHaveLength(1);
  expect(new URL(mocks.tokens[0].url).searchParams.get("grant_type")).toBe("id_token");
  expect(mocks.tokens[0].body).toMatchObject({ provider: "google", id_token: TOKEN });
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  expect(mocks.actions[0].body).not.toContain(TOKEN);
  expect((await context.cookies()).some(cookie => cookie.name.startsWith("sb-e2e-harness-auth-token"))).toBe(true);
  // One attempt, one record; nothing was left for a Sign in tab (there is none).
  expect(await page.evaluate(([pending, result]) => [localStorage.getItem(pending), localStorage.getItem(result)], [PENDING_KEY, RESULT_KEY])).toEqual([null, null]);
  // The token was in the callback's address bar only until its <head> ran, and never in a request.
  expect(mocks.callbackUrls).toEqual([`${origin}/auth/google/callback`]);
  expect(mocks.callbackOpeners).toEqual([false]);
  expect(urls.filter(url => url.includes(TOKEN))).toEqual([]);
  expect(page.url()).not.toContain(TOKEN);

  // The destination replaced the callback, and Google replaced Sign in: Back goes to Google's chooser (no token in its
  // URL), never to the callback, then to where Sign in was opened from.
  await page.goBack();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  expect(page.url()).not.toContain(TOKEN);
  expect(page.url()).not.toContain("/auth/google/callback#");
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
  expect(mocks.tokens).toHaveLength(1);
  expect(mocks.actions).toHaveLength(1);
});

// Every iOS browser is WebKit: Chrome, Firefox and Edge for iOS name themselves, and an iPad (or an iPhone asking for
// the desktop site) says Macintosh but has touch points.
for (const [name, userAgent, touchPoints] of [
  ["Chrome on iPhone (CriOS)", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1", null],
  ["Firefox on iPhone (FxiOS)", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15", null],
  ["iPad Safari asking for the desktop site", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", 5],
] as const) {
  test.describe(name, () => {
    test.use({ userAgent });

    test("goes to Google full page in the same tab and lands on the destination signed in", async ({ page, context, baseURL }) => {
      if (touchPoints) await context.addInitScript(points => Object.defineProperty(Navigator.prototype, "maxTouchPoints", { configurable: true, get: () => points }), touchPoints);
      const origin = new URL(baseURL!).origin;
      const tabs = await watchTabs(context);
      const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
      await page.goto("/terms");
      await page.goto("/signin?next=%2Flearn");
      await ownButton(page).click();
      await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
      expectGoogleRequest(page.url(), origin);
      await page.getByRole("button", { name: "Mock Google: choose account" }).click();
      await expect(page).toHaveURL(/\/privacy$/);
      expect(tabs.opened).toEqual([]);
      expect(tabs.pages).toBe(0);
      expect(mocks.tokens).toHaveLength(1);
      expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
      expect(mocks.actions[0].body).toContain("/learn");
      await page.goBack();
      await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
      expect(page.url()).not.toContain(TOKEN);
    });
  });
}

test("iPhone Safari tab: cancelling at Google returns quietly to Sign in in the same tab", async ({ page, context, baseURL }) => {
  const tabs = await watchTabs(context);
  const mocks = await harness(context, baseURL!);
  await page.goto("/signin?next=%2Flearn");
  await ownButton(page).click();
  await page.getByRole("button", { name: "Mock Google: cancel" }).click();
  await expect(page).toHaveURL(/\/signin\?next=%2Flearn$/);
  await expect(page.locator("#app-content").getByRole("alert")).toHaveCount(0);
  await expect(ownButton(page)).toBeEnabled();
  expect(tabs.opened).toEqual([]);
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
    const tabs = await watchTabs(context);
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
    await page.goto("/terms");
    await page.goto("/signin?next=%2Flearn");
    await ownButton(page).click();
    await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    const params = expectGoogleRequest(page.url(), origin);

    await page.getByRole("button", { name: "Mock Google: choose account" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    expect(tabs.opened).toEqual([]);
    expect(tabs.pages).toBe(0);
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

test("a callback this browser did not start is refused without signing in, and Back never reopens it", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mocks = await harness(context, baseURL!);
  await page.goto("/terms");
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
  // "Back to sign in" replaces the callback: Back from Sign in returns to where the person was.
  await main.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});
