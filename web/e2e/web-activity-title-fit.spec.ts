import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { screenModules } from "./screen-modules";

// The web version's Activity table: a cause's title ends before its photo at every window width and in every language. The
// real screen and stylesheet, in an empty page: sign-in, the network and the panels beside the table are stand-ins.
const WALLET = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72", CONTRACT = `C${"A".repeat(55)}`;
const TITLES = {
  en: "Tino survivors, Cebu - rebuild a fishing barangay before the next season", tl: "Tulong sa mga nasalanta ng bagyong Tino, Cebu - muling itayo ang barangay",
  id: "Penyintas topan Tino, Cebu - membangun kembali perkampungan nelayan", vi: "Người sống sót sau bão Tino, Cebu - xây lại làng chài trước mùa biển tới",
} as const;
const modules = screenModules(["components/screens/ActivityScreen", "lib/wallet-activity"], {
  "lib/supabase/env": "{supabaseConfigured:()=>true}",
  "lib/supabase/client": "{hasAuthCookie:()=>true,createSupabaseBrowser:()=>({auth:{getUser:async()=>({data:{user:{id:'owner'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})}",
  "app/referral-actions": "{}",
  "components/MarketPricesProvider": "{useMarketPrices:()=>({prices:{status:'unavailable',source:'CoinGecko'}})}",
  "components/I18nProvider": "{useT:()=>({currency:window.locale,locale:window.locale})}",
  "components/WebView": "{useWebView:()=>true,useWebLayoutShown:()=>true}",
  "components/web/WebActivity": "{WebActivityRail:()=>null,WebActivityHistory:()=>null,WebActivityRailWaiting:()=>null,WebActivityHistoryWaiting:()=>null}",
});
const css = readFileSync(join(process.cwd(), "components/screens/ActivityRevamp.module.css"), "utf8").replace(/:global\(([^()]*)\)/g, "$1");
const column = readFileSync(join(process.cwd(), "app/globals.css"), "utf8").match(/html\[data-view="web"\] \{ --web-col:[^}]+\}/)![0];

test.use({ isMobile: false, hasTouch: false });

for (const locale of ["en", "tl", "id", "vi"] as const) test(`web Activity: a cause's title ends before its photo at every width (${locale})`, async ({ page }) => {
  await page.route("https://activity-fixture.test/**", route => {
    const path = join(process.cwd(), "public", new URL(route.request().url()).pathname);
    return existsSync(path) ? route.fulfill({ path }) : route.abort();
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(`<!doctype html><html data-view="web" data-theme="light"><head><base href="https://activity-fixture.test/"><style>body{margin:0;font:16px Arial}*{box-sizing:border-box}
    ${column}${css}</style></head><body><div class="sl-app-frame-preview" id="root"></div></body></html>`);
  await page.addScriptTag({ content: `window.locale='${locale}';${modules}
    const { USDC_ACTIVITY_ASSET } = require('@/lib/wallet-activity');
    const items = Array.from({ length: 3 }, (_, index) => ({ id: index + ':payment', hash: 'a'.repeat(64), createdAt: new Date(Date.now() - index * 60_000).toISOString(), direction: 'sent', kind: 'soroban-transfer',
      amountStroops: '12345000000', counterparty: '${CONTRACT}', asset: USDC_ACTIVITY_ASSET, fee: { status: 'unavailable' },
      context: { type: 'campaign-donation', contractId: '${CONTRACT}', referenceId: '9', title: ${JSON.stringify(TITLES[locale])}, causeVersion: 5, coverSrc: '/circles/generated/tino-relief.png' } }));
    window.fetch = () => Promise.resolve({ ok: true, headers: new Headers(), json: async () => ({ ok: true, ownerId: 'owner', address: '${WALLET}', items, identities: [], nextCursor: null }) });
    window.EventSource = undefined;
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/screens/ActivityScreen').default));` });
  const row = page.locator(".webRow[data-cover]").first();
  await expect(row).toContainText(TITLES[locale]);
  for (const width of [1200, 1280, 1360, 1361, 1440, 1499, 1500, 1536, 1799, 1800, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    const at = await row.evaluate(element => {
      const title = element.querySelector(".webWho > span:last-child")!.getBoundingClientRect(), photo = element.querySelector(".webArtPhoto")!.getBoundingClientRect(), amount = element.querySelector("strong")!.getBoundingClientRect();
      return { title: [title.left, title.right, title.width], photo: [photo.left, photo.right, photo.width], amount: amount.left };
    });
    expect(at.title[1], `${width}: the title runs under the photo`).toBeLessThanOrEqual(at.photo[0] + .5);
    expect(at.photo[1], `${width}: the photo runs under the amount`).toBeLessThanOrEqual(at.amount);
    expect(at.title[2], `${width}: no room to read the title`).toBeGreaterThanOrEqual(75);
    expect(at.photo[2], `${width}: no photo left to see`).toBeGreaterThanOrEqual(70);
  }
});

// 25 Dec 2026: Public proof's rows were a 640 px strip in a page up to 1296 px wide.
test("web Activity: Public proof's rows fill the page side by side", async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version's cookie is for a local server");
  await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
  for (const [width, across] of [[1024, 2], [1440, 3], [1536, 3]]) {
    await page.setViewportSize({ width, height: 709 });
    await page.goto("/activity?tab=proof");
    const rows = page.getByRole("tabpanel", { name: "Public proof" }).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    const at = await rows.evaluateAll(items => items.map(item => item.getBoundingClientRect()).map(({ left, top, right }) => ({ left, top, right })));
    const page_ = (await page.locator("[data-web-activity]").boundingBox())!;
    expect(at.filter(row => row.top === at[0].top), `${width}: beside one another`).toHaveLength(across);
    expect(at[0].left, `${width}: from the title's edge`).toBeCloseTo(page_.x, 0);
    expect(at[across - 1].right, `${width}: to the page's edge`).toBeCloseTo(page_.x + page_.width, 0);
  }
});
