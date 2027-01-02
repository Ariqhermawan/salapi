import { expect, test, type Page } from "@playwright/test";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase";
import { awake, untilSettled } from "./helpers";

// Owner, 30 Dec 2026: on a computer Home runs on into Donate in the same scroll ("seolah-olah seperti nyambung"). It comes
// once Home has settled, or as the reader nears Home's end, always whole and under everything drawn, so nothing on screen
// moves. The address stays /app and the menu's mark follows the scroll. The phone's Home is one screen and has none of it.

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: "reduce" } });

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
  await page.context().addCookies([["salapi_view", "web"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_locale", "en"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  // The harness lists one cause; here it stands beside seven others like it, in two categories, read just now (of an old list
  // Home and Donate share the one fresh read, lib/catalog-fresh.ts).
  await page.route(/\/api\/public\/cause-campaign-v3\/catalog/, async route => {
    const response = await route.fetch(), json = await response.json(), own = json.page?.causes?.[0];
    if (own) Object.assign(json.page, { now: String(Math.floor(Date.now() / 1000)), causes: [own, ...Array.from({ length: 7 }, (_, index) => ({ ...own, id: String(90101 + index), title: `Another cause ${index + 1}`, category: index ? "Education" : "Family" }))] });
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

test("a tap on the menu ends the wait for a reload's place, so Donate coming later leaves the reader where they are", async ({ page }) => {
  await intoDonate(page, 700);
  let answer = () => {};
  const list = new Promise<void>(resolve => { answer = resolve; });
  await page.route(/cause-campaign-v3\/catalog/, async route => { await list; await route.fallback(); });
  await page.reload({ waitUntil: "commit" });
  await awake(tab(page, "Home"));
  await expect(donate(page)).toHaveCount(0);
  await tab(page, "Home").click();
  answer();
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect((await place(page)).at).toBe(0);
});

// Reviewers, 30 Dec 2026: with Donate under it, every visit to Home fetched both cause pages' code (115 KB), scrolled or not.
// Donate's own page does fetch it, which also shows that this finds it.
test("a visit to Home fetches no cause page's code, though Donate stands under it", async ({ page }) => {
  let scripts: Promise<string>[] = [];
  page.on("response", response => { if (/\/_next\/static\/.*\.js/.test(response.url())) scripts.push(response.text().catch(() => "")); });
  const settled = untilSettled(page);
  const causePages = async () => { await settled(page, 3_000); return (await Promise.all(scripts)).filter(code => /"cause-v[25]-detail"/.test(code)).length; };
  await page.goto("/app");
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  expect(await causePages()).toBe(0);
  scripts = [];
  await page.goto("/causes");
  await expect(page.locator("[data-web-causes] article").first()).toBeVisible({ timeout: 30_000 });
  expect(await causePages()).toBeGreaterThan(0);
});

// Reviewers, 30 Dec 2026: what draws Donate under Home was a file of its own, and the first tap on Home waited for it.
test("the first tap on Home from another page waits for no file", async ({ page }) => {
  const settled = untilSettled(page);
  await page.goto("/activity");
  await settled(page, 3_000);
  await page.route("**/_next/static/**", () => undefined); // never answered
  await tab(page, "Home").click();
  await expect(page.getByTestId("web-week-row").first()).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
});

// 2 Jan 2027: Back came to the same place on the page, but on All causes, so other cards stood there.
for (const [name, path, open] of [["Donate under Home", "/app", (page: Page) => intoDonate(page, 700)], ["Donate's own page", "/causes", (page: Page) => page.goto("/causes")]] as const) test(`${name}: Back, a reload and the menu bring the category chosen with the place`, async ({ page }) => {
  await open(page);
  const causes = page.locator("[data-web-causes]"), education = causes.getByRole("heading", { name: "Browse Education causes" });
  const back = async () => { await expect(education).toBeVisible({ timeout: 15_000 }); await expect.poll(async () => (await place(page)).at, { timeout: 15_000 }).toBe(at); };
  await causes.getByRole("navigation", { name: "Browse" }).getByRole("button", { name: /^Education/ }).click();
  await expect(education).toBeVisible();
  // Past the 300 ms a chosen view is held at its top: a wheel is the reader's own scroll.
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await place(page)).at - ((await place(page)).donate ?? 0)).toBeGreaterThan(150);
  await page.waitForFunction(() => new Promise(done => { const main = document.getElementById("app-content")!, was = main.scrollTop; setTimeout(() => done(main.scrollTop === was), 200); }));
  const { at } = await place(page);
  await tab(page, "Activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  await page.goBack();
  await back();
  await page.reload();
  await back();
  // The menu: Donate opens where it was left. Home left in Donate opens at its top, a new visit.
  await tab(page, "Activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  await tab(page, path === "/app" ? "Home" : "Donate").click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  if (path === "/causes") return back();
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  await expect(education).toHaveCount(0);
});

// The same fire photo stood on both sides of the seam, in one window: a second page starting over.
test("the disaster on Home's last card is not Donate's first chapter: its category comes last, in the rail too", async ({ page }) => {
  const haze = DISASTER_SHOWCASES.find(item => item.routeId === "v4-2")!;
  await page.route(/cause-campaign-v4\/catalog/, async route => {
    const response = await route.fetch({ url: route.request().url().replace("-v4/", "-v3/") }), json = await response.json(), [own] = json.page.causes;
    json.page.causes = [{ ...own, id: "2", title: haze.chainTitle, category: "Disaster relief", createdAt: String(Number(own.createdAt) + 60) }];
    await route.fulfill({ response, json });
  });
  await page.goto("/app");
  const news = page.getByTestId("web-home-news").getByRole("heading");
  await expect(news).toBeVisible({ timeout: 30_000 });
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  const chapters = donate(page).locator("section[aria-labelledby^=web-causes-]");
  await expect(chapters.first().locator("h3").first()).toBeAttached();
  await expect(chapters.first().locator("h3", { hasText: (await news.textContent())! })).toHaveCount(0);
  await expect(chapters.last().getByRole("heading", { level: 2 })).toHaveText("Disaster relief");
  await expect(donate(page).getByRole("navigation", { name: "Browse" }).getByRole("button").last()).toHaveText(/^Disaster relief/);
});

test("Donate's list cannot be read: Home ends as it always did, and the next scroll asks again", async ({ page }) => {
  let closed = false;
  await page.route(/cause-campaign-v\d\/catalog/, route => closed ? route.abort() : route.fallback());
  const settled = untilSettled(page);
  await page.goto("/app");
  await expect(page.getByTestId("web-week-row").first()).toBeVisible({ timeout: 30_000 });
  closed = true; // Home has its list; what is read from here on is Donate's
  await settled(page, 3_000);
  await expect(donate(page)).toHaveCount(0);
  closed = false;
  await scrollTo(page, 200);
  await expect(donate(page)).toBeAttached();
});

test("no list can be read: Home says so once, and its Retry brings Donate too", async ({ page }) => {
  let closed = true;
  await page.route(/cause-campaign-v\d\/catalog/, route => closed ? route.abort() : route.fallback());
  const settled = untilSettled(page), retry = page.getByRole("button", { name: "Retry" });
  await page.goto("/app");
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await scrollTo(page, 100_000);
  await settled(page, 3_000);
  await expect(donate(page)).toHaveCount(0);
  await expect(retry).toHaveCount(1);
  closed = false;
  await retry.click();
  await expect(donate(page)).toBeAttached({ timeout: 15_000 });
});

test("Tab goes from the LIVE strip on through Home to Donate, never back up", async ({ page }) => {
  await page.route(/cause-campaign-v3\/recent-donations/, route => route.fulfill({ json: { ok: true, page: { deployment: "v3", now: String(Math.floor(Date.now() / 1000)), causes: [{ id: "90001", recentDonors: [
    { id: "1".repeat(64), amountStroops: "50000000", createdAt: String(Math.floor(Date.now() / 1000) - 3_000), display: { kind: "public_handle", handle: "maya" } }] }] } } }));
  await page.goto("/app");
  await expect(donate(page)).toBeAttached({ timeout: 30_000 });
  const start = page.getByRole("region", { name: "Need help for something near you?" }).getByRole("link");
  const at = () => page.evaluate(() => { const on = document.activeElement!; return on.closest("[data-live-ticker]") ? "strip" : on.closest("[data-home-donate]") ? "Donate" : "Home"; });
  await expect(page.locator("[data-live-ticker] a").first()).toBeAttached();
  await start.focus();
  await page.keyboard.press("Tab");
  expect(await at()).toBe("Donate");
  await page.locator("[data-live-ticker] a:not([tabindex='-1'])").last().focus();
  await page.keyboard.press("Tab");
  expect(await at()).toBe("Home");
});

test("a window made narrow and wide again keeps what was searched for, and the narrow one's menu stands on Home", async ({ page }) => {
  await intoDonate(page, 0);
  const search = donate(page).getByRole("searchbox");
  await search.fill("Another cause 3");
  await expect(donate(page).locator("article")).toHaveCount(1);
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(donate(page)).toBeHidden();
  await expect(lit(page)).toHaveText("Home");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(search).toHaveValue("Another cause 3");
  await expect(donate(page).locator("article")).toHaveCount(1);
});

test("a window too narrow for the web version, and so the phone's Home, has no Donate under it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const settled = untilSettled(page);
  await page.goto("/app");
  await settled(page, 3_000);
  await expect(page.getByTestId("home-dashboard")).toBeVisible();
  await expect(page.locator("[data-web-causes]")).toHaveCount(0);
});
