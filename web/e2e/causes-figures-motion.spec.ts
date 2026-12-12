import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

// Owner, 10 Dec 2026 ("only real changes"): a screen appears whole and nothing moves on its first paint; a figure moves
// only when a fresh answer changes the copy already on screen, never from 0. On Causes the featured card's raised figure
// and share of the goal roll (MoneyFlow) and its bar slides (source ProgressFill: translate, 500 ms) when the read
// behind the kept list moves them.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Cause catalog fixtures never target a live deployment");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const cause = (netTotal: string) => ({
  id: "1", title: "A community library in Jakarta", category: "Education", summary: "A community library in Jakarta summary.",
  creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: "https://media.example/cause.jpg",
  media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
  createdAt: "1799990000", fundingDeadline: "1800086400", goal: "100000000", goalUsdCents: 20_000,
  total: netTotal, netTotal, donorCount: 12, recentDonorCount: 2, ratings: { count: 2, sum: 9 }, state: "Funding", paused: false, recurring: false,
});

/** Every frame, the figure rolls (NumberFlow's shadow DOM) and bar slides (a `translate` transition) that are running. */
async function recordMoves(page: Page) {
  await page.addInitScript(() => {
    const moves: string[] = [];
    (window as unknown as { __moves: string[] }).__moves = moves;
    const look = () => {
      // A shadow tree's animations are not in document.getAnimations(): each figure's own root is asked.
      for (const flow of document.querySelectorAll("number-flow-react"))
        if (flow.shadowRoot?.getAnimations().length) moves.push(`roll:${flow.getAttribute("aria-label")}`);
      for (const animation of document.getAnimations())
        if (animation instanceof CSSTransition && animation.transitionProperty === "translate") moves.push("slide");
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
const moves = (page: Page) => page.evaluate(() => (window as unknown as { __moves: string[] }).__moves.splice(0));

test("a Causes card's raised figure and share roll and its bar slides when the read behind the kept list moves them, and never on first paint", async ({ page }) => {
  let netTotal = "50000000";
  let held: Promise<void> | null = null;
  await recordMoves(page);
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes: [] } } }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", async route => {
    const total = netTotal;
    if (held) await held;
    await route.fulfill({ json: { ok: true, page: { contractId, now: "1800000000", nextOffset: null, causes: [cause(total)] } } });
  });
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("https://media.example/**", route => route.fulfill({
    path: resolve("public/prototype-causes/cause-bohol-library.jpg"), contentType: "image/jpeg" }));

  // First visit: the cards appear with their figures where they are; nothing rolls or slides.
  await page.goto("/causes");
  const main = page.locator("#app-content");
  await expect(main.locator('number-flow-react[aria-label="50%"]')).toBeVisible();
  await expect(main.locator('number-flow-react[aria-label="5.00 XLM"]')).toBeVisible();
  await expect(main.getByRole("img", { name: "50% of goal", exact: true }).first()).toBeVisible();
  await page.waitForTimeout(800);
  expect(await moves(page)).toEqual([]);

  // Away and back: the kept list is drawn at once, still; the read behind it brings a bigger total.
  const tabs = page.getByRole("navigation", { name: "Main navigation" });
  await tabs.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/(?:app)?$/);
  netTotal = "60000000";
  let release = () => {};
  held = new Promise(done => { release = done; });
  await tabs.getByRole("button", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(main.locator('number-flow-react[aria-label="50%"]')).toBeVisible();
  await page.waitForTimeout(600);
  expect(await moves(page)).toEqual([]);

  // The fresh answer: 60% and 6.00 XLM roll in from the kept 50% and 5.00 XLM (never from 0), and the bars slide to it.
  release();
  await expect(main.locator('number-flow-react[aria-label="60%"]')).toBeVisible();
  await expect(main.getByRole("img", { name: "60% of goal", exact: true }).first()).toBeVisible();
  const seen = new Set<string>();
  await expect.poll(async () => { for (const move of await moves(page)) seen.add(move); return [...seen].sort(); }, { timeout: 3000 })
    .toEqual(["roll:6.00 XLM", "roll:60%", "slide"]);
});
