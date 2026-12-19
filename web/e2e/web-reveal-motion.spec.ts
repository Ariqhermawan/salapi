import { expect, test, type Page } from "@playwright/test";

// Owner, 17 Dec 2026 ("home, activity, dan you itu ... belum ada motion dari react-bits jadi ga kerasa konsisten, dan untuk
// di donate motion nya ketika scroll kebawah itu harus smooth mengikuti"): on the web version a page moved to brings its
// cards in as they are drawn, and a card further down comes in with the scroll itself.
//
// The harness lists its cause without a Testnet read.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The causes harness runs only on development and CI servers");
});

async function setUp(page: Page, baseURL: string, theme: string) {
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
  await page.route("**/api/public/landing-stats*", route => route.fulfill({ json: { stats: { donors: 54, organizers: 13 } } }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
}

for (const theme of ["light", "dark"]) {
  test(`Donate's cards rise in as the page moved to draws them (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setUp(page, baseURL!, theme);
    await page.goto("/activity");
    const donate = page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Donate", exact: true });
    await expect(donate).toBeVisible({ timeout: 30_000 });
    // Every frame from the click on: whether a card rose in as it was drawn (a time-based sl-reveal, not the scroll one).
    await page.evaluate(() => {
      const seen = { rose: false };
      (window as unknown as { seen: typeof seen }).seen = seen;
      const started = performance.now();
      const look = () => {
        seen.rose ||= document.getAnimations().some(animation => (animation as CSSAnimation).animationName === "sl-reveal"
          && animation.timeline instanceof DocumentTimeline && (animation.effect as KeyframeEffect | null)?.target?.matches("[data-reveal]") === true);
        if (!seen.rose && performance.now() - started < 6000) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await donate.click();
    await expect(page.locator("[data-web-causes] article[data-reveal]").first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as unknown as { seen: { rose: boolean } }).seen.rose), { message: "a card rose in as the page was moved to" }).toBe(true);
  });
}

test("a card further down comes in with the scroll and has settled 160 px into the window", async ({ page, baseURL }) => {
  test.skip(!await page.evaluate(() => CSS.supports("animation-timeline: view()")), "Needs scroll timelines");
  await page.setViewportSize({ width: 1440, height: 560 });
  await setUp(page, baseURL!, "light");
  await page.goto("/causes");
  await expect(page.locator("[data-web-causes] article[data-reveal]").first()).toBeVisible({ timeout: 30_000 });
  const card = page.locator("[data-web-causes] [data-reveal]").last();
  const state = () => card.evaluate(element => ({ top: element.getBoundingClientRect().top, opacity: +getComputedStyle(element).opacity, height: innerHeight,
    tied: element.getAnimations().some(animation => (animation as CSSAnimation).animationName === "sl-reveal" && animation.timeline?.constructor.name === "ViewTimeline") }));
  const before = await state();
  expect(before.tied, "the card's reveal runs on the scroll").toBe(true);
  test.skip(before.top < before.height, "The harness catalog fits above the fold at this size");
  expect(before.opacity, "below the window the card waits out of sight").toBeLessThan(0.05);
  // The wheel, as a person scrolls: the card's top comes 220 px into the window.
  await page.mouse.move(900, 300);
  await page.mouse.wheel(0, before.top - (before.height - 220));
  await expect.poll(async () => { const now = await state(); return now.top < now.height - 200 ? now.opacity : 1; }).toBe(1);
});

test("with reduced motion nothing rises and every card stands in place", async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await setUp(page, baseURL!, "light");
  await page.goto("/activity");
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Donate", exact: true }).click();
  await expect(page.locator("[data-web-causes] article[data-reveal]").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => document.getAnimations().filter(animation => (animation as CSSAnimation).animationName === "sl-reveal").length)).toBe(0);
  expect(await page.locator("[data-web-causes] [data-reveal]").evaluateAll(cards => cards.map(card => +getComputedStyle(card).opacity))).not.toContain(0);
});
