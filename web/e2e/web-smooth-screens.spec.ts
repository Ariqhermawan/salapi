import { expect, test, type Page } from "@playwright/test";
import { awake, untilSettled } from "./helpers";

// Ariq, 29 Dec 2026, on a computer: Home and Donate, come back to, were an empty window until their cards had risen in again
// (0.5 to 0.8 s), and Full page in the donate popup showed Donate, then a grey frame, before the cause's page (0.8 to 1.1 s).
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cause exists only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const CAUSE = "/cause/v3-90001";
const menu = (page: Page, name: string) => page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name, exact: true });

async function setUp(page: Page, baseURL: string) {
  await page.context().addCookies([["salapi_view", "web"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_e2e_first_list", "1"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(() => localStorage.setItem("salapi.whats-new.seen.v1", "999999"));
  await page.route("**/api/public/landing-stats*", route => route.fulfill({ json: { stats: { donors: 54, organizers: 13 } } }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
}

/** Opens /causes and answers with the harness cause's card, once the popup's own code is in: a click before that opens the page. */
async function causesWithCard(page: Page) {
  const settled = untilSettled(page);
  await page.goto("/causes");
  const card = page.locator(`#app-content a[href="${CAUSE}"]:visible:not([data-full-story])`).first();
  await awake(card);
  await settled();
  return card;
}

/** Watches every frame from here on: the cards in the window that are not wholly there on the new page, any loading
 *  frame, and how often the page left stood there without its popup, or the popup over the new one. */
const watch = (page: Page) => page.evaluate(() => {
  const seen = { faint: [] as string[], frames: [] as string[], cards: 0, bare: 0, over: 0, took: 0, from: location.pathname };
  (window as unknown as { seen: typeof seen }).seen = seen;
  let clicked = 0;
  addEventListener("click", () => { clicked ||= performance.now(); }, true);
  const look = () => {
    if (location.pathname !== seen.from) for (const card of document.querySelectorAll<HTMLElement>("#app-content :is(.sl-stagger > :not(.sl-stagger, header), .sl-enter-rise, [data-reveal])")) {
      const { top, height } = card.getBoundingClientRect();
      // Well inside the window: further down a card follows the scroll.
      if (height === 0 || top < 0 || top > innerHeight - 200) continue;
      seen.cards++;
      if (+getComputedStyle(card).opacity < 0.99) seen.faint.push(`${location.pathname} ${getComputedStyle(card).opacity} ${card.className.slice(0, 40)}`);
    }
    const popup = document.querySelector('[data-testid="web-quick-donate"]');
    if (location.pathname === seen.from) { if (!popup) seen.bare++; } else { seen.took ||= performance.now() - clicked; if (popup) seen.over++; }
    const frame = document.querySelector('[data-testid="cause-detail-loading"]');
    if (frame) seen.frames.push(frame.outerHTML.slice(0, 80));
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: { faint: string[]; frames: string[]; cards: number; bare: number; over: number; took: number } }).seen);

test("a page come back to never starts from empty", async ({ page, baseURL }) => {
  await setUp(page, baseURL!);
  await page.goto("/app");
  await expect(page.locator("#app-content .sl-stagger > :visible").first()).toBeVisible();
  await awake(menu(page, "Donate"));
  await menu(page, "Donate").click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.locator("[data-web-causes] article[data-reveal]").first()).toBeVisible();
  for (const [name, path] of [["Home", "/app"], ["Donate", "/causes"]]) {
    await watch(page);
    await menu(page, name).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
    await expect.poll(async () => (await seen(page)).cards, { message: `${name} shows its cards` }).toBeGreaterThan(20);
    expect((await seen(page)).faint, `${name}'s cards stand there at once`).toEqual([]);
  }
});

test("Full page opens whole once the popup has stood a moment, also before the page's pictures are in, and the popup is gone", async ({ page, baseURL }) => {
  await setUp(page, baseURL!);
  let whole = false;
  page.on("requestfinished", request => { if (new URL(request.url()).pathname === CAUSE && !request.headers()["next-router-prefetch"]) whole = true; });
  page.on("requestfailed", request => { if (new URL(request.url()).pathname === CAUSE && !request.headers()["next-router-prefetch"]) whole = true; });
  await (await causesWithCard(page)).click();
  const popup = page.getByTestId("web-quick-donate");
  await expect(popup).toBeVisible();
  await expect.poll(() => whole, { message: "the cause's page is fetched while the popup stands open" }).toBe(true);
  // No picture asked for from here on ever arrives: React held the whole page for those without an onLoad (lib/ui/no-wait.ts).
  await page.route("**/*", route => route.request().resourceType() === "image" ? undefined : route.fallback());
  await watch(page);
  const entries = await page.evaluate(() => history.length);
  await popup.getByTestId("web-quick-full-page").dblclick();
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(CAUSE);
  expect(await page.evaluate(() => history.length), "a double click opens the page once").toBe(entries + 1);
  await expect(popup).toHaveCount(0);
  const { frames, bare, over, took } = await seen(page);
  expect(frames).toEqual([]);
  expect(over, "the popup over the page it opened").toBe(0);
  // On a machine that takes longer the popup goes first (WebQuickDonate HAND_MS).
  if (took < 180) expect(bare, "Donate in view between the popup and the page").toBe(0);
});

test("a cause looked at for less than a moment asks for no page", async ({ page, baseURL }) => {
  await setUp(page, baseURL!);
  const card = await causesWithCard(page);
  const asked: string[] = [];
  page.on("request", request => { if (new URL(request.url()).pathname === CAUSE && !request.headers()["next-router-prefetch"]) asked.push(request.url()); });
  // Closed from inside the page as soon as it is there, however slow the machine: the popup never stands its 600 ms.
  await page.evaluate(() => {
    const look = () => {
      const close = document.querySelector<HTMLButtonElement>('[data-testid="web-quick-donate"] button[aria-label="Close"]');
      if (close) { close.click(); (window as unknown as { leftAtOnce: boolean }).leftAtOnce = true; } else requestAnimationFrame(look);
    };
    look();
  });
  await card.click();
  await page.waitForFunction(() => (window as unknown as { leftAtOnce?: boolean }).leftAtOnce);
  await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);
  await page.waitForTimeout(900);
  expect(asked).toEqual([]);
});
