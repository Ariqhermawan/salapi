import { devices, expect, test } from "@playwright/test";
import { TOKEN, expectGoogleRequest, harness, localTarget, ownButton, sha256 } from "./helpers/google-own-domain";

// Salapi's own Google button (owner guide, Option B) on desktop Chrome where Google's script is blocked (an extension,
// a filter list): Sign in falls back from the GIS button to its own, which opens Google in a popup window that signs
// in, reports over BroadcastChannel (its COOP cuts it off from Sign in) and closes. Everything is mocked
// (e2e/helpers/google-own-domain).
test.use({ ...devices["Desktop Chrome"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

test("desktop Chrome with Google's script blocked: the own button's popup signs in, closes, and Sign in goes on", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  const blocked: string[] = [];
  await context.route("https://accounts.google.com/gsi/**", route => { blocked.push(route.request().url()); return route.abort("blockedbyclient"); });
  await page.goto("/terms");
  await page.goto("/signin?next=%2Flearn");
  await expect(ownButton(page)).toBeEnabled();
  expect(blocked.some(url => url.includes("/gsi/client"))).toBe(true);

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
