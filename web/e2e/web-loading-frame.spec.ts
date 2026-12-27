import { createServer, request as ask } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { expect, test, type Page } from "@playwright/test";
import { streamedIn } from "./helpers";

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

// Owner, 26 Dec 2026: on a computer the cover is at least 320px high, and the title, the progress and Donate still show at once.
test("a cause's cover is tall on a computer, in its loading frame too, with the title, progress and Donate in view; a phone keeps its own", async ({ page, browser, baseURL }) => {
  const cookies = (view: string[][]) => [...view, ["salapi_e2e_phase", "default"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: baseURL! }));
  const cover = '[class*="coverEmpty"], [class*="heroImage"]', height = (of: Page, where: string) => of.locator(where).first().evaluate(node => node.getBoundingClientRect().height);
  await page.context().addCookies(cookies([["salapi_view", "web"]]));
  // Without scripts the page never replaces the frame it streamed first.
  const still = await browser.newContext({ javaScriptEnabled: false, baseURL, isMobile: false, hasTouch: false });
  await still.addCookies(cookies([["salapi_view", "web"]]));
  const frame = await still.newPage();
  for (const [width, tall, expected] of [[1366, 768, 320], [1280, 720, 320], [1440, 860, 320], [1920, 1080, 456]]) {
    const size = { width, height: tall }, at = `${width}x${tall}`;
    await page.setViewportSize(size); await frame.setViewportSize(size);
    await page.goto("/cause/v3-90001"); await streamedIn(page); await frame.goto("/cause/v3-90001");
    const detail = page.getByTestId("cause-v2-detail");
    for (const seen of [detail.getByRole("heading", { level: 1 }), detail.getByRole("img", { name: /% of goal/ }), page.getByTestId("cause-v2-donate")]) await expect(seen, at).toBeInViewport({ ratio: 1 });
    expect(await height(page, cover), at).toBe(expected);
    expect(await height(frame, '[data-testid="cause-detail-loading"] [class*="cover"]'), `${at}, loading`).toBe(expected);
  }
  await still.close();
  await page.context().clearCookies(); await page.context().addCookies(cookies([]));
  for (const [width, expected] of [[390, 270], [360, 226]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/cause/v3-90001"); await streamedIn(page);
    expect(await height(page, cover), `phone ${width}`).toBe(expected);
  }
});

/** The harness cause's cover in the Causes list (lib/server/e2eHarness.ts): on no server. */
const COVER = "https://salapi.invalid/e2e-harness-cover.jpg";

// 25 Dec 2026: a tapped card's title, photo and organizer were on screen, then grey boxes for about 2 s. The card opens the
// cause's popup now (owner, 26 Dec 2026), and its Full page the cause's page.
test("a tapped cause's title, photo and organizer are on its loading frame while the server is still reading", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_first_list", "1"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  // The server has sent all but what it is still reading, the line with the cause's record: that waits. A server in front of
  // ours, for a route of Playwright's answers in one piece only.
  let answer!: () => void;
  let started!: () => void;
  const held = new Promise<void>(done => { answer = done; }), begun = new Promise<void>(done => { started = done; });
  const front = createServer((request, response) => {
    const up = ask(new URL(request.url!, baseURL!), { method: request.method, headers: { ...request.headers, "accept-encoding": "identity" } }, async back => {
      const slow = request.method === "GET" && request.url!.startsWith("/cause/v3-90001") && !request.headers["next-router-prefetch"];
      if (!slow) { response.writeHead(back.statusCode!, back.headers); back.pipe(response); return; }
      // The harness page has no cover of its own: here it has the list's.
      const whole = (await text(back)).replace('"coverSrc":""', `"coverSrc":"${COVER}"`), { "content-length": _, ...headers } = back.headers;
      const [record] = whole.match(/^.*"campaign":\{.*\n/m)!;
      response.writeHead(back.statusCode!, headers);
      response.write(whole.replace(record, () => ""));
      started();
      await held;
      response.end(record);
    });
    up.on("error", () => response.destroy());
    request.pipe(up);
  });
  await new Promise<void>(done => { front.listen(0, "localhost", done); });
  const origin = `http://localhost:${(front.address() as AddressInfo).port}`;
  await page.goto(`${origin}/causes`);
  const card = page.locator('#app-content a[href="/cause/v3-90001"]:visible').first();
  await expect(card).toContainText("Harness cause in USDC");
  // The card is in the server's own HTML: a tap before the app's code is in opens the page.
  await expect.poll(() => card.evaluate(link => Object.keys(link).some(key => key.startsWith("__reactProps")))).toBe(true);
  await card.click();
  const popup = page.getByTestId("cause-peek"), full = popup.getByRole("link", { name: "Full page", exact: true });
  await expect(full).toBeVisible();
  // The popup asks for the page once it has stood there a moment.
  await begun;
  // The popup has its photo in its own width, a file the page never asks for. Here it is any picture of ours, and the
  // page's own cover (on no server) never comes: only the popup's file can be what is drawn.
  const drawn = await popup.locator("section:not([inert]) img").first().evaluate(async (img: HTMLImageElement) => {
    img.removeAttribute("srcset"); img.src = "/illustrations/empty-missing.png"; await img.decode(); return img.currentSrc;
  });
  await full.click();
  const frame = page.getByTestId("cause-detail-loading");
  await expect(frame.getByRole("heading", { level: 1 })).toHaveText("Harness cause in USDC");
  await expect(frame).toContainText("@harness_org");
  await expect(frame.locator("img").first()).toHaveAttribute("src", COVER);
  await expect(frame.locator("img").first(), "the popup's photo stays until the page's own size is in").toHaveCSS("background-image", `url("${drawn}")`);
  answer();
  const cover = page.getByTestId("cause-v2-detail").locator(`img[src="${COVER}"]`);
  await expect(cover, "also when the page is there first").toHaveCSS("background-image", `url("${drawn}")`);
  front.closeAllConnections();
  front.close();
});

// 25 Dec 2026: Donate's screen is a download of its own. Asked for only once the server had answered, it made the tap on a
// cause page slower than when the page brought it along.
for (const [who, saveData] of [["a cause page", false], ["Donate's loading frame, when Data Saver kept the page from it,", true]] as const) {
  test(`${who} asks for Donate's code before the server has answered`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_welcome", "1"]].map(([name, value]) => ({ name, value, url: baseURL! })));
    await page.addInitScript(value => Object.defineProperty(Navigator.prototype, "connection", { configurable: true, get: () => value }), { saveData, effectiveType: "4g" });
    await page.route(url => url.pathname === "/donate/v3-90001", route => route.request().headers()["next-router-prefetch"] ? route.continue() : undefined);
    const donate = (request: Request) => new URL(request.url()).pathname === "/donate/v3-90001" && !request.headers()["next-router-segment-prefetch"];
    const copied = Promise.any([page.waitForEvent("requestfinished", donate), page.waitForEvent("requestfailed", donate)]);
    let code = 0;
    page.on("response", async response => {
      if (/\/chunks\/.*\.js/.test(response.url()) && (await response.text().catch(() => "")).includes("cause-v2-donation-amount")) code++;
    });
    await page.goto("/cause/v3-90001");
    await copied;
    if (saveData) {
      expect(code, "Data Saver: nothing ahead of the tap").toBe(0);
      await page.getByTestId("cause-v2-donate").click();
      await expect(page.getByTestId("donate-loading")).toBeVisible();
    }
    await expect.poll(() => code, { timeout: 15_000 }).toBeGreaterThan(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}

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
