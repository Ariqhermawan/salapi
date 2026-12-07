import { test, expect, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../lib/i18n/config";
import { HOME_CATALOG_NOW, homeCause, mockHomeCauses } from "./helpers/home-campaigns";

const homeSelector = '[data-testid="home-dashboard"], [data-testid="prototype-home"]';

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.__salapiNavigation)), { timeout: 20000 }).toBe(true);
}

async function home(page: Page, path = "/") {
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 45000 });
  await ready(page);
  await expect(page.locator(homeSelector)).toHaveCount(1, { timeout: 20000 });
}

async function back(page: Page) {
  const button = page.locator("#app-content").getByRole("button", { name: /^Back(?: to .+)?$/ }).first();
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
}

test.beforeEach(async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: LOCALE_COOKIE, value: "en", url: new URL(baseURL ?? "http://localhost:4747").origin }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockHomeCauses(page, [
    homeCause("20", "Navigation QA cause"),
    homeCause("19", "Community QA cause", { category: "Community", recentDonorCount: 1 }),
  ]);
});

test("Browser Back from the Donate tab restores the category and query on the actual Home entry", async ({ page }) => {
  await home(page, "/app?entry=home-cause");
  await page.getByRole("button", { name: "Search categories" }).click();
  await page.getByRole("radio", { name: "Medical" }).click();
  await expect(page).toHaveURL(/\/app\?entry=home-cause&cat=Medical$/);
  const route = page.url();
  await expect(page.getByTestId("home-cause-pick")).toHaveAttribute("data-cause-href", "/cause-v1/20");
  await page.getByRole("link", { name: "See all", exact: true }).click();
  await expect(page).toHaveURL(/\/causes\?c=Medical$/);
  await expect(page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Donate", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#app-content").getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(new URL(route, page.url()).href);
  await expect(page.locator(homeSelector)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Category: Medical. Change" })).toBeVisible();
});

test("Home shows published Cause v2 campaigns and links to their detail page", async ({ page }) => {
  await mockHomeCauses(page, []);
  await page.route("**/api/public/cause-campaign-v2/catalog?offset=0&scope=browse", route => route.fulfill({ json: {
    ok: true, page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD",
      now: String(HOME_CATALOG_NOW), nextOffset: null,
      causes: [homeCause("12", "V2 community kitchen", { createdAt: String(HOME_CATALOG_NOW - 10),
        coverSrc: "https://media.example/cause.jpg", recentDonorCount: null })] },
  } }));
  await home(page, "/app?entry=home-cause");

  const card = page.getByTestId("home-cause-pick").filter({ hasText: "V2 community kitchen" });
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-cause-href", "/cause/v2-12");
  // The pick opens the peek over Home (source `CausePeek`): Full page and Donate lead to the detail page,
  // and closing it leaves Home where it was.
  await card.click();
  const peek = page.getByTestId("cause-peek");
  await expect(peek).toBeVisible();
  await expect(page).toHaveURL(/\/app\?entry=home-cause&pick=new&cause=[^&]+$/);
  await expect(peek.getByRole("link", { name: "Full page", exact: true })).toHaveAttribute("href", "/cause/v2-12");
  await expect(page.getByTestId("cause-peek-donate")).toHaveAttribute("href", "/cause/v2-12?donate=1");
  await peek.getByRole("button", { name: "Close", exact: true }).click();
  await expect(peek).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\?entry=home-cause$/);
  await expect(page.locator(homeSelector)).toHaveCount(1);
});

test("Home See all opens Causes and the separate campaign catalogs remain available", async ({ page }) => {
  await home(page);
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true,
    page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD", now: "1800000000", nextBefore: null,
      trendingAsOf: null, causes: [] },
  } }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD",
      now: "1800000000", nextOffset: null, causes: [] },
  } }));
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "unavailable", source: "CoinGecko", reason: "provider-unavailable",
  } }));
  await page.locator(`${homeSelector} section[aria-labelledby="prototype-home-causes"]`).getByRole("link", { name: "See all", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No causes yet", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true })).toBeVisible();

  await page.goto("/campaigns?mode=testnet");
  await expect(page.getByRole("link", { name: "Testnet causes", exact: true })).toHaveAttribute("aria-current", "page");
  // The fictional examples catalog closed in production on 2 Dec 2026; its tab now opens the live catalog.
  await page.getByRole("navigation", { name: "Cause discovery", exact: true }).getByRole("link", { name: "Current causes", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible();
});

test("Main tabs navigate to Home, Donate, Cause creation, Activity and You", async ({ page }) => {
  await home(page);
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  await nav.getByRole("button", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Donate", exact: true })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  if (process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") {
    await page.getByRole("link", { name: "Arisan", exact: true }).click();
    await expect(page).toHaveURL(/\/vaults$/);
  } else {
    // Arisan is closed to new rooms in production (owner, 3 Dec 2026): the tile is Coming soon, like Social feed.
    const arisan = page.getByTestId("arisan-coming-soon");
    await expect(arisan).toHaveAttribute("aria-disabled", "true");
    await expect(arisan).toContainText("Coming soon");
    // Same as the Social feed tile: dimmed (aria-disabled), still tappable for its toast.
    await arisan.click({ force: true });
    await expect(page.getByRole("status").filter({ hasText: "Arisan is coming soon" })).toBeVisible();
    await expect(page).toHaveURL(/\/app$/);
  }
  await expect(nav.getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Cause", exact: true }).click();
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByRole("heading", { name: "Create cause", exact: true })).toBeVisible();
  await home(page);
  await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Activity", exact: true }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByRole("heading", { name: "Activity", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "You", exact: true }).click();
  await expect(page).toHaveURL(/\/you$/);
  await expect(page.getByRole("heading", { name: "You", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator(homeSelector)).toHaveCount(1);
});

test("legacy NGO directory alias opens the Disaster Vault NGO directory", async ({ page }) => {
  await page.goto("/profiles?type=ngo", { waitUntil: "domcontentloaded", timeout: 45000 });
  await ready(page);
  await expect(page).toHaveURL(/\/vault\?cat=all$/);
  const directory = page.getByRole("region", { name: "All NGOs" });
  await expect(directory).toBeVisible();
  await expect(directory).toBeInViewport();
  await expect(directory.getByRole("group", { name: "NGO category" })).toBeVisible();
  await expect(directory.getByText("No official registry entry is linked to an organization-held Testnet wallet in Salapi yet. Wallet acceptance alone does not verify an NGO or aid delivery.", { exact: true })).toBeVisible();
  await expect(directory.getByRole("link", { name: "Check the DSWD Kaagapay directory", exact: true }))
    .toHaveAttribute("href", "https://kaagapay.dswd.gov.ph/#beneficiaries");
  await expect(directory.getByText("0", { exact: true })).toBeVisible();
  await expect(directory.getByText("Tulong Cebu Relief", { exact: true })).toHaveCount(0);
  if (process.env.DISASTER_QA_SCREENSHOTS) {
    await directory.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-ngo-directory-unverified-empty-state.png` });
  }
  // Guardian controls are for configured guardians only; the D3 archive link lives in the Activity tab's public proof.
  await expect(page.getByText("On-chain approvals and guardian controls", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Review original D3 balance, history and guardian controls/ })).toHaveCount(0);
  // Source ngoCategoriesInUse: with no registry-backed NGO, only "All" is offered, and a category link falls back to all.
  await expect(directory.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(directory.getByRole("button", { name: "Relief", exact: true })).toHaveCount(0);
  await page.goto("/vault?cat=relief", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.getByRole("region", { name: "All NGOs" }).getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "All NGOs" }).getByText("No official registry entry is linked", { exact: false })).toBeVisible();
});

test("unregistered NGO sample slugs are not public profiles", async ({ page }) => {
  const response = await page.goto("/ngo/tulong-cebu", { waitUntil: "domcontentloaded", timeout: 45000 });
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Tulong Cebu Relief", exact: true })).toHaveCount(0);
});

test("Arisan create flow returns to its room list", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "Arisan is closed to new rooms in production (owner, 3 Dec 2026)");
  await page.goto("/vaults", { waitUntil: "domcontentloaded", timeout: 45000 });
  await ready(page);
  const create = page.getByRole("link", { name: "Create a room", exact: true }).or(page.getByRole("button", { name: "Create a room", exact: true }));
  await create.click();
  await expect(page).toHaveURL(/\/arisan\/new$/);
  await expect(page.getByRole("heading", { name: /Create|New room/i })).toBeVisible();
  await back(page);
  await expect(page).toHaveURL(/\/vaults$/);
  const join = page.getByRole("link", { name: "Join with a code", exact: true }).or(page.getByRole("button", { name: "Join with a code", exact: true }));
  await expect(join).toBeVisible();
});

test("Circles detail and organizer routes keep their actual parent on Back", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "The Circles examples render only in local preview");
  await page.goto("/circles/tino-relief?tab=updates&entry=detail-query", { waitUntil: "domcontentloaded", timeout: 45000 });
  await ready(page);
  await expect(page.locator("#circle-tab-updates")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("link", { name: /^View example organizer profile:/ }).click();
  await expect(page).toHaveURL(/\/circles\/tino-relief\/organizer$/);
  await back(page);
  await expect(page).toHaveURL(/\/circles\/tino-relief\?tab=updates&entry=detail-query$/);
  await expect(page.locator("#circle-tab-updates")).toHaveAttribute("aria-selected", "true");
});

test("A direct cause detail falls back to the Circles index without trusted history", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "The Circles examples render only in local preview");
  await page.goto("/circles/tino-relief", { waitUntil: "domcontentloaded", timeout: 45000 });
  await ready(page);
  await expect(page.locator("h1#circle-title")).toBeVisible();
  await back(page);
  await expect(page).toHaveURL(/\/circles$/);
  await expect(page.getByRole("heading", { name: "A cause can bring us closer.", exact: true })).toBeVisible();
});

test("App Back does not traverse an untrusted external predecessor", async ({ page }) => {
  await page.goto("about:blank#qa-other-origin");
  // A Learn article falls back to Learn, whose route is served in every build.
  await page.goto("/learn/grow", { waitUntil: "domcontentloaded", timeout: 45000 });
  await ready(page);
  await back(page);
  await expect(page).toHaveURL(/\/learn$/);
  await page.goBack();
  await expect(page).toHaveURL("about:blank#qa-other-origin");
});
