import { expect, test, type Page } from "@playwright/test";
import { awake, readySheet, sheetBack } from "./helpers";
import { signedInCreate } from "./helpers/create-session";
import { screenModules } from "./screen-modules";
import { webMoney } from "./web-money";

// The phone's Back closes the open sheet, photo or menu first and keeps what was typed (lib/ui/useBackCloses.ts). Before, it
// left the screen: in Donate, reading what a fee is and pressing Back threw the amount away.
// Two ways in: a history entry, as on an iPhone (CloseWatcher is taken away here), and Chrome's CloseWatcher, as on Android.
test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cause exists only on a local dev or CI server");
});

const iPhone = (page: Page) => page.addInitScript(() => { delete (window as { CloseWatcher?: unknown }).CloseWatcher; });
/** What Android's Back does: of the watchers still there, the one made last is asked to close. */
type Watcher = EventTarget & { requestClose(): void; destroy(): void };
type WithWatchers = { CloseWatcher: new () => Watcher; watchers: Watcher[] };
const android = (page: Page) => page.addInitScript(() => {
  const own = window as unknown as WithWatchers;
  own.watchers = [];
  own.CloseWatcher = class extends own.CloseWatcher {
    constructor() { super(); own.watchers.push(this); this.addEventListener("close", () => this.gone()); }
    gone() { own.watchers = own.watchers.filter(each => each !== this); }
    destroy() { this.gone(); super.destroy(); }
  };
});
const androidBack = (page: Page) => page.evaluate(() => (window as unknown as WithWatchers).watchers.at(-1)!.requestClose());

async function donate(page: Page, baseURL: string) {
  await page.context().addCookies([["salapi_welcome", "1"], ["salapi_e2e_balance", "1000000000"], ["salapi_e2e_usdc", "2000000000"], ["salapi_e2e_phase", "default"]]
    .map(([name, value]) => ({ name, value, url: baseURL })));
  // No Server Action of this screen matters here: each says it has nothing to tell.
  await page.route("**/*", route => route.request().headers()["next-action"] ? route.fulfill({ contentType: "text/x-component",
    body: `0:{"a":"$@1","f":"","i":false}\n1:{"ok":true,"available":true,"signedIn":true,"pending":null}\n` }) : route.fallback());
  await page.goto("/cause/v3-90001");
  await page.getByTestId("cause-v2-donate").click();
  const amount = page.getByTestId("cause-v2-donation-amount");
  await amount.fill("25");
  return { amount, fee: page.getByTestId("cause-v2-donate-fees").locator("button[aria-haspopup=dialog]").first(), sheet: page.locator("[data-cause-sheet]") };
}

test("iPhone: Back closes the fee sheet with the amount kept, and the next Back leaves Donate once", async ({ page, baseURL }) => {
  await iPhone(page);
  const { amount, fee, sheet } = await donate(page, baseURL!);
  await fee.click();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/donate\/v3-90001/);
  await expect(amount).toHaveValue("25");
  // One that its own button closed leaves nothing for Back to do twice.
  await fee.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.goBack({ waitUntil: "commit" }).catch(() => {}); // the step between is passed over by the app itself
  await expect(page).toHaveURL(/\/cause\/v3-90001/);
  await expect(page.getByTestId("cause-v2-donate")).toBeVisible();
});

test("Android: Chrome's Back closes the fee sheet with the amount kept, without a history entry", async ({ page, baseURL }) => {
  await android(page);
  const { amount, fee, sheet } = await donate(page, baseURL!);
  const entries = await page.evaluate(() => history.length);
  for (let time = 0; time < 2; time++) {
    await fee.click();
    await expect(sheet).toBeVisible();
    await androidBack(page);
    await expect(sheet).toHaveCount(0);
    await expect(amount).toHaveValue("25");
  }
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await expect(page).toHaveURL(/\/donate\/v3-90001/);
});

test("the settings panel on Home closes on Back and Home stays", async ({ page, baseURL }) => {
  await iPhone(page);
  await page.context().addCookies([{ name: "salapi_welcome", value: "1", url: baseURL! }]);
  await page.goto("/causes");
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.getByTestId("home-account-button").click();
  const panel = page.getByTestId("settings-panel");
  await expect(panel).toBeVisible();
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/app$/);
});

test("the language menu closes on Back, which gives its button the focus again", async ({ page, baseURL }) => {
  await iPhone(page);
  await page.context().addCookies([{ name: "salapi_welcome", value: "1", url: baseURL! }]);
  await page.goto("/app");
  const language = page.getByTestId("home-language"), menu = page.getByTestId("home-language-menu");
  await awake(language);
  await language.click();
  await expect(menu).toBeVisible();
  await sheetBack(page);
  await expect(menu).toHaveCount(0);
  await expect(language).toBeFocused();
  await expect(page).toHaveURL(/\/app$/);
});

test("Create keeps what was typed when Back closes its category, date and time", async ({ page, baseURL }) => {
  await iPhone(page);
  await page.context().addCookies([{ name: "salapi_welcome", value: "1", url: baseURL! }]);
  await signedInCreate(page);
  await page.goto("/create");
  const title = page.locator("#create-title"), open = page.locator(".sl-app-frame [role=dialog]");
  await title.fill("Rice for three families in Garut");
  await page.getByRole("button", { name: /^Category:/ }).click();
  await expect(open).toBeVisible();
  await sheetBack(page);
  await expect(open).toHaveCount(0);
  await expect(title).toHaveValue("Rice for three families in Garut");
  await page.goto("/create?step=4");
  const goal = page.locator("#cause-goal");
  await goal.fill("150");
  for (const id of ["#cause-end", "#cause-time"]) {
    await page.locator(id).click();
    await expect(open).toBeVisible();
    await sheetBack(page);
    await expect(open).toHaveCount(0);
    await expect(page.locator(id)).toBeFocused();
    await expect(goal).toHaveValue("150");
  }
});

// Chrome closes a dialog on the second Back in a row, whatever the page says: the review was gone while its money left.
test("a withdrawal that is being sent keeps its review through every Back, and the answer is read in it", async ({ page, baseURL }) => {
  const server = await webMoney(page, baseURL!, { salapi_view: "phone" });
  let answer = () => {};
  server.hold = new Promise<void>(resolve => { answer = resolve; });
  await page.goto("/withdraw?cur=idr");
  await page.locator("#ramp-amount").fill("5");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await readySheet(page).getByRole("button", { name: "Approve and send" }).click();
  await expect.poll(() => server.calls).toEqual(["prepareRampWithdraw", "confirmRampWithdraw"]);
  const review = page.locator("dialog[open]");
  for (let time = 0; time < 6; time++) {
    await page.keyboard.press("Escape");
    await expect(review).toBeVisible();
  }
  answer();
  await expect(review).toHaveCount(0);
  expect(server.calls).toEqual(["prepareRampWithdraw", "confirmRampWithdraw"]);
});

// On a short phone the page under the review is drawn smaller to stay one page (useOnePageFit), and the review was with it: 296
// of 360 px wide. It lies in the phone's own layer now (WalletSheet), whatever is done to the page.
for (const [kind, colorScheme] of [["topup", "light"], ["withdraw", "dark"]] as const) test(`${kind}: on a short phone the review is as wide as the phone, gives the focus back, and keeps under the offline screen`, async ({ page, baseURL, context }) => {
  await iPhone(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await webMoney(page, baseURL!, { salapi_view: "phone", salapi_locale: "id", "salapi-theme": colorScheme });
  await page.goto(`/${kind}?cur=idr`);
  await page.locator("#ramp-amount").fill(kind === "topup" ? "50000" : "5");
  const go = page.locator("[data-wallet-cta] button"), review = page.locator("dialog[open]:not([role=alertdialog])");
  const box = () => review.evaluate(node => { const { left, right, bottom } = node.getBoundingClientRect(); return { left, right, bottom, zoom: (node as HTMLElement & { currentCSSZoom: number }).currentCSSZoom }; });
  await go.click();
  await expect(readySheet(page)).toBeVisible();
  expect(await box()).toEqual({ left: 0, right: 360, bottom: 640, zoom: 1 });
  await sheetBack(page);
  await expect(review).toHaveCount(0);
  await expect(go).toBeFocused();
  await go.click();
  await expect(readySheet(page)).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByTestId("offline-overlay")).toBeVisible();
  // What is in front where the review's button is: the offline screen, not the button.
  expect(await review.getByRole("button").last().evaluate(node => { const { x, y, width, height } = node.getBoundingClientRect(); return document.elementFromPoint(x + width / 2, y + height / 2)?.closest("dialog")?.dataset.testid; })).toBe("offline-overlay");
  await context.setOffline(false);
  await expect(page.getByTestId("offline-overlay")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  await expect(go).toBeFocused();
});

// The photo gallery over a sheet, and a sheet that may not close while its transaction is sent, in a page of their own.
const parts = screenModules(["components/cause/CauseParts", "components/screens/AccountKit", "lib/ui/app-navigation"], {
  "components/I18nProvider": "{ useT: () => ({ locale: 'en', t: key => key }) }",
});
for (const phone of ["iPhone", "Android"] as const) test(`${phone}: Back takes a photo away before the sheet under it, and waits for a sheet that is sending`, async ({ page }) => {
  if (phone === "iPhone") await iPhone(page); else await android(page);
  await page.route("https://sheets.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto("https://sheets.test/before");
  await page.goto("https://sheets.test/cause");
  // The listener is instrumentation-client.ts's, which this page does not have.
  await page.addScriptTag({ content: `addEventListener('popstate', event => window.salapiBackStep?.(event)); ${parts}
    const { createElement: h, useState, Fragment } = require('react'), { CauseSheet, CauseGallery } = require('@/components/cause/CauseParts'), { BottomSheet } = require('@/components/screens/AccountKit');
    require('@/lib/ui/app-navigation').installAppNavigation();
    const labels = { dialog: 'Photos', close: 'Close photos', previous: 'Previous', next: 'Next', count: () => '', photo: () => '' };
    function Screen() {
      const [open, setOpen] = useState(false), [at, setAt] = useState(null), [sending, setSending] = useState(false), [busy, setBusy] = useState(true);
      window.sent = () => setBusy(false);
      return h(Fragment, null, h('button', { onClick: () => setOpen(true) }, 'Open sheet'), h('button', { onClick: () => setSending(true) }, 'Open sending'),
        h(CauseSheet, { open, title: 'Sheet', onClose: () => setOpen(false) }, h('button', { onClick: () => setAt(0) }, 'Open photo')),
        h(CauseGallery, { photos: ['data:image/gif;base64,R0lGODlhAQABAAAAACw='], at, onClose: () => setAt(null), labels }),
        h(BottomSheet, { open: sending, title: 'Sending', closeLabel: 'Close', onClose: () => { if (!busy) setSending(false); } }, null));
    }
    require('react-dom/client').createRoot(document.getElementById('root')).render(h(Screen));` });
  const back = () => phone === "iPhone" ? page.evaluate(() => history.back()) : androidBack(page);
  const sheet = page.getByRole("dialog", { name: "Sheet" }), photos = page.getByRole("dialog", { name: "Photos" }), sending = page.getByRole("dialog", { name: "Sending" });
  await page.getByRole("button", { name: "Open sheet" }).evaluate((button: HTMLElement) => button.click());
  await page.getByRole("button", { name: "Open photo" }).evaluate((button: HTMLElement) => button.click());
  await expect(photos).toBeVisible();
  await back();
  await expect(photos).toHaveCount(0);
  await expect(sheet).toHaveCount(1);
  await back();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Open sending" }).evaluate((button: HTMLElement) => button.click());
  for (let time = 0; time < 3; time++) {
    await back();
    await page.waitForTimeout(80); // nothing changes on screen for a press that must do nothing
    await expect(sending).toHaveCount(1);
  }
  await page.evaluate(() => (window as unknown as { sent(): void }).sent());
  await back();
  await expect(sending).toHaveCount(0);
  await expect(page).toHaveURL("https://sheets.test/cause");
});
