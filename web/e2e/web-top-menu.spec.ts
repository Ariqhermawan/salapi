import { expect, test, type Page } from "@playwright/test";

// Owner, 23 Dec 2026 (canvas 89sDHKzHYaJCg5EbU2T8JV): on a computer the web version's menu stands in the page's top row
// on every page, slim once the page has scrolled, and never on a page's title. Home beside it: a big cause, the week's
// list, no Vault card, no cause twice, and a donation popup that starts at $0.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});
// A catalog re-read still on its way when a test ends is let go.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const cookies = (page: Page, baseURL: string, locale = "en") => page.context().addCookies(
  [["salapi_view", "web"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_locale", locale]].map(([name, value]) => ({ name, value, url: baseURL })));
const menu = (page: Page) => page.locator("nav.sl-tabbar");

test("the menu stands at the top with the open page marked, goes slim when the page scrolls, and follows the keyboard", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await cookies(page, baseURL!);
  await page.goto("/causes");
  const nav = menu(page);
  await expect(nav).toHaveCount(1);
  await expect(nav.locator("[aria-current=page]")).toHaveText("Donate");
  const top = (await nav.boundingBox())!;
  expect(top.y).toBe(26);
  expect(Math.abs(top.x + top.width / 2 - 720), "in the middle of the window").toBeLessThanOrEqual(1);
  // The mark stands behind the open place.
  await expect.poll(() => nav.evaluate(node => new DOMMatrix(getComputedStyle(node, "::after").transform).e + parseFloat(getComputedStyle(node, "::after").translate))).toBeGreaterThan(0);

  await expect.poll(() => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight), { timeout: 30_000 }).toBeGreaterThan(100);
  await page.locator("#app-content").evaluate(main => { main.style.scrollBehavior = "auto"; main.scrollTop = 100; });
  await expect(nav).toHaveAttribute("data-slim", "true");
  await expect.poll(async () => (await nav.boundingBox())!.y).toBe(8);
  await page.locator("#app-content").evaluate(main => { main.scrollTop = 0; });
  await expect(nav).not.toHaveAttribute("data-slim");

  // Every place is a button with its own name, reached with Tab; Enter opens it and the mark follows.
  const activity = nav.getByRole("button", { name: "Activity", exact: true });
  await nav.getByRole("button", { name: "Donate", exact: true }).focus();
  for (let press = 0; press < 3 && !await activity.evaluate(node => node === document.activeElement); press++) await page.keyboard.press("Tab");
  await expect(activity).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/activity$/);
  await expect(nav.locator("[aria-current=page]")).toHaveText("Activity");
  await expect(nav.getByRole("button", { name: "Create a cause", exact: true })).toBeVisible();
});

test("no page draws anything under the menu, and its title stands level with it, in 4 languages from 1024 px up, in a short window and a tall one", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const wider = new Set<string>();
  for (const locale of ["en", "tl", "id", "vi"]) {
    await cookies(page, baseURL!, locale);
    for (const path of ["/app", "/causes", "/activity", "/you", "/learn", "/vault", "/notifications", "/saved", "/manage", "/you/account"]) {
      await page.goto(path);
      await expect(page.locator("#app-content :is(h1, [data-testid=home-wordmark])").first(), path).toBeVisible({ timeout: 30_000 });
      for (const [width, height] of [1024, 1240, 1366, 1500, 1707].flatMap(width => [[width, 768], [width, 960]])) {
        await page.setViewportSize({ width, height });
        // Everything drawn (words, pictures, controls, and any box with a fill or a line) keeps 12 px beside the menu
        // and 8 px under it (1500 px is where its places stand widest). Donate's short-window rule once pulled its Testnet badge under the menu (23 Dec 2026).
        const { hit, off, over } = await menu(page).evaluate(nav => {
          const bar = nav.getBoundingClientRect(), main = document.querySelector("#app-content")!;
          const title = [...main.querySelectorAll("h1, [data-testid=home-wordmark]")].find(node => node.checkVisibility())!;
          const drawn = (node: Element) => { const look = getComputedStyle(node); return /^(IMG|svg|VIDEO|CANVAS|A|BUTTON|INPUT)$/.test(node.tagName) || look.backgroundImage !== "none" || !/^rgba\(.*, 0\)$/.test(look.backgroundColor) || parseFloat(look.borderTopWidth) > 0; };
          const meets = (box: DOMRect) => box.width > 1 && box.height > 1 && box.left < bar.right + 12 && box.right > bar.left - 12 && box.top < bar.bottom + 8 && box.bottom > bar.top;
          const hit = [...main.querySelectorAll("*")].filter(node => !node.contains(title) && node.checkVisibility({ opacityProperty: true, visibilityProperty: true })).flatMap(node => {
            const words = [...node.childNodes].filter(child => child.nodeType === 3 && child.textContent!.trim()).flatMap(child => { const range = document.createRange(); range.selectNodeContents(child); return [...range.getClientRects()]; });
            return [...words, ...(drawn(node) ? node.getClientRects() : [])].some(meets) ? [`${node.tagName} ${node.textContent!.trim().slice(0, 40)}`] : [];
          });
          const words = document.createRange(); words.selectNodeContents(title);
          const row = words.getBoundingClientRect(), wide = [...words.getClientRects()].some(meets);
          const over = bar.width - parseFloat(getComputedStyle(nav).getPropertyValue("--web-menu"));
          return { hit: wide ? [`title ${title.textContent}`, ...hit] : hit, off: Math.abs(row.top + row.height / 2 - (bar.top + bar.height / 2)), over };
        });
        expect(hit, `${path} ${locale} ${width} x ${height}`).toEqual([]);
        expect(off, `${path} ${locale} ${width} x ${height}: the title is level with the menu`).toBeLessThanOrEqual(2);
        // A title of any length wraps in the room the shell names (--web-title), which counts on the menu being this wide.
        // Other systems space letters a little wider; half of 8 px on each side still leaves 8 of the 12 px between the two.
        if (!(over <= 8)) wider.add(`${locale} ${width}: ${over} px`);
        expect(await page.locator("#app-content").evaluate(main => main.scrollWidth - main.clientWidth), `${path} ${locale} ${width} has no sideways scroll`).toBe(0);
      }
    }
  }
  expect([...wider], "the menu is wider than --web-menu in app/globals.css").toEqual([]);
});

test("a screen with no web layout keeps its column under the menu, and the menu is whole and takes a click", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await cookies(page, baseURL!);
  await page.goto("/settings");
  await expect(page.locator("#app-content")).toBeVisible();
  await expect(page.locator("[data-web-wide]")).toHaveCount(0);
  // The menu is wider than the 480 px column and stands over it: a column that clips would hide it (23 Dec 2026).
  for (const name of ["Home", "Create a cause"]) {
    const hit = await menu(page).getByRole("button", { name, exact: true }).evaluate(node => {
      const box = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    expect(hit, name).toBe(true);
  }
  expect((await page.locator("#app-content").boundingBox())!.y).toBe(92);
});

/** The harness lists one cause; here it trends and stands beside `more` others like it. */
async function causes(page: Page, more: number) {
  await page.route(/\/api\/public\/cause-campaign-v3\/catalog/, async route => {
    const response = await route.fetch(), json = await response.json(), own = json.page?.causes?.[0];
    if (own) json.page.causes = [{ ...own, recentDonorCount: 3 }, ...Array.from({ length: more }, (_, index) => ({ ...own, id: String(90101 + index), title: `Another cause ${index + 1}`, recentDonorCount: 0 }))];
    await route.fulfill({ response, json });
  });
}

test("the web Home: the big cause, the week, More causes, each cause once, no Vault card, and Donate starts at $0", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await cookies(page, baseURL!);
  await causes(page, 7);
  await page.goto("/app");
  const home = page.locator("#app-content");
  await expect(page.getByTestId("web-more-card")).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByTestId("web-week-row")).toHaveCount(3);
  await expect(home.locator('a[href^="/vault"], [data-testid*="vault"], [data-testid="web-phone-version"]')).toHaveCount(0);
  const titles = await page.locator('[data-testid="web-week-row"] strong, [data-testid="web-more-card"] [class*=title]').allTextContents();
  const lead = await page.locator("[data-hero-slide]:not([inert]) h2").textContent();
  expect(titles).toHaveLength(6);
  expect(new Set([lead, ...titles]).size, "each cause once").toBe(7);
  // The first screen holds the big cause and the LIVE row's place; the page scrolls, never sideways.
  const box = (await page.locator("[data-web-lead]").boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(960);
  expect(await home.evaluate(main => main.scrollWidth - main.clientWidth)).toBe(0);

  const slide = page.locator("[data-hero-slide]:not([inert])");
  await expect(slide.locator("h2")).toContainText("Harness cause");
  await slide.getByTestId("web-lead-donate").click();
  const popup = page.getByTestId("web-quick-donate");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("Harness cause");
  // A guest signs in first; the donor's own form opens empty, with nothing chosen for them.
  await expect(popup.getByTestId("web-quick-guest")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await page.context().addCookies([["salapi_e2e_balance", "1000000000"], ["salapi_e2e_usdc", "150000000"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  await page.goto("/donate/v3-90001");
  await expect(page.locator("#app-content input[inputmode=decimal]").first()).toHaveValue("", { timeout: 30_000 });
});

test("the web Home with no cause to show, and with a catalog that fails, says so in the big cause's place", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await cookies(page, baseURL!);
  let fail = true;
  await page.route(/\/api\/public\/cause-campaign-v\d\/catalog/, async route => {
    if (fail) return route.fulfill({ status: 503, json: { ok: false } });
    const response = await route.fetch(), json = await response.json();
    if (json.page?.causes) json.page.causes = [];
    if (json.page?.campaigns) json.page.campaigns = [];
    await route.fulfill({ response, json });
  });
  await page.goto("/app");
  const place = page.locator('section[aria-labelledby="prototype-home-causes"]').first();
  const retry = place.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-lead]")).toHaveCount(0);
  const wallet = (await page.locator("[data-testid=home-wallet-card], [class*=balance]").first().boundingBox())!;
  const box = (await place.boundingBox())!;
  expect(box.x + box.width, "beside the wallet, not over it").toBeLessThan(wallet.x);
  fail = false;
  await retry.click();
  await expect(place.getByRole("status")).toBeVisible();
  await expect(retry).toHaveCount(0);
});
