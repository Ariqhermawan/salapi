import { devices, expect, test, type BrowserContext } from "@playwright/test";
import { TOKEN, expectGoogleRequest, harness, localTarget, ownButton, sha256 } from "./helpers/google-own-domain";

// Salapi's own Google button (owner guide, Option B) in desktop Safari (WebKit) where Google's script is blocked: the
// one place besides other desktop browsers where it still opens Google in a popup window. The popup signs in, stores
// its result (never the token), reports over BroadcastChannel (app documents carry production's COOP, so it is cut off
// from Sign in as on salapi.app) and closes; Sign in then finishes. iPhone and iPad never use a popup (they go full page,
// google-signin-own-domain.spec.ts). Everything is mocked (e2e/helpers/google-own-domain); nothing reaches Google or
// Supabase. The service worker would carry fetches past Playwright's routes in WebKit, so it is blocked.
test.use({ ...devices["Desktop Safari"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

/** Google's script blocked (an extension, a filter list): Sign in falls back from the GIS button to its own. */
async function blockGis(context: BrowserContext) {
  const blocked: string[] = [];
  await context.route("https://accounts.google.com/gsi/**", route => { blocked.push(route.request().url()); return route.abort(); });
  return blocked;
}

test("desktop Safari with Google's script blocked: the own button's popup signs in, reports and closes, and Sign in goes on", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  const blocked = await blockGis(context);
  const urls: string[] = [];
  context.on("request", request => urls.push(request.url()));
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  await expect(ownButton(page)).toBeEnabled();
  expect(blocked.some(url => url.includes("/gsi/client"))).toBe(true);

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
  expect(mocks.tokens[0].body).toMatchObject({ provider: "google", id_token: TOKEN });
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  expect(mocks.actions[0].body).not.toContain(TOKEN);
  expect(mocks.callbackUrls).toEqual([`${origin}/auth/google/callback`]);
  // The callback's COOP put it in its own browsing context group: Sign in heard it over BroadcastChannel.
  expect(mocks.callbackOpeners).toEqual([false]);
  expect(urls.filter(url => url.includes(TOKEN))).toEqual([]);
  expect(page.url()).not.toContain(TOKEN);
  // Sign in was replaced: Back returns to where it was opened from.
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});

test("desktop Safari: Google's own opener policy cuts the popup off too, and Sign in still finishes over the channel", async ({ page, context, baseURL }) => {
  const mocks = await harness(context, baseURL!, { googleCoop: "same-origin", answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await blockGis(context);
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

test.describe("a Google popup that cannot close itself", () => {
  test.beforeEach(async ({ context }) => {
    // As when the browser refuses window.close() for the window Google's page came back in.
    await context.addInitScript(() => { if (location.pathname === "/auth/google/callback") window.close = () => {}; });
  });

  test("Sign in finishes; 'Return to Salapi' hands over instead of running the post-login steps again", async ({ page, context, baseURL }) => {
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
    await blockGis(context);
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

  test("Sign in that heard 'done' before the popup's result reached it still hands over on 'Return to Salapi'", async ({ page, context, baseURL }) => {
    // The race behind CI run 48458148086: the signal outran the result to Sign in (another process, see the reloaded
    // Sign in test below), so Sign in finished with nothing to claim. Keep the result out of Sign in's sight for good.
    await context.addInitScript((key) => {
      if (location.pathname !== "/signin") return;
      const { getItem, removeItem } = Storage.prototype;
      Storage.prototype.getItem = function (name: string) { return name === key ? null : getItem.call(this, name); };
      Storage.prototype.removeItem = function (name: string) { if (name !== key) removeItem.call(this, name); };
    }, "salapi.google-signin.result.v1");
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
    await blockGis(context);
    await page.goto("/signin?next=%2Flearn");
    const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
    await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    const main = popup.locator("#app-content");
    await expect(main.getByRole("status")).toHaveText("Signed in — return to Salapi");
    expect(await popup.evaluate(key => localStorage.getItem(key) !== null, "salapi.google-signin.result.v1")).toBe(true);
    await main.getByRole("button", { name: "Return to Salapi" }).click();
    await expect(main.getByRole("status")).toHaveText("You can close this tab and return to Salapi.");
    expect(popup.url()).toMatch(/\/auth\/google\/callback$/);
    expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  });

  test("with Sign in gone, 'Return to Salapi' finishes in the Google popup, once", async ({ page, context, baseURL }) => {
    const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
    await blockGis(context);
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

test("desktop Safari: a Sign in page reloaded while Google's popup was open still finishes from the popup's result", async ({ page, context, baseURL }) => {
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await blockGis(context);
  await page.goto("/signin?next=%2Flearn");
  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  await page.reload();
  await expect(ownButton(page)).toBeEnabled();
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
});

test("desktop Safari: a reloaded Sign in page that hears 'done' before the popup's result reaches its storage still finishes", async ({ page, context, baseURL }) => {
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
  await blockGis(context);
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

test("desktop Safari: a blocked popup goes to Google full page and back; Back never shows Sign in or the token", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.addInitScript(() => { window.open = () => null; });
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await blockGis(context);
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

test("desktop Safari: cancelling at Google closes the popup quietly and Sign in stays usable", async ({ page, context, baseURL }) => {
  const mocks = await harness(context, baseURL!);
  await blockGis(context);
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
