import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readyBar } from "./helpers";

// Finishing a flow must leave none of its steps behind Back (prototype: `replace: true` at every hand-off,
// `comeBack`, `useBack`). Each test opens the flow from an entry screen with client navigations, finishes it, then
// checks both the in-app Back and the browser's own Back. Server Actions are mocked; nothing is signed or sent.
const hash = "c".repeat(64);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
const entry = "/qa-cause-v1-detail?surface=entry";

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** Answers the named Server Actions; any other action gets an error result, never a real write. */
async function mockActions(page: Page, answers: Record<string, unknown>) {
  const calls: string[] = [];
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    calls.push(name);
    const result = Object.hasOwn(answers, name) ? answers[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return calls;
}

const donateAnswers = {
  causeV1SignedInState: { ok: true, available: true, signedIn: true },
  causeV2IsOrganizer: { ok: true, owner: false },
  // A donation of this wallet is already confirming, so Amount hands over to Success by replacing itself.
  causeV2ReadPendingOperation: { ok: true, pending: { transactionHash: hash, link } },
  causeV2CheckOperation: { ok: true, hash, link, receipt: { campaignId: "90001", action: "donate", transactionHash: hash, amountUsd: "10.00",
    grossStroops: "400000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", netStroops: "372000000" } },
  myHandle: "rina_p",
};

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The flow harness runs only on a local dev or CI server");
  await page.setViewportSize({ width: 390, height: 844 });
});

for (const how of ["in-app Back", "browser Back"] as const) {
  test(`donate from a cause: Done ends on the cause, then ${how} returns to the entry screen`, async ({ page }) => {
    await mockActions(page, donateAnswers);
    await page.goto(entry);
    await page.getByRole("link", { name: "Open the harness cause" }).click();
    await expect(page).toHaveURL(/\/cause\/v2-90001$/);
    await page.getByTestId("cause-v2-donate").click();
    await expect(page).toHaveURL(new RegExp(`/donate/v2-90001/success\\?tx=${hash}$`));
    await page.getByTestId("cause-v2-donation-done").click();
    await expect(page).toHaveURL(/\/cause\/v2-90001$/);
    if (how === "in-app Back") await page.locator("[data-cause-floating-header]").getByRole("button", { name: "Back" }).click();
    else await page.goBack();
    await expect(page).toHaveURL(/surface=entry$/);
    await expect(page.getByTestId("flow-entry")).toBeVisible();
  });
}

test("donate opened straight from the entry screen ends on the cause; Back returns to the entry, not to Donate", async ({ page }) => {
  await mockActions(page, donateAnswers);
  await page.goto(entry);
  await page.getByRole("link", { name: "Donate to the harness cause" }).click();
  await expect(page).toHaveURL(/\/donate\/v2-90001\/success\?tx=/);
  await page.getByTestId("cause-v2-donation-done").click();
  await expect(page).toHaveURL(/\/cause\/v2-90001$/);
  await page.goBack();
  await expect(page).toHaveURL(/surface=entry$/);
});

async function sendFixture(page: Page) {
  const recipient = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";
  let preparedAmount = "";
  await page.route("**/api/market-prices", route => {
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
      xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187 }, updatedAt: now },
      usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } } });
  });
  await page.route("**/api/transfers/recipient-identity*", route => {
    const username = new URL(route.request().url()).searchParams.get("username");
    return route.fulfill({ json: { ok: true, username, address: recipient, handle: username, photoUrl: null } });
  });
  await page.route("**/api/transfers/recipient-suggestions*", route => {
    const prefix = new URL(route.request().url()).searchParams.get("prefix") ?? "";
    return route.fulfill({ json: { ok: true, suggestions: prefix.length >= 3 ? [{ username: prefix, wallet: recipient }] : [] } });
  });
  // Registered last, so it answers Server Actions first (Playwright runs the newest matching route first).
  const names = actionNames();
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = names.get(request.headers()["next-action"]) ?? "unknown";
    const args = JSON.parse(request.postData() ?? "[]");
    let result: unknown = { ok: false, error: `Unexpected Server Action ${name}` };
    if (name === "myHandle") result = "rina_p";
    // D4: Send asks on mount for an unresolved server receipt; none in these fixtures.
    else if (name === "unresolvedSendReceipt") result = null;
    else if (name === "lookupRecipient") result = { ok: true, username: args[0], address: recipient };
    else if (name === "prepareUsernameSend") {
      preparedAmount = args[1];
      result = { ok: true, intentId: "11111111-1111-4111-8111-111111111111", sender: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
        username: args[0], recipient: args[2], amountStroops: args[1], feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
    } else if (name === "confirmUsernameSend") result = { ok: true, to: recipient, hash, link, amountStroops: preparedAmount };
    else if (name === "cancelUsernameSend") result = { ok: true };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
}

for (const how of ["Done", "browser Back"] as const) {
  test(`send: after the receipt, ${how} returns to the screen Send was opened from`, async ({ page }) => {
    await sendFixture(page);
    await page.goto(entry);
    await page.getByRole("link", { name: "Send money" }).click();
    await expect(page).toHaveURL(/\/send$/);
    const main = page.locator("#app-content");
    await main.getByLabel("Amount · USD", { exact: true }).fill("1.00");
    await main.getByLabel("To", { exact: true }).fill("imam");
    await page.getByRole("button", { name: "Review transfer", exact: true }).click();
    await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
    const receipt = main.getByRole("article", { name: "Transfer receipt details" });
    await expect(receipt).toBeVisible();
    if (how === "Done") await page.getByRole("button", { name: "Done", exact: true }).click();
    else await page.goBack();
    await expect(page).toHaveURL(/surface=entry$/);
    await expect(page.getByTestId("flow-entry")).toBeVisible();
  });
}

async function vaultFixture(page: Page) {
  // A fresh quote and mocked Vault actions; the test sets the harness balance cookie (dev/CI routes only).
  await page.route("**/api/market-prices", route => {
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
      xlm: { prices: { usd: 0.25, php: 14.5, idr: 4000, vnd: 6375 }, updatedAt: now },
      usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } } });
  });
  const pool = { ok: true, contractId: "CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA", active: true, pesos: 0, pesoLabel: "₱0", viewer: null,
    config: { signers: [], cap_bps: 2000, timelock_ledgers: 20 },
    status: { balance: "80307692", cap: "16061538", allowance: "16061538", spent_24h: "0", paused: false, epoch: "0", ledger: 100, next_id: "1" } };
  const names = actionNames();
  const writes: string[] = [];
  await page.route("**/*", async route => {
    const request = route.request();
    if (new URL(request.url()).pathname === "/api/public/disaster-vault/events")
      return route.fulfill({ json: { ok: true, events: [], complete: true, windowDays: 7, counts: { contributions: 0, payouts: 0 } } });
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = names.get(request.headers()["next-action"]) ?? "unknown";
    let value: unknown = { ok: false, error: `Unexpected Server Action ${name}` };
    if (name === "disasterV4State") value = pool;
    else if (name === "disasterV4FeaturedResponse") value = { ok: true, featured: null };
    else if (name === "disasterV4Proposals") value = { ok: true, viewer: null, proposals: [] };
    else if (name === "disasterV4Events") value = { ok: true, events: [], complete: true, windowDays: 7, counts: { contributions: 0, payouts: 0 } };
    else if (name === "disasterV4PartnerAssignment") value = { ok: true, assignment: null, viewer: null, released: false };
    else if (name === "disasterV4Contribute") { writes.push(name); value = { ok: true, hash, link, amountStroops: "20000000", amountUsd: "5" }; }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  return writes;
}

for (const how of ["in-app Back", "browser Back"] as const) {
  test(`vault: Contribute's Done returns to the vault, then ${how} leaves the vault for the entry screen`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: baseURL! }]);
    const writes = await vaultFixture(page);
    await page.goto(entry);
    await page.getByRole("link", { name: "Open the vault" }).click();
    await expect(page).toHaveURL(/\/vault$/);
    await page.getByRole("button", { name: "Contribute", exact: true }).first().click();
    await expect(page).toHaveURL(/\/vault\/contribute$/);
    await page.getByLabel("Amount · USD", { exact: true }).fill("5");
    await page.getByRole("button", { name: "Review contribution", exact: true }).click();
    // Owner decision (14 Dec 2026): Review contribution (the Review donation screen, the vault taking all of it) sends
    // nothing, and its Back keeps the amount; only its Confirm sends.
    const review = page.getByTestId("vault-contribute-review");
    await expect(review.getByRole("heading", { name: "Review contribution", exact: true })).toBeVisible();
    await expect(review).toContainText("$5.00");
    await expect(review).toContainText("Vault receives");
    await expect(review).toContainText("100%");
    await review.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByLabel("Amount · USD", { exact: true })).toHaveValue("5");
    await page.getByRole("button", { name: "Review contribution", exact: true }).click();
    expect(writes).toEqual([]);
    await page.getByRole("button", { name: "Confirm contribution", exact: true }).click();
    await expect(page.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    expect(writes).toEqual(["disasterV4Contribute"]);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page).toHaveURL(/\/vault\?tab=activity$/);
    if (how === "in-app Back") await page.locator("#app-content").getByRole("button", { name: "Back", exact: true }).first().click();
    else await page.goBack();
    await expect(page).toHaveURL(/surface=entry$/);
    await expect(page.getByTestId("flow-entry")).toBeVisible();
  });
}
