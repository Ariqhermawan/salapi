import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenModules } from "./screen-modules";

// Owner, 26 Dec 2026: "the desktop view and the app must work the same way", a tap on a cause's photo or title opens the
// popup. On the phone's Home it did; on Donate, Saved causes and an organizer's page it left for the cause's page. The cards
// are found on the page (every link to a cause in its lists), so a new card that opens nothing fails here. The computer's
// half: cause-cards-open-popup.spec.ts.

test.use({ viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: "reduce" } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixed public answers run only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const DAY = 86_400;
/** `takes`: whether it takes gifts now, so whether its card opens the popup. v3-90001 is the harness cause, whose pages open.
 *  `more`: its photos after the cover. */
type Row = { route: string; title: string; category: string; photo: string; more?: string[]; video?: string; days: number; raised: string; donors: number; state?: string; takes: boolean };
const MEALS: Row = { route: "v3-90001", title: "Hot meals for families after the flood in Bekasi", category: "Care & meals", photo: "cause-jakarta-kitchen", days: 40, raised: "250000000", donors: 6, takes: true };
const LAMPS: Row = { route: "v3-31", title: "Reading lamps for a night class", category: "Education", photo: "cause-learning-kits", days: 2, raised: "60000000", donors: 0, takes: true };
const MURAL: Row = { route: "v3-32", title: "A mural for the lane", category: "Community", photo: "cause-mural", days: 30, raised: "820000000", donors: 1, takes: true };
const LIBRARY: Row = { route: "v3-33", title: "New shelves and books for the island library that lost its roof in the typhoon", category: "Education", photo: "cause-bohol-library", days: 12, raised: "610000000", donors: 4, takes: true };
const DELIVERED: Row = { route: "v3-34", title: "School kits already delivered", category: "Education", photo: "campaign-bantayan", days: 50, raised: "1000000000", donors: 0, state: "AwaitingProof", takes: false };
const WATER: Row = { route: "v5-7", title: "Clean water point for a hillside school", category: "Clean water", photo: "cause-water-point", days: 5, raised: "1200000000", donors: 5, takes: true };
const ROWS = [MEALS, LAMPS, MURAL, LIBRARY, DELIVERED, WATER];
const routes = (rows: Row[]) => rows.map(row => row.route).sort();
const OPEN = routes(ROWS.filter(row => row.takes));
// A host the page may load pictures from (proxy.ts img-src), so the photos are really drawn.
const MEDIA = "https://lh3.googleusercontent.com";
const fileOf = (photo: string) => `${MEDIA}/${photo}.jpg`, photoOf = (row: Row) => fileOf(row.photo);

const STORY = `The water came up to the windows in two nights.\n\nWe cook two hot meals a day with rice, eggs and vegetables from the market next door, and carry them to the school where the families sleep.\n\nTimeline: ${"Cooking starts the day after the goal is met. ".repeat(6)}`;

/** One list's public answer, as the contract stood at `now`. */
const answer = (key: string, rows: Row[], now = Math.floor(Date.now() / 1000)) => ({ json: { ok: true, role: "current", listed: true,
  page: { contractId, now: String(now), nextOffset: null, causes: rows.filter(row => row.route.startsWith(key)).map(row => ({ id: row.route.slice(3), title: row.title, category: row.category,
    summary: `${row.title}.`, creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: photoOf(row),
    media: [row.photo, ...row.more ?? []].map((photo, i) => ({ url: fileOf(photo), type: "image", sha256: "a".repeat(64), cover: !i }))
      .concat(row.video ? { url: row.video, type: "video", sha256: "a".repeat(64), cover: false } : []), createdAt: String(now - row.days * DAY), fundingDeadline: String(now + 9 * DAY),
    goal: "1000000000", goalUsdCents: null, total: row.raised, netTotal: row.raised, donorCount: 6, recentDonorCount: row.donors, state: row.state ?? "Funding", paused: false, recurring: false,
    ratings: { count: 0, sum: 0 } })) } } });

async function catalog(page: Page, base: string, rows = ROWS) {
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: base })));
  await page.route(`${MEDIA}/**`, route => route.fulfill({ contentType: "image/jpeg", body: readFileSync(`public/prototype-causes${new URL(route.request().url()).pathname}`) }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  // The story under a popup's figures: the cause's record, then what it published.
  await page.route(/\/api\/public\/cause-campaign-v[345]\/\d+$/, route => { const [key, id] = new URL(route.request().url()).pathname.split("/").slice(-2);
    return route.fulfill({ json: { ok: true, campaign: { title: rows.find(row => row.route === `${key.slice(-2)}-${id}`)?.title, metadataUri: `https://salapi.app/api/public/${key}/metadata/m${id}`, config: { organizerFeeBps: 300 } } } }); });
  await page.route("**/api/public/cause-campaign-*/metadata/*", route => route.fulfill({ json: { story: STORY, beneficiary: { kind: "Community", name: "Families of Bekasi Timur", about: "120 families staying at the school hall." } } }));
  await page.route("**/api/public/cause-campaign-*/recent-donations*", route => route.fulfill({ status: 503, json: { ok: false } }));
  for (const key of ["v3", "v4", "v5"]) await page.route(`**/api/public/cause-campaign-${key}/catalog*`, route => route.fulfill(answer(key, rows)));
}
/** The list's first answer is minutes old, so the screen reads it once more (lib/catalog-fresh.ts): that answer, `rows`,
 *  waits for `arrive`. */
async function laterCatalog(page: Page, rows: Row[]) {
  let arrive!: () => void;
  const held = new Promise<void>(done => { arrive = done; });
  for (const key of ["v3", "v4", "v5"]) await page.route(`**/api/public/cause-campaign-${key}/catalog*`, async route => {
    if (!route.request().url().includes("fresh=")) return route.fulfill(answer(key, ROWS, Math.floor(Date.now() / 1000) - 600));
    await held;
    return route.fulfill(answer(key, rows));
  });
  return arrive;
}

const popup = (page: Page) => page.getByTestId("cause-peek");
/** The title of the cause in view in the popup. */
const SLIDE = "[aria-roledescription=slide]", IN_VIEW = `${SLIDE}:not([inert])`;
const inView = (page: Page) => popup(page).locator(`${IN_VIEW} h3 > a`);
async function close(page: Page) {
  await popup(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(popup(page)).toHaveCount(0);
}
/** Where the page and the card's own row stand. */
const place = (card: Locator) => card.evaluate(link => [document.querySelector("#app-content")?.scrollTop, link.closest("ul")?.scrollLeft]);

/** A finger on the middle of a card's photo, or of its title's first line. */
async function tap(page: Page, card: Locator, part: "photo" | "title", title: string) {
  const at = await card.evaluate((link, { part, title }) => {
    link.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    let box = link.firstElementChild!.getBoundingClientRect();
    if (part === "title") {
      const words = document.createRange();
      words.selectNodeContents([...link.querySelectorAll("*")].find(node => !node.childElementCount && node.textContent === title)!);
      box = words.getClientRects()[0];
    }
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    return { x, y, own: link.contains(document.elementFromPoint(x, y)), big: box.width >= 60 && box.height >= (part === "photo" ? 40 : 12) };
  }, { part, title });
  expect(at, `the ${part} of ${title} can be tapped`).toMatchObject({ own: true, big: true });
  await page.touchscreen.tap(at.x, at.y);
}

/** A finger put down at x, y and drawn `by` px down (up when negative), or `across` px to the right, then lifted. */
async function draw(page: Page, x: number, y: number, by: number, across = 0) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 10; step++) {
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + across * step / 10, y: y + by * step / 10 }] });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}

/** Taps the photo and then the title of every open cause's card in `root`; answers the causes found. Nothing behind moves. */
async function openEach(page: Page, root: string, rows = ROWS) {
  const url = page.url(), found: string[] = [], cards = page.locator(`${root} a[href^="/cause/"]`).locator("visible=true");
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  for (const card of await cards.all()) {
    const href = await card.getAttribute("href"), { route, title, takes } = rows.find(row => `/cause/${row.route}` === href)!;
    if (!takes) { await expect(card, `${title} takes no gifts: its card opens its page`).not.toHaveAttribute("aria-haspopup"); continue; }
    for (const part of ["photo", "title"] as const) {
      await tap(page, card, part, title);
      await expect(inView(page), `a tap on the ${part} of ${title}`).toHaveText(title);
      await expect(popup(page).getByRole("link", { name: "Full page", exact: true })).toHaveAttribute("href", `/cause/${route}`);
      await expect(popup(page).getByTestId("cause-peek-donate")).toHaveAttribute("href", `/donate/${route}`);
      const before = await place(card);
      await close(page);
      expect(await place(card), "the page and the row stay where they were").toEqual(before);
      await expect(card).toBeFocused();
      expect(page.url()).toBe(url);
    }
    found.push(route);
  }
  return found.sort();
}

test("Home: each pick's photo and title open the popup", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/app");
  const picks = page.getByTestId("home-cause-pick");
  await expect(picks).toHaveCount(3, { timeout: 30_000 });
  for (const pick of await picks.all()) for (const part of ["photo", "title"] as const) {
    const title = (await pick.locator("strong").textContent())!;
    await tap(page, pick, part, title);
    await expect(inView(page), `a tap on the ${part} of ${title}`).toHaveText(title);
    await close(page);
  }
});

test("Donate: every card in every tab and category row opens the popup, over the page where it was", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const tabs = page.getByRole("tab"), seen = new Set<string>();
  await expect(tabs).toHaveCount(3, { timeout: 30_000 });
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    for (const route of await openEach(page, "[role=tabpanel]")) seen.add(route);
  }
  expect([...seen].sort()).toEqual(OPEN);
  expect(await openEach(page, "[data-category-row]")).toEqual(OPEN);
});

test("Donate: the cards a search or a category finds open it too", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  await page.getByRole("searchbox").fill("water point");
  expect(await openEach(page, "ul[aria-label=Causes]")).toEqual([WATER.route]);
  await page.goto("/causes/education");
  expect(await openEach(page, "ul[aria-label=Causes]")).toEqual(routes([LAMPS, LIBRARY]));
});

test("the popup swipes between the open causes of the row its card stands in", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Education] a[href="/cause/${LAMPS.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await tap(page, card, "title", LAMPS.title);
  await expect(popup(page)).toHaveAttribute("aria-label", "Education");
  // The delivered one beside them takes no gifts, so it is not among them.
  await expect(popup(page).locator(SLIDE)).toHaveCount(2);
  await popup(page).locator("button[aria-current] ~ button, button:has(~ button[aria-current])").click();
  await expect(inView(page)).toHaveText(LIBRARY.title);
  await expect(popup(page).getByTestId("cause-peek-donate")).toHaveAttribute("href", `/donate/${LIBRARY.route}`);
});

for (const [path, root, row] of [["/causes", "[data-category-row=Education]", LAMPS], ["/app", "[data-testid=home-cause-pick]", MEALS]] as const) {
  test(`the cause in view fills up while its popup is open (${path}): it stays, and so does what Donate gives to`, async ({ page, baseURL }) => {
    await catalog(page, baseURL!);
    const arrive = await laterCatalog(page, ROWS.map(each => each === row ? { ...each, state: "AwaitingProof" } : { ...each, raised: "990000000" }));
    await page.goto(path);
    const card = path === "/app" ? page.locator(root).filter({ hasText: row.title }).first() : page.locator(`${root} a[href="/cause/${row.route}"]`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.click();
    await expect(inView(page)).toHaveText(row.title);
    const slides = popup(page).locator(SLIDE), count = await slides.count(), url = page.url();
    arrive();
    // The list behind has the new answer once that cause's card is gone from it, or opens its page.
    if (path === "/app") await expect(page.locator(root).filter({ hasText: row.title })).toHaveCount(0);
    else await expect(card).not.toHaveAttribute("aria-haspopup");
    await page.waitForTimeout(300);
    await expect(inView(page)).toHaveText(row.title);
    await expect(slides).toHaveCount(count);
    await expect(popup(page).getByTestId("cause-peek-donate")).toHaveAttribute("href", `/donate/${row.route}`);
    expect(page.url()).toBe(url);
    // A cause beside it takes its new figure.
    if (path === "/causes") {
      await popup(page).locator("button[aria-current] ~ button, button:has(~ button[aria-current])").click();
      await expect(inView(page)).toHaveText(LIBRARY.title);
      await expect(popup(page).locator(IN_VIEW)).toContainText("99%");
    }
    await close(page);
  });
}

test("nothing in the popup changes while it closes", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Education] a[href="/cause/${LAMPS.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.click();
  await expect(popup(page).locator(IN_VIEW)).toContainText("9 days left");
  const seen = await popup(page).evaluate((sheet, view) => new Promise<string[]>(done => {
    const seen = new Set<string>(), words = () => sheet.querySelector(view)!.textContent!;
    const look = () => { seen.add(words()); if (sheet.isConnected) requestAnimationFrame(look); else done([...seen]); };
    look();
    sheet.querySelector<HTMLElement>("button[aria-label=Close]")!.click();
  }), IN_VIEW);
  expect(seen).toHaveLength(1);
});

test("Tab goes round inside the popup, and Close takes a whole fingertip", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Education] a[href="/cause/${LAMPS.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.click();
  await expect(inView(page)).toHaveText(LAMPS.title);
  // The title stands in the tap's own frame; the focus follows in the next one.
  await expect.poll(() => popup(page).evaluate(sheet => sheet.contains(document.activeElement))).toBe(true);
  const stops = async (key: string) => {
    const seen: string[] = [];
    for (let n = 0; n < 14; n++) {
      await page.keyboard.press(key);
      seen.push(await page.evaluate(() => { const at = document.activeElement!; return at.closest("[data-testid=cause-peek]") ? at.getAttribute("aria-label") ?? at.textContent! : "outside"; }));
    }
    return seen;
  };
  const back = await stops("Shift+Tab"), on = await stops("Tab");
  for (const seen of [back, on]) {
    expect(seen).not.toContain("outside");
    for (const name of ["Close", "Full page", "Donate"]) expect(seen).toContain(name);
  }
  const target = await popup(page).getByRole("button", { name: "Close", exact: true }).evaluate(button => {
    const box = button.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    return [[-21.5, 0], [21.5, 0], [0, -21.5], [0, 21.5]].map(([dx, dy]) => button.contains(document.elementFromPoint(x + dx, y + dy)));
  });
  expect(target, "44 px each way").toEqual([true, true, true, true]);
});

test("without a swipe the photo counter turns the photos, round again after the last", async ({ page, baseURL }) => {
  const { nth } = await openWall(page, baseURL!);
  await expect(nth).toHaveAccessibleName("Next photo, 1/3");
  await nth.focus();
  for (const seen of ["2/3", "3/3", "1/3"]) { await page.keyboard.press("Enter"); await expect(nth).toHaveText(seen); }
});

// Ariq, 27 Dec 2026: "ketika buka popup itu gambar nya gabisa di slide alias gambar si causes nya".
const WALLS: Row[] = [1, 2, 3].map(n => ({ ...MURAL, route: `v3-${40 + n}`, title: `Mural number ${n}`, more: ["cause-water-point", "cause-learning-kits"] }));
/** Opens the second of three causes with three photos each; `swipe` draws a finger across the photo, or under it. */
async function openWall(page: Page, base: string, rows = WALLS) {
  await catalog(page, base, rows);
  await page.goto("/causes");
  const cards = page.locator('[data-category-row=Community] a[href^="/cause/"]');
  await expect(cards).toHaveCount(3, { timeout: 30_000 });
  const names = await cards.locator("strong").allTextContents();
  await tap(page, cards.nth(1), "title", names[1]);
  await expect(inView(page)).toHaveText(names[1]);
  const slide = popup(page).locator(IN_VIEW), photo = slide.locator("[data-peek-photo]"), nth = slide.getByTestId("cause-peek-nth");
  const swipe = async (across: number, on: "photo" | "words" = "photo") => {
    const box = (await (on === "photo" ? photo : slide.locator("h3")).boundingBox())!;
    await draw(page, box.x + box.width * (across < 0 ? 0.8 : 0.2), box.y + box.height / 2, 0, across);
    // Playwright's small headless browser leaves a row where the finger let go; a phone (and the full Chromium) then stops it on
    // the nearest one, which is done here for it.
    await popup(page).evaluate(sheet => { for (const row of sheet.querySelectorAll("[aria-roledescription=carousel], [data-peek-strip]"))
      row.scrollTo({ left: Math.round(row.scrollLeft / row.clientWidth) * row.clientWidth, behavior: "instant" }); });
  };
  return { names, slide, photo, nth, swipe, card: cards.nth(1) };
}

test("a cause's own photos swipe in its popup; past the last one, before the first and under them it goes on to the next cause", async ({ page, baseURL }) => {
  const { names, photo, nth, swipe } = await openWall(page, baseURL!);
  // One more photo is ready once the popup has settled, the one after it only when a swipe gets there.
  await expect(nth).toHaveText("1/3");
  await expect(photo.locator("img")).toHaveCount(2);
  await expect(photo.getByRole("link", { name: "Photo 2 of 3", exact: true, includeHidden: true })).toHaveCount(1);
  const frame = await photo.boundingBox();
  await swipe(-220);
  await expect(nth).toHaveText("2/3");
  await expect(photo.locator("img")).toHaveCount(3);
  await expect.poll(() => photo.locator("img").evaluateAll(images => images.map(image => (image as HTMLImageElement).naturalWidth > 0 && getComputedStyle(image).opacity))).toEqual(["1", "1", "1"]);
  await swipe(-220);
  await expect(nth).toHaveText("3/3");
  expect(await photo.boundingBox(), "the frame keeps its place and size").toEqual(frame);
  await expect(inView(page), "still the same cause").toHaveText(names[1]);
  expect(new URL(page.url()).pathname, "a swipe opens nothing").toBe("/causes");
  await swipe(-220);
  await expect(inView(page), "past its last photo").toHaveText(names[2]);
  await expect(nth).toHaveText("1/3");
  await swipe(220);
  await expect(inView(page), "before its first photo").toHaveText(names[1]);
  await swipe(220, "words");
  await expect(inView(page), "under the photo, whichever photo is there").toHaveText(names[0]);
});

test("on a photo of the popup: a pull closes it, an upward finger reads on, a tap on any photo opens the page", async ({ page, baseURL }) => {
  const { slide, photo, nth, swipe, card } = await openWall(page, baseURL!, [WALLS[0], { ...WALLS[1], route: MEALS.route }, WALLS[2]].map((row, i) => ({ ...row, days: 3 + i })));
  const at = (await photo.boundingBox())!, x = at.x + at.width / 2, y = at.y + at.height / 2;
  await swipe(-220);
  await expect(nth).toHaveText("2/3");
  await expect(slide.getByRole("heading", { name: "Story" })).toBeVisible();
  await draw(page, x, y, -120);
  await expect.poll(() => slide.evaluate(element => element.scrollTop)).toBeGreaterThan(60);
  await slide.evaluate(element => { element.scrollTop = 0; });
  await draw(page, x, y, 220);
  await expect(popup(page)).toHaveCount(0);
  await tap(page, card, "photo", (await card.locator("strong").textContent())!);
  await expect(nth).toHaveText("1/3");
  await swipe(-220);
  await expect(nth).toHaveText("2/3");
  await page.touchscreen.tap(x, y);
  await page.waitForURL(url => url.pathname === `/cause/${MEALS.route}`, { timeout: 60_000 });
});

test("a cause's video comes last in its popup, still under a play mark; one photo has no count", async ({ page, baseURL }) => {
  const { photo, nth, swipe } = await openWall(page, baseURL!, WALLS.map(row => ({ ...row, more: ["cause-water-point"], video: "/disasters/tsunami-aceh-2004/video.mp4" })));
  await expect(photo.locator("video"), "asked for only when a swipe gets near it").toHaveCount(0);
  for (const n of [2, 3]) { await swipe(-220); await expect(nth).toHaveText(`${n}/3`); }
  await expect(photo.getByRole("link", { name: "Video, 3 of 3", exact: true })).toBeInViewport({ ratio: 0.9 });
  expect(await photo.locator("video").evaluate((video: HTMLVideoElement) => [video.paused, video.muted, video.controls])).toEqual([true, true, false]);
  await close(page);
  await catalog(page, baseURL!);
  await page.goto("/causes");
  await page.locator(`[data-category-row=Education] a[href="/cause/${LAMPS.route}"]`).click();
  await expect(inView(page)).toHaveText(LAMPS.title);
  await expect(popup(page).getByTestId("cause-peek-nth")).toHaveCount(0);
});

// His recording, 27 Dec 2026, second 17 to 20: the organizer's page was a grey frame for two seconds. Its answer is asked for while
// the popup stands on the cause, once (its page itself only on a built server: cause-page-ahead.spec.ts).
test("while the popup stands on a cause, its organizer's page is read ahead", async ({ page, baseURL }) => {
  let read = 0;
  await page.route(`**/api/public/cause-organizers/${wallet}?scope=profile`, route => { read++; return route.fulfill({ status: 503, json: {} }); });
  await openWall(page, baseURL!);
  await expect.poll(() => read).toBe(1);
  await expect(popup(page).locator(`${IN_VIEW} a[href="/organizer/readers_club"]`)).toBeVisible();
});

// Only the causes beside the one in view are drawn, so a far one must be there when it is reached, or opened first.
test("a dot reaches a cause far down the row, and a card far down the row opens on itself", async ({ page, baseURL }) => {
  await catalog(page, baseURL!, Array.from({ length: 8 }, (_, i) => ({ ...MURAL, route: `v3-${40 + i}`, title: `Mural number ${i + 1}` })));
  await page.goto("/causes");
  const cards = page.locator('[data-category-row=Community] a[href^="/cause/"]'), slides = popup(page).locator(SLIDE);
  await expect(cards).toHaveCount(8, { timeout: 30_000 });
  await cards.first().click();
  const last = await slides.last().getAttribute("aria-label");
  await popup(page).locator("button[aria-current] ~ button").last().click();
  await expect(inView(page)).toHaveText(last!);
  await close(page);
  await cards.last().click();
  await expect(inView(page)).toHaveText(last!);
  await expect(inView(page)).toBeInViewport();
});

test("a tap waits on no answer: the popup is there with every request held", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Community] a[href="/cause/${MURAL.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await page.route("**/*", () => {});
  await tap(page, card, "photo", MURAL.title);
  await expect(inView(page)).toHaveText(MURAL.title, { timeout: 1_000 });
  await expect(popup(page).getByTestId("cause-peek-donate")).toBeInViewport({ ratio: 1, timeout: 1_000 });
});

// Ariq, 27 Dec 2026: "tidak bisa scroll untuk melihat detailnya ... gabisa klik judul dan perlu klik full page".
test("the popup scrolls on to the story and the gifts, and the page behind stays where it was", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Education] a[href="/cause/${LIBRARY.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await tap(page, card, "photo", LIBRARY.title);
  const slide = popup(page).locator(IN_VIEW), before = await place(card);
  await expect(slide.getByRole("heading", { name: "Story" })).toBeVisible();
  await expect(slide).toContainText("Families of Bekasi Timur");
  const box = (await slide.boundingBox())!;
  await draw(page, box.x + box.width / 2, box.y + box.height * 0.7, -400);
  await expect.poll(() => slide.evaluate(element => element.scrollTop)).toBeGreaterThan(200);
  expect(await place(card), "the page behind does not move").toEqual(before);
  // Read to its end, the last words stand clear of Donate's bar.
  const gap = await slide.evaluate(element => { element.scrollTop = element.scrollHeight;
    return document.querySelector("[data-testid=cause-peek-donate]")!.parentElement!.getBoundingClientRect().top - element.querySelector("[data-testid=cause-peek-details]")!.getBoundingClientRect().bottom; });
  expect(gap).toBeGreaterThanOrEqual(8);
});

for (const width of [320, 360]) test(`every gift in the popup names its donor and keeps its amount and time apart in Filipino (${width} px)`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 640 });
  await catalog(page, baseURL!);
  await page.context().addCookies([{ name: "salapi_locale", value: "tl", url: baseURL! }]);
  const now = Math.floor(Date.now() / 1000), [key, id] = LIBRARY.route.split("-");
  await page.route(`**/api/public/cause-campaign-${key}/recent-donations*`, route => route.fulfill({ json: { ok: true, page: { deployment: key, now: String(now), causes: [{ id, recentDonors: [5, 10, 15].map((dollars, i) => ({
    id: String(i + 1).repeat(64), amountStroops: String(dollars * 10_000_000), createdAt: String(now - (i + 1) * 50 * 60), display: { kind: "public_handle", handle: "sintamaharani" } })) }] } } }));
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Education] a[href="/cause/${LIBRARY.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await tap(page, card, "photo", LIBRARY.title);
  const rows = popup(page).locator(`${IN_VIEW} [data-testid=web-quick-recent] li`);
  await expect(rows).toHaveCount(3);
  for (const row of await rows.all()) {
    await expect(row).toContainText("@sintamaharani");
    expect(await row.evaluate(element => { const box = (selector: string) => element.querySelector(selector)!.getBoundingClientRect(), name = box("b"), money = box("em"), time = box("time");
      return { name: name.width > 60, apart: money.right <= time.left || time.right <= money.left || money.bottom <= time.top || time.bottom <= money.top }; })).toEqual({ name: true, apart: true });
  }
});

for (const part of ["photo", "title"] as const) test(`the popup's ${part} opens the cause's full page`, async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/app");
  const pick = page.getByTestId("home-cause-pick").filter({ hasText: MEALS.title }).first();
  await expect(pick).toBeVisible({ timeout: 30_000 });
  await tap(page, pick, part, MEALS.title);
  await expect(inView(page)).toHaveText(MEALS.title);
  await popup(page).locator(part === "photo" ? `${IN_VIEW} [data-peek-photo]` : `${IN_VIEW} h3 > a`).tap();
  await page.waitForURL(url => url.pathname === `/cause/${MEALS.route}`, { timeout: 60_000 });
});

test("a finger pulls the popup down to close it, by its content only from the top", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  const card = page.locator(`[data-category-row=Education] a[href="/cause/${LIBRARY.route}"]`), slide = popup(page).locator(IN_VIEW);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await tap(page, card, "photo", LIBRARY.title);
  await expect(slide.getByRole("heading", { name: "Story" })).toBeVisible();
  // Scrolled into the story, the same pull scrolls back up and leaves the popup open.
  await slide.evaluate(element => { element.scrollTop = 300; });
  const box = (await slide.boundingBox())!, x = box.x + box.width / 2;
  await draw(page, x, box.y + 200, 150);
  await expect.poll(() => slide.evaluate(element => element.scrollTop)).toBeLessThan(200);
  await expect(popup(page)).toHaveCount(1);
  await slide.evaluate(element => { element.scrollTop = 0; });
  await draw(page, x, box.y + 200, 220);
  await expect(popup(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/causes$/);
  // And by its heading, from anywhere in the story.
  await tap(page, card, "photo", LIBRARY.title);
  await expect(slide.getByRole("heading", { name: "Story" })).toBeVisible();
  await slide.evaluate(element => { element.scrollTop = 300; });
  const head = (await popup(page).boundingBox())!;
  await draw(page, head.x + 60, head.y + 30, 220);
  await expect(popup(page)).toHaveCount(0);
});

test("a cause that takes no gifts now opens its page, as before", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes/education");
  const card = page.locator(`ul[aria-label=Causes] a[href="/cause/${DELIVERED.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await tap(page, card, "photo", DELIVERED.title);
  await page.waitForURL(url => url.pathname === `/cause/${DELIVERED.route}`, { timeout: 60_000 });
});

// The iPhone's Back (its edge swipe) is a step in the history: CloseWatcher is taken away here, as Safari has none.
for (const phone of ["iPhone", "Android"]) test(`${phone}: Back closes the popup; Full page and Donate open theirs, and Back from there finds the list where it was`, async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  type Watched = { CloseWatcher?: new () => EventTarget; watchers: { requestClose(): void }[] };
  await page.addInitScript(phone => {
    const own = window as unknown as Watched, Native = own.CloseWatcher;
    own.watchers = [];
    if (phone === "iPhone" || !Native) { delete own.CloseWatcher; return; }
    own.CloseWatcher = class extends Native { constructor() { super(); own.watchers.push(this as unknown as { requestClose(): void }); } };
  }, phone);
  const back = () => phone === "iPhone" ? page.goBack() : page.evaluate(() => (window as unknown as Watched).watchers.at(-1)!.requestClose());
  await catalog(page, baseURL!);
  await page.goto("/app");
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/, { timeout: 60_000 });
  const card = page.locator(`[data-category-row="${MEALS.category}"] a[href="/cause/${MEALS.route}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  for (let time = 0; time < 2; time++) {
    await tap(page, card, "photo", MEALS.title);
    await expect(inView(page)).toHaveText(MEALS.title);
    const before = await place(card);
    expect(before[0]).toBeGreaterThan(100);
    await back();
    await expect(popup(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/causes$/);
    expect(await place(card)).toEqual(before);
  }
  for (const [name, path] of [["Full page", `/cause/${MEALS.route}`], ["Donate", `/donate/${MEALS.route}`]]) {
    await tap(page, card, "title", MEALS.title);
    await expect(inView(page)).toHaveText(MEALS.title);
    const before = await place(card);
    await popup(page).getByRole("link", { name, exact: true }).click();
    await page.waitForURL(url => url.pathname === path, { timeout: 60_000 });
    await expect(popup(page)).toHaveCount(0);
    await page.goBack();
    await page.waitForURL(url => url.pathname === "/causes", { timeout: 30_000 });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(popup(page)).toHaveCount(0);
    await expect.poll(() => place(card), "the list is where it was left").toEqual(before);
  }
});

test("the bookmark on a card only saves", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/causes");
  await page.getByRole("tabpanel").getByRole("button", { name: `Save ${MEALS.title}`, exact: true }).tap({ timeout: 30_000 });
  // This server has no accounts: the save is refused, and said so.
  await expect(page.getByText("Saved causes could not be updated. Try again.", { exact: true })).toBeVisible();
  await expect(popup(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/causes$/);
});

test("an organizer's page: each running cause opens the popup, an earlier one its page", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await catalog(page, baseURL!);
  const now = Math.floor(Date.now() / 1000), v1: Row = { ...LAMPS, route: "v1-4", title: "An earlier learning center", takes: false };
  // An earlier cause (v1 or v2) opens its page, as on a computer.
  const v2: Row = { ...LAMPS, route: "v2-4", title: "An earlier cause still open", takes: false };
  const cause = (row: Row) => ({ id: row.route.slice(3), version: row.route.slice(0, 2), title: row.title, category: row.category, location: "Jakarta, ID", coverSrc: photoOf(row), createdAt: String(now - row.days * DAY),
    paused: false, goal: "1000000000", goalUsdCents: null, fundingDeadline: String(now + 9 * DAY), donorCount: 5, proofDocumented: false, ratings: { count: 0, sum: 0 }, state: row.state ?? "Funding", total: row.raised, netTotal: row.raised });
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: { handle: "readers_club", rating: null, profile: { partial: false, now: String(now), reviews: [], activity: [],
    causes: [...ROWS, v1, v2].map(cause) } } }));
  await page.route(/\/api\/public\/campaigns\?creator=/, route => route.fulfill({ json: { ok: true, now: String(now), campaigns: [] } }));
  await page.goto("/qa-cause-v1-detail?surface=organizer");
  expect(await openEach(page, "[role=tabpanel] article", [...ROWS, v1, v2])).toEqual(OPEN);
  // The organizer's name in the popup leads to the page behind it: it only closes the popup.
  const card = page.locator(`[role=tabpanel] article a[href="/cause/${MURAL.route}"]`), opened: string[] = [];
  await page.evaluate(() => history.replaceState(history.state, "", "/organizer/readers_club"));
  page.on("request", request => { if (new URL(request.url()).pathname === "/organizer/readers_club") opened.push(request.url()); });
  await tap(page, card, "title", MURAL.title);
  await popup(page).locator(`${IN_VIEW} [data-testid=cause-peek-organizer] a`).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(card).toBeFocused();
  await page.waitForTimeout(500);
  expect(opened, "the page is not opened again").toEqual([]);
  await tap(page, page.getByRole("tabpanel").getByRole("link", { name: v1.title }), "title", v1.title);
  await page.waitForURL(url => url.pathname === "/cause/v1-4", { timeout: 60_000 });
});

// Saved needs an account, which no local server has: the real screen, its cards and the popup in an empty page, with the
// account's saved ids, the prices and the packages stood in for.
test("Saved causes: each card opens the popup, and the bookmark only takes it off the list", async ({ page }) => {
  const now = Math.floor(Date.now() / 1000), css = { Causes: "components/screens/PrototypeCausesScreen.module.css", Peek: "components/CausePeek.module.css" };
  const causes = ROWS.map(row => ({ id: row.route, title: row.title, category: row.category, image: photoOf(row), photos: [photoOf(row)], organizer: "@readers_club", place: "Jakarta, ID", raised: 600, target: 10_000, donors: 6,
    daysLeft: 9, organizerFeeBps: 0, status: row.takes ? "Funding" : "Awaiting proof", ...(row.takes ? { peek: { now: String(now), cause: { id: row.route, title: row.title, category: row.category, coverSrc: photoOf(row),
      createdAt: String(now - DAY), fundingDeadline: String(now + 9 * DAY), goal: "1000000000", total: row.raised, netTotal: row.raised, recentDonorCount: 0 } } } : {}) }));
  await page.route("https://saved.test/**", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body><div class=frame><div id=app-content></div><div id=phone-layer></div></div></body></html>" }));
  await page.route(`${MEDIA}/**`, route => route.fulfill({ contentType: "image/jpeg", body: readFileSync(`public/prototype-causes${new URL(route.request().url()).pathname}`) }));
  await page.goto("https://saved.test/saved");
  const styles = Object.entries(css).map(([name, file]) => readFileSync(file, "utf8").replace(/:global\(([^()]*)\)|\.([a-zA-Z][\w-]*)/g, (_, plain?: string, own?: string) => plain ?? `.${name}-${own}`)).join("\n");
  await page.addStyleTag({ content: `*{box-sizing:border-box}body{margin:0}.frame,#phone-layer{position:absolute;inset:0;overflow:hidden}#phone-layer{pointer-events:none}#app-content{height:100%;overflow:auto}${styles}` });
  await page.addScriptTag({ content: `${screenModules(["components/screens/PrototypeCausesScreen"], {
    ...Object.fromEntries(Object.entries(css).map(([name, file]) => [file, `{__esModule:true,default:new Proxy({},{get:(_,key)=>'${name}-'+key})}`])),
    "next/dynamic": "{__esModule:true,default:()=>()=>null}", "lib/supabase/client": "{hasAuthCookie:()=>false}",
    "next/navigation": "{useRouter:()=>({replace(){},push(){},prefetch(){}}),usePathname:()=>'/saved',useSearchParams:()=>new URLSearchParams()}",
    "@radix-ui/react-popover": "{}",
    "components/I18nProvider": "{useT:()=>({locale:'en',currency:'usd',t:text=>text})}",
    "components/WebView": "{useWebView:()=>false,useWebLayoutShown:()=>false}",
    "components/web/WebSavedCauses": "{}",
    "components/HomeCausePicks": "{CategoryArt:()=>null,CategoryPicker:()=>null,daysLeftText:()=>'9 days left',PICKS:{trending:{},new:{},almost:{}}}",
    "components/MarketPricesProvider": "{useMarketPrices:()=>({prices:null})}",
    "components/XlmDisplayProvider": "{useCatalogDollarsOnly:()=>true}",
    "components/cause/CauseScreens": "{loadDonateScreen(){},loadCauseScreen(){}}",
    "components/CausePeekDetails": "{__esModule:true,default:()=>null}",
    "components/ui/MoneyFlow": "{__esModule:true,default:({value})=>value,MONEY_SLOT:'',MoneyLine:()=>null}",
    "components/ui/CauseOrganizerRow": "{OrganizerRowView:()=>null}",
    "lib/ui/usePublicAccountPhotos": "{usePublicAccountPhotos:()=>new Map()}",
    "lib/ui/usePublicOrganizerRatings": "{usePublicOrganizerRatings:()=>new Map()}",
    "lib/ui/useSavedCauses": "{useSavedCauses:()=>{const [ids,set]=require('react').useState(window.savedIds);return{ids,status:'ready',pending:null,retry(){},toggle:async id=>{set(ids.filter(each=>each!==id));return'removed'}}}}",
  })}
    window.savedIds=${JSON.stringify(ROWS.map(row => row.route))};const h=require('react').createElement;
    require('react-dom/client').createRoot(document.getElementById('app-content')).render(h(require('@/components/screens/PrototypeCausesScreen').default,{initialSavedOnly:true,live:true,archiveLinks:false,causes:${JSON.stringify(causes)}}));` });
  await expect(page.locator("article")).toHaveCount(ROWS.length);
  expect(await openEach(page, "article")).toEqual(OPEN);
  await page.getByRole("button", { name: `Remove ${MEALS.title} from saved causes` }).tap();
  await expect(page.locator("article")).toHaveCount(ROWS.length - 1);
  await expect(popup(page)).toHaveCount(0);
});

/** How many elements the browser works the style of out again when one empty element comes into `where`. */
async function workedOut(page: Page, where: string) {
  const cdp = await page.context().newCDPSession(page);
  const events: { name: string; ts: number; pid: number; tid: number; args?: { elementCount?: number; data?: { message?: string } } }[] = [];
  cdp.on("Tracing.dataCollected", ({ value }) => events.push(...value as unknown as typeof events));
  await page.evaluate(() => { for (const animation of document.getAnimations()) animation.pause(); });
  await cdp.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline"] } });
  await page.locator(where).first().evaluate(host => {
    void (host as HTMLElement).offsetTop;
    console.timeStamp("from");
    for (let n = 0; n < 5; n++) {
      const added = document.createElement("i");
      host.append(added);
      void added.offsetTop;
      added.remove();
      void (host as HTMLElement).offsetTop;
    }
    console.timeStamp("to");
  });
  const done = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  await done;
  await cdp.detach();
  // Only what the loop itself asked for: work the page finished by chance during the trace made this read 115 for 30 (CI, 29 Dec 2026).
  const [from, to] = ["from", "to"].map(mark => events.find(event => event.name === "TimeStamp" && event.args?.data?.message === mark)!);
  return events.filter(event => event.name === "UpdateLayoutTree" && event.pid === from.pid && event.tid === from.tid && event.ts >= from.ts && event.ts <= to.ts)
    .reduce((sum, event) => sum + (event.args?.elementCount ?? 0), 0) / 5;
}
// Ariq's recording, 28 Dec 2026: "lambat terasa patah ketika back". One empty element put anywhere on Home made the browser work out
// every card twice and every span of the screen, so each step of a rolling figure, of the LIVE strip and of a sheet did too: 13 to
// 33 ms at a slow phone's pace, where a frame has 16. A new rule like those two fails here: a height the browser finds only by laying
// the cards out first (HomeCausePicks.module.css .causes[data-row]), and a :has() rule that dresses a bare tag ("> span", "b"),
// which is asked of every such tag on the page.
test("on Home, on Donate and in the popup, one small change is a small piece of work", async ({ page, baseURL }) => {
  await catalog(page, baseURL!);
  await page.goto("/app");
  const pick = page.getByTestId("home-cause-pick").first();
  await expect(pick).toBeVisible({ timeout: 30_000 });
  const work = { home: await workedOut(page, "#app-content header"), popup: 0, donate: 0 };
  await pick.click();
  await expect(popup(page).getByTestId("cause-peek-donate")).toBeInViewport({ ratio: 1 });
  await expect(popup(page).locator(IN_VIEW)).toContainText("25%");
  // With its story in: before it, a rule for every button on the page (WebVault.module.css) went unseen here.
  await expect(popup(page).locator(IN_VIEW)).toContainText("The water came up to the windows");
  work.popup = await workedOut(page, "[data-testid=cause-peek]");
  await page.goto("/causes");
  await expect(page.locator("[data-category-row]").first()).toBeVisible({ timeout: 30_000 });
  work.donate = await workedOut(page, "#app-content [role=tabpanel]");
  expect(Math.max(...Object.values(work)), JSON.stringify(work)).toBeLessThan(60);
});

// Ariq, 27 Dec 2026: "ketika membuka popup sebuah causes itu gaada motion nya".
test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  for (const path of ["/app", "/causes"]) test(`${path}: the popup rises from the tap's own frame, the card's photo growing into it, and nothing is left over`, async ({ page, baseURL }) => {
    await catalog(page, baseURL!);
    await page.goto(path);
    const card = path === "/app" ? page.getByTestId("home-cause-pick").filter({ hasText: MEALS.title }).first() : page.locator(`[data-category-row="${MEALS.category}"] a[href="/cause/${MEALS.route}"]`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator("img").first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    // The tap's own work is over when its next frame starts: the popup is in the page by then, waiting for no answer and no address.
    const seen = await card.evaluate(async card => {
      const tops: number[] = [], widths: number[] = [];
      const frame = () => new Promise(done => requestAnimationFrame(done));
      const own = card.querySelector("img")!.getBoundingClientRect().width;
      (card as HTMLElement).click();
      await frame();
      const there = !!document.querySelector("[data-testid=cause-peek]");
      for (let n = 0; n < 90; n++) {
        const sheet = document.querySelector("[data-testid=cause-peek]"), copy = sheet?.parentElement?.querySelector(":scope > img");
        if (sheet) tops.push(sheet.getBoundingClientRect().top);
        if (copy) widths.push(copy.getBoundingClientRect().width);
        await frame();
      }
      const sheet = document.querySelector("[data-testid=cause-peek]")!, photo = sheet.querySelector<HTMLElement>("[aria-roledescription=slide]:not([inert]) [data-peek-photo]")!;
      return { there, own, tops, widths, left: sheet.parentElement!.querySelectorAll(":scope > img").length, photo: getComputedStyle(photo).visibility, wide: photo.getBoundingClientRect().width };
    });
    expect(seen.there, "in the page on the next frame").toBe(true);
    expect(seen.tops[0], "it starts under the screen").toBeGreaterThan(seen.tops.at(-1)! + 200);
    expect(new Set(seen.tops.map(Math.round)).size, "and rises over several frames").toBeGreaterThan(3);
    expect(Math.abs(seen.widths[0] - seen.own), "the copy starts as wide as the card's photo").toBeLessThan(24);
    expect(seen.left, "the copy is gone once it has landed").toBe(0);
    expect(seen.photo).toBe("visible");
    // The amount rolls up and the bar fills once it stands; both end on the true figure.
    await expect(popup(page).locator(IN_VIEW)).toContainText("25%");
    await expect.poll(() => popup(page).locator(`${IN_VIEW} [aria-label$="of goal"] > span`).evaluate(bar => getComputedStyle(bar).translate)).toMatch(/^-75%/);
    await close(page);
  });

  // Ariq's recording, 28 Dec 2026: Back from the full page had the sheet rise and the amount roll up from $0 once more.
  test("Home: come back to from the cause's full page, the popup stands there as it was left", async ({ page, baseURL }) => {
    await catalog(page, baseURL!);
    await page.goto("/app");
    await page.getByTestId("home-cause-pick").filter({ hasText: MEALS.title }).first().click({ timeout: 30_000 });
    await expect.poll(() => popup(page).locator(`${IN_VIEW} [aria-label$="of goal"] > span`).evaluate(bar => getComputedStyle(bar).translate)).toMatch(/^-75%/);
    await popup(page).getByRole("link", { name: "Full page", exact: true }).click();
    await page.waitForURL(url => url.pathname === `/cause/${MEALS.route}`, { timeout: 60_000 });
    await expect(popup(page)).toHaveCount(0);
    const seen = await page.evaluate(async () => {
      const frames: string[] = [];
      history.back();
      for (let n = 0; n < 400 && frames.length < 40; n++) {
        await new Promise(requestAnimationFrame);
        const sheet = document.querySelector("[data-testid=cause-peek]"), slide = sheet?.querySelector("[aria-roledescription=slide]:not([inert])"), bar = slide?.querySelector("[aria-label$='of goal'] > span");
        if (sheet && bar) frames.push([Math.round(sheet.getBoundingClientRect().top), getComputedStyle(bar).translate, slide!.querySelector("[data-waits]") ? "waits" : "stands"].join(" "));
      }
      return [...new Set(frames)];
    });
    expect(seen, "one place, one bar and one amount in every frame").toHaveLength(1);
    expect(seen[0]).toMatch(/^\d+ -75%.* stands$/);
    await close(page);
  });

  test("closed while it is still on its way, and opened again at once: one popup, whole", async ({ page, baseURL }) => {
    await catalog(page, baseURL!);
    await page.goto("/app");
    const pick = page.getByTestId("home-cause-pick").filter({ hasText: MEALS.title }).first();
    await expect(pick).toBeVisible({ timeout: 30_000 });
    for (let time = 0; time < 3; time++) {
      await pick.click();
      await page.waitForTimeout(80);
      await page.keyboard.press("Escape");
      await expect(page).not.toHaveURL(/pick=/);
    }
    await expect(popup(page)).toHaveCount(0);
    await pick.click();
    await expect(inView(page)).toHaveText(MEALS.title);
    await expect(popup(page).getByTestId("cause-peek-donate")).toBeInViewport({ ratio: 1 });
    await expect(popup(page).locator("xpath=.. >> css=:scope > img")).toHaveCount(0);
    await expect(popup(page).locator(`${IN_VIEW} [data-peek-photo]`)).toBeVisible();
  });
});
