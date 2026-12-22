import { expect, test, type Page } from "@playwright/test";

// Owner, 17 Dec 2026: on the web version's Causes, Trending is the Highlights card, and it fits on one screen at laptop
// sizes, in Light and Dark, down to Read story and Donate above the dock with no scrolling. New and Closest to goal
// follow as chapters made like For you's: the same cards, a heading with Browse's icon, a count and Explore.
//
// The harness lists one cause without a Testnet read (New, and Closest to goal as nothing is past half). Here it is
// given three donors this week so it trends too; the card gets a title on two lines, as most live causes have.

const SIZES = [[1366, 768], [1440, 900], [1707, 932]] as const;
const TWO_LINES = "Solar lamps for a dark village lane in Central Lombok";
const HIGHLIGHTS = 'section[aria-labelledby="web-causes-highlights"]';

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The causes harness runs only on development and CI servers");
});
// A catalog re-read still on its way when a test ends is let go.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

async function open(page: Page, baseURL: string, theme: string, trending: boolean) {
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
  await page.route("**/api/public/landing-stats*", route => route.fulfill({ json: { stats: { donors: 54, organizers: 13 } } }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  if (trending) await page.route(/\/api\/public\/cause-campaign-v\d\/catalog/, async route => {
    const response = await route.fetch();
    const json = await response.json();
    for (const cause of json.page?.causes ?? []) cause.recentDonorCount = 3;
    await route.fulfill({ response, json });
  });
  await page.goto("/causes");
  // Measured once it has risen into place (the cards' reveal).
  const card = page.locator(`${HIGHLIGHTS} article`);
  await expect(card).toHaveAttribute("data-in", "", { timeout: 30_000 });
  await card.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
}

for (const theme of ["light", "dark"]) for (const [width, height] of SIZES) {
  test(`Causes' Trending card fits above the dock at ${width} × ${height} (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    await open(page, baseURL!, theme, true);
    const card = page.locator(`${HIGHLIGHTS} article`);
    await expect(card.locator("header")).toContainText("Trending");
    await expect(card.locator("header")).toContainText("Most donors this week");
    await expect(page.getByRole("tab")).toHaveCount(0);
    await card.locator("h3 a").evaluate((link, title) => { link.textContent = title; }, TWO_LINES);
    const at = await page.evaluate(selector => {
      const box = (element: Element | null | undefined) => element!.getBoundingClientRect();
      const article = document.querySelector(`${selector} article`)!;
      const actions = [...article.querySelectorAll("a, button")].filter(element => /^(Read story|Donate)/.test(element.textContent?.trim() ?? ""));
      return { scrollY, lines: Math.round(box(article.querySelector("h3")).height / parseFloat(getComputedStyle(article.querySelector("h3")!).lineHeight)),
        card: box(article).bottom, actions: actions.map(element => box(element).bottom), dock: box(document.querySelector('nav[aria-label="Main navigation"]')).top };
    }, HIGHLIGHTS);
    expect(at.scrollY, "no scrolling").toBe(0);
    expect(at.lines, "a two-line title").toBe(2);
    expect(at.actions, "Read story and Donate").toHaveLength(2);
    for (const bottom of at.actions) expect(bottom, "Read story and Donate above the dock").toBeLessThanOrEqual(at.dock);
    expect(at.card, "the card above the dock").toBeLessThanOrEqual(at.dock);
  });
}

for (const theme of ["light", "dark"]) {
  test(`New and Closest to goal follow as chapters made like For you's (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, baseURL!, theme, true);
    // Chapters in order: New, Closest to goal, then the categories (a guest has no For you).
    const headings = await page.locator("section[aria-labelledby^='web-causes-'] > header h2").allTextContents();
    expect(headings.slice(0, 3)).toEqual(["New", "Closest to goal", "Community"]);
    const rail = page.getByRole("navigation", { name: "Browse" });
    for (const [key, name] of [["new", "New"], ["closest", "Closest to goal"]]) {
      const chapter = page.locator(`section[aria-labelledby="web-causes-${key}"]`);
      await expect(chapter.locator("header small")).toHaveText("1 cause");
      await expect(chapter.locator(`header svg[data-kind="${key}"]`)).toBeVisible();
      await expect(rail.getByRole("button", { name: new RegExp(`^${name}\\s*1$`) })).toBeVisible();
      const card = chapter.locator("article");
      await expect(card).toHaveCount(1);
      await expect(card.getByRole("link", { name: /^Read story/ })).toBeVisible();
      await expect(card.getByRole("link", { name: /^Donate/ })).toBeVisible();
      // Closest to goal says what the cause still needs where For you gives its reason; New has no such line.
      await expect(card.locator('p[data-kind="almost"]')).toHaveCount(key === "closest" ? 1 : 0);
    }
    await expect(page.locator('section[aria-labelledby="web-causes-closest"] article p[data-kind="almost"]')).toHaveText(/to go|of goal/);
    // Explore, like Browse's row, opens the kind's own page.
    await page.locator('section[aria-labelledby="web-causes-closest"] header').getByRole("button", { name: "Explore" }).click();
    await expect(page.getByRole("heading", { name: "Closest to goal · 1 cause" })).toBeVisible();
    await expect(rail.getByRole("button", { name: /^Closest to goal/ })).toHaveAttribute("aria-current", "true");
    await rail.getByRole("button", { name: /^New/ }).click();
    await expect(page.getByRole("heading", { name: "New · 1 cause" })).toBeVisible();
  });
}

test("in a week nothing trends, New leads the Highlights and is not a chapter too", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, baseURL!, "light", false);
  await expect(page.locator(`${HIGHLIGHTS} article header`)).toContainText("New");
  await expect(page.locator('section[aria-labelledby="web-causes-new"]')).toHaveCount(0);
  await expect(page.locator('section[aria-labelledby="web-causes-closest"] article')).toHaveCount(1);
});
