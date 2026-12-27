import { expect, test, type Page } from "@playwright/test";

// A full page load of Home or You (a reload, the installed app's launch, a cold open) never moves once it is drawn:
// what the server's HTML holds is what React then fills. Measured with the Layout Instability API, as Lighthouse does.
// The first open ever, with no copy on the device, may still bring the LIVE strip late, but holds no empty room for it
// (owner decision 1). Production's phase (USDC, `salapi_e2e_phase=default`) with fixed public answers.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The rollout harness and its fixed public answers run only on development and CI servers");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";

function cause(id: string, title: string, now: number) {
  return { id, title, category: "Education", summary: `${title}.`, creatorWallet: wallet, creatorUsername: "readers_club",
    location: "Jakarta, ID", coverSrc: null, media: [], createdAt: String(now - 100), fundingDeadline: String(now + 86_400),
    goal: "1000000000", goalUsdCents: 10_000, total: "50000000", netTotal: "50000000", donorCount: 2, recentDonorCount: 2,
    ratings: { count: 0, sum: 0 }, state: "Funding", paused: false, recurring: false };
}

/** Home's public reads, each answered after `delay` ms, so a page load paints before they arrive. */
async function publicReads(page: Page, { delay = 400, empty = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const late = () => new Promise(resolve => setTimeout(resolve, delay));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-v3/catalog*", async route => { await late(); await route.fulfill({ json: {
    ok: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null,
      causes: empty ? [] : [cause("29", "A water tank for a school", now), cause("26", "Compost bins for 50 homes", now)] } } }); });
  await page.route("**/api/public/cause-campaign-v3/recent-donations*", async route => { await late(); await route.fulfill({ json: {
    ok: true, page: { now: String(now), causes: [
      { id: "29", recentDonors: [{ id: "1", amountStroops: "50000000", createdAt: String(now - 60), display: { kind: "anonymous" } }] },
    ] } } }); });
  await page.route("**/api/public/disaster-vault", async route => { await late(); await route.fulfill({ json: { ok: true, balance: "325200000", asset: "USDC" } }); });
}

/** The CI server has no Supabase and no funded guest wallet: You's own reads would answer with the harness's wallet
 *  error, which Production's guests never see. They are held, so only what the page load itself draws is measured. */
async function holdAccountReads(page: Page) {
  await page.route("**/*", (route) => {
    const request = route.request(), url = new URL(request.url());
    if ((request.method() === "POST" && request.headers()["next-action"]) || url.pathname === "/api/account/photo") return new Promise<void>(() => {});
    return route.fallback();
  });
}

async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const shifts: { value: number; at: number; nodes: string[] }[] = [];
    (window as unknown as { __shifts: typeof shifts }).__shifts = shifts;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Node | null }[] })[]) {
        if (entry.hadRecentInput) continue;
        shifts.push({ value: entry.value, at: Math.round(entry.startTime),
          nodes: (entry.sources ?? []).map(source => source.node?.textContent?.slice(0, 40) ?? source.node?.nodeName ?? "?") });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: unknown[] }).__shifts);
/** The page has settled: its fonts are in, the main thread has been idle once (hydration and effects done) and two more
 *  frames are painted, so any shift those caused is already reported. No fixed sleep. */
const settled = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => new Promise<void>(resolve => {
  requestIdleCallback(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), { timeout: 5000 });
})));
/** Home's two public reads, answered (each 400 ms behind the page). */
const homeAnswers = (page: Page) => Promise.all(["/cause-campaign-v3/catalog", "/cause-campaign-v3/recent-donations"]
  .map(path => page.waitForResponse(response => new URL(response.url()).pathname.includes(path))));

// The last three are short phones, where Home is drawn tighter: that is the server's HTML and CSS too (27 Dec 2026: code measured
// the phone after the first paint, and the wallet card then lost 26 to 41 px).
for (const viewport of [{ width: 390, height: 844 }, { width: 412, height: 915 }, { width: 390, height: 664 }, { width: 360, height: 640 }, { width: 320, height: 568 }]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test("Home: the first open holds no room for the LIVE strip; a reload with the device's copy never moves", async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
      await publicReads(page);
      await watchShifts(page);
      await page.goto("/app");
      // Owner decision 1: before the first answers there is no copy, so the strip's row is not held.
      await expect(page.getByTestId("home-cause-picks-loading")).toBeVisible();
      await expect(page.locator("[data-live-hold]")).toBeHidden();
      await expect(page.getByTestId("home-donation-ticker")).toBeVisible();
      await expect(page.getByRole("link", { name: /A water tank for a school/ }).first()).toBeVisible();

      const answered = homeAnswers(page);
      await page.reload();
      await expect(page.getByTestId("home-donation-ticker")).toBeVisible();
      // The fresh answers (400 ms behind the copy) have arrived and changed nothing.
      await answered;
      await settled(page);
      expect(await shifts(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.hasAttribute("data-home-live"))).toBe(false);
    });

    // On a short phone the strip's row, not drawn yet, held the gap over the causes: 8 px that came only once it was gone.
    test("Home: with no cause open, the first open never moves", async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
      await publicReads(page, { empty: true });
      await watchShifts(page);
      await page.goto("/app");
      await expect(page.getByRole("heading", { name: "No causes yet" })).toBeVisible();
      await expect(page.locator("[data-live-hold]")).toHaveCount(0);
      await settled(page);
      expect(await shifts(page)).toEqual([]);
    });

    test("Settings: a guest's reload never moves (the Install row is in the server's HTML)", async ({ page, baseURL }) => {
      await holdAccountReads(page);
      await watchShifts(page);
      const html = await (await page.request.get(new URL("/settings", baseURL).href)).text();
      expect(html).toContain("Install Salapi");
      await page.goto("/settings");
      await expect(page.getByRole("button", { name: /Install Salapi/ })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("button", { name: /Install Salapi/ })).toBeVisible();
      await page.waitForLoadState("load");
      await settled(page);
      expect(await shifts(page)).toEqual([]);
    });
  });
}
