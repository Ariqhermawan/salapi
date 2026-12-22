import { expect, test } from "@playwright/test";

// Owner's Donate, 17 Dec 2026: on Production "Loading Testnet causes…" stood alone for 1.1 to 1.4 s, then the numbers
// panel, the rail and the cards came and pushed the columns 135 px down. While the catalog loads the page keeps its shape.
//
// The harness lists its cause without a Testnet read; the catalog is held back so the loading shape can be seen.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The causes harness runs only on development and CI servers");
});

for (const theme of ["light", "dark"]) {
  test(`Donate keeps its shape while the causes load, so the columns never jump (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
    await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
    await page.route("**/api/public/landing-stats*", route => route.fulfill({ json: { stats: { donors: 54, organizers: 13 } } }));
    await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
    await page.route(/\/api\/public\/cause-campaign-v\d\/catalog/, async route => { await new Promise(done => setTimeout(done, 1200)); await route.fallback(); });
    await page.goto("/activity");
    const donate = page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Donate", exact: true });
    await expect(donate).toBeVisible({ timeout: 30_000 });
    // Where the columns stand on every frame from the click on.
    await page.evaluate(() => {
      const tops: number[] = [];
      (window as unknown as { tops: number[] }).tops = tops;
      const started = performance.now();
      const look = () => {
        const columns = document.querySelector("[data-web-causes] > div:last-child");
        if (columns) tops.push(Math.round(columns.getBoundingClientRect().top));
        if (performance.now() - started < 6000) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await donate.click();
    const loading = page.getByTestId("web-causes-loading");
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute("role", "status");
    await expect(loading).toContainText("Loading Testnet causes…");
    await expect(page.locator('section[aria-labelledby="web-causes-highlights"] article')).toBeVisible({ timeout: 30_000 });
    await expect(loading).toHaveCount(0);
    await page.waitForTimeout(400);
    const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
    expect(tops.length).toBeGreaterThan(5);
    expect(Math.max(...tops) - Math.min(...tops), "the columns stay where the loading shape put them").toBeLessThanOrEqual(1);
  });
}

test("the numbers panel's cells hold still when the landing figures come after the causes", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  let answer = () => {};
  const held = new Promise<void>(done => { answer = done; });
  await page.route("**/api/public/landing-stats*", async route => { await held; await route.fulfill({ json: { stats: { donors: 54, organizers: 13 } } }); });
  await page.goto("/causes");
  const panel = page.getByRole("region", { name: "Causes in numbers" });
  await expect(panel.locator("dl > div")).toHaveCount(4, { timeout: 30_000 });
  const lefts = () => panel.locator("dl > div").evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().left)));
  const before = await lefts();
  answer();
  await expect(panel).toContainText("54");
  await expect(panel).toContainText("13");
  expect(await lefts(), "Donors and Registered organizers fill their cells; the others stay put").toEqual(before);
});
