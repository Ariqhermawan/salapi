import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { awake, untilSettled } from "./helpers";

// Owner, 27 Dec 2026, on his phone: a tap on Donate showed grey rows first although Home had long been open, and a tab
// already visited came back at its top. Every frame from the tap on is looked at here, not the end alone.

test.use({ viewport: { width: 360, height: 728 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixed public answers run only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const MEDIA = "https://lh3.googleusercontent.com", DAY = 86_400;
const CAUSES = [["Hot meals for families after the flood in Bekasi", "Care & meals", "cause-jakarta-kitchen"], ["Reading lamps for a night class", "Education", "cause-learning-kits"],
  ["A mural for the lane", "Community", "cause-mural"], ["Clean water point for a hillside school", "Clean water", "cause-water-point"]];
const now = Math.floor(Date.now() / 1000);
const answer = (key: string) => ({ json: { ok: true, role: "current", listed: true, page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD", now: String(now), nextOffset: null,
  causes: key !== "v3" ? [] : CAUSES.map(([title, category, photo], at) => ({ id: String(31 + at), title, category, summary: `${title}.`, creatorWallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
    creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: `${MEDIA}/${photo}.jpg`, media: [{ url: `${MEDIA}/${photo}.jpg`, type: "image", sha256: "a".repeat(64), cover: true }],
    createdAt: String(now - 20 * DAY), fundingDeadline: String(now + 9 * DAY), goal: "1000000000", goalUsdCents: null, total: "250000000", netTotal: "250000000", donorCount: 6, recentDonorCount: 3,
    state: "Funding", paused: false, recurring: false, ratings: { count: 0, sum: 0 } })) } } });

/** The lists answer at once while Home opens; from `hold()` on nothing is answered any more. */
async function open(page: Page, base: string) {
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: base })));
  await page.route(`${MEDIA}/**`, route => route.fulfill({ contentType: "image/jpeg", body: readFileSync(`public/prototype-causes${new URL(route.request().url()).pathname}`) }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-*/recent-donations*", route => route.fulfill({ status: 503, json: { ok: false } }));
  let held = false;
  for (const key of ["v3", "v4", "v5"]) await page.route(`**/api/public/cause-campaign-${key}/catalog*`, route => held ? undefined : route.fulfill(answer(key)));
  return () => { held = true; };
}
const tab = (page: Page, href: string) => page.locator(`.sl-tabbar a[href="${href}"]`);
type Frame = { path: string; grey: number; cards: number; top: number };
/** What every frame drawn from now on shows. */
const watch = (page: Page) => page.evaluate(() => {
  const frames: { path: string; grey: number; cards: number; top: number }[] = [];
  (window as unknown as { frames: typeof frames }).frames = frames;
  const look = () => {
    const main = document.getElementById("app-content")!;
    frames.push({ path: main.querySelector("[data-category-row]") || main.querySelector("[data-tab-veil]") ? location.pathname : "", grey: main.querySelectorAll('[aria-busy="true"]').length,
      cards: main.querySelectorAll('a[href^="/cause/"]').length, top: Math.round(main.scrollTop) });
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
const frames = (page: Page) => page.evaluate(() => (window as unknown as { frames: unknown[] }).frames) as Promise<Frame[]>;

test("the first tap on Donate shows its causes from its first frame: Home had read them ahead", async ({ page, baseURL }) => {
  const settled = untilSettled(page), hold = await open(page, baseURL!);
  await page.goto("/app");
  await awake(tab(page, "/causes"));
  // Home reads the lists for itself, then once more for Donate when nothing else is going on.
  await settled(page, 3_000);
  hold();
  await watch(page);
  await tab(page, "/causes").click();
  await expect(page.locator("[data-category-row]").first()).toBeVisible();
  const donate = (await frames(page)).filter(frame => frame.path === "/causes");
  expect(donate.length).toBeGreaterThan(0);
  expect(donate.filter(frame => frame.grey > 0 || frame.cards === 0)).toEqual([]);
});

// 30 Dec 2026: on a phone slowed down four times Donate took about 0.7 s to stand. Its first frame holds what the window shows and no
// more: the rest was drawn with it, every figure as ten digits for each of its own, and the page's code was put in twice.
// A tall phone and an upright tablet show more: there a row that came later would come into view (review, 30 Dec 2026).
for (const { width, height, rows, picks } of [{ width: 390, height: 844, rows: 1, picks: 2 }, { width: 440, height: 956, rows: 2, picks: 2 }, { width: 1024, height: 1366, rows: 3, picks: 4 }])
test(`Donate's first frame holds what a ${width} x ${height} window shows, and the rest is there right after, below it`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height });
  const settled = untilSettled(page);
  await open(page, baseURL!);
  await page.goto("/app");
  await awake(tab(page, "/causes"));
  await settled(page, 3_000);
  const seen = await page.evaluate(drawnFirst => new Promise<Record<string, unknown>[]>(done => {
    const look = () => {
      const main = document.getElementById("app-content")!, rows = [...main.querySelectorAll("[data-category-row]")];
      const files = [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map(script => script.src);
      const bare = [...main.querySelectorAll('[class*="photo"]:empty')], inSight = (box: DOMRect) => box.top < innerHeight && box.left < innerWidth;
      return { rows: rows.length, picks: main.querySelectorAll('[role="tabpanel"] li').length, noPhoto: bare.filter(photo => inSight(photo.getBoundingClientRect())).length,
        rolling: document.querySelectorAll("number-flow-react").length, figures: main.querySelectorAll('[role="img"][aria-label^="$"]').length,
        codeTwice: files.length - new Set(files).size, below: rows.length > drawnFirst ? rows[drawnFirst].parentElement!.getBoundingClientRect().top >= innerHeight : null };
    };
    const frames: Record<string, unknown>[] = [];
    // React puts the whole page in at once: this is its first frame, before anything else can be added to it.
    new MutationObserver((_, watcher) => {
      if (!document.querySelector("#app-content [data-category-row]")) return;
      watcher.disconnect();
      frames.push(look());
      const rest = () => { if (document.querySelectorAll("#app-content [data-category-row]").length < 4) requestAnimationFrame(rest); else { frames.push(look()); done(frames); } };
      rest();
    }).observe(document.getElementById("app-content")!, { childList: true, subtree: true });
    document.querySelector<HTMLElement>('.sl-tabbar a[href="/causes"]')!.click();
  }), rows);
  const [first, whole] = seen;
  expect({ rows: first.rows, picks: first.picks, noPhoto: first.noPhoto, rolling: first.rolling, codeTwice: first.codeTwice }).toEqual({ rows, picks, noPhoto: 0, rolling: 0, codeTwice: 0 });
  expect(first.figures).toBeGreaterThan(0);
  expect({ rows: whole.rows, picks: whole.picks, rolling: whole.rolling, below: whole.below }).toEqual({ rows: 4, picks: 4, rolling: 0, below: true });
});

test("a tab comes back at the place it was left, and a tap on the open one goes to its top", async ({ page, baseURL }) => {
  const settled = untilSettled(page);
  await open(page, baseURL!);
  await page.goto("/causes");
  await awake(tab(page, "/causes"));
  await expect(page.locator("[data-category-row]").first()).toBeVisible();
  await settled();
  const main = page.locator("#app-content"), top = () => main.evaluate(node => Math.round(node.scrollTop));
  await main.evaluate(node => node.scrollTo({ top: 420, behavior: "instant" }));
  await expect.poll(top).toBe(420);
  await tab(page, "/activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect.poll(top).toBe(0);
  await settled();
  await watch(page);
  await tab(page, "/causes").click();
  await expect(page.locator("[data-category-row]").first()).toBeVisible();
  await expect.poll(top).toBe(420);
  // At most the one frame React needs before it can scroll.
  expect((await frames(page)).filter(frame => frame.path === "/causes" && frame.cards > 0 && frame.top !== 420).length).toBeLessThanOrEqual(1);
  await tab(page, "/causes").click();
  await expect.poll(top).toBe(0);
});
