import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Cause catalog fixtures never target a live deployment");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";

async function catalogRoute(page: Page, causes: unknown[]) {
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true,
    page: { contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes },
  } }));
}

test("live Causes shows an honest source-style empty state without prototype campaigns", async ({ page }) => {
  await catalogRoute(page, []);
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.goto("/causes");

  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No causes yet", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create cause", exact: true })).toHaveAttribute("href", "/create");
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true }))
    .toHaveAttribute("href", "/campaigns?mode=testnet");
  await expect(page.getByText(/Bantayan Island|Ate Mei needs dialysis/)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Filters", exact: true })).toHaveCount(0);
});

test("live Cause cards use verified catalog data, market estimates, and the v1 detail route", async ({ page }) => {
  const cause = {
    id: "1", title: "A community library in Jakarta", category: "Education", summary: "Books and shelves for neighborhood children.",
    creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: "https://media.example/cause.jpg",
    media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
    createdAt: "1799990000", fundingDeadline: "1800086400", goal: "100000000", goalUsdCents: 20_000,
    total: "50500000", netTotal: "50000000", state: "Funding", paused: false,
    donorCount: 12, recentDonorCount: 2, recurring: false,
  };
  await catalogRoute(page, [cause]);
  await page.route("**/api/market-prices", route => {
    const updatedAt = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: {
      status: "fresh", source: "CoinGecko", fetchedAt: updatedAt,
      assets: {
        xlm: { prices: { usd: 20, php: 1_100, idr: 320_000, vnd: 520_000 }, updatedAt },
        usdc: { prices: { usd: 1.2, php: 66, idr: 19_200, vnd: 31_200 }, updatedAt },
      },
    } });
  });
  await page.route("https://media.example/**", route => route.fulfill({
    path: resolve("public/prototype-causes/cause-bohol-library.jpg"), contentType: "image/jpeg",
  }));
  await page.goto("/causes");

  const featured = page.getByRole("link", { name: /A community library in Jakarta/ });
  await expect(featured).toBeVisible();
  await expect(featured).toHaveAttribute("href", "/cause/v1-1");
  await expect(featured).toContainText("@readers_club");
  await expect(featured).toContainText("Jakarta, ID");
  await expect(featured).toContainText("≈ $83.33 USDC");
  await expect(featured).toContainText("$200.00");
  await expect(featured).toContainText("12 donors");
  await expect(featured.getByRole("img", { name: "50% of goal" })).toBeVisible();

  const filters = page.getByRole("group", { name: "Filters", exact: true });
  await expect(filters.getByRole("button", { name: "Education", exact: true })).toBeVisible();
  await filters.getByRole("button", { name: "Education", exact: true }).click();
  await expect(page).toHaveURL(/\/causes\?c=education$/);
});

test("an invalid live catalog fails closed and can be retried", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => {
    requests += 1;
    return route.fulfill({ status: requests === 1 ? 503 : 200, json: requests === 1
      ? { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." }
      : { ok: true, page: { contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes: [] } } });
  });
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.goto("/causes");
  await expect(page.locator('div[role="alert"]').filter({ hasText: "Causes could not load" })).toBeVisible();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No causes yet", exact: true })).toBeVisible();
  expect(requests).toBe(2);
});
