import { expect, test, type Page } from "@playwright/test";
import { moneyPopup, pageLink, rampOrder, webMoney } from "./web-money";

// Send, Add money, Withdraw and Receive open over the screen in the web version (owner, 25 Dec 2026). The links are the
// plain ones Home, Activity and a receipt have.
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cookies and answers are for a local server");
});

/** Until the page is quiet, the popup's own code included: before that a link still opens its page. */
const openActivity = (page: Page) => page.goto("/activity", { waitUntil: "networkidle" });
/** How often the page behind asked the server for itself again (not a prefetch, not the frame). A cache event is no proof: Send's own drop reaches this page through `storage`. */
function readsBehind(page: Page) {
  let reads = 0;
  page.on("request", request => {
    const headers = request.headers();
    if (headers.rsc && !headers["next-router-prefetch"] && new URL(request.url()).pathname === "/activity" && request.frame() === page.mainFrame()) reads += 1;
  });
  return () => reads;
}

const READY = { "/send?to=rina": "[data-send-screen]", "/topup": "[data-topup-screen]", "/withdraw": "[data-withdraw-screen]", "/receive": "[data-receive-screen]" } as const;

test("each link opens its popup and the address stays; Close, Esc, Back and a click outside close it, and the focus returns", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!);
  await openActivity(page);
  const { dialog, inside } = moneyPopup(page);
  const leave = [() => dialog.getByRole("button", { name: "Close", exact: true }).click(), () => page.keyboard.press("Escape"),
    () => inside.getByRole("button", { name: "Back", exact: true }).click(), () => page.mouse.click(8, 450)];
  for (const [index, [href, screen]] of Object.entries(READY).entries()) {
    const link = await pageLink(page, href);
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(dialog, href).toBeVisible();
    await expect(inside.locator(screen).first(), href).toBeVisible();
    // The bar at the foot is drawn by the app itself: from then on Back works.
    await expect(inside.locator("[data-wallet-cta]"), href).toBeVisible();
    await expect(page, href).toHaveURL(/\/activity$/);
    // The keyboard is in the popup, not on the page behind it.
    expect(await page.evaluate(() => !!document.activeElement?.closest("dialog")), href).toBe(true);
    await leave[index]();
    await expect(dialog, href).toHaveCount(0);
    await expect(link, href).toBeFocused();
    await expect(page, href).toHaveURL(/\/activity$/);
  }
});

test("the amount and Continue are there at once, in the person's own money, and nothing in a popup scrolls", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!, { salapi_currency: "id", salapi_locale: "vi" });
  await openActivity(page);
  const { dialog, inside } = moneyPopup(page);
  for (const [width, height] of [[1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    for (const href of ["/send", "/topup", "/withdraw", "/topup?cur=php", "/topup?cur=usdc", "/withdraw?cur=usdc"]) {
      await (await pageLink(page, href)).click();
      await expect(inside.locator("aside[data-web-only]"), `${href} at ${width}x${height}`).toBeVisible();
      if (href !== "/topup?cur=usdc") await expect(inside.locator("[data-wallet-cta]")).toBeVisible();
      if (href === "/topup") {
        await expect(inside.locator("section:has(> img + strong)")).toContainText("IDR");
        await expect(inside.locator("#ramp-amount")).toHaveValue("50.000");
        await expect(inside.locator("[data-wallet-cta] button")).toBeEnabled();
        // The card follows what is typed.
        await inside.locator("#ramp-amount").fill("90000");
        await expect(inside.locator("aside[data-web-only]").getByRole("img", { name: "90.000", exact: true })).toBeVisible();
      }
      if (href === "/withdraw?cur=usdc") {
        // This server has no wallets to read first; the answer to Retry is the form as a person with USDC sees it.
        await inside.getByRole("button", { name: "Thử lại" }).click();
        await expect(inside.locator("#usdc-withdraw-address")).toBeEnabled();
      }
      const over = await inside.locator("main.sl-main").evaluate(main => [main.scrollHeight - main.clientHeight, main.scrollWidth - main.clientWidth]);
      expect(over, `${href} at ${width}x${height}`).toEqual([0, 0]);
      // Close is never over the frame's own buttons.
      const close = (await dialog.getByRole("button").first().boundingBox())!, last = inside.locator("ol[data-web-only] > li").last(), steps = await last.count() ? await last.boundingBox() : null;
      if (steps) expect(steps.x + steps.width <= close.x || steps.y + steps.height <= close.y, `${href} at ${width}x${height}`).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  }
});

test("Send: closing is refused while the money is on its way; after the receipt the page behind reads again, and Close works", async ({ page, baseURL }) => {
  const server = await webMoney(page, baseURL!);
  await openActivity(page);
  const reads = readsBehind(page);
  await (await pageLink(page, "/send?to=rina")).click();
  const { dialog, inside } = moneyPopup(page), close = dialog.getByRole("button", { name: "Close", exact: true });
  await expect(inside.locator("[data-wallet-cta]")).toBeVisible();
  await inside.getByLabel("Amount · USD", { exact: true }).fill("5");
  await inside.getByRole("button", { name: "Review transfer", exact: true }).click();
  let arrived!: () => void;
  server.hold = new Promise<void>(resolve => { arrived = resolve; });
  await inside.locator("[data-ready]:not(dialog)").getByRole("button", { name: "Send", exact: true }).click();
  await expect(close).toBeDisabled();
  expect(server.calls).toEqual(["confirmUsernameSend"]);
  for (const _ of [1, 2]) await page.keyboard.press("Escape");
  await page.mouse.click(8, 450);
  await expect(dialog).toBeVisible();
  expect(reads()).toBe(0);
  arrived();
  await expect(inside.locator('[data-wallet-receipt="success"]')).toBeVisible();
  await expect.poll(reads).toBeGreaterThan(0);
  await expect(close).toBeEnabled();
  await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/activity$/);
});

test("Withdraw: the approval locks the popup, the running order does not, and it is found again from Withdraw", async ({ page, baseURL }) => {
  const server = await webMoney(page, baseURL!);
  await openActivity(page);
  const reads = readsBehind(page);
  await (await pageLink(page, "/withdraw")).click();
  const { dialog, inside } = moneyPopup(page), close = dialog.getByRole("button", { name: "Close", exact: true }).first();
  await expect(inside.locator("[data-wallet-cta]")).toBeVisible();
  await inside.getByRole("button", { name: "$5", exact: true }).click();
  await inside.getByRole("button", { name: "Continue", exact: true }).click();
  let arrived!: () => void;
  server.hold = new Promise<void>(resolve => { arrived = resolve; });
  await inside.locator("dialog[data-ready]").getByRole("button", { name: "Approve and send" }).click();
  await expect(close).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect(reads()).toBe(0);
  arrived();
  await expect(inside.locator("[data-ramp-order=sending] aside[data-web-only]")).toContainText("Testnet simulation");
  await expect.poll(reads).toBeGreaterThan(0);
  await expect(close).toBeEnabled();
  await close.click();
  await expect(dialog).toHaveCount(0);
  await (await pageLink(page, "/withdraw")).click();
  await inside.locator("[data-ramp-open]").getByRole("button", { name: "View status" }).click();
  await expect(inside.locator("[data-ramp-order]")).toBeVisible();
  server.order = rampOrder("withdraw", "done", { transactionHash: "ab".repeat(32) });
  await expect(inside.getByRole("heading", { name: "Your withdrawal is done" })).toBeVisible();
  expect(server.calls.filter(name => name === "confirmRampWithdraw")).toHaveLength(1);
});

test("another page the flow opens leaves the popup for the window", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!);
  await openActivity(page);
  // Receive asks a guest of this server to sign in.
  await (await pageLink(page, "/receive")).click();
  const { dialog, inside } = moneyPopup(page);
  await inside.locator('a[href^="/signin"]').click();
  await expect(page).toHaveURL(/\/signin\?next=%2Freceive$/);
  await expect(dialog).toHaveCount(0);
});

test("a modifier click opens a tab, a typed address the page with a currency chosen, and `next` keeps its own page", async ({ page, baseURL, context }) => {
  await webMoney(page, baseURL!);
  await openActivity(page);
  const { dialog } = moneyPopup(page), link = await pageLink(page, "/topup");
  const [tab] = await Promise.all([context.waitForEvent("page"), link.click({ modifiers: ["ControlOrMeta"] })]);
  await expect(tab).toHaveURL(/\/topup$/);
  await expect(dialog).toHaveCount(0);
  await expect(tab.locator("#ramp-amount")).toBeVisible();
  await expect(tab.getByRole("button", { name: "Continue", exact: true })).toBeEnabled();
  await tab.getByRole("button", { name: "Change", exact: true }).click();
  await expect(tab.getByRole("radio")).toHaveCount(7);
  await tab.close();
  await (await pageLink(page, "/topup?next=%2Fdonate%2Fv2-90001")).click();
  await expect(page).toHaveURL(/\/topup\?next=/);
  await expect(dialog).toHaveCount(0);
});

for (const [name, cookies, use] of [["a phone", {}, { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } }],
  ["the phone version on a computer", { salapi_view: "app" }, {}]] as const) test.describe(name, () => {
  test.use(use);
  test("goes to the page, where the currencies come first", async ({ page, baseURL }) => {
    await webMoney(page, baseURL!, cookies);
    await openActivity(page);
    await (await pageLink(page, "/topup")).click();
    await expect(page).toHaveURL(/\/topup$/);
    await expect(page.getByRole("radio")).toHaveCount(7);
    await expect(page.getByTestId("web-money")).toHaveCount(0);
  });
});

test("Dark: the share card at $0 keeps its dark drawing on white", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!, { "salapi-theme": "dark" });
  await page.goto("/send");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const drawn = (selector: string) => page.locator(selector).first().evaluate(image => getComputedStyle(image).content);
  expect(await drawn('aside img[src*="doodle-coins"]')).toBe("normal");
});
