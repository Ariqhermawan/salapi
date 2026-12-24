import { readFileSync } from "node:fs";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { REFERRAL_HIDDEN } from "../lib/referral";
import { readyBar } from "./helpers";

// Send success → Share opens the transfer poster sheet. Every Server Action is intercepted, so no transfer is
// submitted, no account is read and no invite code is created; the fixture is not on-chain proof.
const recipientAddress = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";
const senderAddress = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const intentId = "33333333-3333-4333-8333-333333333333";
const successHash = "d".repeat(64);

type Shared = { files: { name: string; type: string; size: number }[]; text?: string; url?: string };
type Recorded = { clipboard: string[]; shared: Shared[] };

function actionNames() {
  const manifestPath = process.env.E2E_SERVER_ACTION_MANIFEST ?? ".next/server/server-reference-manifest.json";
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

async function sendAndOpenShare(page: Page, inviteCode: string | null) {
  const actions = actionNames();
  const calls = { invite: 0, unexpected: [] as string[] };
  // The phone's share sheet and clipboard are recorded, never opened.
  await page.addInitScript(() => {
    const recorded = { clipboard: [] as string[], shared: [] as unknown[] };
    (window as unknown as { recorded: typeof recorded }).recorded = recorded;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { recorded.clipboard.push(text); } } });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: (data: { files?: File[] }) => Array.isArray(data?.files) });
    Object.defineProperty(navigator, "share", { configurable: true, value: async (data: { files?: File[]; text?: string; url?: string }) => {
      recorded.shared.push({ files: (data.files ?? []).map(file => ({ name: file.name, type: file.type, size: file.size })), text: data.text, url: data.url });
    } });
  });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/market-prices") {
      const fetchedAt = Math.floor(Date.now() / 1000);
      return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt, assets: {
        xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: fetchedAt },
        usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: fetchedAt },
      } } });
    }
    if (url.pathname === "/api/transfers/recipient-identity")
      return route.fulfill({ json: { ok: true, username: "imam", address: recipientAddress, handle: "imam", photoUrl: null } });
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const name = actions.get(request.headers()["next-action"]);
    const args = JSON.parse(request.postData() ?? "[]") as unknown[];
    let result: unknown = null;
    if (name === "myHandle") result = "ariqhermawan";
    // D4: Send asks on mount for an unresolved server receipt; none in these fixtures.
    else if (name === "unresolvedSendReceipt") result = null;
    else if (name === "lookupRecipient") result = { ok: true, username: "imam", address: recipientAddress };
    else if (name === "prepareUsernameSend") result = {
      ok: true, intentId, sender: senderAddress, username: "imam", recipient: recipientAddress,
      amountStroops: args[1], feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z",
    };
    else if (name === "confirmUsernameSend") result = { ok: true, to: recipientAddress, hash: successHash,
      link: `https://stellar.expert/explorer/testnet/tx/${successHash}`, amountStroops: "800000000" };
    else if (name === "cancelUsernameSend") result = { ok: true };
    else if (name === "ownInviteCode") { calls.invite++; result = inviteCode; }
    else calls.unexpected.push(name ?? "unknown");
    return route.fulfill({ status: 200, contentType: "text/x-component; charset=utf-8",
      body: `0:{"a":"$@1","f":"","b":"send-share-fixture"}\n1:${JSON.stringify(result)}\n` });
  });

  const freshQuote = page.waitForResponse(response => new URL(response.url()).pathname === "/api/market-prices");
  await page.goto("/send", { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await freshQuote;
  await main.getByLabel("Amount · USD", { exact: true }).fill("10");
  await main.getByLabel("To", { exact: true }).fill("imam");
  const review = page.getByRole("button", { name: "Review transfer", exact: true });
  await expect(review).toBeEnabled();
  await review.click();
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(main.getByRole("status")).toContainText("You sent $10 to @imam");
  // Share sits in the receipt's pinned bar on the phone layer, outside #app-content.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Share" });
  await expect(sheet).toBeVisible();
  const poster = sheet.getByRole("img", { name: "The poster to share" });
  await expect(poster).toBeVisible();
  return { calls, sheet, poster };
}

const recorded = (page: Page) => page.evaluate(() => (window as unknown as { recorded: Recorded }).recorded);
const leaks = new RegExp(`${recipientAddress}|${senderAddress}|${successHash}|stellar\\.expert|/tx/|/activity/|/send/success`);

// The sender's invite link, or the app's address while inviting is hidden (lib/referral.ts): then no code is read.
const LINK = REFERRAL_HIDDEN ? "https://salapi.app" : "https://salapi.app/r/C0FFEE42";

test("Share after a mocked Send success opens the transfer poster with Download, Share and the sender's link", async ({ page }, testInfo: TestInfo) => {
  const { calls, sheet, poster } = await sendAndOpenShare(page, "C0FFEE42");
  // The story poster: 9:16 at 1080 × 1920, drawn in the browser.
  expect(await poster.evaluate(image => [(image as HTMLImageElement).naturalWidth, (image as HTMLImageElement).naturalHeight])).toEqual([1080, 1920]);
  await expect(sheet.getByRole("button", { name: "Download", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("send-share-poster-sheet.png") });

  await sheet.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect.poll(async () => (await recorded(page)).clipboard).toEqual([LINK]);
  await sheet.getByRole("button", { name: "Share", exact: true }).click();
  await expect.poll(async () => (await recorded(page)).shared.length).toBe(1);
  const [shared] = (await recorded(page)).shared;
  expect(shared.files).toEqual([{ name: "salapi-sent.png", type: "image/png", size: expect.any(Number) }]);
  expect(shared.files[0].size).toBeGreaterThan(10_000);
  expect(shared.text).toBe(`You sent $10.00 to @imam on Salapi\n${LINK}`);
  expect(JSON.stringify(await recorded(page))).not.toMatch(leaks);
  expect(calls.invite).toBe(REFERRAL_HIDDEN ? 0 : 1);
  expect(calls.unexpected).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
});

test("without an invite code the shared link is the app's address, never a receipt page", async ({ page }) => {
  const { calls, sheet } = await sendAndOpenShare(page, null);
  await sheet.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect.poll(async () => (await recorded(page)).clipboard).toEqual(["https://salapi.app"]);
  await sheet.getByRole("button", { name: "Share", exact: true }).click();
  await expect.poll(async () => (await recorded(page)).shared.length).toBe(1);
  expect((await recorded(page)).shared[0].text).toBe("You sent $10.00 to @imam on Salapi\nhttps://salapi.app");
  expect(JSON.stringify(await recorded(page))).not.toMatch(leaks);
  expect(calls.unexpected).toEqual([]);
});
