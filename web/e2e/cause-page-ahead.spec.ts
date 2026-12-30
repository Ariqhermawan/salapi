import { expect, test, type Page, type Request } from "@playwright/test";
import { awake, untilSettled } from "./helpers";

// 27 Dec 2026 (Ariq's recording): Full page and Donate, tapped in the cause popup, each showed a loading frame for about a
// second. The popup stands open for longer than that, so both are fetched while it does. The harness cause: no Testnet, no database.
test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cause exists only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const PAGE = "/cause/v3-90001", DONATE = "/donate/v3-90001", ORGANIZER = "/organizer/harness_org";
/** What the popup fetched of `path`: "page" the whole page, "frame" its loading frame, "tree" which screens it has. */
type Fetched = { path: string; what: "page" | "frame" | "tree" };

/** Opens the harness cause's popup on Donate and waits until all it fetches ahead is in. Then nothing more of those pages comes. */
async function popupWithPages(page: Page, baseURL: string, signedIn: boolean) {
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_first_list", "1"], ["salapi_welcome", "1"], ...(signedIn ? [["sb-e2e-auth-token", "base64-x"]] : [])]
    .map(([name, value]) => ({ name, value, url: baseURL })));
  // The auth cookie is found under a made-up server name (as in donate-tip-split.spec.ts), and nobody has unread news.
  await page.addInitScript(on => {
    localStorage.setItem("salapi.whats-new.seen.v1", "999999");
    if (on) window.URL = new Proxy(URL, { construct: (url, args) => new url(...(args[0] === "" && !/getSocket/.test(new Error().stack ?? "") ? ["https://e2e.supabase.co"] : args) as [string]) });
  }, signedIn);
  const fetched: Fetched[] = [];
  const end = (request: Request) => {
    const path = new URL(request.url()).pathname, headers = request.headers();
    if (![PAGE, DONATE, ORGANIZER].includes(path) || request.method() !== "GET") return;
    fetched.push({ path, what: headers["next-router-segment-prefetch"] ? "tree" : headers["next-router-prefetch"] ? "frame" : "page" });
  };
  // Next may hang up on an answer once it has read it: either end counts.
  page.on("requestfinished", end).on("requestfailed", end);
  const settled = untilSettled(page);
  await page.goto("/causes");
  const card = page.locator(`#app-content a[href="${PAGE}"]:visible`).first();
  await expect(card).toContainText("Harness cause in USDC");
  await awake(card);
  await card.click();
  await expect(page.getByTestId("cause-peek")).toBeVisible();
  const has = (path: string, what: Fetched["what"]) => fetched.some(one => one.path === path && one.what === what);
  await expect.poll(() => has(PAGE, "page") && has(DONATE, signedIn ? "page" : "frame")).toBe(true);
  expect(has(DONATE, "page"), "Donate itself only for somebody signed in").toBe(signedIn);
  // Its organizer's page too, as slow as Stellar names them (his recording: two seconds of grey frame).
  await expect.poll(() => has(ORGANIZER, "page"), { timeout: 30_000 }).toBe(true);
  await settled();
  // Any loading frame from here on is remembered.
  await page.evaluate(() => {
    const seen = window as unknown as { frames: string[] }; seen.frames = [];
    new MutationObserver(() => { const frame = document.querySelector('[data-testid="cause-detail-loading"],[data-testid="donate-loading"]'); if (frame) seen.frames.push(frame.outerHTML.slice(0, 80)); })
      .observe(document.body, { subtree: true, childList: true });
  });
  return () => page.evaluate(() => (window as unknown as { frames: string[] }).frames);
}

test("Full page opens whole, with no loading frame, once the popup has stood there a moment", async ({ page, baseURL }) => {
  const frames = await popupWithPages(page, baseURL!, false);
  await page.getByTestId("cause-peek").getByRole("link", { name: "Full page", exact: true }).click();
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(PAGE);
  expect(await frames()).toEqual([]);
});

test("Donate opens whole, with no loading frame, for somebody signed in", async ({ page, baseURL }) => {
  const frames = await popupWithPages(page, baseURL!, true);
  await page.getByTestId("cause-peek-donate").click();
  await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(DONATE);
  expect(await frames()).toEqual([]);
});

// Next keeps a page fetched ahead for five minutes: a gift made meanwhile was missing from the page, though the popup had it.
for (const [age, seconds, raised] of [["a minute ago", 60, "40%"], ["just now", 0, "0%"]] as const) {
  test(`a cause's page fetched ${age} shows ${raised} of its goal`, async ({ page, baseURL }) => {
    await popupWithPages(page, baseURL!, false);
    // The page's own record of the cause, with one more gift.
    const body = await (await page.request.get(PAGE, { headers: { rsc: "1" } })).text(), from = body.indexOf('"campaign":{') + '"campaign":'.length;
    let to = from, depth = 0;
    do { if (body[to] === "{") depth++; else if (body[to] === "}") depth--; to++; } while (depth);
    const campaign = JSON.parse(body.slice(from, to)) as Record<string, unknown>, contractId = /"contractId":"(C[A-Z0-9]{55})"/.exec(body)![1];
    let reads = 0;
    await page.route("**/api/public/cause-campaign-v3/90001", route => { reads++; return route.fulfill({ json: { ok: true, contractId, campaign: { ...campaign, total: "400000000", netTotal: "392000000", escrow: "400000000", donorCount: 1 } } }); });
    await page.evaluate(late => { const now = Date.now; Date.now = () => now() + late * 1000; }, seconds);
    await page.getByTestId("cause-peek").getByRole("link", { name: "Full page", exact: true }).click();
    const detail = page.getByTestId("cause-v2-detail");
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("img", { name: `${raised} of goal`, exact: true })).toBeVisible();
    expect(reads > 0).toBe(seconds > 0);
  });
}

// 30 Dec 2026: the donations are most of a cause's page and begin under its first window, and the tap waited for all of them.
for (const [height, first] of [[568, 0], [1700, 3]] as const) {
  test(`Full page comes in ${first ? "with the donations its window shows" : "before the donations under its window"}, and has them all when it is come back to (${height} px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height });
    await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
    await popupWithPages(page, baseURL!, false);
    /** What the page has at the moment it stands there, before anything more is drawn. */
    const arrives = async (go: () => Promise<unknown>) => {
      await page.evaluate(() => {
        const seen = window as unknown as { arrival?: { rows: number; tabs: number } }; seen.arrival = undefined;
        const watch = new MutationObserver(() => {
          const detail = document.querySelector('[data-testid="cause-v2-detail"]'), tabs = detail?.querySelector('[role="tablist"]');
          if (!tabs) return;
          watch.disconnect();
          seen.arrival = { rows: detail!.querySelectorAll('[data-testid="cause-activity-donation"]').length, tabs: tabs.getBoundingClientRect().top - detail!.getBoundingClientRect().top };
        });
        watch.observe(document.body, { subtree: true, childList: true });
      });
      await go();
      await page.waitForFunction(() => (window as unknown as { arrival?: object }).arrival);
      return page.evaluate(() => (window as unknown as { arrival: { rows: number; tabs: number } }).arrival);
    };
    const detail = page.getByTestId("cause-v2-detail"), rows = detail.getByTestId("cause-activity-donation");
    const arrival = await arrives(() => page.getByTestId("cause-peek").getByRole("link", { name: "Full page", exact: true }).click());
    expect(arrival.rows).toBe(first);
    expect(arrival.tabs < height, "what the window shows is there from the start").toBe(first > 0);
    await expect(rows).toHaveCount(3);
    expect(await detail.evaluate(page => page.querySelector('[role="tablist"]')!.getBoundingClientRect().top - page.getBoundingClientRect().top), "nothing over them moved").toBeCloseTo(arrival.tabs, 0);
    await detail.locator('a[href="/organizer/harness_org"]').first().click();
    await expect(detail).toHaveCount(0);
    expect((await arrives(() => page.goBack())).rows, "the reader's place needs the height").toBe(3);
  });
}
