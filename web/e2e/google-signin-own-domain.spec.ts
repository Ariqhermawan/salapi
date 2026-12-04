import { devices, expect, test } from "@playwright/test";
import { TOKEN, expectGoogleRequest, harness, localTarget, ownButton, sha256 } from "./helpers/google-own-domain";

// Salapi's own Google button (owner guide, Option B) on an iPhone 15 in WebKit: Google's chooser names our domain and
// sends the browser back to /auth/google/callback with an ID token in the fragment. accounts.google.com, the Auth
// token endpoint and the post-login Server Action are mocked (e2e/helpers/google-own-domain); nothing reaches Google or
// Supabase. App documents carry production's COOP, so the callback is cut off from Sign in as on salapi.app.
// The app's service worker would carry the page's fetches past Playwright's routes in WebKit (the Auth call then
// goes to the real network); blocking it keeps every mocked request inside the test.
test.use({ ...devices["iPhone 15"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

test("iPhone Safari tab: Google opens in a new tab that signs in, reports and closes, and Sign in goes on to the destination", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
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
  // The callback's COOP put it in its own browsing context group: Sign in heard it over BroadcastChannel.
  expect(mocks.callbackOpeners).toEqual([false]);
  expect(urls.filter(url => url.includes(TOKEN))).toEqual([]);
  expect(page.url()).not.toContain(TOKEN);
  // Sign in was replaced: Back returns to where it was opened from.
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});

test("iPhone Safari tab: Google's own opener policy cuts the tab off too, and Sign in still finishes over the channel", async ({ page, context, baseURL }) => {
  const mocks = await harness(context, baseURL!, { googleCoop: "same-origin", answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(mocks.callbackOpeners).toEqual([false]);
  expect(mocks.tokens).toHaveLength(1);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
  expect(page.url()).not.toContain(TOKEN);
});

test.describe("a Google tab that cannot close itself", () => {
  test.beforeEach(async ({ context }) => {
    // As when the browser refuses window.close() for the tab Google's page came back in.
    await context.addInitScript(() => { if (location.pathname === "/auth/google/callback") window.close = () => {}; });
  });

  test("Sign in finishes; 'Return to Salapi' hands over instead of running the post-login steps again", async ({ page, context, baseURL }) => {
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
    await page.goto("/signin?next=%2Flearn");
    const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
    await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    const main = popup.locator("#app-content");
    await expect(main.getByRole("status")).toHaveText("Signed in — return to Salapi");
    await main.getByRole("button", { name: "Return to Salapi" }).click();
    await expect(main.getByRole("status")).toHaveText("You can close this tab and return to Salapi.");
    expect(popup.url()).not.toContain(TOKEN);
    expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  });

  test("with Sign in gone, 'Return to Salapi' finishes in the Google tab, once", async ({ page, context, baseURL }) => {
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
    await page.goto("/signin?next=%2Flearn");
    const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
    await expect(popup.getByRole("button", { name: "Mock Google: choose account" })).toBeVisible();
    await page.close();
    await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
    const main = popup.locator("#app-content");
    await expect(main.getByRole("status")).toHaveText("Signed in — return to Salapi");
    expect(mocks.actions).toEqual([]);
    await main.getByRole("button", { name: "Return to Salapi" }).click();
    await expect(popup).toHaveURL(/\/privacy$/);
    expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
    expect(mocks.actions[0].body).toContain("/learn");
  });
});

test("iPhone Safari tab: a Sign in tab reloaded while Google was in front still finishes from the popup's result", async ({ page, context, baseURL }) => {
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin?next=%2Flearn");
  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  // iOS evicted and reloaded the background Sign in tab.
  await page.reload();
  await expect(ownButton(page)).toBeEnabled();
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
});

test("iPhone Safari tab: a reloaded Sign in tab that hears 'done' before the popup's result reaches its storage still finishes", async ({ page, context, baseURL }) => {
  // The callback runs in another process (its COOP), and browsers carry localStorage between processes apart from
  // BroadcastChannel: the signal can reach Sign in before the stored result does. Hold the popup's result back (and
  // its close until it is written) so the signal always comes first, and record what Sign in could read on hearing it.
  const heard: boolean[] = [];
  await context.exposeBinding("__e2eSignalHeard", (_source, resultReadable: boolean) => { heard.push(resultReadable); });
  await context.addInitScript((key) => {
    if (location.pathname === "/signin") {
      const channel = new BroadcastChannel("salapi-google-signin");
      channel.onmessage = () => (window as unknown as { __e2eSignalHeard(readable: boolean): void }).__e2eSignalHeard(localStorage.getItem(key) !== null);
      return;
    }
    if (location.pathname !== "/auth/google/callback") return;
    const setItem = Storage.prototype.setItem;
    let written = Promise.resolve();
    Storage.prototype.setItem = function (name: string, value: string) {
      if (name !== key) return setItem.call(this, name, value);
      written = new Promise(resolve => setTimeout(() => { setItem.call(this, name, value); resolve(); }, 750));
    };
    const close = window.close.bind(window);
    window.close = () => { void written.then(close); };
  }, "salapi.google-signin.result.v1");
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin?next=%2Flearn");
  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  await page.reload();
  await expect(ownButton(page)).toBeEnabled();
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(heard).toEqual([false]);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
});

test("iPhone Safari tab: a blocked popup goes to Google full page and back; Back never shows Sign in or the token", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.addInitScript(() => { window.open = () => null; });
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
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
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.callbackUrls).toEqual([`${origin}/auth/google/callback`]);
  await page.goBack();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
  expect(page.url()).not.toContain(TOKEN);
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
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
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
