import { expect, test, type Page } from "@playwright/test";
import { HOME_CATALOG_NOW, homeCause, mockHomeCauses } from "./helpers/home-campaigns";

// Owner, 4 Dec 2026, on Home: (1) the small New and Almost there cards cut their figures ("47.47%", "78.89%") in half
// when their title took two lines; (2) the Category picker showed seven tiles, only the categories an open cause sat
// in, where the prototype shows every category. Every read is mocked.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Mocked catalog reads never target a live deployment");
});

const DAY = 86_400;
const picks = [
  homeCause("31", "Emergency dialysis for Ate Mei in Quezon City", { recentDonorCount: 6, netTotal: "25000000",
    createdAt: String(HOME_CATALOG_NOW - 40 * DAY), coverSrc: "/prototype-causes/campaign-mei.jpg" }),
  homeCause("30", "Help Ibu Sari's family rebuild their kitchen after the flood in Bekasi", { category: "Family", netTotal: "47470000",
    createdAt: String(HOME_CATALOG_NOW - 2 * DAY), coverSrc: "/prototype-causes/cause-jakarta-kitchen.jpg" }),
  homeCause("29", "New school roofs for Bantayan Island after the typhoon season", { category: "Education", netTotal: "78890000",
    createdAt: String(HOME_CATALOG_NOW - 40 * DAY), coverSrc: "/prototype-causes/campaign-bantayan.jpg" }),
];
// The live catalog's six categories (Medical, Family, Education, plus these three).
const catalog = [...picks,
  homeCause("28", "Flood kits for Marikina", { category: "Disaster relief", createdAt: String(HOME_CATALOG_NOW - 40 * DAY) }),
  homeCause("27", "A reading room for Barangay San Roque", { category: "Community", createdAt: String(HOME_CATALOG_NOW - 40 * DAY) }),
  homeCause("26", "Hot meals for night-shift nurses", { category: "Care & meals", createdAt: String(HOME_CATALOG_NOW - 40 * DAY) }),
];

async function openHome(page: Page, baseURL: string, { locale = "en", theme = "light" } = {}) {
  await page.addInitScript(([lang, look]) => {
    localStorage.setItem("salapi_locale", lang);
    localStorage.setItem("salapi-theme", look);
  }, [locale, theme]);
  await page.context().addCookies([{ name: "salapi-theme", value: theme, url: new URL(baseURL).origin }]);
  await mockHomeCauses(page, catalog);
  await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await expect(page.getByTestId("home-cause-pick")).toHaveCount(3, { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** Each pick card's box, its figure's, its bar's, its title's and tag's, and whether the figure is the thing drawn on top at its middle. */
function cardGeometry(page: Page) {
  return page.getByTestId("home-cause-pick").evaluateAll(cards => cards.map(card => {
    const box = (element: Element | null) => element ? element.getBoundingClientRect().toJSON() as DOMRect : null;
    const foot = card.querySelector('[role="img"]')!.parentElement!;
    const figure = foot.querySelector(':scope > [aria-hidden="true"]')!;
    const title = card.querySelector('[class*="title"]:not([class*="titleBox"])')!;
    const f = figure.getBoundingClientRect();
    const hit = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
    const titleStyle = getComputedStyle(title);
    const borders = getComputedStyle(card);
    // A narrow phone draws Home smaller (CSS zoom, lib/home-fit.ts): boxes are measured zoomed, styles are not.
    const zoom = Number(getComputedStyle(card.closest('[data-testid="home-dashboard"]')!).zoom) || 1;
    return {
      kind: card.getAttribute("data-pick"), card: box(card), figure: box(figure), bar: box(card.querySelector('[role="img"]')),
      tag: box(card.querySelector('[class*="tag"]')), title: titleStyle.display === "none" ? null : box(title),
      titleLine: parseFloat(titleStyle.lineHeight) * zoom, figureLine: parseFloat(getComputedStyle(figure).lineHeight) * zoom,
      // The figure rolls through MoneyFlow (@number-flow/react): its digits live in a shadow root, its label holds the figure.
      figureText: figure.querySelector("[aria-label]")?.getAttribute("aria-label") ?? figure.textContent, figureSize: getComputedStyle(figure).fontSize,
      figureOnTop: !!hit && figure.contains(hit), border: parseFloat(borders.borderBottomWidth) * zoom,
    };
  }));
}

const viewports = [
  { width: 320, height: 568 }, { width: 320, height: 740 }, { width: 375, height: 667 }, { width: 375, height: 812 },
  { width: 393, height: 659 }, { width: 393, height: 852 },
];
const looks = [
  ...viewports.flatMap(viewport => (["en", "id"] as const).map(locale => ({ viewport, locale, theme: "light" }))),
  { viewport: { width: 393, height: 852 }, locale: "tl", theme: "dark" },
  { viewport: { width: 320, height: 568 }, locale: "vi", theme: "dark" },
];

for (const { viewport, locale, theme } of looks) {
  test(`pick cards keep their bar and figure inside the card at ${viewport.width}x${viewport.height} in ${locale.toUpperCase()} (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize(viewport);
    await openHome(page, baseURL!, { locale, theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const fit = await page.getByTestId("home-dashboard").getAttribute("data-fit");
    const cards = await cardGeometry(page);
    expect(cards.map(card => card.kind)).toEqual(["trending", "new", "almost"]);
    // One figure format in every language, as the source and the amounts beside it (en-US).
    expect(cards.map(card => card.figureText)).toEqual(["25%", "47.47%", "78.89%"]);
    for (const card of cards) {
      const inner = { top: card.card.top + card.border, bottom: card.card.bottom - card.border, left: card.card.left, right: card.card.right };
      // The figure and the bar sit wholly inside the card, and nothing is drawn over the figure.
      for (const part of [card.figure!, card.bar!]) {
        expect(part.top, `${card.kind}: top`).toBeGreaterThanOrEqual(inner.top - 0.5);
        expect(part.bottom, `${card.kind}: bottom`).toBeLessThanOrEqual(inner.bottom + 0.5);
        expect(part.left, `${card.kind}: left`).toBeGreaterThanOrEqual(inner.left - 0.5);
        expect(part.right, `${card.kind}: right`).toBeLessThanOrEqual(inner.right + 0.5);
      }
      expect(card.figure!.height, `${card.kind}: the figure's whole line`).toBeGreaterThanOrEqual(card.figureLine - 0.5);
      expect(card.figureOnTop, `${card.kind}: the figure is not covered or clipped`).toBe(true);
      expect(card.figureSize).toBe(fit === "short" ? "11px" : "14px");
      // The title shows whole lines only, sits under the tag and above the bar.
      if (card.title) {
        const lines = card.title.height / card.titleLine;
        expect(Math.abs(lines - Math.round(lines)), `${card.kind}: ${card.title.height}px title`).toBeLessThan(0.05);
        expect(Math.round(lines)).toBeGreaterThanOrEqual(1);
        expect(Math.round(lines)).toBeLessThanOrEqual(fit === "short" ? 1 : 2);
        expect(card.title.bottom).toBeLessThanOrEqual(card.bar!.top + 0.5);
        expect(card.title.top).toBeGreaterThanOrEqual(card.tag!.bottom - 0.5);
      }
    }
    // The wide Trending card has room for its title on a tall phone.
    if (fit === "full") expect(cards[0].title).not.toBeNull();
  });
}

test("Home's Category picker shows every category, scrolls above the tab bar, and an empty one shows the empty state", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page, baseURL!);
  await page.getByRole("button", { name: "Search categories" }).click();
  const picker = page.getByRole("dialog", { name: "Cause categories" });
  const tiles = picker.getByRole("radio");
  await expect(tiles).toHaveText(["All categories", "Community", "Medical", "Disaster relief", "Education", "Family", "Care & meals",
    "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"]);
  await expect(picker.getByRole("radio", { name: "All categories" })).toHaveAttribute("aria-checked", "true");
  // Each category has its drawing.
  await expect(picker.locator('[role="radio"] img')).toHaveCount(12);

  const placement = async () => page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Cause categories"]')!.getBoundingClientRect();
    const grid = document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Cause categories"]')!;
    const bar = [...document.querySelectorAll<HTMLElement>(".sl-tabbar, .sl-tabbar-create")].map(part => part.getBoundingClientRect().top);
    return { top: dialog.top, bottom: dialog.bottom, barTop: Math.min(...bar), scrolls: grid.scrollHeight > grid.clientHeight + 1 };
  });
  const tall = await placement();
  expect(tall.bottom, "the dropdown ends above the tab bar and its round +").toBeLessThanOrEqual(tall.barTop - 8);
  // The last tile is reached by scrolling the grid, inside the dropdown.
  await picker.getByRole("radiogroup", { name: "Cause categories" }).evaluate(grid => grid.scrollTo({ top: grid.scrollHeight, behavior: "instant" }));
  const water = await picker.getByRole("radio", { name: "Clean water" }).boundingBox();
  expect(water!.y).toBeGreaterThanOrEqual(tall.top - 0.5);
  expect(water!.y + water!.height).toBeLessThanOrEqual(tall.bottom + 0.5);

  // A category with no cause: its pick is kept and Home shows its empty state; See all keeps it.
  await picker.getByRole("radio", { name: "Housing" }).click();
  await expect(page).toHaveURL(/\/app\?cat=Housing$/);
  await expect(page.getByTestId("home-cause-pick")).toHaveCount(0);
  const causes = page.getByRole("region", { name: "Causes", exact: true });
  await expect(causes.getByRole("heading", { name: "No picks in this category." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Category: Housing. Change" })).toBeVisible();
  await expect(causes.getByRole("link", { name: "See all", exact: true })).toHaveAttribute("href", "/causes?c=Housing");

  // A short phone: still every tile, the grid scrolls, and the dropdown never reaches the tab bar.
  await page.setViewportSize({ width: 375, height: 667 });
  await page.getByRole("button", { name: "Category: Housing. Change" }).click();
  await expect(tiles).toHaveCount(13);
  const short = await placement();
  expect(short.scrolls, "the grid scrolls in the room left").toBe(true);
  expect(Math.max(short.bottom, short.top)).toBeLessThanOrEqual(short.barTop - 8);
  await picker.getByRole("radio", { name: "Medical" }).click();
  await expect(page.getByTestId("home-cause-pick")).toHaveCount(1);
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const NOW = 1_800_000_000;
const browseCause = (id: string, title: string, category: string) => ({
  id, title, category, summary: `${title} summary.`, creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID",
  coverSrc: "https://media.example/cause.jpg", media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
  createdAt: String(NOW - 40 * DAY), fundingDeadline: String(NOW + DAY), goal: "1000000000000", goalUsdCents: 20_000,
  total: "50000000", netTotal: "50000000", donorCount: 2, recentDonorCount: 2, ratings: { count: 0, sum: 0 }, state: "Funding", paused: false, recurring: false,
});

test("Causes' Category picker offers the same list, and an empty category shows its empty state", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: String(NOW), nextBefore: null, trendingAsOf: null, causes: [] } } }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: String(NOW), nextOffset: null, causes: [
      browseCause("12", "Community meals in Jakarta", "Care & meals"), browseCause("11", "A water tank for a school", "Education"),
    ] } } }));
  await page.goto("/causes", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Search categories", exact: true }).click();
  const tiles = page.getByRole("dialog", { name: "Cause categories" }).getByRole("radio");
  await expect(tiles).toHaveText(["All categories", "Community", "Medical", "Disaster relief", "Education", "Family", "Care & meals",
    "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"]);
  await page.getByRole("radio", { name: "Clean water", exact: true }).click();
  await expect(page).toHaveURL(/\/causes\?c=Clean\+water$/);
  await expect(page.getByRole("heading", { name: "No Clean water causes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
  // Home's See all on an empty category lands on the same empty state.
  await page.goto("/causes?c=Housing", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "No Housing causes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Category: Housing. Change", exact: true })).toBeVisible();
});
