import { expect, test, type Page, type Route } from "@playwright/test";

// Owner feedback (4 Dec 2026): while Testnet data loads, only the part that is loading shows loading motion; the shell,
// headings and every other section are already there. Each test holds one mocked read open and checks the rest of
// the screen around its skeleton, then releases it and checks the section fills in.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Mocked Testnet reads never target a live deployment");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const catalogCause = (id: string, title: string, category: string) => ({
  id, title, category, summary: `${title} summary.`, creatorWallet: wallet, creatorUsername: "readers_club",
  location: "Jakarta, ID", coverSrc: "https://media.example/cause.jpg",
  media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
  createdAt: "1799990000", fundingDeadline: "1800086400", goal: "100000000", goalUsdCents: 20_000,
  total: "50000000", netTotal: "50000000", donorCount: 12, recentDonorCount: 2, ratings: { count: 2, sum: 9 }, state: "Funding", paused: false, recurring: false,
});
const v2Page = { ok: true, page: { contractId, now: "1800000000", nextOffset: null, causes: [catalogCause("1", "A community library in Jakarta", "Education")] } };
const v1Page = { ok: true, page: { contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes: [] } };

/** A route that answers only when released, so a test can look at the screen while that one read is in flight. */
function held() {
  const waiting: Route[] = [];
  let open = false;
  let answer: (route: Route) => Promise<void> = route => route.fulfill({ json: {} });
  return {
    handler: (respond: (route: Route) => Promise<void>) => { answer = respond; return (route: Route) => open ? respond(route) : void waiting.push(route); },
    async release() { open = true; for (const route of waiting.splice(0)) await answer(route); },
  };
}

async function quotes(page: Page) {
  await page.route("**/api/market-prices*", route => {
    const updatedAt = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
      xlm: { prices: { usd: 0.2, php: 11, idr: 3_200, vnd: 5_200 }, updatedAt },
      usdc: { prices: { usd: 1, php: 56, idr: 16_000, vnd: 26_000 }, updatedAt },
    } } });
  });
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
}

test("Causes draws its search bar, headings and tab bar while only the catalog shimmers", async ({ page }) => {
  await quotes(page);
  const v2 = held();
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", v2.handler(route => route.fulfill({ json: v2Page })));
  await page.goto("/causes");

  const loading = page.getByTestId("causes-loading");
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute("role", "status");
  await expect(loading).toContainText("Loading Testnet causes…");
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search causes" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "All causes", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /A community library in Jakarta/ })).toHaveCount(0);

  await v2.release();
  await expect(loading).toHaveCount(0);
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /A community library in Jakarta/ })).toBeVisible();
});

test("the phone's Home never reads the Vault: no card there shows it", async ({ page }) => {
  await quotes(page);
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: v2Page }));
  let reads = 0;
  await page.route("**/api/public/disaster-vault", route => { reads++; return route.fulfill({ json: { ok: true, balance: "156501600000" } }); });
  await page.goto("/app");
  await expect(page.getByTestId("home-cause-picks-loading")).toHaveCount(0);
  await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
  await expect(page.getByTestId("home-dashboard").locator('a[href^="/vault"]')).toHaveCount(0);
  expect(reads).toBe(0);
});

test.describe("the web version's Home", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 860 } });

  test("fills its Vault card while the causes are still loading, and the reverse", async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
    await quotes(page);
    const catalog = held();
    await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
    await page.route("**/api/public/cause-campaign-v2/catalog*", catalog.handler(route => route.fulfill({ json: v2Page })));
    await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
    await page.goto("/app");
    // The Vault's own read finished: its figure is there although the catalog is still in flight.
    const vault = page.locator('a[href="/vault"][data-web-only]');
    await expect(vault).toContainText("≈");
    await expect(page.locator("[data-home-vault-loading]")).toHaveCount(0);
    await catalog.release();

    // A visit within ten minutes draws the figure this device read while the Vault is read again (owner decision 2).
    const again = held();
    await page.unroute("**/api/public/disaster-vault");
    await page.route("**/api/public/disaster-vault", again.handler(route => route.fulfill({ json: { ok: true, balance: "156501600000" } })));
    await page.reload();
    await expect(vault).toContainText("≈");
    await expect(page.locator("[data-home-vault-loading]")).toHaveCount(0);
    await again.release();

    // And the other way round: with no copy on the device, a slow Vault read shimmers its figure alone.
    const pool = held();
    await page.unroute("**/api/public/disaster-vault");
    await page.route("**/api/public/disaster-vault", pool.handler(route => route.fulfill({ json: { ok: true, balance: "156501600000" } })));
    await page.evaluate(() => localStorage.removeItem("salapi:home-public:v1"));
    await page.reload();
    await expect(page.locator("[data-home-vault-loading]")).toBeVisible();
    await pool.release();
    await expect(page.locator("[data-home-vault-loading]")).toHaveCount(0);
    await expect(vault).toContainText("≈");
  });
});

/** RSC requests (prefetches and navigations) by path, so a test can say exactly what the app fetched speculatively. */
function rscLog(page: Page) {
  const log: { path: string; at: number }[] = [];
  const started = Date.now();
  page.on("request", request => {
    const url = new URL(request.url());
    if (request.headers()["rsc"] === "1") log.push({ path: url.pathname, at: Date.now() - started });
  });
  return log;
}

test("Home fetches nothing speculative while its data loads, then the tab bar warms only the tab screens", async ({ page, baseURL }) => {
  test.skip(process.env.E2E_NEXT_DEV === "1", "Next prefetches only in a production build");
  await quotes(page);
  const catalog = held();
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", catalog.handler(route => route.fulfill({ json: v2Page })));
  await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
  const rsc = rscLog(page);
  // Script bytes the warm-up adds after Home settles, printed for the record.
  let settled = false;
  const scripts = { beforeSettle: 0, afterSettle: 0 };
  page.on("response", async response => {
    if (response.request().resourceType() !== "script" || new URL(response.url()).origin !== new URL(baseURL!).origin) return;
    const phase = settled ? "afterSettle" : "beforeSettle";
    try { scripts[phase] += (await response.body()).length; } catch { /* a cancelled script counts nothing */ }
  });
  await page.goto("/app");
  await expect(page.getByTestId("home-cause-picks-loading")).toBeVisible();
  await page.waitForTimeout(5_000);
  expect(rsc.map(entry => entry.path), "no RSC request while Home's own reads are in flight").toEqual([]);
  settled = true;
  await catalog.release();
  await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
  await expect.poll(() => new Set(rsc.map(entry => entry.path)).size, { timeout: 15_000 }).toBe(3);
  await page.waitForTimeout(2_000);
  const paths = rsc.map(entry => entry.path);
  // Only the after-settle figure is printed: before settle, Playwright cannot read every script body (some are served
  // before the listener can fetch them), so that count would understate Home's first render.
  console.log(`Home RSC requests after settle: ${paths.length} (${[...new Set(paths)].join(", ")}); tab warm-up scripts after settle: ${Math.round(scripts.afterSettle / 1024)} KB uncompressed`);
  expect(new Set(paths)).toEqual(new Set(["/causes", "/activity", "/you"]));
  // Each warmed tab: Next's route tree plus the full screen, nothing more; Home's own links (Help, Notifications,
  // Top up/Withdraw/Send/Receive → sign-in, See all) never prefetch.
  expect(paths.length).toBeLessThanOrEqual(6);
});

for (const [name, connection] of [["Data Saver", { saveData: true, effectiveType: "4g" }], ["a 3G connection", { saveData: false, effectiveType: "3g" }]] as const) {
  test(`with ${name} the tab bar never warms the other tabs`, async ({ page }) => {
    test.skip(process.env.E2E_NEXT_DEV === "1", "Next prefetches only in a production build");
    await page.addInitScript(value => Object.defineProperty(Navigator.prototype, "connection", { configurable: true, get: () => value }), connection);
    await quotes(page);
    await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
    await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: v2Page }));
    await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
    const rsc = rscLog(page);
    await page.goto("/app");
    await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
    await page.waitForTimeout(6_000);
    expect(rsc.map(entry => entry.path)).toEqual([]);
  });
}

for (const [name, connection, prefetches] of [["a 4G connection", { saveData: false, effectiveType: "4g" }, true], ["a 3G connection", { saveData: false, effectiveType: "3g" }, false], ["Data Saver", { saveData: true, effectiveType: "4g" }, false]] as const) {
  test(`cause cards ${prefetches ? "prefetch" : "do not prefetch"} their loading frame on ${name}`, async ({ page }) => {
    test.skip(process.env.E2E_NEXT_DEV === "1", "Next prefetches only in a production build");
    await page.addInitScript(value => Object.defineProperty(Navigator.prototype, "connection", { configurable: true, get: () => value }), connection);
    await quotes(page);
    await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
    await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: v2Page }));
    const rsc = rscLog(page);
    await page.goto("/causes");
    await expect(page.getByRole("tabpanel").getByRole("link", { name: /A community library in Jakarta/ })).toBeVisible();
    if (prefetches) await expect.poll(() => rsc.filter(entry => entry.path === "/cause/v2-1").length, { timeout: 15_000 }).toBeGreaterThan(0);
    else {
      await page.waitForTimeout(6_000);
      expect(rsc.filter(entry => entry.path.startsWith("/cause/")).map(entry => entry.path)).toEqual([]);
    }
  });
}

test("the tab bar warms Donate after Home settles, so a tap shows its screen while its own catalog read runs", async ({ page }) => {
  test.skip(process.env.E2E_NEXT_DEV === "1", "Next prefetches only in a production build");
  await quotes(page);
  // Home's catalog read answers; the Donate screen's own read (the next one) is held.
  let reads = 0;
  const donate = held();
  const answer = donate.handler(route => route.fulfill({ json: v2Page }));
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => ++reads === 1 ? route.fulfill({ json: v2Page }) : answer(route));
  await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
  const rsc = rscLog(page);
  await page.goto("/app");
  await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
  await expect.poll(() => rsc.filter(entry => entry.path === "/causes").length, { timeout: 15_000 }).toBeGreaterThan(0);
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByTestId("causes-loading")).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search causes" })).toBeVisible();
  await donate.release();
  await expect(page.getByTestId("causes-loading")).toHaveCount(0);
});

// Owner, 10 Dec 2026: Donate entered as a shimmer and its cards popped in still, unlike Home and Activity. A switch back
// now draws the list this tab read, so its cards are there as the screen enters and rise in with it.
test("a tab switch back to Donate draws the list it read at once, and its cards rise in with the screen", async ({ page }) => {
  await quotes(page);
  let hold = false;
  const donate = held();
  const answer = donate.handler(route => route.fulfill({ json: v2Page }));
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => hold ? answer(route) : route.fulfill({ json: v2Page }));
  await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
  const card = page.getByRole("link", { name: /A community library in Jakarta/ }).first();
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await page.goto("/causes");
  await expect(card).toBeVisible();
  await nav.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  hold = true;
  await nav.getByRole("button", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(card).toBeVisible();
  await expect(page.getByTestId("causes-loading")).toHaveCount(0);
  // Marked as the screen entered: the part holding the card rises in its place (RouteMotion, globals.css [data-rise]).
  expect(await card.evaluate(link => (link.closest(".sl-stagger > *") as HTMLElement | null)?.style.getPropertyValue("--rise"))).toMatch(/^[0-5]$/);
  await donate.release();
  await expect(card).toBeVisible();
  await expect(page.getByTestId("causes-loading")).toHaveCount(0);
});

test.describe("the landing's phone page on a computer", () => {
  // The phone page and the drawn phone are for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
  test.use({ isMobile: false, hasTouch: false });

  test("Try the App: the phone page's veil lifts on the app's own screen while its data is still loading", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await quotes(page);
    const catalog = held();
    await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
    await page.route("**/api/public/cause-campaign-v2/catalog*", catalog.handler(route => route.fulfill({ json: v2Page })));
    await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
    await page.goto("/landing?view=app");
    // The veil does not wait for the frame's every script and image, nor for the app's Testnet reads.
    await expect(page.locator("#lp-veil")).toHaveAttribute("data-state", "off", { timeout: 15_000 });
    const app = page.frameLocator("iframe.live-app");
    await expect(app.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
    await expect(app.getByTestId("home-cause-picks-loading")).toBeVisible();
    await catalog.release();
    await expect(app.getByTestId("home-cause-pick").first()).toBeVisible();
  });
});

test("a cause page renders its record at once and its streamed Activity section exactly once", async ({ page }) => {
  // /cause/v2-90001 is the dev/CI harness record (lib/server/e2eHarness); Activity is read on the server and streams in.
  const response = await page.goto("/cause/v2-90001?tab=activity");
  test.skip(response?.status() === 404, "The Cause harness is disabled outside development or the CI harness");
  await expect(page.locator("[data-page-title]")).toHaveText("Harness cause for flow navigation");
  await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("cause-activity-loading")).toHaveCount(0);
  await expect(page.getByTestId("cause-activity-feed")).toHaveCount(1);
  await expect(page.getByTestId("cause-activity-feed")).toBeVisible();
});
