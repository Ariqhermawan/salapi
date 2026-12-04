import { test, expect, type FrameLocator, type Page } from "@playwright/test";

// The app scrolls in one place, #app-content. A screen that fits the phone must not scroll there, and a long one must
// still scroll to its last line above its pinned bar. The shell keeps a pinned bar's room once, and only while that bar
// is drawn (owner's report, 4 Dec 2026, Android Chrome at salapi.app/?view=app#/create: Create step 1 fit, yet scrolled
// about 50 px over the tab bar's room kept for a bar that was not there, on top of Create's own room for its Continue bar).
// The sizes are the landing's app frame on the phones measured (the window less the landing's 48 px bar: 393x851 → 803,
// 412x859 → 811) and an iPhone 15 without the landing.
const sizes = [{ width: 393, height: 803 }, { width: 412, height: 811 }, { width: 393, height: 852 }];

type Scope = Page | FrameLocator;

/** How far #app-content scrolls (0 when its screen fits). */
const overflow = (scope: Scope) => scope.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight);

/** Scrolls #app-content to its end and returns the gap between `last`'s bottom and the pinned bar's top. */
async function clearance(scope: Scope, last: string, bar: string) {
  await scope.locator("#app-content").evaluate(main => main.scrollTo({ top: main.scrollHeight, behavior: "instant" }));
  const lastBottom = await scope.locator(last).last().evaluate(element => element.getBoundingClientRect().bottom);
  const barTop = await scope.locator(bar).first().evaluate(element => element.getBoundingClientRect().top);
  return barTop - lastBottom;
}

const createCta = ".sl-app-frame > [class*='cta']";
const stellar = '#app-content [data-brand-attribution="stellar"]';

const shortScreens: { path: string; ready: (page: Page) => ReturnType<Page["getByRole"]>; tabBar: boolean }[] = [
  // Create step 1: title, story, category and "Powered by" fit above Continue.
  { path: "/create", ready: page => page.getByRole("heading", { name: "Create cause", exact: true }), tabBar: false },
  // Where a guest lands from Create, Send, Receive and the other signed-in screens.
  { path: "/signin?next=%2Fcreate", ready: page => page.getByRole("heading", { name: "Sign in", exact: true }), tabBar: false },
  { path: "/notifications", ready: page => page.getByRole("heading", { name: "Notifications", exact: true }), tabBar: true },
  { path: "/activity", ready: page => page.getByRole("heading", { name: "Activity", exact: true }), tabBar: true },
];

for (const size of sizes) {
  test(`screens that fit the phone do not scroll at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const screen of shortScreens) {
      await page.goto(screen.path, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await expect(screen.ready(page)).toBeVisible({ timeout: 20_000 });
      await expect(page.locator(".sl-tabbar")).toHaveCount(screen.tabBar ? 1 : 0);
      if (screen.path === "/create") {
        await expect(page.locator(createCta).getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 20_000 });
        await expect(page.locator(stellar)).toBeVisible();
      }
      // Polled, so a late redirect or reload while the screen settles is retried rather than read mid-navigation.
      await expect.poll(() => overflow(page), { message: screen.path }).toBeLessThanOrEqual(0);
      if (screen.path === "/create") expect(await clearance(page, stellar, createCta)).toBeGreaterThanOrEqual(8);
    }
  });
}

test("long screens still scroll to their last line above the pinned bar", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 803 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Create step 2 is longer than the phone; its last card ends above Continue.
  await page.goto("/create?step=2", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await expect(page.locator('section[data-step="2"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(createCta).getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 20_000 });
  expect(await overflow(page)).toBeGreaterThan(0);
  expect(await clearance(page, 'section[data-step="2"]', createCta)).toBeGreaterThanOrEqual(8);

  // A cause page (the E2E harness's cause): its "Powered by" line ends above the Donate bar.
  await page.goto("/cause/v2-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const bar = '[data-cause][class*="ctaBar"]';
  await expect(page.locator(bar)).toBeVisible({ timeout: 30_000 });
  expect(await overflow(page)).toBeGreaterThan(0);
  expect(await clearance(page, "#app-content .sl-powered-by", bar)).toBeGreaterThanOrEqual(8);
});

test("Create step 1 fits the landing's phone page without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 851 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/landing?view=app#/create", { waitUntil: "domcontentloaded" });
  const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
  await expect(app.getByRole("heading", { name: "Create cause", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(app.locator(createCta).getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 20_000 });
  await expect(app.locator(stellar)).toBeVisible();
  // The app frame is the window less the landing's bar, and neither the landing nor the app scrolls.
  expect(await page.locator("iframe.live-app").evaluate(frame => frame.clientHeight)).toBe(851 - 48);
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight)).toBeLessThanOrEqual(0);
  await expect.poll(() => overflow(app)).toBeLessThanOrEqual(0);
  expect(await clearance(app, stellar, createCta)).toBeGreaterThanOrEqual(8);
});
