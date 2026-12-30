import { readFileSync } from "node:fs";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { readyBar } from "./helpers";

// Rendered motion checks use intercepted action responses. They never submit a
// transfer, authenticate a real account, or claim a fixture is on-chain proof.
const hash = "b".repeat(64);
const recipientAddress = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";
const senderAddress = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const intentId = "22222222-2222-4222-8222-222222222222";
const successHash = "c".repeat(64);

function actionNames() {
  const manifestPath = process.env.E2E_SERVER_ACTION_MANIFEST ?? ".next/server/server-reference-manifest.json";
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

test("Send confirm stays in accessible animated pending state until the mocked server confirms", async ({ page }, testInfo: TestInfo) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const actions = actionNames();
  const calls = { confirm: 0, unexpected: [] as string[] };
  let releaseConfirm!: () => void;
  const confirmGate = new Promise<void>(resolve => { releaseConfirm = resolve; });
  const drawings = new Set<string>();
  page.on("request", request => { drawings.add(new URL(request.url()).pathname); });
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
    if (url.pathname === "/api/transfers/recipient-identity") {
      return route.fulfill({ json: { ok: true, username: "imam", address: recipientAddress, handle: "imam", photoUrl: null } });
    }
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
    else if (name === "confirmUsernameSend") {
      calls.confirm++;
      await confirmGate;
      result = { ok: true, to: recipientAddress, hash: successHash,
        link: `https://stellar.expert/explorer/testnet/tx/${successHash}`, amountStroops: "400000000" };
    } else if (name === "cancelUsernameSend") result = { ok: true };
    else calls.unexpected.push(name ?? "unknown");

    return route.fulfill({ status: 200, contentType: "text/x-component; charset=utf-8",
      body: `0:{"a":"$@1","f":"","b":"send-motion-fixture"}\n1:${JSON.stringify(result)}\n` });
  });

  try {
    const freshQuote = page.waitForResponse(response => new URL(response.url()).pathname === "/api/market-prices");
    await page.goto("/send", { waitUntil: "domcontentloaded" });
    const main = page.locator("#app-content");
    await freshQuote;
    await expect(main.getByLabel("Amount · USD", { exact: true })).toBeVisible();
    await main.getByLabel("Amount · USD", { exact: true }).fill("5");
    await main.getByLabel("To", { exact: true }).fill("imam");
    // Review transfer lives in the pinned bar on the phone layer (src/index.css .cta-bar), outside #app-content.
    const reviewAmount = page.getByRole("button", { name: "Review transfer", exact: true });
    await expect(reviewAmount).toBeEnabled();
    await reviewAmount.click();
    await expect(main.getByRole("article", { name: "Transfer review details" })).toBeVisible();
    // Ariq's recording, 30 Dec 2026: the scene opened half drawn. Its drawings are here before Send, and it stands whole at once.
    await expect.poll(() => ["stellar.png", "sending.gif", "sending-dark.gif"].filter(name => !drawings.has(`/prototype-ui/${name}`)), { timeout: 15_000 }).toEqual([]);
    await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();

    const waiting = main.locator('[role="status"][aria-live="polite"]');
    await expect.poll(() => calls.confirm).toBe(1);
    expect(await waiting.evaluate(node => getComputedStyle(node).animationName)).toBe("none");
    await expect(waiting).toContainText("Sending $5 to @imam");
    await expect(waiting).toHaveAttribute("aria-live", "polite");
    await expect(waiting).toContainText("Keep this page open.");
    await expect(waiting.locator("picture:visible img")).toHaveCount(1);
    await expect.poll(() => waiting.locator("picture:visible img").evaluate(image => (image as HTMLImageElement).currentSrc)).toMatch(/sending(?:-dark)?\.gif$/);
    await expect(main.getByText("Testnet transfer confirmed", { exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
    await expect.poll(() => waiting.locator("picture:visible img").evaluate(image => (image as HTMLImageElement).currentSrc)).toMatch(/sending(?:-dark)?\.gif$/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => waiting.locator("picture:visible img").evaluate(image => (image as HTMLImageElement).currentSrc)).toMatch(/sending-still(?:-dark)?\.png$/);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => waiting.locator("picture:visible img").evaluate(image => (image as HTMLImageElement).currentSrc)).toMatch(/sending(?:-dark)?\.gif$/);
    expect(calls.unexpected).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("send-confirm-pending.png"), fullPage: true });

    releaseConfirm();
    await expect(main.getByRole("status")).toContainText("You sent $5 to @imam");
    const receipt = main.getByRole("article", { name: "Transfer receipt details" });
    await receipt.getByText("Transfer details", { exact: true }).click();
    await expect(receipt).toContainText("40.0000000");
    expect(calls.confirm).toBe(1);
  } finally {
    releaseConfirm();
  }
});

async function stubStatus(page: Page, result: object) {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const calls = { status: 0, other: 0 };
  await page.addInitScript((savedHash) => {
    sessionStorage.setItem("salapi:testnet:unresolved-send:v1", savedHash);
  }, hash);
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    // Intercept every Server Action, so even a regression cannot submit tokens.
    const checking = request.postData() === JSON.stringify([hash]);
    if (checking) { calls.status++; await gate; } else calls.other++;
    await route.fulfill({ status: 200, contentType: "text/x-component; charset=utf-8",
      body: `0:{"a":"$@1","f":"","b":"motion-fixture"}\n1:${JSON.stringify(checking ? result : null)}\n` });
  });
  return { calls, release };
}

test("read-only reconciliation shows animated waiting then confirmed success without a submission", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const stub = await stubStatus(page, { ok: true, link: `https://stellar.expert/explorer/testnet/tx/${hash}` });
  await page.goto("/send", { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  const unresolved = main.getByRole("article", { name: "Unresolved Testnet submission", exact: true });
  await expect(unresolved).toBeVisible();
  await expect(unresolved).toContainText(hash);
  await main.getByRole("button", { name: "Check submitted transaction", exact: true }).click();
  const wait = main.getByRole("status");
  await expect(wait).toContainText("Checking the original transaction…");
  await expect(wait).toContainText("No new transfer is being submitted.");
  await expect(main.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
  await expect(main.getByText("Testnet transfer confirmed", { exact: true })).toHaveCount(0);
  expect(await wait.evaluate(node => [...node.querySelectorAll("span")].some(element => getComputedStyle(element).animationName !== "none"))).toBe(true);
  stub.release();
  await expect(main.getByRole("status")).toContainText("Testnet transfer confirmed");
  await expect(page.getByRole("button", { name: "Done", exact: true })).toBeVisible();
  expect(stub.calls.status).toBe(1);
  expect(await page.evaluate(() => sessionStorage.getItem("salapi:testnet:unresolved-send:v1"))).toBeNull();
  expect(errors).toEqual([]);
});

test("reduced motion retains status text, and an unknown outcome never shows successful animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const stub = await stubStatus(page, { ok: false, pending: true, hash, error: "Fixture outcome remains unknown" });
  await page.goto("/send", { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await main.getByRole("button", { name: "Check submitted transaction", exact: true }).click();
  const wait = main.getByRole("status");
  await expect(wait).toContainText("Checking the original transaction…");
  expect(await wait.evaluate(node => [...node.querySelectorAll("span, i")].every(element => getComputedStyle(element).animationName === "none"))).toBe(true);
  stub.release();
  await expect(main.getByRole("alert")).toContainText("Fixture outcome remains unknown");
  await expect(main.getByText("Testnet transfer confirmed", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("salapi:testnet:unresolved-send:v1"))).toBe(hash);
  expect(stub.calls.status).toBe(1);
});
