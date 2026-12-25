import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openDonate, readyBar, sheetBack } from "./helpers";

// Send when the connection drops, on a phone. Every Server Action is mocked: nothing is signed or sent.
const address = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND", sender = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const intentId = "11111111-1111-4111-8111-111111111111", KEY = "salapi:testnet:unresolved-send:v1";
const unknown = { ok: false, pending: true, hash: null, error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." };
const unsent = { ok: false, unsent: true, error: "The connection dropped before this transfer was sent. Nothing left your wallet. Review it again to send it." };

test.use({ viewport: { width: 360, height: 740 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The balance harness runs only on a local dev or CI server");
});

/** /send with an amount and a person. `answers.check` is what the server says about a send whose answer was lost. */
async function send(page: Page, baseURL: string, prepared?: unknown) {
  await page.context().addCookies([["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_e2e_balance", "110000000:10000000"], ["salapi_e2e_usdc", "250000000"]]
    .map(([name, value]) => ({ name, value, url: baseURL })));
  const manifest = JSON.parse(readFileSync(process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!, "utf8")) as { node: Record<string, { exportedName: string }> };
  const answers: { check: unknown } = { check: unknown }, calls: [string, unknown[]][] = [];
  const count = (name: string) => calls.filter(([each]) => each === name).length;
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url()), action = request.headers()["next-action"];
    if (url.pathname === "/api/market-prices") return route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } });
    if (url.pathname === "/api/transfers/recipient-identity") return route.fulfill({ json: { ok: true, username: "budi", address, handle: "budi", photoUrl: null } });
    if (url.pathname === "/api/transfers/recipient-suggestions") return route.fulfill({ json: { ok: true, suggestions: [{ username: "budi", wallet: address }] } });
    if (request.method() !== "POST" || !action) return route.fallback();
    const name = manifest.node[action]?.exportedName ?? "unknown", args = JSON.parse(request.postData() ?? "[]") as unknown[];
    calls.push([name, args]);
    if (name === "confirmUsernameSend") return route.abort("internetdisconnected");
    const result = name === "myHandle" ? "rina_p" : name === "checkSendReceipt" ? answers.check : name === "lookupRecipient" ? { ok: true, username: "budi", address }
      : name === "prepareUsernameSend" ? prepared ?? { ok: true, asset: "USDC", intentId, sender, username: args[0], recipient: args[2], amountUnits: "50000000", feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" }
        : name === "cancelUsernameSend" ? { ok: true } : name.startsWith("cause") ? { ok: true, available: true, signedIn: true, pending: null } : null;
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  await openDonate(page, "/send"); // until React has it, as for Donate: the page holds the field twice for a moment
  const amount = page.locator("#send-amount"), review = page.getByRole("button", { name: "Review transfer", exact: true });
  await amount.fill("5");
  return { answers, calls, count, amount, review, sheet: page.locator("dialog[open]:not([role=alertdialog])"),
    person: async () => { await page.locator("#send-recipient").fill("budi"); await expect(review).toBeEnabled(); },
    marker: () => page.evaluate(key => sessionStorage.getItem(key), KEY) };
}

test("a Send whose answer was lost asks about that very review, and unlocks once the server says nothing was sent", async ({ page, baseURL }) => {
  const f = await send(page, baseURL!);
  await f.person();
  await f.review.click();
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  // The server cannot tell yet: locked, with a way to ask again.
  const check = page.getByRole("button", { name: "Check submitted transaction" });
  await expect(check).toBeEnabled();
  expect(await f.marker()).toBe(`unknown:${intentId}`);
  expect(f.calls.filter(([name]) => name === "checkSendReceipt").map(([, args]) => args)).toEqual([[intentId]]);
  await expect(f.review).toHaveCount(0);
  // Send opened again asks by itself. Nothing was submitted, so the form is there again.
  f.answers.check = unsent;
  await page.goto("/send");
  await expect(f.amount).toBeVisible();
  await expect(page.locator("#app-content")).toContainText("Nothing left your wallet.");
  expect(await f.marker()).toBeNull();
  expect(f.count("confirmUsernameSend")).toBe(1);
});

// 25 Dec 2026: an error with a wallet address in it made Send 592 px wide on a 360 px phone.
test("a long word in an error never makes Send wider than the phone", async ({ page, baseURL }) => {
  const f = await send(page, baseURL!, { ok: false, error: `Refused for ${sender}` });
  await f.person();
  await f.review.click();
  await expect(page.locator("#app-content").getByRole("alert")).toContainText(sender);
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector("#app-content")!.scrollWidth))).toBe(360);
});

// The next person in this tab read "Nothing left your wallet", and the first one's check was gone with it.
test("somebody else who signs in gets the form and a word about the other account, and the first one gets the check back", async ({ page, baseURL }) => {
  const f = await send(page, baseURL!), check = page.getByRole("button", { name: "Check submitted transaction" }), body = page.locator("#app-content");
  await f.person();
  await f.review.click();
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(check).toBeEnabled();
  f.answers.check = { ok: false, foreign: true, error: "This transfer was started from another account. Sign in with that account to check it." };
  await page.goto("/send");
  await expect(body).toContainText("This transfer was started from another account.");
  await expect(body).not.toContainText("Nothing left your wallet");
  await f.amount.fill("5");
  await f.person();
  expect(await f.marker()).toBe(`unknown:${intentId}`);
  f.answers.check = unknown;
  await page.goto("/send");
  await expect(check).toBeEnabled();
  await expect(f.review).toHaveCount(0);
  expect(f.calls.filter(([name]) => name === "checkSendReceipt").map(([, args]) => args)).toEqual([[intentId], [intentId], [intentId]]);
  expect(f.count("confirmUsernameSend")).toBe(1);
});

test("the marker of an earlier version, which names no transfer, asks by itself, has a button to ask again, and unlocks", async ({ page, baseURL }) => {
  const f = await send(page, baseURL!), check = page.getByRole("button", { name: "Check submitted transaction" });
  await page.evaluate(key => sessionStorage.setItem(key, "unknown"), KEY);
  await page.goto("/send");
  await expect(check).toBeEnabled();
  await expect(f.review).toHaveCount(0);
  expect(await f.marker()).toBe("unknown");
  f.answers.check = { ok: false, error: "No transfer from this wallet is still on its way. Check your wallet history before you send it again." };
  await check.click();
  await expect(f.amount).toBeVisible();
  await expect(page.locator("#app-content")).toContainText("Check your wallet history before you send it again.");
  expect(await f.marker()).toBeNull();
  expect(f.calls.filter(([name]) => name === "checkSendReceipt").map(([, args]) => args)).toEqual([[null], [null]]);
});

for (const locale of ["tl", "id"]) test(`on a short phone what the check says is above the button, in ${locale}`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
  const f = await send(page, baseURL!);
  await page.evaluate(([key, id]) => sessionStorage.setItem(key, `unknown:${id}`), [KEY, intentId]);
  f.answers.check = unsent;
  await page.goto("/send");
  const said = page.locator("#app-content [role=alert]").last(), bar = page.locator("[data-wallet-cta]");
  await expect(said).toContainText(locale === "tl" ? "Walang nabawas sa wallet mo" : "Tidak ada uang yang keluar");
  await expect.poll(async () => { const [text, button] = [await said.boundingBox(), await bar.boundingBox()]; return text!.y + text!.height <= button!.y; }).toBe(true);
});

test("offline over a cause's own sheet: Tab stays on the offline screen, and Escape and Enter reach nothing under it", async ({ page, context, baseURL }) => {
  // An iPhone, whose Back is a step in the history: the sheet stands again on one of its own.
  await page.addInitScript(() => { delete (window as { CloseWatcher?: unknown }).CloseWatcher; });
  const f = await send(page, baseURL!);
  await openDonate(page, "/donate/v3-90001");
  const amount = page.getByTestId("cause-v2-donation-amount"), sheet = page.locator("[data-cause-sheet]"), offline = page.getByTestId("offline-overlay");
  await amount.fill("25");
  f.calls.length = 0;
  const reached = () => page.evaluate(() => { const at = document.activeElement; return !!at && at !== document.body && !at.closest("[data-testid=offline-overlay]"); });
  await context.setOffline(true);
  await expect(offline).toBeVisible();
  for (let time = 0; time < 4; time++) { await page.keyboard.press("Tab"); expect(await reached()).toBe(false); }
  await context.setOffline(false);
  await expect(offline).toHaveCount(0);
  await expect(amount).toHaveValue("25");
  await page.getByTestId("cause-v2-donate-fees").locator("button[aria-haspopup=dialog]").first().click();
  await expect(sheet).toBeVisible();
  await context.setOffline(true);
  await expect(offline).toBeVisible();
  for (let time = 0; time < 3; time++) {
    await page.keyboard.press("Tab"); expect(await reached()).toBe(false);
    await page.keyboard.press("Escape"); await expect(offline).toBeVisible();
  }
  for (let time = 0; time < 2; time++) {
    await sheetBack(page);
    await page.waitForTimeout(80); // nothing changes on screen for a press that must do nothing
    await expect(sheet).toHaveCount(1);
  }
  await context.setOffline(false);
  await expect(offline).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(amount).toHaveValue("25");
  await sheetBack(page);
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/donate\/v3-90001/);
  expect(f.calls.filter(([name]) => /Donat/.test(name))).toEqual([]);
});

test("the offline screen covers the open review, which is there unchanged when the connection is back", async ({ page, context, baseURL }) => {
  const f = await send(page, baseURL!);
  await f.person();
  await f.review.click();
  const button = readyBar(page).getByRole("button", { name: "Send", exact: true });
  await expect(button).toBeVisible();
  const words = await f.sheet.innerText(), box = (await button.boundingBox())!;
  await context.setOffline(true);
  const offline = page.getByTestId("offline-overlay");
  await expect(offline).toBeVisible();
  const cover = (await offline.boundingBox())!;
  expect([cover.x, cover.y, cover.width, cover.height].map(Math.round)).toEqual([0, 0, 360, 740]);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  // Escape is Back to a dialog; Chrome closes one on the second in a row, whatever the page says.
  for (let time = 0; time < 4; time++) {
    await page.keyboard.press("Escape");
    await expect(offline).toBeVisible();
  }
  await context.setOffline(false);
  await expect(offline).toHaveCount(0);
  expect(await f.sheet.innerText()).toBe(words);
  expect(f.count("confirmUsernameSend") + f.count("cancelUsernameSend")).toBe(0);
  expect(await f.marker()).toBeNull();
});

test("Enter in the amount opens the review once the button is on, and never sends", async ({ page, baseURL }) => {
  const f = await send(page, baseURL!);
  await expect(f.amount).toHaveAttribute("enterkeyhint", "go");
  await f.amount.press("Enter");
  await f.person();
  expect(f.count("prepareUsernameSend")).toBe(0);
  await f.amount.focus();
  await page.keyboard.down("Enter");
  await expect(f.sheet).toBeVisible();
  // The key held down goes on into the review.
  for (let time = 0; time < 5; time++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  expect(f.count("prepareUsernameSend")).toBe(1);
  expect(f.count("confirmUsernameSend")).toBe(0);
});
