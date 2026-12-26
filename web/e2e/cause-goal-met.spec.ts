import { expect, test, type Locator, type Page } from "@playwright/test";
import { causesCopy } from "../lib/i18n/causes-catalog";

// Owner, 26 Dec 2026: raised is every donation in full. A v3 or v4 cause closes once its goal is reached after the fees, so
// for a while its bar is full and it still takes gifts. Every card and popup says that in words, whole, in each language.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixed public answers run only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const LOCALES = ["en", "tl", "id", "vi"] as const, DAY = 86_400, PHOTO = "https://media.example/cause.jpg";

/** 455 donated of 450, 445.90 after the fee: the contract still takes a gift. The second cause is short of its goal. */
async function open(page: Page, base: string, path: string, locale: string, { web = false, welcome = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().clearCookies();
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_locale", locale], [welcome ? "salapi_e2e_welcome" : "salapi_welcome", "1"],
    ...(web ? [["salapi_view", "web"]] : [])].map(([name, value]) => ({ name, value, url: base })));
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("https://media.example/**", route => route.fulfill({ path: "public/prototype-causes/cause-bohol-library.jpg", contentType: "image/jpeg" }));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-*/recent-donations*", route => route.fulfill({ status: 503, json: { ok: false } }));
  for (const key of ["v3", "v4", "v5"]) await page.route(`**/api/public/cause-campaign-${key}/catalog*`, route => route.fulfill({ json: { ok: true, role: "current", listed: true,
    page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD", now: String(now), nextOffset: null, causes: key !== "v3" ? [] : [["31", "4550000000", "4459000000", 6], ["32", "4090000000", "4008200000", 0]].map(([id, total, netTotal, recent]) => ({
      id, title: id === "31" ? "New shelves and books for the island library" : "Formula for the twins", category: "Education", summary: "Shelves and books.", creatorWallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
      creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: PHOTO, media: [{ url: PHOTO, type: "image", sha256: "a".repeat(64), cover: true }], createdAt: String(now - 3 * DAY), fundingDeadline: String(now + 9 * DAY),
      goal: "4500000000", goalUsdCents: 45_000, total, netTotal, donorCount: 12, recentDonorCount: recent, state: "Funding", paused: false, recurring: false, ratings: { count: 0, sum: 0 } })) } } }));
  await page.goto(path, { waitUntil: "domcontentloaded" });
}
/** No visible copy of the words is cut on the right. */
async function whole(words: Locator, where: string) {
  await expect(words.first(), where).toBeVisible({ timeout: 30_000 });
  for (const line of await words.all()) expect(await line.evaluate(node => {
    let cut = 0;
    for (let box: Element | null = node; box && box !== document.body; box = box.parentElement) if (/hidden|clip/.test(getComputedStyle(box).overflowX))
      { const text = document.createRange(); text.selectNodeContents(node); cut = Math.max(cut, text.getBoundingClientRect().right - box.getBoundingClientRect().right); }
    return cut;
  }), `${where}: cut`).toBeLessThanOrEqual(1);
}
const said = (page: Page, locale: (typeof LOCALES)[number]) => page.getByText(causesCopy(locale, "Goal met, still open")).locator("visible=true");

for (const locale of LOCALES) test(`phone: Home, Donate, the popup and the welcome say the goal is met and gifts are still taken (${locale})`, async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 640 });
  for (const path of ["/app", "/causes"]) {
    await open(page, baseURL!, path, locale);
    await whole(said(page, locale), path);
    const card = page.locator('[data-testid="home-cause-pick"], a[href="/cause/v3-31"][aria-haspopup]').locator("visible=true").first(), popup = page.getByTestId("cause-peek");
    await expect(page.getByRole("img", { name: /455\.00/ }).first(), "every donation in full").toBeAttached();
    await expect(async () => { if (!await popup.isVisible()) await card.click({ timeout: 2_000 }); await expect(popup).toBeVisible({ timeout: 2_000 }); }).toPass({ timeout: 30_000 });
    await whole(popup.getByText(causesCopy(locale, "Goal met, still open")), `the popup on ${path}`);
  }
  await open(page, baseURL!, "/app", locale, { welcome: true });
  await expect(page.getByTestId("welcome-cause-title")).toBeVisible({ timeout: 15_000 });
  await whole(said(page, locale), "the welcome");
  expect(await said(page, locale).first().evaluate(node => node.parentElement!.clientHeight), "one line, so UP NEXT stays off the title").toBeLessThan(42);
});

test.describe("web version", () => {
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 720 } });
for (const locale of LOCALES) test(`computer: Home, Donate and the popup say it too (${locale})`, async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  for (const path of ["/app", "/causes"]) {
    await open(page, baseURL!, path, locale, { web: true });
    await whole(said(page, locale), path);
  }
  const popup = page.getByTestId("web-quick-donate"), card = page.locator('a[href="/cause/v3-31"]:not([data-full-story])').locator("visible=true").first();
  // The popup's click handler loads after the page: a click before it opens the cause page, so go back and click again.
  await expect(async () => {
    if (!new URL(page.url()).pathname.startsWith("/causes")) await page.goBack({ waitUntil: "domcontentloaded" });
    if (!await popup.isVisible()) await card.click({ timeout: 2_000 });
    await expect(popup).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await whole(popup.getByText(causesCopy(locale, "Goal met, still open")), "Quick donate");
  await open(page, baseURL!, "/app", locale, { web: true, welcome: true });
  await expect(page.getByTestId("welcome-cause-title")).toBeVisible({ timeout: 15_000 });
  await whole(said(page, locale), "the welcome");
});
});

for (const locale of LOCALES) test(`Your causes says it to the organizer, on a phone and a computer (${locale})`, async ({ page, baseURL }) => {
  await page.context().addCookies([["salapi_locale", locale], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  for (const size of [{ width: 360, height: 640 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(size);
    if (size.width > 1000) await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
    await page.goto("/qa-your-causes", { waitUntil: "domcontentloaded" });
    // Its second sample cause: 1,000 given of 1,000, and open.
    await whole(page.locator('[data-cause="v5-2"]').getByText(causesCopy(locale, "Goal met, still open")).locator("visible=true"), `${size.width} px`);
  }
});
