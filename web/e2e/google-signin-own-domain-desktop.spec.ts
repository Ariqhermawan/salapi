import { devices, expect, test } from "@playwright/test";
import { CLIENT_ID, SHEET_AGAIN, SHEET_PAGE, SHEET_TOKEN, TOKEN, chromeSheet, expectGoogleRequest, harness, localTarget, ownButton, sha256, sheetButton, watchTabs } from "./helpers/google-own-domain";

// Salapi's own Google button on desktop Chrome (owner guide sections 8 and 8b). With Chrome's account sheet (FedCM)
// the tap asks Chrome for an ID token and Sign in finishes on the page; without it, or after the sheet was closed twice
// or failed, the tap opens Google in a popup window (Option B) that signs in, reports over BroadcastChannel and closes.
// Chrome's sheet is a browser dialog no test can drive, so navigator.credentials.get is replaced by a stand-in that
// answers as Chrome does; Google, Auth and the Server Actions are mocked (e2e/helpers/google-own-domain).
test.use({ ...devices["Desktop Chrome"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

test("desktop Chrome: Chrome's account sheet signs in on the page and lands on the destination, with no popup and no Google script", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const sheet = await chromeSheet(context, [SHEET_TOKEN]);
  const tabs = await watchTabs(context);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  await expect(sheetButton(page)).toBeEnabled();
  // One button until it is needed, and Google's own button script is never loaded.
  await expect(page.getByRole("button", { name: "Other way to sign in with Google" })).toHaveCount(0);
  expect(mocks.google.filter(url => url.includes("/gsi/"))).toEqual([]);

  await sheetButton(page).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(sheet.calls).toHaveLength(1);
  const [request] = sheet.calls;
  expect(request).toMatchObject({ context: "signin", mode: "active", mediation: "required" });
  expect(request.providers).toHaveLength(1);
  const [provider] = request.providers;
  expect(provider).toMatchObject({ configURL: "https://accounts.google.com/gsi/fedcm/config/active.json", clientId: CLIENT_ID });
  expect(provider.nonce).toMatch(/^[0-9a-f]{64}$/);
  expect(provider.params).toEqual({ response_type: "id_token", scope: "email profile openid", ss_domain: origin, nonce: provider.nonce });
  // Supabase gets the token and the raw nonce whose SHA-256 Google got; then the post-login steps run once.
  expect(mocks.tokens).toHaveLength(1);
  expect(mocks.tokens[0].body).toMatchObject({ provider: "google", id_token: SHEET_TOKEN });
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(provider.nonce);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  expect(tabs.opened).toEqual([]);
  expect(tabs.pages).toBe(0);
  expect(sheet.reported).toEqual([]);
  expect(page.url()).not.toContain(SHEET_TOKEN);
  // Replaced, not pushed: Back returns to where Sign in was opened from.
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});

test("desktop Chrome: a closed sheet is offered once more, a second close sends the next tap to Google's popup, and neither is logged", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const sheet = await chromeSheet(context, ["close", "close"]);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin?next=%2Flearn");

  await sheetButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: SHEET_AGAIN })).toBeVisible();
  await expect(sheetButton(page)).toBeEnabled();
  // From the first close on, Google's own page is one tap away too.
  await expect(page.getByRole("button", { name: "Other way to sign in with Google" })).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toHaveCount(0); // No red message for a close.

  await sheetButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: SHEET_PAGE })).toBeVisible();
  expect(sheet.calls).toHaveLength(2);
  expect(sheet.calls[1].providers[0].nonce).not.toBe(sheet.calls[0].providers[0].nonce);
  expect(sheet.reported).toEqual([]);

  // The third tap opens Google's page (Option B) in the same tap.
  const [popup] = await Promise.all([page.waitForEvent("popup"), sheetButton(page).click()]);
  await expect(popup.getByRole("button", { name: "Mock Google: choose account" })).toBeVisible(); // Edge reports the popup before its URL.
  expectGoogleRequest(popup.url(), origin);
  await expect(page.getByRole("status").filter({ hasText: SHEET_PAGE })).toHaveCount(0);
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Mock Google: choose account" }).click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(sheet.calls).toHaveLength(2); // Nothing more asked of Chrome once the tap went to Google's page.
  expect(sheet.reported).toEqual([]);
  expect(mocks.tokens).toHaveLength(1);
  expect(mocks.tokens[0].body.id_token).toBe(TOKEN);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
});

test("desktop Chrome: a sheet that fails is reported by name and the next tap opens Google's popup", async ({ page, context, baseURL }) => {
  const sheet = await chromeSheet(context, ["not-a-token"]);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin");
  await sheetButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: SHEET_PAGE })).toBeVisible();
  expect(sheet.reported).toEqual(["Google sign-in sheet failed: token:EmptyToken"]);
  expect(mocks.tokens).toEqual([]);
  expect(mocks.actions).toEqual([]);
  const [popup] = await Promise.all([page.waitForEvent("popup"), sheetButton(page).click()]);
  await expect(popup.getByRole("button", { name: "Mock Google: choose account" })).toBeVisible();
});

test("desktop Chrome: a sheet that never comes up offers the other way, which opens Google's popup in one tap and signs in", async ({ page, context, baseURL }) => {
  const sheet = await chromeSheet(context, ["never"]);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin?next=%2Flearn");
  await sheetButton(page).click();
  const other = page.getByRole("button", { name: "Other way to sign in with Google" });
  await expect(other).toHaveCount(0);
  await expect(other).toBeEnabled({ timeout: 10_000 });
  const [popup] = await Promise.all([page.waitForEvent("popup"), other.click()]);
  const choose = popup.getByRole("button", { name: "Mock Google: choose account" });
  await expect(choose).toBeVisible();
  expectGoogleRequest(popup.url(), new URL(baseURL!).origin);
  await expect(sheetButton(page)).toBeEnabled(); // No longer waiting for Chrome.
  const closed = popup.waitForEvent("close");
  await choose.click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(sheet.calls).toHaveLength(1);
  expect(sheet.reported).toEqual([]);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
});

test("a browser that passes as Chrome but refuses the sheet at once: the first tap opens Google's popup, logged once", async ({ page, context, baseURL }) => {
  const sheet = await chromeSheet(context, ["refuse"]);
  await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin");
  const [popup] = await Promise.all([page.waitForEvent("popup"), sheetButton(page).click()]);
  await expect(popup.getByRole("button", { name: "Mock Google: choose account" })).toBeVisible();
  expectGoogleRequest(popup.url(), new URL(baseURL!).origin);
  await expect(page.getByRole("status").filter({ hasText: /account list closed/ })).toHaveCount(0);
  expect(sheet.calls).toHaveLength(1);
  expect(sheet.reported).toEqual(["Google sign-in sheet failed: sheet:NetworkError"]);
});

test("a Chromium browser that is not Google Chrome (Edge, the Claude desktop pane) never gets the sheet: the first tap opens Google's popup", async ({ page, context, baseURL }) => {
  // Playwright's Chromium: FedCM with active mode and Chrome/ in its user agent, but no "Google Chrome" brand.
  await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/signin");
  await expect(ownButton(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: "Other way to sign in with Google" })).toHaveCount(0);
  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  await expect(popup.getByRole("button", { name: "Mock Google: choose account" })).toBeVisible();
  expectGoogleRequest(popup.url(), new URL(baseURL!).origin);
});

test("desktop Chrome without the sheet (FedCM off): the own button's popup signs in, closes, and Sign in goes on", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.addInitScript(() => { delete (window as { IdentityCredential?: unknown }).IdentityCredential; });
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  await expect(ownButton(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: "Other way to sign in with Google" })).toHaveCount(0);
  expect(mocks.google.filter(url => url.includes("/gsi/"))).toEqual([]);

  const [popup] = await Promise.all([page.waitForEvent("popup"), ownButton(page).click()]);
  const choose = popup.getByRole("button", { name: "Mock Google: choose account" });
  await expect(choose).toBeVisible();
  const params = expectGoogleRequest(popup.url(), origin);
  await expect(page).toHaveURL(/\/signin\?next=%2Flearn$/);

  const closed = popup.waitForEvent("close");
  await choose.click();
  await closed;
  await expect(page).toHaveURL(/\/privacy$/);
  expect(mocks.callbackOpeners).toEqual([false]);
  expect(mocks.tokens).toHaveLength(1);
  expect(sha256(mocks.tokens[0].body.nonce!)).toBe(params.get("nonce"));
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
  expect(page.url()).not.toContain(TOKEN);
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
});
