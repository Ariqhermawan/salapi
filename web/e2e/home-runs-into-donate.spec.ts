import { expect, test, type Page } from "@playwright/test";
import { awake, untilSettled } from "./helpers";

// Owner, 30 Dec 2026: on a computer Home runs on into Donate in the same scroll ("seolah-olah seperti nyambung"). It comes
// once Home has settled, or as the reader nears Home's end, always whole and under everything drawn, so nothing on screen
// moves. The address stays /app and the menu's mark follows the scroll. The phone's Home is one screen and has none of it.

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: "reduce" } });

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
  await page.context().addCookies([["salapi_view", "web"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_locale", "en"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  // The harness lists one cause; here it stands beside seven others like it, in two categories.
  await page.route(/\/api\/public\/cause-campaign-v3\/catalog/, async route => {
    const response = await route.fetch(), json = await response.json(), own = json.page?.causes?.[0];
    if (own) json.page.causes = [own, ...Array.from({ length: 7 }, (_, index) => ({ ...own, id: String(90101 + index), title: `Another cause ${index + 1}`, category: index ? "Education" : "Family" }))];
    await route.fulfill({ response, json });
  });
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const donate = (page: Page) => page.locator("[data-home-donate]");
const lit = (page: Page) => page.locator("nav.sl-tabbar [aria-current=page]");
const tab = (page: Page, name: string) => page.locator("nav.sl-tabbar").getByRole("link", { name, exact: true });
/** Where the page is scrolled to, and how far down Donate's top is. */
const place = (page: Page) => page.evaluate(() => ({ at: Math.round(document.getElementById("app-content")!.scrollTop), donate: document.querySelector<HTMLElement>("[data-home-donate]")?.offsetTop ?? null }));
const scrollTo = (page: Page, top: number) => page.locator("#app-content").evaluate((main, top) => main.scrollTo({ top, behavior: "instant" }), top);
/** Home with Donate under it, scrolled `past` px into Donate. */
async function intoDonate(page: Page, past: number) {
  await page.goto("/app");
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  const top = (await place(page)).donate! + past;
  await scrollTo(page, top);
  await expect(lit(page)).toHaveText("Donate");
  return top;
}

test("Donate comes after Home has settled, under everything on screen, as a section of the page and not a second page", async ({ page }) => {
  await page.addInitScript(() => {
    const seen = (window as unknown as { seen: Record<string, number> }).seen = {};
    const look = () => {
      if (!seen.home && document.querySelector("[data-testid=web-week-row]")) seen.home = performance.now();
      if (!seen.donate && document.querySelector("[data-home-donate]")) seen.donate = performance.now();
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto("/app");
  await expect(page.getByTestId("web-week-row").first()).toBeVisible({ timeout: 30_000 });
  await expect(lit(page)).toHaveText("Home");
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  // Settled: a second at least without an answer (lib/ui/screen-settled.ts).
  const seen = await page.evaluate(() => (window as unknown as { seen: Record<string, number> }).seen);
  expect(seen.donate - seen.home, "ms from Home's rows to Donate").toBeGreaterThan(900);
  await expect(donate(page).getByRole("heading", { name: "Donate", exact: true, level: 2 })).toBeVisible();
  await expect(donate(page).locator("h1, .sl-skel[class*=Card], [aria-labelledby=web-causes-highlights]")).toHaveCount(0);
  await expect(donate(page).locator("article").first()).toBeAttached();
  await scrollTo(page, (await place(page)).donate!);
  await expect(lit(page)).toHaveText("Donate");
  expect(new URL(page.url()).pathname).toBe("/app");
  await scrollTo(page, 0);
  await expect(lit(page)).toHaveText("Home");
});

test("a reader at Home's end before Donate is there sees nothing move as it comes", async ({ page }) => {
  // No photo answers, so the page never finishes loading and Home never settles: only the reader's own scroll brings Donate.
  let answer = () => {};
  const photos = new Promise<void>(resolve => { answer = resolve; });
  await page.route("**/*", async route => { if (route.request().resourceType() === "image") await photos; await route.fallback(); });
  await page.goto("/app", { waitUntil: "commit" });
  await expect(page.getByTestId("web-week-row").first()).toBeVisible({ timeout: 30_000 });
  await awake(page.getByTestId("web-week-row").first());
  await expect(donate(page)).toHaveCount(0);
  await page.evaluate(() => {
    const main = document.getElementById("app-content")!, band = document.querySelector("[aria-labelledby=web-start-title]")!;
    const frames = (window as unknown as { frames: { there: boolean; at: number; band: number }[] }).frames = [];
    const look = () => {
      frames.push({ there: !!document.querySelector("[data-home-donate]"), at: main.scrollTop, band: band.getBoundingClientRect().bottom });
      if (frames.length < 3_000) requestAnimationFrame(look);
    };
    main.scrollTo({ top: 100_000, behavior: "instant" });
    requestAnimationFrame(look);
  });
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { frames: { there: boolean }[] }).frames.at(-1)!.there)).toBe(true);
  const { last, first } = await page.evaluate(() => {
    const frames = (window as unknown as { frames: { there: boolean; at: number; band: number }[] }).frames, at = frames.findIndex(frame => frame.there);
    return { last: frames[at - 1], first: frames[at] };
  });
  expect(last.at, "Home is longer than the window").toBeGreaterThan(0);
  expect(first).toEqual({ ...last, there: true });
  answer();
});

test("the menu, the rail and Back keep to Home and Donate's own tops, and Donate from Home's top is still its page", async ({ page }) => {
  const inside = await intoDonate(page, 700);
  // A category opens at Donate's top, not Home's.
  await donate(page).getByRole("navigation", { name: "Browse" }).getByRole("button", { name: /^Family/ }).click();
  await expect(donate(page).getByRole("heading", { name: "Browse Family causes" })).toBeVisible();
  await expect.poll(async () => { const { at, donate } = await place(page); return at - donate!; }).toBe(0);

  await scrollTo(page, inside);
  await tab(page, "Donate").click();
  await expect.poll(async () => { const { at, donate } = await place(page); return at - donate!; }).toBe(0);
  expect(new URL(page.url()).pathname).toBe("/app");
  await tab(page, "Home").click();
  await expect.poll(async () => (await place(page)).at).toBe(0);
  await expect(lit(page)).toHaveText("Home");

  // Back, and a reload, come to the same place in Donate; a tap on Home after another page opens Home's top.
  await scrollTo(page, inside - 600);
  await tab(page, "Activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(lit(page)).toHaveText("Activity");
  await page.goBack();
  await expect.poll(async () => (await place(page)).at, { timeout: 15_000 }).toBe(inside - 600);
  await expect(lit(page)).toHaveText("Donate");
  await page.reload();
  await expect.poll(async () => (await place(page)).at, { timeout: 15_000 }).toBe(inside - 600);
  await tab(page, "Activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  await tab(page, "Home").click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId("web-week-row").first()).toBeVisible();
  expect((await place(page)).at).toBe(0);
  await expect(lit(page)).toHaveText("Home");

  await tab(page, "Donate").click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { name: "Donate", exact: true, level: 1 })).toBeVisible();
});

test("a window too narrow for the web version, and so the phone's Home, has no Donate under it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const settled = untilSettled(page);
  await page.goto("/app");
  await settled(page, 3_000);
  await expect(page.getByTestId("home-dashboard")).toBeVisible();
  await expect(page.locator("[data-web-causes]")).toHaveCount(0);
});
