import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenModules } from "./screen-modules";

// Owner, 27 Dec 2026: "di activity dan di comment, saya gabisa klik user sehingga tidak bisa melihat profile user nya".
// A tap on another person's photo or name opens /organizer/<their name>; the rest of the row keeps its own tap; whoever gave
// anonymously, an outside wallet, Salapi and a cause have no link (components/ui/PersonLink.tsx). Every tap below is a real
// one, at the middle of what a person sees, so a link that is covered, too small or beside its photo fails here.

test.use({ viewport: { width: 360, height: 728 }, contextOptions: { reducedMotion: "reduce" } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixed answers run only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const link = (scope: Page | Locator, name: string) => scope.getByRole("link", { name: `Open @${name}'s profile` });
const PEOPLE = "a[href^='/organizer/']";
/** Taps the middle of what is seen, whatever lies on it; `from` its left edge for a line that is wider than its words. */
async function tapOn(page: Page, seen: Locator, from?: number) {
  // In the middle of the screen, clear of the bars over its two ends, and standing still.
  await seen.evaluate(element => element.scrollIntoView({ block: "center" }));
  let last = "";
  await expect.poll(async () => { const at = JSON.stringify(await seen.boundingBox()), still = at === last; last = at; return still; }, { intervals: [100] }).toBe(true);
  const box = (await seen.boundingBox())!;
  await page.touchscreen.tap(box.x + (from ?? box.width / 2), box.y + box.height / 2);
}
const opened = (page: Page, name: string) => page.waitForURL(url => url.pathname === `/organizer/${name}`, { timeout: 45_000 });

const now = () => Math.floor(Date.now() / 1000);
const comments = () => [
  { id: "00000000-0000-4000-9000-000000000001", by: "@ana_reyes", photoUrl: null, text: "Proud to help the lane get its lamps.", createdAt: new Date(Date.now() - 3_600_000).toISOString(), transactionHash: "c".repeat(64) },
  { id: "00000000-0000-4000-9000-000000000002", by: null, photoUrl: null, text: "Keep going, everyone.", createdAt: new Date(Date.now() - 7_200_000).toISOString(), transactionHash: "d".repeat(64) },
];
/** Donors' comments are read with a Server Action; every other one answers as the server does. */
async function withComments(page: Page) {
  await page.route("**/*", route => {
    const action = route.request().headers()["next-action"];
    if (route.request().method() !== "POST" || !action) return route.fallback();
    const manifest = process.env.E2E_SERVER_ACTION_MANIFEST
      ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
    if (JSON.parse(readFileSync(manifest, "utf8")).node[action]?.exportedName !== "causeDonorComments") return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify({ ok: true, comments: comments(), more: false })}\n` });
  });
}

test("a donor comment and a donation on the cause page open the person who wrote or gave", async ({ page, baseURL }, info) => {
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_activity", "1"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  await withComments(page);
  await page.goto("/cause/v3-90001");
  const said = page.getByTestId("cause-donor-comments-preview").locator("article");
  await expect(said).toHaveCount(2, { timeout: 45_000 });
  await expect(said.nth(1)).toContainText("Anonymous");
  await expect(said.nth(1).locator("a, [data-name]"), "an anonymous comment says and links nothing more").toHaveCount(0);
  expect((await link(said.first(), "ana_reyes").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await said.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("comments.png") });
  await tapOn(page, said.first().locator("[data-account-avatar]"));
  await opened(page, "ana_reyes");
  await page.goBack();
  await expect(said.first()).toBeInViewport({ timeout: 30_000 });

  await page.goto("/cause/v3-90001?tab=activity");
  const gave = page.getByTestId("cause-activity-donation").locator("visible=true");
  await expect(gave).toHaveCount(3, { timeout: 45_000 });
  await expect(gave.filter({ hasText: "Anonymous" }).locator("a, [data-name]")).toHaveCount(0);
  await gave.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("donations.png") });
  // The row's own button still opens the donation.
  await tapOn(page, gave.first().getByRole("button", { name: "Details" }));
  await expect(page.getByRole("dialog", { name: "Donation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Donation" })).toBeHidden();
  await tapOn(page, gave.first().getByText("@rina_p", { exact: false }).first(), 22);
  await opened(page, "rina_p");
});

// A host the page may load pictures from (proxy.ts img-src).
const COVER = "https://lh3.googleusercontent.com/cause-bohol-library.jpg";
const TITLE = "New shelves and books for the island library";
const card = (path: string) => path === "/app" ? "[data-testid=home-cause-pick]" : 'a[href="/cause/v3-33"]';
async function openPopup(page: Page, base: string, path: string) {
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: base })));
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route(/\/api\/public\/cause-campaign-v[345]\/\d+$/, route => route.fulfill({ json: { ok: true, campaign: { title: TITLE, metadataUri: "https://salapi.app/api/public/v3/metadata/m33", config: { organizerFeeBps: 300 } } } }));
  await page.route("**/api/public/cause-campaign-*/metadata/*", route => route.fulfill({ json: { story: "The roof went in one night.", beneficiary: { kind: "Community", name: "The island's readers", about: "Ninety children." } } }));
  await page.route("**/api/public/cause-campaign-*/recent-donations*", route => route.fulfill({ json: { ok: true, page: { deployment: "v3", now: String(now()), causes: [{ id: "33", recentDonors: [
    { id: "1".repeat(64), amountStroops: "50000000", createdAt: String(now() - 3000), display: { kind: "public_handle", handle: "sinta_m" } },
    { id: "2".repeat(64), amountStroops: "20000000", createdAt: String(now() - 6000), display: { kind: "anonymous" } }] }] } } }));
  for (const key of ["v3", "v4", "v5"]) await page.route(`**/api/public/cause-campaign-${key}/catalog*`, route => route.fulfill({ json: { ok: true, role: "current", listed: true,
    page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD", now: String(now()), nextOffset: null, causes: key !== "v3" ? [] : [{ id: "33", title: TITLE, category: "Education", summary: "Shelves.",
      creatorWallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", creatorUsername: "readers_club", location: "Bohol", coverSrc: COVER, media: [{ url: COVER, type: "image", sha256: "a".repeat(64), cover: true }], createdAt: String(now() - 9 * 86_400),
      fundingDeadline: String(now() + 9 * 86_400), goal: "1000000000", goalUsdCents: null, total: "610000000", netTotal: "610000000", donorCount: 4, recentDonorCount: 2, state: "Funding", paused: false, recurring: false, ratings: { count: 0, sum: 0 } }] } } }));
  await page.route(COVER, route => route.fulfill({ contentType: "image/jpeg", body: readFileSync("public/prototype-causes/cause-bohol-library.jpg") }));
  await withComments(page);
  await page.goto(path);
  await page.locator(card(path)).first().tap({ timeout: 45_000 });
  await expect(page.getByTestId("cause-peek").getByTestId("web-quick-recent").locator("li")).toHaveCount(2, { timeout: 30_000 });
  return page.getByTestId("cause-peek");
}

for (const path of ["/causes", "/app"]) test(`the popup's newest gifts and comments open their donors, and an anonymous gift nobody (${path})`, async ({ page, baseURL }, info) => {
  const popup = await openPopup(page, baseURL!, path);
  const gifts = popup.getByTestId("web-quick-recent").locator("li"), said = popup.getByTestId("cause-donor-comments-preview").locator("article");
  await expect(gifts.filter({ hasText: "A donor" }).locator("a, [data-name]")).toHaveCount(0);
  await expect(said.filter({ hasText: "Anonymous" }).locator("a, [data-name]")).toHaveCount(0);
  await expect(link(said.first(), "ana_reyes")).toBeAttached();
  await said.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("popup.png") });
  await tapOn(page, gifts.first().getByText("@sinta_m"));
  await opened(page, "sinta_m");
  await page.goBack();
  // Home's popup is in its address, so it stands open again; over a list, Back is the list, at the card that was tapped.
  if (path === "/app") await expect(popup).toBeVisible({ timeout: 30_000 });
  else await expect(page.locator(card(path)).first()).toBeInViewport({ timeout: 30_000 });
});

const WALLET = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72", FRIEND = "GCBKRBBNTQ2YA7U7SOC2NTZCCACFIIQCLKKO2FJYL5WJP5QVYH6UNDHL", STRANGER = `G${"E".repeat(55)}`, CONTRACT = `C${"A".repeat(55)}`;
const screens = screenModules(["components/screens/ActivityScreen", "lib/wallet-activity"], {
  "lib/supabase/env": "{supabaseConfigured:()=>true}",
  "lib/supabase/client": "{hasAuthCookie:()=>true,createSupabaseBrowser:()=>({auth:{getUser:async()=>({data:{user:{id:'owner'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})}",
  "app/referral-actions": "{}",
  "components/MarketPricesProvider": "{useMarketPrices:()=>({prices:{status:'unavailable',source:'CoinGecko'}})}",
  "components/I18nProvider": "{useT:()=>({currency:'en',locale:window.locale})}",
  "components/WebView": "{useWebView:()=>window.web,useWebLayoutShown:()=>window.web}",
  "components/web/WebActivity": "{WebActivityRail:()=>null,WebActivityHistory:()=>null,WebActivityRailWaiting:()=>null,WebActivityHistoryWaiting:()=>null}",
  "components/screens/ActivityDiary.module.css": "{__esModule:true,default:new Proxy({},{get:(_,key)=>'diary-'+key})}",
});
const sheet = (path: string) => readFileSync(join(process.cwd(), path), "utf8").replace(/:global\(([^()]*(?:\([^)]*\))?[^()]*)\)/g, "$1");
const css = `${sheet("components/screens/ActivityRevamp.module.css")}\n${sheet("components/ui/PersonLink.module.css")}\n${
  sheet("components/screens/ActivityDiary.module.css").replace(/(?<![\w-])\.(?!sl-|webp)([a-zA-Z][\w-]*)(?![^{]*\})/g, ".diary-$1")}`;
const colours = readFileSync(join(process.cwd(), "app/globals.css"), "utf8").match(/:root \{[^}]+\}|\[data-theme="dark"\] \{[^}]+\}/g)!.join("\n");
/** The real Activity screen in an empty page, with one movement of every kind that shows, or must not show, a person. */
async function activity(page: Page, { web = false, locale = "en", theme = "light" } = {}) {
  await page.route("https://activity-fixture.test/**", route => {
    const path = join(process.cwd(), "public", new URL(route.request().url()).pathname);
    return existsSync(path) ? route.fulfill({ path }) : route.fulfill({ contentType: "text/html", body: "<h1>Profile</h1>" });
  });
  await page.goto("about:blank");
  await page.setContent(`<!doctype html><html lang="${locale}" data-theme="${theme}" ${web ? 'data-view="web"' : ""}><head><meta name="viewport" content="width=device-width,initial-scale=1"><base href="https://activity-fixture.test/">
    <style>${colours}@font-face{font-family:Outfit;src:url("/landing/assets/outfit-latin.woff2");font-weight:100 900}:root{--font-sans:Outfit}*{box-sizing:border-box}body{margin:0;font:16px Outfit;background:var(--sl-bg,#f4f7fb)}${css}</style></head>
    <body><div id="app-content"><div class="sl-app-frame-preview" id="root"></div></div></body></html>`);
  await page.addScriptTag({ content: `window.locale='${locale}';window.web=${web};${screens}
    const { USDC_ACTIVITY_ASSET: asset } = require('@/lib/wallet-activity');
    const move = (n, direction, extra) => ({ id: n + ':payment', hash: 'a'.repeat(64), createdAt: new Date(Date.now() - n * 60000).toISOString(), direction, kind: 'soroban-transfer', amountStroops: '250000000', counterparty: '${FRIEND}', asset, fee: { status: 'unavailable' }, ...extra });
    const items = [move(1, 'sent', {}), move(2, 'received', {}), move(3, 'received', { tip: { anonymous: false } }), move(4, 'received', { tip: { anonymous: true } }), move(5, 'sent', { counterparty: '${STRANGER}' }), move(6, 'received', { grant: true }),
      move(7, 'sent', { counterparty: '${CONTRACT}', context: { type: 'campaign-donation', contractId: '${CONTRACT}', referenceId: '9', title: 'Books for the island', causeVersion: 5 } })];
    window.fetch = () => Promise.resolve({ ok: true, headers: new Headers(), json: async () => ({ ok: true, ownerId: 'owner', address: '${WALLET}', items, identities: [{ address: '${FRIEND}', handle: 'budi_s', photoUrl: null }], nextCursor: null }) });
    window.EventSource = undefined;
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/screens/ActivityScreen').default));` });
  await expect(page.locator("[data-activity-receipt-trigger]")).toHaveCount(7);
  await page.evaluate(() => document.fonts.load("16px Outfit"));
}

test("Activity on the phone: the photo and the name open the person, the rest of the row its receipt", async ({ page }, info) => {
  await activity(page);
  const rows = page.locator("li[data-activity-purpose]");
  await page.screenshot({ path: info.outputPath("activity.png") });
  for (const index of [0, 1, 2]) await expect(link(rows.nth(index), "budi_s")).toHaveAttribute("href", "/organizer/budi_s");
  for (const index of [3, 4, 5, 6]) await expect(rows.nth(index).locator(`${PEOPLE}, [data-name]`)).toHaveCount(0);
  const measured = await rows.evaluateAll(all => all.map(row => row.getBoundingClientRect().height));
  expect(new Set(measured), "a row with a person is as high as one without").toEqual(new Set([68]));
  const box = (await link(rows.first(), "budi_s").boundingBox())!, amount = (await rows.first().locator(".diary-amount").boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width, "the amount side stays the receipt's").toBeLessThan(amount.x);
  for (const part of [".diary-mark", ".diary-title"]) {
    await tapOn(page, rows.first().locator(part), 22);
    await opened(page, "budi_s");
    await activity(page);
  }
  // This movement has no page of its own, so the row opens its sheet; the person there opens too.
  await tapOn(page, rows.first().locator(".diary-amount"));
  const receipt = page.getByRole("dialog");
  await expect(receipt).toBeVisible();
  await expect(link(receipt, "budi_s")).toHaveCount(1);
});

test.describe("on a computer", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });
  test("Activity's table: the person opens their profile, the row its history", async ({ page }, info) => {
    await activity(page, { web: true });
    const rows = page.locator("li[data-activity-purpose]");
    await page.screenshot({ path: info.outputPath("table.png") });
    for (const index of [3, 4, 5, 6]) await expect(rows.nth(index).locator(`${PEOPLE}, [data-name]`)).toHaveCount(0);
    for (const width of [1440, 1280, 1100]) {
      await page.setViewportSize({ width, height: 900 });
      const [person, who, name] = await Promise.all([link(rows.first(), "budi_s").boundingBox(), rows.first().locator(".webWho [data-account-avatar]").boundingBox(), rows.first().locator(".webWho > span:last-child").boundingBox()]);
      expect(person!.x, `the photo at ${width}`).toBeLessThanOrEqual(who!.x);
      expect(person!.x, `nothing before the photo at ${width}`).toBeGreaterThan(who!.x - 12);
      expect(person!.x + person!.width, `the name at ${width}`).toBeGreaterThan(name!.x + 40);
    }
    await rows.nth(1).locator("time").click();
    await expect(rows.nth(1).locator("[data-activity-receipt-trigger]")).toHaveAttribute("aria-current", "true");
    const photo = (await rows.first().locator(".webWho [data-account-avatar]").boundingBox())!;
    await page.mouse.click(photo.x + photo.width / 2, photo.y + photo.height / 2);
    await opened(page, "budi_s");
  });
});
