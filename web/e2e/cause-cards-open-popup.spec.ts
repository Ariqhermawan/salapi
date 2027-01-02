import { readFileSync } from "node:fs";
import { expect, test, type ElementHandle, type Page } from "@playwright/test";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase";
import { screenModules } from "./screen-modules";

// Owner, 26 Dec 2026: on the web Home a click on the big cause's photo turned the photo, and its title and the news card
// did nothing. On a computer every cause's photo and title open Quick donate, on every page; the arrows at a photo's sides
// turn it. The cards are found on the page (a cause's photo or its title, wherever it is drawn), so a new card that opens
// nothing fails here. The phone's half: cause-cards-open-popup-phone.spec.ts.

test.use({ isMobile: false, hasTouch: false });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixed public answers run only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const haze = DISASTER_SHOWCASES.find(item => item.routeId === "v4-2")!;
const TITLES = ["A clinic visit and recovery meals for street cats", "Reading lamps for a night class", "Weekly visits for elders who live alone", "Boat repairs after the storm",
  "Free lunch every Friday", "A reading zine for children", "Rescue care for dogs", "Hot meals for elders", "One week of free meals", "A mural for the lane", "Water tanks for a hillside", "A clinic day in Bohol"];
const V5 = "Water filters for a hillside school";
/** A host the app's own rules let photos come from; every one is answered here. */
const PHOTOS = "https://photos.googleusercontent.com";
/** The third cause has one photo, the others three. Every photo's address names its cause. */
const photosOf = (id: string, index: number) => Array.from({ length: index === 2 ? 1 : 3 }, (_, photo) => `${PHOTOS}/v3-${id}-${photo}.png`);
const row = (id: string, title: string, index: number, photos: string[], now: number) => ({ id, title, category: index % 2 ? "Education" : "Community", summary: `${title}.`,
  creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: photos[0], media: photos.map((url, at) => ({ url, type: "image", sha256: "a".repeat(64), cover: at === 0 })),
  createdAt: String(now - 86_400 * (index + 1)), fundingDeadline: String(now + 9 * 86_400), goal: "1000000000", goalUsdCents: null, total: String(60_000_000 * (index + 1)),
  netTotal: String(60_000_000 * (index + 1)), donorCount: 6, recentDonorCount: index < 3 ? 5 - index : 0, state: "Funding", paused: false, recurring: false, ratings: { count: 0, sum: 0 } });

/** The first `count` causes, and the one in the news; answers the title of each by its route. `v5`: with a Cause v5 that leads
 *  Home. `grows`: every read of a list finds each cause further along. `bare`: the first cause has no photo. */
async function catalog(page: Page, count = TITLES.length, { v5 = false, grows = false, bare = false } = {}): Promise<Record<string, string>> {
  const now = Math.floor(Date.now() / 1000);
  const v3 = TITLES.slice(0, count).map((title, index) => row(String(30 + index), title, index, photosOf(String(30 + index), index), now));
  if (bare) Object.assign(v3[0], { coverSrc: null, media: [] });
  const newest = { ...row("7", V5, 1, photosOf("7", 1), now), recentDonorCount: 9 };
  const v4 = [row("2", haze.chainTitle, 8, [`${PHOTOS}/v4-2-0.png`], now)];
  const answer = (causes: unknown[]) => ({ json: { ok: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null, causes } } });
  await page.route(`${PHOTOS}/**`, route => route.fulfill({ contentType: "image/png", body: PIXEL }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-*/recent-donations*", route => route.fulfill({ status: 503, json: { ok: false } }));
  for (const [key, causes] of [["v3", v3], ["v4", v4], ["v5", v5 ? [newest] : []]] as const) {
    let reads = 0;
    await page.route(`**/api/public/cause-campaign-${key}/catalog*`, route => {
      const more = grows ? 1 + reads++ : 1;
      return route.fulfill(answer(causes.map(cause => ({ ...cause, total: String(Number(cause.total) * more), netTotal: String(Number(cause.netTotal) * more) }))));
    });
  }
  return Object.fromEntries([...v3.map(cause => [`v3-${cause.id}`, cause.title]), ["v4-2", haze.text.en.title], ...(v5 ? [["v5-7", V5]] : [])]);
}
async function web(page: Page, baseURL: string, locale = "en") {
  await page.context().addCookies([["salapi_view", "web"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_locale", locale]].map(([name, value]) => ({ name, value, url: baseURL })));
}
const popup = (page: Page) => page.getByTestId("web-quick-donate");
async function closePopup(page: Page) {
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
}
/** Opens `path` and tries one cause: the popup's own listener loads after the page, and a click before it opens the cause's
 *  page, so each try leaves it more time. */
async function open(page: Page, path: string, first: string) {
  let wait = 0;
  await expect(async () => {
    await page.goto(path);
    await page.waitForTimeout(wait += 1_500);
    await page.locator(first).first().click({ timeout: 20_000 });
    await expect(popup(page)).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 90_000 });
  await closePopup(page);
}

/** Every place in `root` that draws a cause's photo (at least 100 px wide) or its title, by what is drawn there. */
async function places(page: Page, titles: Record<string, string>, root = "#app-content"): Promise<ElementHandle<Element>[]> {
  const found = await page.evaluateHandle(({ root, titles }) => [...document.querySelectorAll(`:is(${root}) *`)].filter(node => node.checkVisibility()
    && (node.tagName === "IMG" ? node.getBoundingClientRect().width >= 100 : titles.includes([...node.childNodes].filter(child => child.nodeType === 3).map(child => child.textContent).join("").trim()))),
    { root, titles: Object.values(titles) });
  return [...(await found.getProperties()).values()].flatMap(item => item.asElement() ?? []) as ElementHandle<Element>[];
}

/** Clicks each of them that can be seen (a story keeps its other photos beside the one in view), and expects that cause's popup. */
async function openEach(page: Page, titles: Record<string, string>, root?: string) {
  const seen: string[] = [];
  for (const place of await places(page, titles, root)) {
    const at = await place.evaluate((node, hazePhotos) => {
      // The story's frame, not its photo: one beside the photo in view would be scrolled into the frame.
      (node.closest(":has(> [data-story-open])") ?? node).scrollIntoView({ block: "center", behavior: "instant" });
      const words = document.createRange();
      words.selectNodeContents(node);
      const box = node.tagName === "IMG" ? node.getBoundingClientRect() : words.getClientRects()[0];
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (!document.elementsFromPoint(x, y).includes(node)) return null;
      const src = node.getAttribute("src") ?? "", id = /\/(v\d-\d+)-\d\.png/.exec(src)?.[1] ?? (hazePhotos.includes(src) ? "v4-2" : src);
      return { x, y, photo: node.tagName === "IMG", cause: node.tagName === "IMG" ? id : node.textContent!.trim(), cursor: getComputedStyle(document.elementFromPoint(x, y)!).cursor };
    }, haze.photos.map(photo => photo.src));
    if (!at) continue;
    const title = at.photo ? titles[at.cause] : at.cause, name = `${at.photo ? "photo" : "title"} of ${title ?? at.cause}`;
    expect(title, `${name}: a photo of no cause in the catalog`).toBeTruthy();
    expect(at.cursor, name).toBe("pointer");
    await page.mouse.click(at.x, at.y);
    await expect(popup(page).getByTestId("web-quick-title"), `a click on the ${name} opens its popup`).toHaveText(title);
    await closePopup(page);
    seen.push(name);
  }
  return seen;
}
const both = (title: string) => [`photo of ${title}`, `title of ${title}`];
/** The photo in the middle of a story's frame. */
const shown = (frame: ElementHandle<Element>) => frame.evaluate(node => {
  node.scrollIntoView({ block: "nearest", behavior: "instant" });
  const box = node.getBoundingClientRect();
  return document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2).find(item => item.tagName === "IMG")?.getAttribute("src") ?? null;
});
const slide = "[data-hero-slide]:not([inert])";
const story = (root: string) => `${root} div:has(> [data-story-open])`;

test("web Home: every cause's photo and title open its popup, in every tab, the week, More causes and the news", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  const titles = await catalog(page);
  await open(page, "/app", `${slide} [data-story-open]`);
  await expect(page.getByTestId("web-home-news")).toBeVisible();
  // Home's own places: Donate runs on under it (home-runs-into-donate.spec.ts), with the same causes.
  const seen = new Set(await openEach(page, titles, "[data-testid=home-dashboard]"));
  for (const root of ["[data-testid=web-week-row]", "[data-testid=web-more-card]"]) expect(await page.locator(root).count(), root).toBe(3);
  expect([...seen]).toEqual(expect.arrayContaining(both(titles["v4-2"])));
  // The hero's other causes, tab by tab.
  const tabs = page.getByTestId("web-hero-tab"), next = page.getByRole("button", { name: "Next cause" });
  for (let tab = 0; tab < await tabs.count(); tab++) {
    await tabs.nth(tab).click();
    for (;;) {
      const title = (await page.locator(`${slide} h2`).textContent())!;
      const here = await openEach(page, titles, slide);
      expect(here.sort(), "the big cause").toEqual(both(title).sort());
      here.forEach(name => seen.add(name));
      if (!await next.count() || await next.isDisabled()) break;
      await next.click();
      await expect(page.locator(`${slide} h2`)).not.toHaveText(title);
    }
  }
  expect([...seen].sort(), "every cause of the catalog, its photo and its title").toEqual(Object.values(titles).flatMap(both).sort());
});

test("web Donate: every photo and title in the highlight, the chapters, the lists and a category open the popup, and the arrows only turn the photo", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  const titles = await catalog(page, 5);
  await open(page, "/causes", "[data-web-causes] h3 a");
  const cards = page.locator("[data-web-causes] article");
  const count = await cards.count();
  expect(count, "the highlight, and more than each cause once").toBeGreaterThan(Object.keys(titles).length);
  const seen = await openEach(page, titles);
  expect(seen, "each card's photo and its title").toHaveLength(count * 2);
  expect([...new Set(seen)].sort()).toEqual(Object.values(titles).flatMap(both).sort());

  // The arrows show on hover here, and turn the photo; a cause with one photo has none.
  for (const card of await cards.all()) {
    const title = await card.locator("h3").textContent(), arrow = card.getByRole("button", { name: "Next photo" });
    // The highlight hands over to its next cause, so one photo has arrows there.
    if (title === titles["v3-32"] && !await card.getByRole("button", { name: "Next cause" }).count()) { await expect(arrow, title!).toHaveCount(0); continue; }
    const frame = (await card.locator("div:has(> [data-story-open])").elementHandle())!;
    await card.locator("[data-story-open]").hover();
    await expect(arrow).toHaveCSS("opacity", "1");
    const before = await shown(frame);
    await arrow.click();
    await expect.poll(() => shown(frame), title!).not.toBe(before);
    await expect(popup(page)).toHaveCount(0);
    // The popup opens on the photo that was clicked, and gives the focus back to the card's title.
    const second = /-1\.png$/.test((await shown(frame))!);
    await card.locator("[data-story-open]").click();
    if (second) await expect(popup(page).getByRole("region", { name: "Photo 2 of 3" }), title!).toBeVisible();
    await expect(popup(page)).toBeVisible();
    await closePopup(page);
    await expect(card.locator("h3 a"), title!).toBeFocused();
  }

  await page.locator("[data-web-causes] nav").getByRole("button", { name: "Education" }).click();
  await expect(page.getByRole("heading", { name: "Browse Education causes" })).toBeVisible();
  const category = await cards.count();
  expect(category).toBeGreaterThan(1);
  expect(await openEach(page, titles), "the Spotlight and its cards").toHaveLength(category * 2);
});

test("the big cause's arrows show without hovering, clear of its other controls, turn its photos and hand over to the next cause", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await catalog(page);
  for (const locale of ["en", "vi"]) for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768]]) {
    await web(page, baseURL!, locale);
    await page.setViewportSize({ width, height });
    await page.goto("/app");
    await expect(page.locator(`${slide} [data-story-open]`)).toBeVisible({ timeout: 30_000 });
    await page.mouse.move(0, 0);
    const boxes = await page.locator("[data-web-lead]").evaluate((lead, slide) => {
      const box = (node: Element) => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
      const frame = lead.querySelector(`${slide} div:has(> [data-story-open])`)!;
      return { arrows: [...frame.querySelectorAll("button")].map(node => { const at = box(node); return { ...at, opacity: getComputedStyle(node).opacity, title: node.title,
          top_: document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2)?.closest("button") === node }; }), photo: box(frame),
        others: [...lead.querySelectorAll("[role=tab], [data-testid=web-hero] > :last-child button"), lead.querySelector(`${slide} [data-testid=web-hero-organizer] > *`)!].map(box) };
    }, slide);
    const at = `${locale} ${width} x ${height}`;
    expect(boxes.arrows, at).toHaveLength(2);
    expect(boxes.others.length, at).toBeGreaterThan(5);
    for (const arrow of boxes.arrows) {
      expect(arrow, at).toMatchObject({ opacity: "1", top_: true });
      expect(arrow.title, at).not.toBe("");
      expect(Math.min(arrow.right - arrow.left, arrow.bottom - arrow.top), at).toBeGreaterThanOrEqual(40);
      expect(arrow.left >= boxes.photo.left && arrow.right <= boxes.photo.right && arrow.bottom <= boxes.photo.bottom, `${at}: in the photo`).toBe(true);
      for (const other of boxes.others) expect(arrow.left < other.right + 4 && arrow.right > other.left - 4 && arrow.top < other.bottom + 4 && arrow.bottom > other.top - 4, `${at}: over another control`).toBe(false);
    }
  }

  await web(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/app", `${slide} [data-story-open]`);
  // Not the one-photo cause: its three photos, then the next cause at its first, and back to the last one's last.
  const lead = page.locator(`${slide} h2`), frame = async () => (await page.locator(story(slide)).elementHandle())!;
  const first = (await lead.textContent())!, id = Object.entries(await catalog(page)).find(([, title]) => title === first)![0];
  const arrow = (name: string) => page.locator(slide).getByRole("button", { name, exact: true });
  for (const photo of [0, 1, 2]) {
    await expect.poll(async () => shown(await frame())).toContain(`${id}-${photo}.`);
    await arrow("Next photo").click();
  }
  await expect(lead).not.toHaveText(first);
  await arrow("Previous photo").click();
  await expect(lead).toHaveText(first);
  await expect.poll(async () => shown(await frame())).toContain(`${id}-2.`);
  await expect(popup(page)).toHaveCount(0);
});

test("a drag, a long press or a click on an arrow never opens the big cause; a keyboard does, and Escape comes back to it", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  await catalog(page);
  await open(page, "/app", `${slide} [data-story-open]`);
  const frame = (await page.locator(story(slide)).elementHandle())!, box = (await frame.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const press = async (dx: number, dy = 0, held = 0) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (dx || dy) await page.mouse.move(x + dx, y + dy, { steps: 6 });
    if (held) await page.waitForTimeout(held);
    await page.mouse.up();
  };
  const before = await shown(frame);
  // Too short to turn the photo, and still no click; the same up and down, and a press held to look at the photo.
  for (const [dx, dy, held] of [[24, 0, 0], [0, 60, 0], [0, 0, 800]]) {
    await press(dx, dy, held);
    expect(await shown(frame), `${dx}, ${dy}, ${held} ms`).toBe(before);
  }
  await press(-120);
  await expect.poll(() => shown(frame)).not.toBe(before);
  await press(120);
  await expect.poll(() => shown(frame)).toBe(before);
  await page.mouse.move(x, y);
  await page.mouse.wheel(120, 0);
  await expect.poll(() => shown(frame), "a trackpad swipe").not.toBe(before);
  await page.waitForTimeout(400);
  await expect(popup(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/app$/);

  // The next plain click opens it again, and so does the title from the keyboard, with a real address behind both.
  await page.mouse.click(x, y);
  await expect(popup(page).getByRole("region", { name: "Photo 2 of 3" }), "on the photo that was clicked").toBeVisible();
  await closePopup(page);
  const title = page.locator(`${slide} h2 a`);
  await expect(title, "the photo's own link is hidden from a keyboard").toBeFocused();
  await expect(title).toHaveAttribute("href", /^\/cause\/v3-\d+$/);
  expect(await page.locator(`${slide} [data-story-open]`).getAttribute("href")).toBe(await title.getAttribute("href"));
  await title.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(title).toBeFocused();
  expect(await title.evaluate(node => getComputedStyle(node).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(popup(page).getByTestId("web-quick-title")).toHaveText((await title.textContent())!);
  await closePopup(page);
  await expect(title).toBeFocused();
});

test("the big cause plays by itself, and holds still under its popup, opened from the photo or from Donate", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await web(page, baseURL!);
  await catalog(page);
  await open(page, "/app", `${slide} [data-story-open]`);
  const frame = async () => shown((await page.locator(story(slide)).elementHandle())!);
  const before = await frame();
  await expect.poll(frame, { timeout: 9_000 }).not.toBe(before);
  for (const opener of [`${slide} [data-story-open]`, `${slide} [data-testid=web-lead-donate]`]) {
    await page.locator(opener).click();
    await expect(popup(page)).toBeVisible();
    const held = await page.locator(`${slide} [data-paused]`).count();
    expect(held, opener).toBe(1);
    await closePopup(page);
    await expect(page.locator(`${slide} [data-paused]`)).toHaveCount(0);
  }
});

/** How far along its card, and its popup, say the cause is. */
const PART = /^\d+% of goal$/;

test("web Home: the photo, the title and Donate open one popup at once, with the card's figures, while every answer is held", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  await catalog(page, TITLES.length, { v5: true, grows: true });
  await open(page, "/app", `${slide} [data-story-open]`);
  const title = page.locator(`${slide} h2 a`), donate = page.locator(slide).getByTestId("web-lead-donate");
  await expect(title).toHaveText(V5);
  await expect(title).toHaveAttribute("href", "/cause/v5-7");
  const part = (await page.locator(slide).getByRole("img", { name: PART }).getAttribute("aria-label"))!;
  await page.route("**/api/public/**", () => {});
  for (const door of [page.locator(`${slide} [data-story-open]`), title, donate]) {
    await door.click();
    await expect(popup(page).getByTestId("web-quick-title")).toHaveText(V5, { timeout: 1_000 });
    await expect(popup(page).getByText(PART)).toHaveText(part);
    await closePopup(page);
  }
  // Two doors in the same moment.
  for (const doors of [[title, donate], [donate, title]]) {
    const [first, second] = [(await doors[0].elementHandle())!, (await doors[1].elementHandle())!];
    await page.evaluate(([one, other]) => { (one as HTMLElement).click(); (other as HTMLElement).click(); }, [first, second]);
    await expect(popup(page)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(popup(page)).toHaveCount(1);
    await closePopup(page);
  }
});

test("web Donate: a Cause v5's card opens its popup at once, with the card's figures, while every answer is held", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  await catalog(page, 5, { v5: true, grows: true });
  await open(page, "/causes", "[data-web-causes] h3 a");
  const card = page.locator("[data-web-causes] article").filter({ has: page.getByRole("link", { name: V5, exact: true }) }).first();
  const part = (await card.getByRole("img", { name: PART }).getAttribute("aria-label"))!;
  await page.route("**/api/public/**", () => {});
  for (const door of [card.locator("[data-story-open]"), card.locator("h3 a")]) {
    await door.click();
    await expect(popup(page).getByTestId("web-quick-title")).toHaveText(V5, { timeout: 1_000 });
    await expect(popup(page).getByText(PART)).toHaveText(part);
    await closePopup(page);
  }
});

test("web Home: a cause with no photo has no photo arrows, and its popup still opens from its place", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  await catalog(page, TITLES.length, { bare: true });
  await open(page, "/app", `${slide} [data-story-open]`);
  await expect(page.locator(`${slide} h2`)).toHaveText(TITLES[0]);
  await expect(page.locator(`${slide} button[title]`)).toHaveCount(0);
  await page.getByRole("button", { name: "Next cause" }).click();
  await expect(page.locator(`${slide} h2`)).not.toHaveText(TITLES[0]);
  await expect(page.locator(`${slide} button[title]`)).toHaveCount(2);
});

/** The organizer's page, whose running causes are `titles`. */
async function organizer(page: Page, titles: Record<string, string>) {
  const now = Math.floor(Date.now() / 1000);
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: { handle: "readers_club", rating: null, profile: { partial: false, now: String(now), reviews: [], activity: [],
    causes: Object.entries(titles).map(([route_, title], index) => ({ id: route_.slice(3), version: route_.slice(0, 2), title, category: "Education", location: "Jakarta, ID", coverSrc: photosOf(route_.slice(3), index)[0],
      createdAt: String(now - 86_400), paused: false, goal: "1000000000", goalUsdCents: null, fundingDeadline: String(now + 86_400), donorCount: 5, proofDocumented: false, ratings: { count: 0, sum: 0 }, state: "Funding", total: "30000000", netTotal: "30000000" })) } } }));
  await page.route(/\/api\/public\/campaigns\?creator=/, route => route.fulfill({ json: { ok: true, now: String(now), campaigns: [] } }));
}

test("an organizer's page: clicks that wait for the list open the last one alone, and the list is read again once it is old", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  const all = await catalog(page, 4, { grows: true }), titles = Object.fromEntries(Object.entries(all).filter(([id]) => id !== "v4-2"));
  await organizer(page, titles);
  let release!: () => void;
  const held = new Promise<void>(done => { release = done; });
  await page.route("**/api/public/cause-campaign-v3/catalog*", async route => { await held; return route.fallback(); });
  // The list is asked for ahead by the same code that listens for the clicks.
  const asked = page.waitForRequest(request => request.url().includes("/cause-campaign-v3/catalog"), { timeout: 60_000 });
  await page.goto("/qa-cause-v1-detail?surface=organizer");
  await asked;
  const cards = page.locator("[role=tabpanel] article a[href^='/cause/']");
  await expect(cards).toHaveCount(4, { timeout: 30_000 });
  await cards.nth(0).click();
  await cards.nth(1).click();
  await page.waitForTimeout(300);
  await expect(popup(page)).toHaveCount(0);
  release();
  await expect(popup(page).getByTestId("web-quick-title")).toHaveText(titles[(await cards.nth(1).getAttribute("href"))!.slice(7)]);
  await page.waitForTimeout(300);
  await expect(popup(page)).toHaveCount(1);
  const part = await popup(page).getByText(PART).textContent();
  await closePopup(page);
  await cards.nth(1).click();
  await expect(popup(page).getByText(PART), "within two minutes, the list it has").toHaveText(part!);
  await closePopup(page);
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 121_000; });
  await cards.nth(1).click();
  await expect(popup(page).getByText(PART), "read again").not.toHaveText(part!);
});

test("an organizer's page: every running cause's photo and title open its popup", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  const all = await catalog(page, 4), titles = Object.fromEntries(Object.entries(all).filter(([id]) => id !== "v4-2"));
  await organizer(page, titles);
  await open(page, "/qa-cause-v1-detail?surface=organizer", "[role=tabpanel] article a");
  expect((await openEach(page, titles, "[role=tabpanel]")).sort()).toEqual(Object.values(titles).flatMap(both).sort());
});

// Saved needs an account, which no local server has: the real page, cards, story and link listener in an empty page, with
// a popup that only says which cause it opened.
const savedCss = { WebStory: "components/web/WebStory.module.css", WebCauses: "components/web/WebCauses.module.css", WebSavedCauses: "components/web/WebSavedCauses.module.css" };

test("Saved causes: every photo and title open the popup, and the arrows only turn the photo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const titles = await catalog(page, 4);
  const saved = Object.entries(titles).filter(([id]) => id !== "v4-2").map(([id, title], index) => ({ id, title, category: "Education", organizer: "@readers_club", place: "Jakarta, ID",
    image: photosOf(id.slice(3), index)[0], photos: photosOf(id.slice(3), index), raised: 600, target: 10_000, donors: 6, daysLeft: 9, organizerFeeBps: 0, status: "Funding" }));
  const styles = Object.entries(savedCss).map(([name, file]) => readFileSync(file, "utf8").replace(/:global\(([^()]*)\)|\.([a-zA-Z][\w-]*)/g, (_, plain?: string, own?: string) => plain ?? `.${name}-${own}`)).join("\n");
  await page.route("https://saved.test/saved", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><html data-view=web><body><div id=app-content></div></body></html>" }));
  await page.goto("https://saved.test/saved");
  await page.addStyleTag({ content: `*{box-sizing:border-box}body{margin:0;--web-col:1296px}.sr-only{position:absolute;opacity:0}${styles}` });
  await page.addScriptTag({ content: `${screenModules(["components/web/WebSavedCauses", "components/web/WebCauseLinks"], {
    ...Object.fromEntries(Object.entries(savedCss).map(([name, file]) => [file, `{__esModule:true,default:new Proxy({},{get:(_,key)=>'${name}-'+key})}`])),
    "components/I18nProvider": "{useT:()=>({locale:'en',currency:'usd',t:text=>text})}",
    "components/screens/PrototypeCausesScreen": `{causeHref:id=>'/cause/'+id,goalDisplay:()=>null,percent:()=>6,Raised:()=>'$6.00',raisedLine:()=>'raised',raisedText:()=>'6.00 USDC',ratingFor:()=>null,ReasonLine:()=>null}`,
    "components/AccountAvatar": "{__esModule:true,default:()=>null}",
    "components/ui/MoneyFlow": "{MONEY_SLOT:'',MoneyLine:()=>null}",
    "components/web/WebQuickDonate": `{__esModule:true,default:({cause,onClose})=>{const h=require('react').createElement;require('react').useEffect(()=>{const close=event=>{if(event.key==='Escape')onClose()};addEventListener('keydown',close);return()=>removeEventListener('keydown',close)});
      return h('dialog',{open:true,'data-testid':'web-quick-donate'},h('b',{'data-testid':'web-quick-title'},cause.title))}}`,
    "lib/web-cause-v5": "{readWebCauseV5:async()=>null}",
    "lib/supabase/client": "{hasAuthCookie:()=>false}",
    "lib/home-campaigns": `{openHomeCauses:list=>list.causes,readPublicHomeCauses:async()=>({causes:${JSON.stringify(saved.map(({ id, title }) => ({ id, title })))}})}`,
  })}
    const h=require('react').createElement,copy=()=>{};
    require('react-dom/client').createRoot(document.getElementById('app-content')).render(h(require('react').Fragment,null,
      h(require('@/components/web/WebSavedCauses').default,{catalogLoading:false,catalogError:false,status:'ready',onRetrySaved:copy,saved:${JSON.stringify(saved)},offCatalog:[],pending:null,live:true,onRemove:copy,archiveLink:false,onBack:copy}),
      h(require('@/components/web/WebCauseLinks').default)));` });
  await expect(page.locator("article")).toHaveCount(4);
  await page.mouse.move(0, 0);
  const own = Object.fromEntries(saved.map(({ id, title }) => [id, title]));
  expect((await openEach(page, own)).sort()).toEqual(Object.values(own).flatMap(both).sort());
  const card = page.locator("article").first(), frame = (await card.locator("div:has(> [data-story-open])").elementHandle())!, before = await shown(frame);
  await card.getByRole("button", { name: "Next photo" }).click();
  await expect.poll(() => shown(frame)).not.toBe(before);
  await expect(popup(page)).toHaveCount(0);
  // The bookmark takes the cause off the list, over the same photo.
  await card.getByRole("button", { name: /^Remove / }).click();
  await expect(popup(page)).toHaveCount(0);
});
