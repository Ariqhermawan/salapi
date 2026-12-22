import { expect, test } from "@playwright/test";

// A hard load of the web version on a computer draws its web layout from the server (17 Dec 2026). The server cannot see
// the window, so useWebLayoutShown takes the web version's cookie for a computer: Activity used to paint its 480 px phone
// frame until its JS came, then jump to the web layout (CLS 0.33). Without the cookie the server draws the phone layout.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

test("the server draws Activity's web layout for the web version's cookie, and its phone layout without it", async ({ request }) => {
  const web = await (await request.get("/activity", { headers: { cookie: "salapi_view=web; salapi_e2e_phase=default" } })).text();
  expect(web).toMatch(/data-web-wide="" data-web-activity=""/);
  const phone = await (await request.get("/activity", { headers: { cookie: "salapi_e2e_phase=default" } })).text();
  expect(phone).not.toContain("data-web-activity");
});

// Left out, as both move for reasons of their own, before this change too:
// - Create cause: the harness's wallet check puts a notice above its form once the JS runs, on the phone too.
// - A cause page: about one hard load in eight under a slow CPU shows its phone-shaped loading frame again after the page
//   was drawn (CLS about 0.33, 17 Dec 2026), on main as well.
for (const route of ["/activity", "/you"]) {
  test(`a hard load of ${route} on a computer shows the web layout before its JS runs, and nothing moves when it does`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
    // Layout shifts reach only an observer, not performance.getEntriesByType.
    await page.addInitScript(() => {
      const shifts: { at: number; value: number }[] = [];
      (window as unknown as { shifts: typeof shifts }).shifts = shifts;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!entry.hadRecentInput) shifts.push({ at: entry.startTime, value: entry.value });
      }).observe({ type: "layout-shift", buffered: true });
    });
    // The page's JS waits until the first paint has been read.
    let release!: () => void;
    const held = new Promise<void>(done => { release = done; });
    await page.route("**/_next/static/chunks/**/*.js", async route => { await held; await route.fallback(); });
    await page.goto(route, { waitUntil: "commit" });
    await expect(page.locator("#app-content [data-web-wide]").first()).toBeAttached({ timeout: 30_000 });
    expect(await page.locator("#app-content").evaluate(el => el.getBoundingClientRect().width)).toBe(1440);
    // The JS comes; hydration keeps the same layout.
    const hydratedAt = await page.evaluate(() => performance.now());
    release();
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    const shifted = await page.evaluate(since => (window as unknown as { shifts: { at: number; value: number }[] }).shifts
      .filter(shift => shift.at >= since).reduce((sum, shift) => sum + shift.value, 0), hydratedAt);
    expect(shifted, `${route}: layout shift once the JS ran`).toBeLessThan(0.001);
  });
}

test("a hard load of Create cause on a computer shows its preview before the JS runs", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  let release!: () => void;
  const held = new Promise<void>(done => { release = done; });
  await page.route("**/_next/static/chunks/**/*.js", async route => { await held; await route.fallback(); });
  await page.goto("/create", { waitUntil: "commit" });
  await expect(page.getByText("Preview · how donors will see it")).toBeVisible({ timeout: 30_000 });
  release();
  await page.waitForLoadState("load");
  await expect(page.getByText("Preview · how donors will see it")).toHaveCount(1);
});

test("a phone without the cookie keeps its phone layout", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
  await page.goto("/activity");
  await expect(page.getByRole("heading", { name: "Activity", level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#app-content [data-web-wide]")).toHaveCount(0);
});
