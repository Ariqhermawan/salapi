import { expect, test, type Page } from "@playwright/test";

// A hard load of the web version on a computer (17 Dec 2026):
// - A cause page's loading frame draws the page's two web columns, so a frame painted before the page streams in keeps
//   the window's width (it was a narrow frame, then the page: CLS 0.33).
// - The page's loading frame never comes back over the drawn page. The market quote, a context above every page, landed
//   while the page's own code was still loading, and React dropped the page's server HTML for the loading frame until
//   that code came (CLS 0.67). The quote is now a transition, which waits.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

test("a cause page's loading frame is the web version's two columns with the cookie, and the phone's without it", async ({ request }) => {
  const web = await (await request.get("/cause/v3-90001", { headers: { cookie: "salapi_view=web; salapi_e2e_phase=default" } })).text();
  expect(web.includes('data-testid="cause-detail-loading" data-web-wide="true" data-web-cause="true"'), "the web loading frame").toBe(true);
  const phone = await (await request.get("/cause/v3-90001", { headers: { cookie: "salapi_e2e_phase=default" } })).text();
  expect(phone.includes('data-testid="cause-detail-loading"'), "the phone loading frame").toBe(true);
  expect(phone.includes('data-testid="cause-detail-loading" data-web-wide'), "no web columns on the phone").toBe(false);
});

const LOADING = '[data-testid="cause-detail-loading"],[data-testid="vault-loading"],[data-testid="vault-loading-web"]';

/** Hard loads `route` at 1440 with the web cookie, the JS held until the page is drawn, and the chunk with the page's
 *  own screen (the one holding `mark`) held 2.5 s more, so the market quote lands before that screen can hydrate. */
async function loadWithScreenLate(page: Page, baseURL: string, route: string, mark: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(selector => {
    const seen = { page: false, back: 0 };
    (window as unknown as { loadingBack: typeof seen }).loadingBack = seen;
    new MutationObserver(() => {
      const loading = !!document.querySelector(selector);
      if (document.querySelector("#app-content h1") && !loading) seen.page = true;
      else if (seen.page && loading) seen.back++;
    }).observe(document, { subtree: true, childList: true });
  }, LOADING);
  let release!: () => void;
  const held = new Promise<void>(done => { release = done; });
  let late = 0;
  await page.route("**/_next/static/chunks/**/*.js", async chunk => {
    await held;
    const response = await chunk.fetch();
    const body = await response.body();
    if (body.includes(mark)) { late++; await new Promise(done => setTimeout(done, 2500)); }
    await chunk.fulfill({ response, body });
  });
  const quote = page.waitForResponse(response => response.url().includes("/api/market-prices"));
  await page.goto(route, { waitUntil: "commit" });
  await expect(page.locator("#app-content h1").first()).toBeAttached({ timeout: 30_000 });
  release();
  await quote;
  await page.waitForTimeout(3500);
  expect(late, `${route}: the page's own screen was held`).toBeGreaterThan(0);
  // A chunk the settled page fetches ahead can still be on its way here: the test ending under it is no failure.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  return page.evaluate(() => (window as unknown as { loadingBack: { back: number } }).loadingBack.back);
}

for (const [route, mark] of [["/cause/v3-90001", "cause-v2-detail"], ["/vault/contribute", "vault-contribute-review"]] as const) {
  test(`${route}: the market quote landing before the page's code does not bring its loading frame back`, async ({ page, baseURL }) => {
    expect(await loadWithScreenLate(page, baseURL!, route, mark), `${route}: the loading frame came back over the page`).toBe(0);
    await expect(page.locator("#app-content h1").first()).toBeVisible();
  });
}
