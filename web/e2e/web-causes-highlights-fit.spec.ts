import { expect, test, type Page } from "@playwright/test";

// Owner, 17 Dec 2026: on the web version's Causes, the numbers banner smaller so the page fits the Highlights (Trending,
// New, Closest to goal) on one screen, and the same three in Browse. At laptop sizes, in Light and Dark, each tab's
// card down to Read story and Donate shows whole above the dock with no scrolling, and Browse counts what the tab walks.
//
// The harness lists its cause without a Testnet read; the card gets a title on two lines, as most live causes have.

const SIZES = [[1366, 768], [1440, 900], [1707, 932]] as const;
const TWO_LINES = "Solar lamps for a dark village lane in Central Lombok";

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The causes harness runs only on development and CI servers");
});

async function open(page: Page, baseURL: string, theme: string) {
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
  await page.route("**/api/public/landing-stats*", route => route.fulfill({ json: { stats: { donors: 54, organizers: 13 } } }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.goto("/causes");
  await expect(page.getByTestId("web-causes-hl-tab").first()).toBeVisible({ timeout: 30_000 });
}

for (const theme of ["light", "dark"]) for (const [width, height] of SIZES) {
  test(`Causes Highlights fit above the dock at ${width} × ${height} (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    await open(page, baseURL!, theme);
    const card = page.locator('section[aria-labelledby="web-causes-highlights"] article');
    const rail = page.getByRole("navigation", { name: "Browse" });
    const tabs = page.getByTestId("web-causes-hl-tab");
    for (let index = 0; index < await tabs.count(); index++) {
      const tab = tabs.nth(index);
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const name = (await tab.textContent())!.trim();
      // Browse holds the same highlight, with as many causes as the tab walks.
      const total = (await card.locator("header").getByText(/^\d+ \/ \d+$/).textContent())!.split("/")[1].trim();
      await expect(rail.getByRole("button", { name: new RegExp(`^${name}\\s*${total}$`) })).toBeVisible();
      await card.locator("h3 a").evaluate((link, title) => { link.textContent = title; }, TWO_LINES);
      const at = await page.evaluate(() => {
        const box = (element: Element | null | undefined) => element!.getBoundingClientRect();
        const article = document.querySelector('section[aria-labelledby="web-causes-highlights"] article')!;
        const actions = [...article.querySelectorAll("a, button")].filter(element => /^(Read story|Donate)/.test(element.textContent?.trim() ?? ""));
        return { scrollY, lines: Math.round(box(article.querySelector("h3")).height / parseFloat(getComputedStyle(article.querySelector("h3")!).lineHeight)),
          card: box(article).bottom, actions: actions.map(element => box(element).bottom), dock: box(document.querySelector('nav[aria-label="Main navigation"]')).top };
      });
      expect(at.scrollY, `${name}: no scrolling`).toBe(0);
      expect(at.lines, `${name}: a two-line title`).toBe(2);
      expect(at.actions, `${name}: Read story and Donate`).toHaveLength(2);
      for (const bottom of at.actions) expect(bottom, `${name}: Read story and Donate above the dock`).toBeLessThanOrEqual(at.dock);
      expect(at.card, `${name}: the card above the dock`).toBeLessThanOrEqual(at.dock);
    }
  });
}
