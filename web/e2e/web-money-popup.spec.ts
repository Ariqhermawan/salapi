import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { moneyPopup, otherWallet, pageLink, rampOrder, webMoney } from "./web-money";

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
  const { dialog, inside } = moneyPopup(page), reads = readsBehind(page);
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
    const before = reads();
    await leave[index]();
    await expect(dialog, href).toHaveCount(0);
    // Whatever was done in it (USDC turned on, for one) shows on the page behind.
    await expect.poll(reads, href).toBeGreaterThan(before);
    await expect(link, href).toBeFocused();
    await expect(page, href).toHaveURL(/\/activity$/);
  }
});

test("the amount and Continue are there at once, in the person's own money, and nothing in a popup scrolls", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await webMoney(page, baseURL!, { salapi_currency: "id", salapi_locale: "vi" });
  await openActivity(page);
  const { dialog, inside } = moneyPopup(page);
  for (const [width, height] of [[1024, 768], [1280, 720], [1366, 600], [1440, 900], [1920, 1080]]) {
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
      const over = () => inside.locator("main.sl-main").evaluate(main => [main.scrollHeight - main.clientHeight, main.scrollWidth - main.clientWidth]);
      await expect.poll(over, `${href} at ${width}x${height}`).toEqual([0, 0]);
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

/** The USDC form of Withdraw, filled in and confirmed. */
async function withdrawUsdc(at: FrameLocator | Page) {
  // The server of these tests has no wallets to read first; Retry reads the faked one. (next dev reads twice by itself.)
  await at.getByRole("button", { name: "Retry", exact: true }).click();
  await at.locator("#usdc-withdraw-address").fill(otherWallet);
  await at.locator("#usdc-withdraw-amount").fill("5");
  await at.getByRole("button", { name: "Continue", exact: true }).click();
  await at.locator("dialog[data-ready]").getByRole("button", { name: "Withdraw", exact: true }).click();
}

test("USDC: a withdrawal whose answer is lost is found again, from the popup and the page, and is never sent twice", async ({ page, baseURL }) => {
  const server = await webMoney(page, baseURL!);
  Object.assign(server, { lost: true, becomes: "unknown" });
  await openActivity(page);
  const reads = readsBehind(page), { dialog, inside } = moneyPopup(page), unknown = "Withdrawal status unknown";
  await (await pageLink(page, "/withdraw?cur=usdc")).click();
  await withdrawUsdc(inside);
  await expect(inside.getByRole("heading", { name: unknown })).toBeVisible();
  await expect.poll(reads, "the page behind reads again: it may have left").toBeGreaterThan(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(dialog).toHaveCount(0);
  // Withdraw itself, which opens on the person's own currency, and the full page after a reload.
  await (await pageLink(page, "/withdraw")).click();
  await expect(inside.getByRole("heading", { name: unknown })).toBeVisible();
  await expect(inside.locator("#usdc-withdraw-amount, #ramp-amount")).toHaveCount(0);
  await page.goto("/withdraw");
  await expect(page.getByRole("heading", { name: unknown })).toBeVisible();
  await expect(page.getByText("Do not send it again")).toBeVisible();
  await page.getByRole("button", { name: "Check again", exact: true }).click();
  await expect(page.getByRole("heading", { name: unknown })).toBeVisible();
  await expect(page.locator("[data-wallet-receipt]"), "no receipt before Testnet confirmed it").toHaveCount(0);
  server.withdrawal = "landed";
  await page.getByRole("button", { name: "Check again", exact: true }).click();
  await expect(page.locator('[data-wallet-receipt="success"]')).toContainText("$5.00");
  await page.goto("/withdraw?cur=usdc");
  await expect(page.locator("#usdc-withdraw-amount")).toBeVisible();
  expect(server.calls).toEqual(["confirmWalletUsdcWithdrawal"]);
});

test("USDC: a withdrawal that did not land unlocks the form, and says that nothing was sent", async ({ page, baseURL }) => {
  const server = await webMoney(page, baseURL!);
  // The tab is gone before any answer: only what it kept before Confirm leads back.
  Object.assign(server, { hold: new Promise(() => {}), becomes: "nothing" });
  await page.goto("/withdraw?cur=usdc");
  await withdrawUsdc(page);
  await expect.poll(() => server.calls).toEqual(["confirmWalletUsdcWithdrawal"]);
  const again = await page.context().newPage();
  await page.close();
  await again.goto("/withdraw?cur=usdc");
  await expect(again.getByText("Nothing was sent, so you can try again.")).toBeVisible();
  await again.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(again.locator("#usdc-withdraw-amount")).toBeVisible();
  await again.reload();
  await expect(again.locator("#usdc-withdraw-amount")).toBeVisible();
});

for (const [kind, first] of [["withdraw", "Withdraw"], ["topup", "Add money"]] as const) {
  test(`${first}: "Change" and Back on USDC show the currencies at once`, async ({ page, baseURL }) => {
    await webMoney(page, baseURL!);
    await openActivity(page);
    const { inside } = moneyPopup(page);
    await (await pageLink(page, `/${kind}`)).click();
    await expect(inside.locator("[data-wallet-cta]")).toBeVisible();
    for (const name of ["Change", "Back"]) {
      if (name === "Change") await inside.getByRole("button", { name, exact: true }).click();
      await inside.getByRole("radio").filter({ hasText: "USDC" }).click();
      await expect(inside.getByText("Stellar network only", { exact: false }).or(inside.getByText("From another wallet", { exact: true })).first()).toBeVisible();
      await inside.getByRole("button", { name, exact: true }).click();
      await expect(inside.getByRole("radio")).toHaveCount(7);
    }
    await inside.getByRole("radio").filter({ hasText: "PHP" }).click();
    await expect(inside.locator("#ramp-amount")).toBeVisible();
  });
}

test("Withdraw in US dollars is an estimate until the partner answered", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!);
  await page.goto("/withdraw?cur=usd");
  await expect(page.locator("[data-wallet-cta]")).toBeVisible();
  const got = (at: Locator, name: string) => at.getByRole("img", { name, exact: true });
  await page.getByRole("button", { name: "$5", exact: true }).click();
  await expect(got(page.locator("aside[data-web-only]"), "≈ 4.50")).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(got(page.locator("dialog[data-ready]"), "4.50")).toBeVisible();
});

test("a window made narrower keeps Close in reach, and the amount and the review of the full page", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!);
  await openActivity(page);
  const { dialog, inside } = moneyPopup(page), close = dialog.getByRole("button", { name: "Close", exact: true }).first();
  for (const href of ["/withdraw", "/send?to=rina", "/receive"] as const) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await (await pageLink(page, href)).click();
    await expect(inside.locator("[data-wallet-cta]")).toBeVisible();
    for (const width of [1000, 910, 800, 640]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(close).toBeInViewport({ ratio: 1 });
      // Never over what the frame's own header holds.
      const at = (await close.boundingBox())!, right = inside.locator("header button, header a").last(), own = (await right.boundingBox())!;
      expect(own.x + own.width <= at.x || own.y >= at.y + at.height, `${href} at ${width}`).toBe(true);
    }
    await close.click();
    await expect(dialog).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/withdraw");
  await expect(page.locator("[data-wallet-cta]")).toBeVisible();
  await page.locator("#ramp-amount").fill("7");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const review = page.locator("dialog[data-ready]");
  await expect(review).toBeVisible();
  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(review).toBeVisible();
    await expect(page.locator("#ramp-amount")).toHaveValue("7");
  }
});

test("a double click on a link opens the popup and leaves it open", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!);
  await openActivity(page);
  const { dialog, inside } = moneyPopup(page), link = await pageLink(page, "/withdraw");
  // Outside the popup, as a row of a list can be: the second click then lands beside it.
  await link.evaluate(node => { node.style.left = "20px"; });
  await link.dblclick();
  await expect(inside.locator("[data-wallet-cta]")).toBeVisible();
  await expect(dialog).toBeVisible();
});

test("the browser's Back after a popup goes to the page before, however far the flow went", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!);
  await page.goto("/privacy");
  await openActivity(page);
  const { dialog, inside } = moneyPopup(page);
  await (await pageLink(page, "/topup?cur=usdc")).click();
  // A click before the frame's own code runs does nothing.
  await expect(async () => {
    await inside.getByRole("button", { name: /Testnet faucet/ }).click({ timeout: 500 });
    await expect(inside.locator("[data-faucet-screen]")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/privacy$/);
  // The same when the flow opens another page: one Back for that page, one for this one.
  await openActivity(page);
  await (await pageLink(page, "/receive")).click();
  await inside.locator('a[href^="/signin"]').click();
  await expect(page).toHaveURL(/\/signin\?next=/);
  await page.goBack();
  await expect(page).toHaveURL(/\/activity$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/privacy$/);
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

test.describe("a phone with a withdrawal confirmed on another device", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test("finds it when Withdraw opens", async ({ page, baseURL }) => {
    const server = await webMoney(page, baseURL!, { salapi_view: "app" });
    server.withdrawal = "unknown";
    await page.goto("/withdraw");
    await expect(page.getByRole("heading", { name: "Withdrawal status unknown" })).toBeVisible();
  });
});

test("Dark: the share card at $0 keeps its dark drawing on white", async ({ page, baseURL }) => {
  await webMoney(page, baseURL!, { "salapi-theme": "dark" });
  await page.goto("/send");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const drawn = (selector: string) => page.locator(selector).first().evaluate(image => getComputedStyle(image).content);
  expect(await drawn('aside img[src*="doodle-coins"]')).toBe("normal");
});
