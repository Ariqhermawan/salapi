import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { sheetBack } from "./helpers";

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Cause catalog fixtures never target a live deployment");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const catalogCause = (id: string, title: string, category: string, state: string, netTotal = "0") => ({
  id, title, category, summary: `${title} summary.`, creatorWallet: wallet, creatorUsername: "readers_club",
  location: "Jakarta, ID", coverSrc: "https://media.example/cause.jpg",
  media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
  createdAt: "1799990000", fundingDeadline: "1800086400", goal: "100000000", goalUsdCents: 20_000,
  total: netTotal, netTotal, donorCount: 12, recentDonorCount: 2, ratings: { count: 2, sum: 9 }, state, paused: false, recurring: false,
});

async function catalogRoute(page: Page, causes: unknown[], v2: unknown[] = []) {
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true,
    page: { contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes },
  } }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: "1800000000", nextOffset: null, causes: v2 },
  } }));
}

test("live Causes shows an honest source-style empty state without prototype campaigns", async ({ page }) => {
  await catalogRoute(page, []);
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.goto("/causes");

  await expect(page.getByRole("heading", { name: "Donate", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No causes yet", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create cause", exact: true })).toHaveAttribute("href", "/create");
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true }))
    .toHaveAttribute("href", "/campaigns?mode=testnet");
  await expect(page.getByText(/Bantayan Island|Ate Mei needs dialysis/)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Filters", exact: true })).toHaveCount(0);
});

test("legacy Cause v1 donation entry routes lead to the current Causes catalog", async ({ page }) => {
  await catalogRoute(page, []);
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));

  for (const path of ["/cause/v1-42/donate", "/cause/v1-42/donate/review?amount=5.00"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/causes$/);
    await expect(page.getByRole("heading", { name: "Donate", exact: true })).toBeVisible();
  }
});

test("live Cause cards use verified catalog data, market estimates, and their detail routes", async ({ page }) => {
  const cause = { ...catalogCause("1", "A community library in Jakarta", "Education", "Funding", "50000000"), total: "50500000" };
  // Cause v1 takes no new donations, so a v1 cause still in its funding window is never offered as Funding.
  await catalogRoute(page, [catalogCause("9", "Legacy reading corner", "Education", "Funding", "10000000")], [
    cause,
    catalogCause("2", "Flood relief kits for Bekasi", "Disaster relief", "AwaitingProof", "40000000"),
    catalogCause("3", "Community clinic supplies", "Community", "InReview", "30000000"),
  ]);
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

  const featured = page.getByRole("tabpanel").getByRole("link", { name: /A community library in Jakarta/ });
  const education = page.getByRole("list", { name: "Education", exact: true });
  await expect(education.getByRole("link", { name: /A community library in Jakarta/ })).toHaveAttribute("href", "/cause/v2-1");
  await expect(featured).toBeVisible();
  await expect(featured).toHaveAttribute("href", "/cause/v2-1");
  const legacy = education.getByRole("link", { name: /Legacy reading corner/ });
  await expect(legacy).toHaveAttribute("href", "/cause/v1-9");
  await expect(legacy).toContainText("Closed");
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /Legacy reading corner/ })).toHaveCount(0);
  await expect(featured).toContainText("@readers_club");
  await expect(featured).toContainText("Jakarta, ID");
  // The organizer rating (on the category row's card) sums every cause of theirs in the catalog, the legacy v1 one included.
  const rated = education.getByRole("link", { name: /A community library in Jakarta/ });
  await expect(rated).toContainText("4.5");
  await expect(rated).toContainText("(8)");
  // "$84.17 raised", "of $200.00" (owner decisions, 22 and 23 Dec 2026: every amount says "$"), no "≈".
  // The market estimate is still said to assistive technology.
  // The raised figure rolls (MoneyFlow): its shadow DOM holds 0-9 for each digit, so it is read whole by its name.
  await expect(featured.getByRole("img", { name: "$84.17", exact: true })).toBeVisible();
  await expect(featured).toContainText(/raised.*of \$200\.00/);
  await expect(featured).not.toContainText("≈");
  await expect(featured).not.toContainText("USDC");
  await expect(featured.locator(".sr-only").filter({ hasText: "market estimate" })).toHaveCount(1);
  await expect(featured).toContainText("12 donors");
  await expect(featured.getByRole("img", { name: "50.5% of goal" })).toBeVisible();

  const filters = page.getByRole("group", { name: "Filters", exact: true });
  await expect(filters.getByRole("button", { name: "Status: Status", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "See all, Education" }).click();
  await expect(page).toHaveURL(/\/causes\/education$/);
  await expect(page.getByRole("heading", { name: "Education", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Flood relief kits for Bekasi/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);

  await expect(page.getByRole("button", { name: "Search categories", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Search categories", exact: true }).click();
  await page.getByRole("radio", { name: "Education", exact: true }).click();
  await expect(page).toHaveURL(/\/causes\?c=Education$/);
  await expect(page.getByRole("link", { name: /Flood relief kits for Bekasi/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Category: Education. Change", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search categories", exact: true }).fill("disaster");
  await expect(page.getByRole("radio", { name: "Education", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: "Disaster relief", exact: true }).click();
  await expect(page).toHaveURL(/\/causes\?c=Disaster\+relief$/);
  await expect(page.getByRole("link", { name: /Flood relief kits for Bekasi/ })).toBeVisible();

  await page.getByRole("button", { name: "Category: Disaster relief. Change", exact: true }).click();
  await page.getByRole("radio", { name: "All categories", exact: true }).click();
  await filters.getByRole("button", { name: "Status: Status", exact: true }).click();
  await page.getByRole("menuitemradio", { name: /awaiting proof/i }).click();
  await expect(page).toHaveURL(/\/causes\?s=Awaiting\+proof$/);
  await expect(page.getByRole("link", { name: /Flood relief kits for Bekasi/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /A community library in Jakarta/ })).toHaveCount(0);
});

// The phone's Back (lib/ui/useBackCloses.ts) as on an iPhone. It left Causes with a list or a menu open.
test("Back closes the category list and the status menu, and what was picked in them leaves nothing for Back to do twice", async ({ page }) => {
  await page.addInitScript(() => { delete (window as { CloseWatcher?: unknown }).CloseWatcher; });
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await catalogRoute(page, [], [catalogCause("1", "A community library in Jakarta", "Education", "Funding"),
    catalogCause("2", "Flood relief kits for Bekasi", "Disaster relief", "AwaitingProof")]);
  await page.goto("/learn");
  await page.goto("/causes");
  const categories = page.getByRole("button", { name: "Search categories", exact: true }), find = page.getByRole("searchbox", { name: "Search categories", exact: true });
  await categories.click();
  await find.fill("dis");
  await sheetBack(page);
  await expect(find).toHaveCount(0);
  const status = page.getByRole("button", { name: "Status: Status", exact: true }), menu = page.getByRole("menuitemradio");
  await status.click();
  await expect(menu.first()).toBeVisible();
  await sheetBack(page);
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/\/causes$/);
  await status.click();
  await page.getByRole("menuitemradio", { name: /awaiting proof/i }).click();
  await expect(page).toHaveURL(/\/causes\?s=Awaiting\+proof$/);
  await categories.click();
  await expect(find).toHaveValue("");
  await page.getByRole("radio", { name: "Disaster relief", exact: true }).click();
  await expect(page).toHaveURL(/c=Disaster\+relief/);
  await expect(page.getByRole("link", { name: /Flood relief kits for Bekasi/ }).first()).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/learn$/);
});

// 25 Dec 2026: "Kategorya" read "Kateg…" on a 390 px phone. Where a word has no room, the button shows its icons alone.
test("the category button's word is whole or not there, never cut", async ({ page, baseURL }) => {
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await catalogRoute(page, [], [catalogCause("1", "A community library in Jakarta", "Education", "Funding")]);
  for (const locale of ["en", "tl", "id", "vi"]) for (const width of [360, 390, 412]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/causes");
    const button = page.locator('#app-content [data-look="chip"] button').first();
    await expect(button).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => document.fonts.ready);
    expect(await button.locator("span").evaluateAll(words => words.map(word => word.scrollWidth - word.clientWidth)), `${locale} at ${width}`).toEqual([0]);
  }
});

test("live Causes includes a published v2 cause and opens its v2 detail route", async ({ page }) => {
  await catalogRoute(page, []);
  const cause = catalogCause("12", "Community meals in Jakarta", "Care & meals", "Funding", "25000000");
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: "1800000000", nextOffset: null, causes: [cause] },
  } }));
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.goto("/causes");

  const card = page.getByRole("tabpanel").getByRole("link", { name: /Community meals in Jakarta/ });
  await expect(page.getByRole("region", { name: "Care & meals", exact: true }).getByRole("link", { name: /Community meals in Jakarta/ }))
    .toHaveAttribute("href", "/cause/v2-12");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("href", "/cause/v2-12");
});

test("an invalid live catalog fails closed and can be retried", async ({ page }) => {
  // Read just now: an older answer is asked for once more (lib/catalog-fresh.ts), and here every request counts.
  const now = String(Math.floor(Date.now() / 1000));
  let requests = 0;
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => {
    requests += 1;
    return route.fulfill({ status: requests === 1 ? 503 : 200, json: requests === 1
      ? { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." }
      : { ok: true, page: { contractId, now, nextBefore: null, trendingAsOf: null, causes: [] } } });
  });
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now, nextOffset: null, causes: [] },
  } }));
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.goto("/causes");
  await expect(page.locator('div[role="alert"]').filter({ hasText: "Causes could not load" })).toBeVisible();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No causes yet", exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

test("Saved never shows a browser-only list; without a verified account it says so and saves nothing", async ({ page }) => {
  // The old localStorage list is not account data: it must not appear as anyone's Saved causes.
  await page.addInitScript(() => localStorage.setItem("salapi.cause-v1.saved.v1", JSON.stringify(["v2-12"])));
  const cause = catalogCause("12", "Community meals in Jakarta", "Care & meals", "Funding", "25000000");
  await catalogRoute(page, [], [cause]);
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  await page.goto("/causes");
  const save = page.getByRole("tabpanel").getByRole("button", { name: "Save Community meals in Jakarta", exact: true });
  await expect(save).toHaveAttribute("aria-pressed", "false");
  // This harness has no Supabase account service: a tap is refused honestly and nothing is kept in the browser.
  await save.click();
  await expect(page.getByText("Saved causes could not be updated. Try again.", { exact: true })).toBeVisible();
  await expect(save).toHaveAttribute("aria-pressed", "false");
  // Without a price the card still shows the on-chain raised amount, in the same unit as the goal.
  await expect(page.getByRole("tabpanel").getByRole("img", { name: "2.50 XLM", exact: true })).toBeVisible();
  await expect(page.getByRole("tabpanel")).toContainText(/raised.*of 10\.00\sXLM/);
  await page.goto("/saved");
  await expect(page.getByRole("heading", { name: "Saved causes", exact: true })).toBeVisible();
  await expect(page.locator("#app-content").getByRole("alert")).toContainText("Saved causes could not load. Try again.");
  await expect(page.getByRole("link", { name: /Community meals in Jakarta/ })).toHaveCount(0);
});

test("an empty category or unknown slug opens the Donate page, as the prototype does", async ({ page }) => {
  await catalogRoute(page, [], [catalogCause("12", "Community meals in Jakarta", "Care & meals", "Funding", "25000000")]);
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  for (const path of ["/causes/housing", "/causes/not-a-category"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/causes$/);
    await expect(page.getByRole("tabpanel").getByRole("link", { name: /Community meals in Jakarta/ })).toBeVisible();
  }
  await page.goto("/causes/care-meals");
  await expect(page.getByRole("heading", { name: "Care & meals", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Community meals in Jakarta/ })).toHaveAttribute("href", "/cause/v2-12");
});
