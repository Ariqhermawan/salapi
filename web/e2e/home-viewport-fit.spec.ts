import { test, expect, type Page } from "@playwright/test";
import { HOME_CATALOG_NOW, homeCause, mockHomeCauses } from "./helpers/home-campaigns";
import { homeFit } from "../lib/home-fit";

const homeLocator = (page: Page) => page.locator('[data-testid="home-dashboard"], [data-testid="prototype-home"]');
const viewports = [
  { width: 320, height: 568 },
  { width: 320, height: 640 },
  { width: 320, height: 740 },
  { width: 360, height: 640 },
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 430, height: 932 },
  { width: 468, height: 1040 },
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
  { width: 1280, height: 800 },
  { width: 1440, height: 950 },
];

for (const viewport of viewports) {
  test(`live Home keeps the phone UI and controls usable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockHomeCauses(page, [homeCause("20", "QA Testnet cause")]);
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
    const home = homeLocator(page);
    await expect(home).toHaveCount(1, { timeout: 20000 });
    const frame = page.locator(".sl-app-frame");
    const main = page.locator("#app-content");
    const navigation = page.locator("nav.sl-tabbar");
    await expect(frame).toBeVisible();
    await expect(main).toBeVisible();
    await expect(navigation).toBeVisible();

    const fitted = await frame.evaluate(element => ({ width: element.clientWidth, height: element.clientHeight }));
    const expectedFit = homeFit(fitted.width, fitted.height);
    await expect(home).toHaveAttribute("data-fit", expectedFit.tier);
    await expect(home).toHaveCSS("zoom", String(expectedFit.zoom));
    expect(Number(await home.evaluate(element => getComputedStyle(element).zoom))).toBeCloseTo(expectedFit.zoom, 3);

    const geometry = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>(".sl-app-frame")!;
      const main = document.querySelector<HTMLElement>("#app-content")!;
      const nav = document.querySelector<HTMLElement>("nav.sl-tabbar")!;
      return {
        frameWidth: frame.getBoundingClientRect().width,
        frameLeft: frame.getBoundingClientRect().left,
        frameRight: frame.getBoundingClientRect().right,
        mainWidth: main.clientWidth,
        mainContentWidth: main.scrollWidth,
        docWidth: document.documentElement.scrollWidth,
        navTop: nav.getBoundingClientRect().top,
        frameBottom: frame.getBoundingClientRect().bottom,
      };
    });
    expect(geometry.frameWidth).toBeGreaterThan(0);
    // The project runs as a touch screen (playwright.config): a phone upright fills the width as in the source, and a
    // tablet or any wider touch screen fills it too by owner decision (11 Dec 2026, iPad), except a touch screen 1024 px
    // wide or more in landscape, which draws a 480 px column in the middle (farreledwin/salapi#28, 18 Dec 2026).
    const column = viewport.width >= 1024 && viewport.width > viewport.height;
    expect(geometry.frameWidth).toBe(column ? 480 : viewport.width);
    if (column) expect(Math.abs(geometry.frameLeft - (viewport.width - 480) / 2)).toBeLessThanOrEqual(1);
    expect(geometry.frameLeft).toBeGreaterThanOrEqual(-1);
    expect(geometry.frameRight).toBeLessThanOrEqual(viewport.width + 1);
    expect(geometry.mainContentWidth).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.docWidth).toBeLessThanOrEqual(viewport.width + 1);
    expect(geometry.navTop).toBeLessThan(geometry.frameBottom);

    const actions = home.getByRole("navigation", { name: "Wallet actions", exact: true });
    for (const label of ["Top up", "Withdraw", "Send", "Receive"]) {
      const link = actions.getByRole("link", { name: label, exact: true });
      await expect(link).toBeVisible();
      await expect(link).toBeEnabled();
      const bounds = await link.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(36);
      expect(bounds?.height).toBeGreaterThanOrEqual(36);
    }

    const causes = home.locator('section[aria-labelledby="prototype-home-causes"]');
    const cards = causes.getByTestId("home-cause-pick");
    await expect(cards).toHaveCount(1);
    // A pick opens the cause peek over Home (source `CausePeek`); its "Full page" goes to this address.
    await expect(cards.first()).toHaveAttribute("data-cause-href", "/cause-v1/20");
    await expect(cards.first()).toHaveAttribute("aria-haspopup", "dialog");
    await expect(cards.first()).toContainText("QA Testnet cause");
    await expect(cards.first()).toHaveAttribute("data-photo", "none");
    await expect(causes.getByRole("link", { name: "See all", exact: true })).toHaveAttribute("href", "/causes");
    const controls = navigation.getByRole("button");
    await expect(controls).toHaveCount(5);
    const expectedTabSize = viewport.width < 340 ? "11px" : viewport.width < 380 ? "12px" : "14px";
    expect(await controls.first().evaluate(element => getComputedStyle(element).fontSize)).toBe(expectedTabSize);
  });
}

test("short Home keeps the cause cards and More from Salapi tiles in separate rows", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockHomeCauses(page, [homeCause("20", "QA Testnet cause")]);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(homeLocator(page)).toBeVisible();
  await expect(page.getByTestId("home-cause-pick")).toBeVisible();
  const geometry = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("#app-content")!;
    const causes = document.querySelector<HTMLElement>('section[aria-labelledby="prototype-home-causes"]')!;
    const tiles = document.querySelector<HTMLElement>('section[aria-label="More from Salapi"]')!;
    const nav = document.querySelector<HTMLElement>("nav.sl-tabbar")!;
    return {
      causeBottom: causes.getBoundingClientRect().bottom,
      tileTop: tiles.getBoundingClientRect().top,
      mainBottom: main.getBoundingClientRect().bottom,
      navTop: nav.getBoundingClientRect().top,
    };
  });
  expect(geometry.tileTop).toBeGreaterThanOrEqual(geometry.causeBottom);
  expect(geometry.mainBottom).toBeLessThanOrEqual(geometry.navTop + 1);
  const main = page.locator("#app-content");
  await main.evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: "instant" }));
  const tilesBottom = await page.locator('section[aria-label="More from Salapi"]').evaluate(element => element.getBoundingClientRect().bottom);
  const navTop = await page.locator("nav.sl-tabbar").evaluate(element => element.getBoundingClientRect().top);
  expect(tilesBottom).toBeLessThanOrEqual(navTop);
});

test("Home shows a wide Trending pick above New and Almost there and searches categories in place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockHomeCauses(page, [
    homeCause("4", "Help after the flood", { category: "Disaster relief", recentDonorCount: 5, coverSrc: "/prototype-causes/cause-tino.jpg" }),
    homeCause("3", "Clinic transport"),
    homeCause("2", "Local reading room", { category: "Education", netTotal: "87650000", createdAt: String(HOME_CATALOG_NOW - 30 * 86_400) }),
  ]);
  await page.goto("/app?cat=Retired+category&update=none");
  const picks = page.getByTestId("home-cause-pick");
  await expect(picks).toHaveCount(3);
  await expect(picks.nth(0)).toHaveAttribute("data-pick", "trending");
  await expect(picks.nth(1)).toHaveAttribute("data-pick", "new");
  await expect(picks.nth(2)).toHaveAttribute("data-pick", "almost");
  await expect(picks.nth(2).getByRole("img", { name: "87.65% of goal" })).toBeVisible();
  const bounds = await picks.evaluateAll(cards => cards.map(card => card.getBoundingClientRect().toJSON()));
  expect(bounds[0].width).toBeGreaterThan(bounds[1].width + bounds[2].width);
  expect(bounds[0].bottom).toBeLessThan(bounds[1].top);
  expect(bounds[1].top).toBe(bounds[2].top);
  expect(bounds[1].right).toBeLessThan(bounds[2].left);

  const seeAll = page.getByRole("link", { name: "See all", exact: true });
  await expect(seeAll).toHaveAttribute("href", "/causes");
  const trigger = page.getByRole("button", { name: "Search categories" });
  await trigger.click();
  const picker = page.getByRole("dialog", { name: "Cause categories" });
  const search = picker.getByRole("searchbox", { name: "Search categories" });
  await expect(search).toBeFocused();
  await search.fill("nothing");
  await expect(picker.getByRole("status")).toContainText("No category matches");
  await picker.getByRole("button", { name: "Clear search" }).click();
  await search.fill("edu");
  await expect(picker.getByRole("radio")).toHaveCount(1);
  await picker.getByRole("radio", { name: "Education" }).click();
  await expect(picker).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\?cat=Education&update=none$/);
  await expect(picks).toHaveCount(1);
  await expect(picks).toHaveAttribute("data-cause-href", "/cause-v1/2");
  await expect(seeAll).toHaveAttribute("href", "/causes?c=Education");
  const selected = page.getByRole("button", { name: "Category: Education. Change" });
  await expect(selected).toBeFocused();
  await selected.click();
  await search.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(selected).toBeFocused();
  await selected.click();
  await picker.getByRole("radio", { name: "All categories" }).click();
  await expect(page).toHaveURL(/\/app\?update=none$/);
  await expect(picks).toHaveCount(3);
});

test("Home distinguishes an unavailable verified catalog from an empty one and retries", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockHomeCauses(page, []);
  let first = true;
  await page.route("**/api/public/cause-campaign-v1/catalog?before=0", route => {
    if (!first) return route.fallback();
    first = false;
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  await page.goto("/app?update=ready");
  const causes = page.getByRole("region", { name: "Donate", exact: true });
  await expect(causes.getByRole("status")).toContainText("Causes could not be loaded. Please try again.");
  await expect(causes.getByRole("link", { name: "Create cause" })).toHaveCount(0);
  await expect(page.getByText("Update ready", { exact: true })).toHaveCount(0);
  await causes.getByRole("button", { name: "Retry" }).click();
  await expect(causes.getByRole("status")).toContainText("No causes yet");
  await expect(causes.getByRole("status")).toContainText("Start the first one.");
  const create = causes.getByRole("button", { name: "Create cause", exact: true });
  await expect(create).toBeEnabled();
  await expect(create).toHaveCSS("border-radius", "999px");
  await expect(create).toHaveCSS("height", "52px");
  await expect(create).toHaveCSS("font-size", "16px");
  await expect(causes.getByRole("heading", { name: "No causes yet" })).toHaveCSS("font-size", "18px");
  const art = causes.locator('img[src="/illustrations/empty-causes.png"]');
  await expect(art).toHaveCSS("opacity", "0.45");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(art).toBeVisible();
  // The source's empty drawing is 96 px (`.empty-art`, EmptyState pad={false}); it goes on a short phone.
  expect((await art.boundingBox())?.width).toBe(96);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(art).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await create.click();
  await expect(page).toHaveURL(/\/create$/);
});

// Live bug (3 Dec 2026): both Testnet Cause v2 causes were past funding (one awaiting proof, one scheduled), so Home had
// no open pick and said "No causes yet" while Causes listed both. Home says none is open and links to them; and on a
// short phone the empty card holds its buttons clear of the tiles and Home leaves no band above the tab bar.
for (const viewport of [{ width: 393, height: 659 }, { width: 320, height: 568 }, { width: 393, height: 852 }]) {
  test(`Home with no open cause links to the listed causes and keeps Create cause clear at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockHomeCauses(page, [], { listed: [homeCause("4", "Cause waiting for proof"), homeCause("5", "Scheduled cause")] });
    await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45000 });
    const causes = page.getByRole("region", { name: "Donate", exact: true });
    const empty = page.getByTestId("home-causes-empty");
    await expect(empty).toHaveAttribute("data-listed", "some", { timeout: 20000 });
    await expect(causes.getByRole("status")).toContainText("No causes open right now");
    await expect(causes.getByRole("status")).toContainText("Causes taking donations show here.");
    await expect(causes.getByRole("heading", { name: "No causes yet" })).toHaveCount(0);
    await expect(empty.getByRole("link", { name: "See all causes", exact: true })).toHaveAttribute("href", "/causes");
    const create = empty.getByRole("button", { name: "Create cause", exact: true });
    await expect(create).toBeVisible();
    const geometry = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const create = [...document.querySelectorAll<HTMLElement>('[data-testid="home-causes-empty"] button')].find(button => button.textContent === "Create cause")!;
      const point = create.getBoundingClientRect();
      const hit = document.elementFromPoint(point.left + point.width / 2, point.top + point.height / 2);
      return {
        card: box('[data-testid="home-causes-empty"]'), create: point, tiles: box('[data-testid="home-shortcuts"]'),
        nav: box("nav.sl-tabbar"), createOnTop: !!hit && create.contains(hit),
      };
    });
    // The button is inside its card, the card ends above the tiles, and nothing is drawn over the button.
    expect(geometry.create.bottom).toBeLessThanOrEqual(geometry.card.bottom);
    expect(geometry.card.bottom).toBeLessThanOrEqual(geometry.tiles.top);
    expect(geometry.createOnTop).toBe(true);
    // No empty band above the tab bar (it was about 100 px at 393x659).
    expect(geometry.nav.top - geometry.tiles.bottom).toBeLessThanOrEqual(viewport.height > 760 ? 32 : 16);
    await empty.getByRole("link", { name: "See all causes", exact: true }).click();
    await expect(page).toHaveURL(/\/causes$/, { timeout: 20000 });
  });
}

test("Home says No causes yet only when Causes lists nothing, with Create cause clear of the tiles on a short phone", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  await mockHomeCauses(page, []);
  await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45000 });
  const empty = page.getByTestId("home-causes-empty");
  await expect(empty).toHaveAttribute("data-listed", "none", { timeout: 20000 });
  await expect(empty.getByRole("heading", { name: "No causes yet" })).toBeVisible();
  await expect(empty.getByRole("link", { name: "See all causes" })).toHaveCount(0);
  const create = empty.getByRole("button", { name: "Create cause", exact: true });
  const covered = await create.evaluate(button => {
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const tiles = document.querySelector('[data-testid="home-shortcuts"]')!.getBoundingClientRect();
    return { onTop: !!hit && button.contains(hit), below: box.bottom <= tiles.top };
  });
  expect(covered).toEqual({ onTop: true, below: true });
});

// The Causes title is exactly the source's: t-h5, 24/32 weight 500, on a tall phone (full fit), and its short-fit
// 20/24 (ariq-review.css) on a short one at every width (owner, 3 Dec: what fits on mobile = the prototype). The longest
// row (Tagalog) still holds the category button and "See all" without overlap.
for (const [viewport, size] of [
  [{ width: 393, height: 659 }, "20px"], [{ width: 393, height: 852 }, "24px"], [{ width: 375, height: 667 }, "20px"], [{ width: 320, height: 568 }, "20px"],
] as const) {
  test(`Causes title is ${size} and its row fits in Tagalog at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.setItem("salapi_locale", "tl"));
    await mockHomeCauses(page, [
      homeCause("21", "Trending", { recentDonorCount: 3, createdAt: String(HOME_CATALOG_NOW - 40 * 86_400) }),
      homeCause("20", "New", { category: "Animal care" }),
      homeCause("19", "Almost", { category: "Clean water", netTotal: "67000000", createdAt: String(HOME_CATALOG_NOW - 40 * 86_400) }),
    ]);
    await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45000 });
    await expect(page.getByTestId("home-cause-pick")).toHaveCount(3);
    const title = page.locator("#prototype-home-causes");
    await expect(title).toHaveCSS("font-size", size);
    await expect(title).toHaveCSS("line-height", size === "24px" ? "32px" : "24px");
    await expect(title).toHaveCSS("font-weight", "500");
    const row = await title.evaluate(element => {
      const heading = element.parentElement!;
      const pill = heading.querySelector("button")!.getBoundingClientRect();
      const see = heading.querySelector("a")!.getBoundingClientRect();
      const tiles = document.querySelector('[data-testid="home-shortcuts"]')!.getBoundingClientRect();
      const cards = [...document.querySelectorAll('[data-testid="home-cause-pick"]')].map(card => card.getBoundingClientRect().bottom);
      return { overflow: heading.scrollWidth - heading.clientWidth, gap: see.left - pill.right, titleClipped: element.scrollWidth > element.clientWidth,
        cardsAboveTiles: Math.max(...cards) <= tiles.top };
    });
    expect(row).toEqual({ overflow: 0, gap: expect.any(Number), titleClipped: false, cardsAboveTiles: true });
    expect(row.gap).toBeGreaterThanOrEqual(0);
  });
}

test.describe("the drawn phone on a computer", () => {
  // The phone page and the drawn phone are for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
  test.use({ isMobile: false, hasTouch: false });

  test("Home empty state matches the source 390x844 Light frame", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 916 });
    await mockHomeCauses(page, []);
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
    const home = homeLocator(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(home).toHaveAttribute("data-fit", "full");
    await expect(home.getByText("Guest account", { exact: true })).toBeVisible();
    await expect(home.getByRole("heading", { name: "No causes yet" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const geometry = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>(".sl-app-frame-preview")!;
      const home = document.querySelector<HTMLElement>('[data-testid="home-dashboard"]')!;
      const origin = frame.getBoundingClientRect();
      const bounds = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left - origin.left, y: rect.top - origin.top, width: rect.width, height: rect.height };
      };
      return {
        frame: { width: frame.clientWidth, height: frame.clientHeight },
        wordmark: bounds(home.querySelector("[data-testid=\"home-wordmark\"]")!),
        balance: bounds(home.querySelector('section[aria-label="Your Testnet wallet"]')!),
        card: bounds(home.querySelector("[data-empty]")!),
        art: bounds(home.querySelector('img[src="/illustrations/empty-causes.png"]')!),
        heading: bounds(home.querySelector('[class*="emptyMessage"] h2')!),
        button: bounds(home.querySelector('[class*="createSlot"] button')!),
        tiles: bounds(home.querySelector('[aria-label="More from Salapi"]')!),
      };
    });
    expect(geometry.frame).toEqual({ width: 390, height: 844 });
    // The wordmark sits where the greeting sat (owner pick H-D, 14 Dec 2026): same row, same 28 px line.
    expect(geometry.wordmark.x).toBe(54);
    expect(geometry.wordmark.y).toBe(62);
    expect(geometry.wordmark.height).toBe(28);
    expect(geometry.balance.y).toBe(106);
    // Full fit: the Causes title is the source's t-h5, 24/32 (owner, 3 Dec), 4 px taller than before: the card starts 4 px
    // lower and its drawing, which takes only the room left over (at most the source's 96 px), is 92 px in this frame.
    expect(geometry.card).toMatchObject({ x: 16, y: 398, width: 358, height: 266 });
    expect(geometry.art).toMatchObject({ width: 92, height: 92 });
    expect(Math.abs(geometry.heading.width - 105.25)).toBeLessThan(5);
    expect(geometry.button.y).toBe(591);
    expect(Math.abs(geometry.button.width - 121.11)).toBeLessThan(5);
    expect(geometry.button.height).toBe(52);
    expect(geometry.tiles.y).toBe(674);
    await expect(page.locator(".sl-prototype-statusbar")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(home.getByTestId("home-wordmark")).toHaveCSS("text-rendering", "auto");
    const guestTitle = home.locator('section[aria-label="Your Testnet wallet"] [class*="liveGuest"] strong');
    await expect(guestTitle).toHaveCSS("font-size", "36px");
    await expect(guestTitle).toHaveCSS("line-height", "44px");
    await expect(home.locator('section[aria-label="Your Testnet wallet"] [class*="testnet"]')).toHaveCSS("font-size", "14px");
    await expect(home.getByRole("heading", { name: "Donate", exact: true })).toHaveCSS("background-image", /linear-gradient/);
    // Owner, 17 Dec 2026: the Disaster Vault is the row's only tile, across its width.
    await expect(home.getByTestId("home-shortcuts").locator("a, button")).toHaveCount(1);
  });
});

test("Home header: wordmark, bell and the photo that opens the settings panel", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem("salapi_locale", "tl"));
  await mockHomeCauses(page, []);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
  const header = homeLocator(page).locator("header");
  // The greeting stays the page heading for screen readers; the row shows the wordmark (owner pick H-D, 14 Dec 2026).
  await expect(header.getByRole("heading", { level: 1 })).toHaveText("Maligayang pagdating sa Salapi");
  await expect(header.getByTestId("home-wordmark")).toHaveText("Salapi");
  await expect(header.locator("a[href=\"/learn\"]")).toHaveCount(0);
  const button = header.getByRole("button", { name: "Profile at mga setting" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  // As large a target as the bell beside it (Home scales the whole screen on a short phone).
  const [box, bell] = await Promise.all([button.boundingBox(), header.locator("a[href=\"/notifications\"]").boundingBox()]);
  expect(box?.width).toBe(bell?.width);
  await button.click();
  const panel = page.getByRole("dialog", { name: "Mga Setting" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: "Isara" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
});

// You as a profile (owner decision 14 Dec 2026, board Y1v2): a titled page whose menu opens the same settings panel as
// Home's photo; the rows are no longer on You itself.
test("You: the profile page, and its menu opens the settings panel", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/you", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.getByRole("heading", { name: "Profile", level: 1, exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("button", { name: /Install Salapi/ })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.__salapiNavigation)), { timeout: 20000 }).toBe(true);
  const menu = page.getByRole("button", { name: "Settings", exact: true });
  await menu.click();
  const panel = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: /Install Salapi/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(menu).toBeFocused();
});

// 17 Dec 2026: on a 360 px phone in Tagalog the guest card's title showed as "Guest a…" beside "Mag-sign in". A guest's
// title is words, so it wraps and is read whole.
test("Profile: a guest's card title is never cut on a narrow phone, in any language", async ({ browser, baseURL }) => {
  const origin = new URL(baseURL ?? "http://localhost:4747").origin;
  for (const [locale, words] of [["tl", "Guest account"], ["en", "Guest account"], ["id", "Akun tamu"], ["vi", "Tài khoản khách"]]) {
    // A fresh phone per language: the app keeps the language it last read in the page's own storage.
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    await context.addCookies([{ name: "salapi_locale", value: locale, url: origin }]);
    const page = await context.newPage();
    await page.goto("/you", { waitUntil: "domcontentloaded", timeout: 45000 });
    const title = page.locator("#app-content").getByText(words, { exact: true });
    await expect(title, locale).toBeVisible({ timeout: 20000 });
    const fit = await title.evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth, ellipsis: getComputedStyle(el).textOverflow }));
    expect(fit.scroll, `${locale}: the whole title fits its box`).toBeLessThanOrEqual(fit.client + 1);
    expect(fit.ellipsis, locale).not.toBe("ellipsis");
    await context.close();
  }
});

// Owner, 17 Dec 2026: Arisan and Social feed (both Coming soon) are gone; the Disaster Vault fills the row and opens /vault.
test("Home's only tile is the Disaster Vault, across the row", async ({ page }) => {
  await mockHomeCauses(page, [homeCause("20", "QA Testnet cause")]);
  await page.goto("/", { waitUntil: "networkidle", timeout: 45000 });
  const row = page.getByTestId("home-shortcuts");
  const vault = row.getByRole("link", { name: /Disaster Vault/ });
  await expect(row.locator("a, button")).toHaveCount(1);
  await expect(vault).toHaveAttribute("href", "/vault");
  await expect(page.getByTestId("social-feed-coming-soon")).toHaveCount(0);
  await expect(page.getByTestId("arisan-coming-soon")).toHaveCount(0);
  const [rowBox, vaultBox] = await Promise.all([row.boundingBox(), vault.boundingBox()]);
  expect(Math.abs((vaultBox?.width ?? 0) - (rowBox?.width ?? 0))).toBeLessThanOrEqual(1);
});

test.describe("the landing's phone page on a computer", () => {
  // The phone page and the drawn phone are for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
  test.use({ isMobile: false, hasTouch: false });

  test("the landing's handset fits its page and opens the live Salapi app from the page tab", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/landing", { waitUntil: "domcontentloaded", timeout: 45000 });
    await expect(page.locator(".lp-try")).toHaveCount(0);
    const pages = page.getByRole("navigation", { name: "Pages", exact: true });
    await expect(pages.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(pages.getByRole("link", { name: "Try with Web Version", exact: true })).toBeVisible();
    await expect(pages.getByRole("link", { name: "Try with Mobile Version", exact: true })).toBeVisible();
    await expect(pages.getByRole("link", { name: "Try the App", exact: true })).toHaveCount(0);
    // The first page has drawings in the phone's place (Ariq, 23 Dec 2026): no phone, and the app never loads behind them.
    await expect(page.locator(".device-slot")).toBeHidden();
    await expect(page.locator("iframe.live-app")).not.toHaveAttribute("src", /./);
    await page.goto("/landing?view=app", { waitUntil: "domcontentloaded", timeout: 45000 });
    await expect(page.locator(".device-slot")).toBeVisible();
    await expect(page.locator(".hs")).toBeHidden();
    const handset = page.locator(".phone");
    const fit = await handset.evaluate(screen => {
      const frame = screen.querySelector<HTMLIFrameElement>("iframe.live-app")!;
      const bounds = screen.getBoundingClientRect();
      return {
        screen: [screen.clientWidth, screen.clientHeight],
        frame: [frame.clientWidth, frame.clientHeight],
        bounds: [bounds.left, bounds.top, bounds.right, bounds.bottom],
      };
    });
    expect(fit.screen).toEqual([390, 844]);
    expect(fit.frame).toEqual([390, 844]);
    expect(fit.bounds[0]).toBeGreaterThanOrEqual(0);
    expect(fit.bounds[1]).toBeGreaterThanOrEqual(48);
    expect(fit.bounds[2]).toBeLessThanOrEqual(1280);
    expect(fit.bounds[3]).toBeLessThanOrEqual(900);

    // Farrel, 18 Dec 2026: a computer has two ways in. Try with Web Version opens the app across the window; Try with
    // Mobile Version opens the phone page with the live app in the drawn phone.
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    await pages.getByRole("link", { name: "Try with Web Version", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20000 });
    await expect(page.locator("html")).toHaveAttribute("data-view", "web");
    await expect(page.locator(".sl-prototype-statusbar")).toBeHidden();
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    await pages.getByRole("link", { name: "Try with Mobile Version", exact: true }).click();
    await expect(page).toHaveURL(/\/landing\?view=app$/, { timeout: 20000 });
    await expect(page.locator("html")).toHaveAttribute("data-lp", "app");
    const app = page.frameLocator("iframe.live-app");
    await expect(app.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
    await expect(app.getByRole("heading", { name: "Welcome to Salapi" })).toBeVisible({ timeout: 20000 });
  });
});

// Owner, 7 Dec 2026: in this handset Home scrolled and a bar ran down its right edge. Home fits the 390 x 844 frame as
// the source does (header at 56, tiles ending at 742 over the tab bar at 758), and no bar is drawn.
test.describe("the landing's phone page on a computer", () => {
  // The phone page and the drawn phone are for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
  test.use({ isMobile: false, hasTouch: false });

  test("landing handset shows Home whole, with no scroll and no scrollbar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockHomeCauses(page, [homeCause("20", "QA Testnet cause")]);
    await page.goto("/landing?view=app", { waitUntil: "domcontentloaded", timeout: 45000 });
    const app = page.frameLocator("iframe.live-app");
    await expect(app.locator("html")).toHaveAttribute("data-landing-embed", "framed", { timeout: 20000 });
    const home = app.locator('[data-testid="home-dashboard"]');
    await expect(home).toHaveAttribute("data-fit", "full", { timeout: 20000 });
    await expect(app.getByTestId("home-cause-pick")).toHaveCount(1);
    const main = app.locator("#app-content");
    await expect(main).toHaveCSS("scrollbar-width", "none");
    await expect.poll(() => main.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
    const geometry = await home.evaluate(element => {
      const frame = element.closest<HTMLElement>(".sl-app-frame")!.getBoundingClientRect();
      const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      return {
        header: Math.round(element.querySelector("header")!.getBoundingClientRect().top - frame.top),
        tilesBottom: Math.round(element.querySelector('[aria-label="More from Salapi"]')!.getBoundingClientRect().bottom - frame.top),
        tabBar: Math.round(top(".sl-tabbar").top - frame.top),
      };
    });
    expect(geometry).toEqual({ header: 56, tilesBottom: 742, tabBar: 758 });
  });
});

test.describe("app theme on desktop", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });

  test("opens the app frame in Light for someone who never chose, on desktop and handset", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
    const frame = page.locator(".sl-app-frame-preview");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light", { timeout: 15000 });
    expect(await frame.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(247, 247, 247)");
    const home = homeLocator(page);
    await expect(home).toHaveAttribute("data-fit", "full");
    expect(Number(await home.evaluate(element => getComputedStyle(element).zoom))).toBe(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await frame.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(247, 247, 247)");
  });
});

// The look is the person's choice (You › Appearance, lib/ui/theme.ts): Light for anyone who never chose, whatever the
// phone says; Dark once picked, from the first byte (the cookie) with no flash; Device follows the phone.
test("Home opens Light for someone who never chose, and in the kept look once one is picked", async ({ page }) => {
  await page.context().clearCookies();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f7f7f7");
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "light");
  await page.context().addCookies([{ name: "salapi-theme", value: "dark", url: page.url() }]);
  await page.evaluate(() => localStorage.setItem("salapi-theme", "dark"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#171717");
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "dark");
  expect(await page.locator(".sl-app-frame").evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(23, 23, 23)");
  // The server already rendered Dark: the response itself carries it, so nothing flashes Light first.
  const html = await (await page.request.get("/", { headers: { cookie: "salapi-theme=dark" } })).text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);
  await page.context().addCookies([{ name: "salapi-theme", value: "device", url: page.url() }]);
  await page.evaluate(() => localStorage.setItem("salapi-theme", "device"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("Appearance offers Device, Light and Dark, and a tap applies at once", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/settings/appearance", { waitUntil: "domcontentloaded", timeout: 45000 });
  const options = page.getByRole("radiogroup", { name: "Appearance", exact: true }).getByRole("radio");
  await expect(options).toHaveText([/Device/, /Light/, /Dark/]);
  await expect(page.getByText("Not available")).toHaveCount(0);
  await expect(options.nth(1)).toHaveAttribute("aria-checked", "true");
  // A tap before hydration does nothing, so tap until the app is live.
  await expect(async () => {
    await options.nth(2).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark", { timeout: 1000 });
  }).toPass({ timeout: 20000 });
  await expect(options.nth(2)).toHaveAttribute("aria-checked", "true");
  expect(await page.evaluate(() => localStorage.getItem("salapi-theme"))).toBe("dark");
  expect((await page.context().cookies()).find(cookie => cookie.name === "salapi-theme")?.value).toBe("dark");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(options.nth(2)).toHaveAttribute("aria-checked", "true");
  await expect(async () => {
    await options.nth(1).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light", { timeout: 1000 });
  }).toPass({ timeout: 20000 });
});

for (const viewport of [
  { width: 320, height: 740 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`You/Preferences keeps the kept Dark look and names it, without a dark-mode switch, at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/settings", { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.context().addCookies([{ name: "salapi-theme", value: "dark", url: new URL(page.url()).origin }]);
    await page.evaluate(() => localStorage.setItem("salapi-theme", "dark"));
    await page.reload({ waitUntil: "domcontentloaded" });
    const preferences = page.getByRole("region", { name: "Preferences", exact: true });
    await expect(preferences).toBeVisible();
    await expect(preferences.getByRole("switch", { name: "Dark mode", exact: true })).toHaveCount(0);
    await expect(preferences.getByRole("button", { name: /Appearance/ })).toContainText("Dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#171717");
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "dark");
    const geometry = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      frame: document.querySelector(".sl-app-frame")!.getBoundingClientRect().toJSON(),
    }));
    expect(geometry.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(geometry.frame.left).toBeGreaterThanOrEqual(-1);
    expect(geometry.frame.right).toBeLessThanOrEqual(viewport.width + 1);
  });
}

test("Home's light theme gives normal secondary copy 4.5:1 contrast", async ({ page }) => {
  await mockHomeCauses(page, [homeCause("20", "QA Testnet cause")]);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.getByTestId("home-cause-pick")).toBeVisible();
  const contrast = await page.evaluate(() => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (color: string) => {
      const [r, g, b] = rgb(color).map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (foreground: string, background: string) => {
      const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    };
    const backgroundFor = (element: Element) => {
      const chain: Element[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node);
      let background = [247, 247, 247];
      for (const node of chain) {
        const color = getComputedStyle(node).backgroundColor;
        const [r, g, b] = rgb(color);
        const alpha = color.startsWith("rgba") ? Number(color.match(/,\s*([\d.]+)\s*\)$/)?.[1] ?? 1) : 1;
        background = [r, g, b].map((channel, index) => channel * alpha + background[index] * (1 - alpha));
      }
      return `rgb(${background.map(Math.round).join(", ")})`;
    };
    const elements = [
      document.querySelector('section[aria-labelledby="prototype-home-causes"] a[href="/causes"]'),
      document.querySelector('section[aria-label="Recent confirmed donors"] > span:first-child'),
    ].filter((element): element is Element => Boolean(element));
    return elements.filter(element => element.getClientRects().length).map(element => {
      const style = getComputedStyle(element);
      const background = backgroundFor(element);
      return { text: element.textContent?.trim(), contrast: ratio(style.color, background), color: style.color, background };
    });
  });
  expect(contrast.some(item => item.text === "See all")).toBe(true);
  for (const item of contrast) expect(item.contrast, `${item.text}: ${item.color} on ${item.background}`).toBeGreaterThanOrEqual(4.5);
});
