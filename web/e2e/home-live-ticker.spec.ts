import { expect, test, type Page } from "@playwright/test";
import { homeFit } from "../lib/home-fit";
import { expectHomeFit } from "./helpers/home-campaigns";

// Home's LIVE strip (prototype `LiveTicker`, owner request 4 Dec 2026): confirmed Cause v2 donations, Anonymous unless
// the donor opted in to show their @username. Every read is mocked; the strip reads only after Home's own data.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Mocked Testnet reads never target a live deployment");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const NOW = 1_800_000_000;
const catalogCause = (id: string, title: string, createdAt: number, coverSrc: string | null = "https://media.example/cause.jpg") => ({
  id, title, category: "Education", summary: `${title} summary.`, creatorWallet: wallet, creatorUsername: "readers_club",
  location: "Jakarta, ID", coverSrc, media: coverSrc ? [{ url: coverSrc, type: "image", sha256: "a".repeat(64), cover: true }] : [],
  createdAt: String(createdAt), fundingDeadline: String(NOW + 86_400), goal: "1000000000000", goalUsdCents: 20_000,
  total: "50000000", netTotal: "50000000", donorCount: 2, recentDonorCount: 2, ratings: { count: 0, sum: 0 }, state: "Funding", paused: false, recurring: false,
});
const v2Page = { ok: true, page: { contractId, now: String(NOW), nextOffset: null, causes: [
  catalogCause("29", "A water tank and pipe for a primary school", NOW - 100),
  catalogCause("26", "Compost bins for 50 homes", NOW - 200, null),
] } };
const v1Page = { ok: true, page: { contractId, now: String(NOW), nextBefore: null, trendingAsOf: null, causes: [] } };
const tickerPage = { ok: true, page: { now: String(NOW), causes: [
  { id: "29", recentDonors: [{ id: "1", amountStroops: "250000000", createdAt: String(NOW - 60), display: { kind: "public_handle", handle: "ana_reyes" } }] },
  { id: "26", recentDonors: [{ id: "1", amountStroops: "262500000", createdAt: String(NOW - 120), display: { kind: "anonymous" } }] },
] } };

async function mockHome(page: Page, ticker: unknown, seen: { url: string; afterPicks: boolean }[] = []) {
  await page.route("**/api/market-prices*", route => {
    const updatedAt = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
      xlm: { prices: { usd: 0.2, php: 11, idr: 3_200, vnd: 5_200 }, updatedAt },
      usdc: { prices: { usd: 1, php: 56, idr: 16_000, vnd: 26_000 }, updatedAt },
    } } });
  });
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: v1Page }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: v2Page }));
  await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
  await page.route("**/api/public/cause-campaign-v2/recent-donations*", async route => {
    seen.push({ url: route.request().url(), afterPicks: await page.getByTestId("home-cause-pick").count() > 0 });
    await route.fulfill({ json: ticker });
  });
}

test("Home runs the LIVE strip from confirmed donations after its picks, and a donation opens its cause", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen: { url: string; afterPicks: boolean }[] = [];
  await mockHome(page, tickerPage, seen);
  await page.goto("/app");

  const ticker = page.getByRole("group", { name: "Live donations" });
  await expect(ticker).toBeVisible({ timeout: 15_000 });
  expect(seen).toHaveLength(1);
  expect(new URL(seen[0].url).search).toBe("?ids=29,26");
  expect(seen[0].afterPicks, "the strip is read after Home's picks are drawn").toBe(true);

  await expect(ticker.locator(":scope > span")).toHaveText(/^live$/i);
  const items = ticker.getByTestId("home-donation-ticker-item");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("@ana_reyes");
  // "gave $5 to" on screen; the estimate note is read out between the figure and "to".
  await expect(items.nth(0)).toContainText(/gave \$5, market estimate, to/);
  await expect(items.nth(0)).toContainText("A water tank and pipe for a primary school");
  await expect(items.nth(0)).toHaveAttribute("href", "/cause/v2-29");
  await expect(items.nth(1)).toContainText("Anonymous");
  await expect(items.nth(1)).toContainText(/gave \$5\.25, market estimate, to/);
  await expect(items.nth(1)).not.toContainText("@Anonymous");
  await expect(ticker).not.toContainText(/G[A-Z2-7]{55}|Testnet/);
  // The loop's second copy is out of the keyboard and screen-reader order.
  await expect(ticker.locator('a[aria-hidden="true"][tabindex="-1"]')).toHaveCount(2);
  await expect(ticker.locator(".sr-only").first()).toHaveText(", market estimate,");

  // Home still fits the phone with the strip above the picks (no page scroll).
  const geometry = await page.evaluate(() => {
    const home = document.querySelector<HTMLElement>('[data-testid="home-dashboard"]')!;
    const main = document.querySelector<HTMLElement>("#app-content")!;
    const strip = document.querySelector<HTMLElement>("[data-live-ticker]")!.getBoundingClientRect();
    const actions = document.querySelector<HTMLElement>('[aria-label="Wallet actions"]')!.getBoundingClientRect();
    const heading = document.querySelector<HTMLElement>("#prototype-home-causes")!.getBoundingClientRect();
    return { zoom: Number(getComputedStyle(home).zoom) || 1,
      overflow: main.scrollHeight - main.clientHeight, stripTop: strip.top, stripBottom: strip.bottom, stripHeight: strip.height,
      actionsBottom: actions.bottom, headingTop: heading.top };
  });
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  // The prototype's 48 px strip (42 on a short phone), at Home's zoom.
  expect(geometry.stripHeight).toBeCloseTo((homeFit(390, 844).tier === "short" ? 42 : 48) * geometry.zoom, 0);
  expect(geometry.stripTop).toBeGreaterThan(geometry.actionsBottom);
  expect(geometry.headingTop).toBeGreaterThan(geometry.stripBottom);

  // Focus stops the slide (as hover does where a pointer hovers), so the tap lands on a still donation.
  await items.nth(1).focus();
  await expect(ticker.locator("[style*='--live-time']")).toHaveCSS("animation-play-state", "paused");
  await items.nth(1).click();
  await expect(page).toHaveURL(/\/cause\/v2-26$/, { timeout: 30_000 });
});

// Owner, 4 Dec 2026: the strip "feels like a drag race". Its loop took four seconds a donation (twelve at least), so two
// long donations crossed in twelve seconds, over 80 px a second. It now slides at one reading speed, 32 px a second,
// measured from the drawn strip, and measures again when its size changes (here: the short phone's smaller type).
test("the LIVE strip slides at one reading speed, about 32 px a second, and keeps it when its size changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockHome(page, tickerPage);
  await page.goto("/app");
  const track = page.getByTestId("home-donation-ticker").locator("[data-live-track]");
  await expect(track).toHaveAttribute("style", /--live-time:\s*[\d.]+s/, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  const loop = () => track.evaluate(element => {
    const seconds = parseFloat(getComputedStyle(element).animationDuration);
    const pass = element.scrollWidth / 2;
    return { seconds, pass, speed: pass / seconds };
  });
  await expect.poll(async () => Math.abs((await loop()).speed - 32), { timeout: 5_000 }).toBeLessThan(0.5);
  const tall = await loop();
  // Two donations no longer race past in twelve seconds.
  expect(tall.seconds).toBeGreaterThan(20);
  expect(tall.pass).toBeGreaterThan(640);

  // A short phone draws the strip in smaller type: the strip is narrower, the loop shorter, the speed the same.
  await page.setViewportSize({ width: 320, height: 568 });
  await expectHomeFit(page.getByTestId("home-dashboard"), homeFit(320, 568));
  await expect.poll(async () => (await loop()).pass, { timeout: 5_000 }).toBeLessThan(tall.pass - 20);
  await expect.poll(async () => Math.abs((await loop()).speed - 32), { timeout: 5_000 }).toBeLessThan(0.5);
  expect((await loop()).seconds).toBeLessThan(tall.seconds);
  // Hover and focus still pause it.
  await track.locator("a").first().focus();
  await expect(track).toHaveCSS("animation-play-state", "paused");
});

test("Home leaves the LIVE strip out when no confirmed donation is shown, or the read fails", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen: { url: string; afterPicks: boolean }[] = [];
  await mockHome(page, { ok: true, page: { now: String(NOW), causes: [] } }, seen);
  await page.goto("/app");
  await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
  await expect.poll(() => seen.length, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(500);
  await expect(page.getByTestId("home-donation-ticker")).toHaveCount(0);
  await expect(page.getByText("Live donations")).toHaveCount(0);

  await page.unroute("**/api/public/cause-campaign-v2/recent-donations*");
  let failed = 0;
  await page.route("**/api/public/cause-campaign-v2/recent-donations*", route => { failed += 1; return route.fulfill({ status: 503, json: { ok: false } }); });
  await page.reload();
  await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
  await expect.poll(() => failed, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(500);
  await expect(page.getByTestId("home-donation-ticker")).toHaveCount(0);
  await expect(page.getByTestId("home-cause-pick").first()).toBeVisible();
});

test("under reduced motion the strip stands still and scrolls by hand, with its repeated copy gone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockHome(page, tickerPage);
  await page.goto("/app");
  const ticker = page.getByTestId("home-donation-ticker");
  await expect(ticker).toBeVisible({ timeout: 15_000 });
  const track = ticker.locator("[style*='--live-time']");
  await expect(track).toHaveCSS("animation-name", "none");
  await expect(ticker.locator('a[aria-hidden="true"]').first()).toBeHidden();
});

test("leaving Home and coming back, the strip goes on from where it would be instead of starting over (owner, 12 Dec 2026)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Two gifts a cause: the last ones are out of the window.
  await mockHome(page, { ok: true, page: { ...tickerPage.page, causes: tickerPage.page.causes.map(cause => ({ ...cause, recentDonors: [...cause.recentDonors,
    { id: "2", amountStroops: "120000000", createdAt: String(NOW - 600), display: { kind: "anonymous" } }] })) } });
  await page.goto("/app");
  const track = () => page.getByTestId("home-donation-ticker").locator("[data-live-track]");
  await expect(track()).toHaveAttribute("style", /--live-time:\s*[\d.]+s/, { timeout: 15_000 });
  const slide = () => track().evaluate(element => {
    const animation = element.getAnimations()[0];
    return { at: Number(animation?.currentTime ?? -1), loop: parseFloat(getComputedStyle(element).animationDuration) * 1000 };
  });
  const left = await page.evaluate(() => performance.now());
  await page.locator("nav").getByText("Donate", { exact: true }).click();
  await expect(page).toHaveURL(/\/causes/);
  await page.waitForTimeout(4_000);
  // 30 Dec 2026: come back to, the strip is drawn once at first (its copy is far out of the window) and the copy follows; 2 Jan 2027:
  // and only the donations in sight, the others keep their room. The window is never short of a donation meanwhile.
  await page.evaluate(() => {
    const strips: { items: number; links: number; short: boolean }[] = [];
    (window as unknown as { strips: typeof strips }).strips = strips;
    const look = () => {
      const track = document.querySelector<HTMLElement>("[data-live-track]");
      if (track) {
        const items = [...track.children].map(item => ({ link: item.matches("a"), ...item.getBoundingClientRect().toJSON() as DOMRect })), view = track.parentElement!.getBoundingClientRect();
        strips.push({ items: items.length, links: items.filter(item => item.link).length,
          short: items.at(-1)!.right < view.right || items.some(item => !item.link && item.left < view.right && item.right > view.left) });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goBack();
  await expect(track()).toHaveAttribute("style", /--live-time:\s*[\d.]+s/, { timeout: 15_000 });
  const away = await page.evaluate(start => performance.now() - start, left);
  const back = await slide();
  // A remounted strip used to start at 0; it now stands where four-odd seconds of sliding took it.
  expect(back.loop).toBeGreaterThan(away);
  expect(back.at).toBeGreaterThan(away - 1_000);
  const strips = () => page.evaluate(() => (window as unknown as { strips: { items: number; links: number; short: boolean }[] }).strips);
  await expect.poll(async () => (await strips()).at(-1)!.links).toBe(2 * (await strips())[0].items);
  expect((await strips())[0].links).toBeLessThan((await strips())[0].items);
  expect((await strips()).filter(strip => strip.short)).toEqual([]);
});
