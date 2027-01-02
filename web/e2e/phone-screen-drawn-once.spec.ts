import { expect, test, type Page } from "@playwright/test";
import { awake, untilSettled } from "./helpers";

// 2 Jan 2027: a screen come to on the phone was drawn twice before its first picture. A part that sets state as it mounts (Radix's
// menu button, a photo already there, a measurement, the scroll place) makes React finish everything the screen starts after that picture and draw
// again before anyone sees the first one: 45 to 75 ms of the tap on a slow phone. React tells its developer tools of every
// drawing; two in one go, with no chance for the browser to paint between them, is that bug.
test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cause exists only on development and CI servers");
});

const PAGE = "/cause/v3-90001";

async function open(page: Page, baseURL: string, path: string, locale = "en") {
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_first_list", "1"], ["salapi_welcome", "1"], ["salapi_locale", locale]]
    .map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(() => {
    localStorage.setItem("salapi.whats-new.seen.v1", "999999");
    const seen = window as unknown as { drawn: string[][]; __REACT_DEVTOOLS_GLOBAL_HOOK__: object };
    seen.drawn = [];
    let go: string[] | null = null;
    const next = new MessageChannel();
    next.port1.onmessage = () => { go = null; };
    seen.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
      onCommitFiberRoot() {
        if (!go) { seen.drawn.push(go = []); next.port2.postMessage(0); }
        go.push(location.pathname);
      } };
  });
  const settled = untilSettled(page);
  await page.goto(path);
  await settled();
}
/** How often React drew in the go that brought `screen`: 1, or the first picture waited for a second drawing. */
const drawnWith = (page: Page, screen: string) => page.evaluate(path => (window as unknown as { drawn: string[][] }).drawn.find(go => go[0] === path)?.length, screen);

for (const locale of ["en", "id"]) test(`Donate is drawn once before it is seen, come to from Home (${locale})`, async ({ page, baseURL }) => {
  await open(page, baseURL!, "/app", locale);
  const tab = page.locator('nav.sl-tabbar a[href="/causes"]');
  await awake(tab);
  await tab.click();
  await expect(page.locator(`#app-content a[href="${PAGE}"]:visible`).first()).toBeVisible();
  expect(await drawnWith(page, "/causes")).toBe(1);
});

test("a cause's full page is drawn once before it is seen, come to from the popup", async ({ page, baseURL }) => {
  // On a taller window its donations stand in sight, and are drawn in time for the first picture on purpose (cause-page-ahead.spec.ts).
  await page.setViewportSize({ width: 390, height: 600 });
  await open(page, baseURL!, "/causes");
  const card = page.locator(`#app-content a[href="${PAGE}"]:visible`).first();
  await awake(card);
  await card.click();
  const settled = untilSettled(page);
  await expect(page.getByTestId("cause-peek")).toBeVisible();
  await settled();
  await page.getByTestId("cause-peek").getByRole("link", { name: "Full page", exact: true }).click();
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  expect(await drawnWith(page, PAGE)).toBe(1);
});
