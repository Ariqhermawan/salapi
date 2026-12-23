import { devices, expect, test, type Page } from "@playwright/test";
import { SHEET_TOKEN, chromeSheet, expectGoogleRequest, harness, localTarget } from "./helpers/google-own-domain";

// Sign in in the web version on a computer is the guest welcome itself (Ariq, 23 Dec 2026: Welcome A v2, components/web/
// WebSignIn). Google goes on to the page's own `next`, and nothing on it opens /signin again. Google, Auth and the Server
// Actions are mocked (e2e/helpers/google-own-domain); the cause is the harness list's one, drawn by the server.
test.use({ ...devices["Desktop Chrome"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "The sign-in harness runs only on a local dev or CI server");
});

const TITLE = "Harness cause in USDC";
const web = (page: Page, baseURL: string, extra: [string, string][] = []) => page.context().addCookies(
  ([["salapi_view", "web"], ["salapi_e2e_phase", "default"], ["salapi_e2e_first_list", "1"], ["salapi_e2e_welcome", "1"], ...extra] as [string, string][])
    .map(([name, value]) => ({ name, value, url: baseURL })));
const google = (page: Page) => page.getByTestId("welcome-google");
/** The page holds its buttons: the server draws them first, and on a busy machine a tap before React has them is lost. */
const listening = (page: Page) => page.waitForFunction(() =>
  Object.keys(document.querySelector('[data-testid="welcome-google"]') ?? {}).some(key => key.startsWith("__reactProps$")));
const other = (page: Page) => page.getByRole("button", { name: "Other way to sign in with Google" });

test("the welcome is drawn from the page's own causes, and Google goes on to this page's next", async ({ page, context, baseURL }) => {
  const sheet = await chromeSheet(context, [SHEET_TOKEN]);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await web(page, baseURL!);
  const html = await (await page.request.get("/signin?next=%2Flearn")).text();
  expect(html).toContain('data-testid="welcome"');
  expect(html).toContain(TITLE);
  // The browser gets no catalog: what is on screen can only be the page's own.
  await page.route("**/api/public/cause-campaign-*/catalog*", route => route.abort());
  await page.goto("/signin?next=%2Flearn");
  await expect(page.getByRole("heading", { name: "Community giving, traced on-chain." })).toBeVisible();
  await expect(page.getByTestId("welcome-cause")).toContainText(TITLE);
  await expect(page.getByTestId("welcome-guest")).toBeVisible();
  // The phone's Sign in and the card are not under it, and the page does not say its way past Google until it is needed.
  await expect(page.getByRole("button", { name: "Not now" })).toHaveCount(0);
  await expect(other(page)).toHaveCount(0);
  await listening(page);
  await expect(google(page)).toBeEnabled();
  await expect(page.getByTestId("welcome-cause")).toContainText(TITLE);

  await google(page).click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(sheet.calls).toHaveLength(1);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
});

test("a closed list offers Google's page, a list that never comes up does so after 5 s, and that page returns to next", async ({ page, context, baseURL }) => {
  await chromeSheet(context, ["close", "never"]);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await web(page, baseURL!);
  await page.goto("/signin?next=%2Flearn");
  await listening(page);
  await google(page).click();
  await expect(page.getByRole("status").filter({ hasText: /account list closed/ })).toBeVisible();
  await expect(other(page)).toBeEnabled();
  await google(page).click();
  await expect(google(page)).toBeDisabled();
  await expect(other(page)).toBeEnabled({ timeout: 10_000 });
  await other(page).click();
  // In this tab, never a popup window (Farrel, 19 Dec 2026).
  const choose = page.getByRole("button", { name: "Mock Google: choose account" });
  await expect(choose).toBeVisible();
  expectGoogleRequest(page.url(), new URL(baseURL!).origin);
  await choose.click();
  await expect(page).toHaveURL(/\/privacy$/);
  expect(mocks.actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  expect(mocks.actions[0].body).toContain("/learn");
});

test("Continue as guest from a link that needs an account opens Home, once, with no welcome in front of it again", async ({ page, baseURL }) => {
  await web(page, baseURL!, [["salapi_e2e_google", "1"]]);
  await page.goto("/signin?next=%2Factivity%2Fabc");
  await listening(page);
  await page.getByTestId("welcome-guest").click();
  await expect(page).toHaveURL(/\/app$/);
  const signIns: string[] = [];
  page.on("framenavigated", frame => { if (frame === page.mainFrame() && new URL(frame.url()).pathname === "/signin") signIns.push(frame.url()); });
  await expect(page.getByTestId("home-dashboard")).toBeVisible();
  await expect(page.getByTestId("welcome")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("home-dashboard")).toBeVisible();
  await expect(page.getByTestId("welcome")).toHaveCount(0);
  expect(signIns, "never back to Sign in").toEqual([]);
});

test("Continue as guest goes back to the screen Sign in was opened from, and Home then shows no welcome", async ({ page, baseURL }) => {
  await web(page, baseURL!, [["salapi_e2e_google", "1"]]);
  await page.goto("/notifications");
  await page.locator("[data-web-only]").getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/signin\?next=%2Fnotifications$/);
  await listening(page);
  await page.getByTestId("welcome-guest").click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(page.getByTestId("welcome")).toHaveCount(0);
  await page.goto("/app");
  await expect(page.getByTestId("home-dashboard")).toBeVisible();
  await expect(page.getByTestId("welcome")).toHaveCount(0);
});

test("where Google cannot open from the page the redirect flow takes over, and a failure is said on the page", async ({ page, baseURL }) => {
  // The harness without its own origin: as on a preview address, neither Chrome's list nor Google's own page can run here.
  await web(page, baseURL!, [["salapi_e2e_google", "1"]]);
  await page.goto("/signin?error=oauth&next=%2Flearn&error_description=private-provider-detail");
  await expect(page.getByTestId("welcome").getByRole("alert")).toHaveText("Google sign-in did not complete. Please try again.");
  await expect(page.locator("body")).not.toContainText("private-provider-detail");
  await listening(page);
  await google(page).click();
  await expect(page).toHaveURL(/\/learn$/);
});

test("a gift started in the popup goes on to that cause, and the email form keeps its card", async ({ page, context, baseURL }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); // The story floats, so its title is never still to click.
  await chromeSheet(context, [SHEET_TOKEN]);
  const mocks = await harness(context, baseURL!, { answers: { completeGoogleSignIn: { ok: true, destination: "/privacy" } } });
  await web(page, baseURL!);
  await page.goto("/signin?email=1&next=%2Flearn");
  await expect(page.getByTestId("signin-web").getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByTestId("welcome")).toHaveCount(0);
  await page.goto("/signin?next=%2Flearn");
  await listening(page);
  await page.getByTestId("welcome-cause-title").click();
  await page.getByTestId("guest-donate-amount").fill("5");
  await page.getByTestId("guest-donate").getByRole("button", { name: "Donate", exact: true }).click();
  await page.getByTestId("guest-donate-gate").getByRole("button", { name: "Continue with Google" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  const finished = mocks.actions.filter(call => call.name === "completeGoogleSignIn"); // The popup's story reads comments too.
  expect(finished).toHaveLength(1);
  expect(finished[0].body).toContain("/donate/v3-90001?amount=5");
});

test("one page on a laptop in every language, also with an error on it", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await web(page, baseURL!, [["salapi_e2e_google", "1"]]);
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1280, height: 600 }]) {
    await page.setViewportSize(viewport);
    for (const locale of ["en", "tl", "id", "vi"]) {
      await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
      await page.goto("/signin?error=oauth&next=%2Fapp");
      const at = `${locale} ${viewport.width}x${viewport.height}`;
      const welcome = page.getByTestId("welcome");
      await expect(welcome.getByRole("alert"), at).toBeInViewport({ ratio: 1 });
      await expect(welcome.getByRole("img", { name: "Stellar" }), at).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]), at).toEqual([0, 0]);
      expect(await welcome.evaluate(node => { const box = node.getBoundingClientRect(); return [box.x, box.y, box.width, box.height]; }), at)
        .toEqual([0, 0, viewport.width, viewport.height]);
    }
  }
});
