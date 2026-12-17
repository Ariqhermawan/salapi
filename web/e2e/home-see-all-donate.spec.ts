import { expect, test, type Page } from "@playwright/test";
import { HOME_CATALOG_NOW, homeCause, mockHomeCauses } from "./helpers/home-campaigns";

// Tester D4 (board farreledwin/salapi#18, 17 Dec 2026): Home called its section "Causes", but its "See all" opened the
// Donate tab, and Home stayed lit until the Donate screen came, so it felt like another feature that pushed you out of
// Home. One name for one place: Home's section, the Donate page's title and the tab bar say the same word, and the
// Donate tab lights as soon as "See all" is tapped. Every read is mocked.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Mocked catalog reads never target a live deployment");
});

const DAY = 86_400;
const causes = [
  homeCause("31", "Emergency dialysis for Ate Mei in Quezon City", { recentDonorCount: 6, createdAt: String(HOME_CATALOG_NOW - 40 * DAY) }),
  homeCause("30", "Help Ibu Sari's family rebuild their kitchen after the flood in Bekasi", { category: "Family", netTotal: "47470000",
    createdAt: String(HOME_CATALOG_NOW - 2 * DAY) }),
  homeCause("29", "New school roofs for Bantayan Island after the typhoon season", { category: "Education", netTotal: "78890000",
    createdAt: String(HOME_CATALOG_NOW - 40 * DAY) }),
  homeCause("28", "Flood kits for Marikina", { category: "Disaster relief", createdAt: String(HOME_CATALOG_NOW - 40 * DAY) }),
];

/** Holds Next's request for the Donate screen (its RSC payload) for `ms`, as a slow connection would. */
async function slowDonateScreen(page: Page, ms: number) {
  await page.route(url => url.pathname === "/causes", async route => {
    if (route.request().headers()["rsc"]) await new Promise(resolve => setTimeout(resolve, ms));
    await route.continue();
  });
}

async function openHome(page: Page, locale = "en") {
  await page.addInitScript(lang => localStorage.setItem("salapi_locale", lang), locale);
  await mockHomeCauses(page, causes);
  await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45_000 });
}

test("Home's See all opens the Donate tab under the same name and lights it as it is tapped", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  const donateTab = nav.getByRole("button", { name: "Donate", exact: true });
  const section = page.getByRole("region", { name: "Donate", exact: true });
  await expect(section.getByRole("heading", { name: "Donate", exact: true, level: 2 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("home-cause-pick")).toHaveCount(3, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(donateTab).not.toHaveAttribute("aria-current", "page");

  // One screen: Home does not scroll with the renamed heading.
  const fit = await page.locator(".sl-main").evaluate(main => main.scrollHeight - main.clientHeight);
  expect(fit).toBeLessThanOrEqual(0);

  await slowDonateScreen(page, 1_200);
  await section.getByRole("link", { name: "See all", exact: true }).click();
  // Lit before the Donate screen has come: Home is still the page on screen.
  await expect(donateTab).toHaveAttribute("aria-current", "page", { timeout: 600 });
  expect(new URL(page.url()).pathname).toBe("/app");
  await expect(nav.getByRole("button", { name: "Home", exact: true })).not.toHaveAttribute("aria-current", "page");

  await expect(page).toHaveURL(/\/causes$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Donate", exact: true, level: 1 })).toBeAttached();
  await expect(page).toHaveTitle(/^Donate · Salapi$/);
  await expect(donateTab).toHaveAttribute("aria-current", "page");

  // Back is Home again, lit as Home.
  await page.goBack();
  await expect(page).toHaveURL(/\/app$/);
  await expect(nav.getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
});

test("a See all for a category keeps it, and opens Donate lit", async ({ page }) => {
  await openHome(page);
  await expect(page.getByTestId("home-cause-pick")).toHaveCount(3, { timeout: 20_000 });
  await page.getByRole("button", { name: "Search categories" }).click();
  await page.getByRole("dialog", { name: "Cause categories" }).getByRole("radio", { name: "Family" }).click();
  const seeAll = page.getByRole("region", { name: "Donate", exact: true }).getByRole("link", { name: "See all", exact: true });
  await expect(seeAll).toHaveAttribute("href", "/causes?c=Family");
  await slowDonateScreen(page, 1_200);
  await seeAll.click();
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  await expect(nav.getByRole("button", { name: "Donate", exact: true })).toHaveAttribute("aria-current", "page", { timeout: 600 });
  await expect(page).toHaveURL(/\/causes\?c=Family$/, { timeout: 20_000 });
});

// The section and the tab say the same word in every language (Tagalog keeps the tab's "Donate").
for (const [locale, word] of [["tl", "Donate"], ["id", "Donasi"], ["vi", "Quyên góp"]] as const) {
  test(`Home's section and the Donate tab both say "${word}" in ${locale}`, async ({ page }) => {
    await openHome(page, locale);
    await expect(page.locator("#prototype-home-causes")).toHaveText(word, { timeout: 20_000 });
    await expect(page.getByRole("navigation").locator('[aria-current="page"], button').filter({ hasText: word })).toHaveCount(1);
  });
}

test.describe("the web version on a computer", () => {
  test.use({ isMobile: false, hasTouch: false });

  test("This week's See all opens the page titled Donate, with the Donate tab lit at once", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1536, height: 709 });
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: new URL(baseURL!).origin }]);
    await openHome(page);
    const week = page.getByRole("region", { name: "This week on Salapi", exact: true });
    await expect(week).toBeVisible({ timeout: 20_000 });
    const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
    const donateTab = nav.getByRole("button", { name: "Donate", exact: true });
    await slowDonateScreen(page, 1_200);
    await week.getByRole("link", { name: "See all", exact: true }).click();
    await expect(donateTab).toHaveAttribute("aria-current", "page", { timeout: 600 });
    await expect(page).toHaveURL(/\/causes$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Donate", exact: true, level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Causes", exact: true, level: 1 })).toHaveCount(0);
    await expect(donateTab).toHaveAttribute("aria-current", "page");
  });
});
