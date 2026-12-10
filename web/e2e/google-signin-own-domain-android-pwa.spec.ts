import { devices, expect, test, type BrowserContext } from "@playwright/test";
import { SHEET_AGAIN, SHEET_PAGE, SHEET_TOKEN, TOKEN, chromeSheet, expectGoogleRequest, harness, localTarget, sha256, sheetButton, watchTabs } from "./helpers/google-own-domain";

// Salapi installed on Android (Chrome's home-screen app, display-mode standalone), owner, 11 Dec 2026: a tap opens
// Chrome's account sheet over the app and Sign in finishes in place. After a second close, or a failure, the next tap goes
// to Google full page in the app's own window and comes back to salapi.app's callback (guide section 8b; no popup, which
// an installed app opens outside itself, and no code relay). Chrome's sheet is replaced by a stand-in that answers as
// Chrome does; Google, Auth and the Server Actions are mocked (e2e/helpers/google-own-domain).
test.use({ ...devices["Pixel 7"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

/** The installed app: Chrome reports display-mode standalone. */
async function installedApp(context: BrowserContext) {
  await context.addInitScript(() => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const list = matchMedia(query);
      return query.replace(/\s/g, "") === "(display-mode:standalone)" ? Object.defineProperty(list, "matches", { value: true }) : list;
    };
  });
}

test("Android installed app: Chrome's account sheet signs in over the app, with no trip to Google's page", async ({ page, context, baseURL }) => {
  await installedApp(context);
  const sheet = await chromeSheet(context, [SHEET_TOKEN]);
  const tabs = await watchTabs(context);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  const urls: string[] = [];
  context.on("request", request => urls.push(request.url()));
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  expect(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(true);
  await expect(sheetButton(page)).toBeEnabled();

  await sheetButton(page).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(sheet.calls).toHaveLength(1);
  expect(sheet.calls[0]).toMatchObject({ mode: "active", mediation: "required" });
  expect(mocks.tokens).toHaveLength(1);
  expect(mocks.tokens[0].body).toMatchObject({ provider: "google", id_token: SHEET_TOKEN });
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(sheet.calls[0].providers[0].nonce);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  // Never left the app: no Google page, no Google script, no popup or new tab.
  expect(urls.filter(url => url.includes("accounts.google.com"))).toEqual([]);
  expect(tabs.opened).toEqual([]);
  expect(tabs.pages).toBe(0);
  expect(sheet.reported).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});

test("Android installed app: after the sheet is closed twice, the next tap goes to Google full page in the app's window and the callback signs in", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await installedApp(context);
  const sheet = await chromeSheet(context, ["close", "close"]);
  const tabs = await watchTabs(context);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin?next=%2Flearn");

  await sheetButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: SHEET_AGAIN })).toBeVisible();
  await sheetButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: SHEET_PAGE })).toBeVisible();
  expect(sheet.reported).toEqual([]);

  await sheetButton(page).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  const params = expectGoogleRequest(page.url(), origin);
  await page.getByRole("button", { name: "Mock Google: choose account" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(tabs.opened).toEqual([]);
  expect(tabs.pages).toBe(0);
  expect(sheet.calls).toHaveLength(2);
  expect(mocks.callbackOpeners).toEqual([false]);
  expect(mocks.tokens).toHaveLength(1);
  expect(mocks.tokens[0].body.id_token).toBe(TOKEN);
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  expect(page.url()).not.toContain(TOKEN);
});
