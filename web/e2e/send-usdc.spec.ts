import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readyBar } from "./helpers";
import { moneyLine } from "./money-line";

// DESIGN.md §2 PR-11: username Send moves Circle Testnet USDC for a preview owner, or for everyone once the rollout is
// `default`. The CI E2E server sets no rollout variable, so without a cookie these specs see Production's state (`off`),
// and the harness-only `salapi_e2e_phase=default` cookie drives the flip ([C21], as e2e/cause-v3-phase.spec.ts does).
// Balances are the dev/CI harness cookies: `salapi_e2e_balance` (XLM, which pays the network fee) and `salapi_e2e_usdc`
// (USDC units). Every Server Action is mocked and recorded; nothing is signed or sent.

const address = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";
const sender = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const intentId = "11111111-1111-4111-8111-111111111111";
const hash = "ab".repeat(32);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
/** 11 XLM held, 1 XLM reserve: 10 XLM for network fees. */
const XLM_FOR_FEES = "110000000:10000000";

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** The server's USDC review for a tagged amount (exact: cents × 100,000), or its XLM review for stroops. */
function preparedFor(args: unknown[]) {
  const amount = args[1];
  if (amount && typeof amount === "object" && (amount as { asset?: unknown }).asset === "USDC") {
    const [whole, cents = ""] = (amount as { usd: string }).usd.split(".");
    return { ok: true, asset: "USDC", intentId, sender, username: args[0], recipient: args[2],
      amountUnits: String((BigInt(whole) * 100n + BigInt(cents.padEnd(2, "0"))) * 100_000n), feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
  }
  return { ok: true, intentId, sender, username: args[0], recipient: args[2], amountStroops: amount, feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
}

async function fixture(page: Page, baseURL: string | undefined, options: {
  phase?: "default"; usdc?: string; xlm?: string; quote?: "fresh" | "unavailable"; currency?: "id";
  prepare?: (args: unknown[]) => unknown; confirm?: (args: unknown[]) => unknown;
} = {}) {
  const cookies = [["salapi_e2e_phase", options.phase], ["salapi_e2e_usdc", options.usdc], ["salapi_e2e_balance", options.xlm],
    ["salapi_currency", options.currency]]
    .filter((entry): entry is [string, string] => typeof entry[1] === "string").map(([name, value]) => ({ name, value, url: baseURL! }));
  if (cookies.length) await page.context().addCookies(cookies);
  const preparations: unknown[][] = [], confirmations: unknown[][] = [], unexpected: string[] = [];
  let hydrated!: () => void;
  const hydration = new Promise<void>(resolve => { hydrated = resolve; });
  const names = actionNames();
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/market-prices") {
      if (options.quote !== "fresh") return route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } });
      const now = Math.floor(Date.now() / 1000);
      return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
        xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: now },
        usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } } });
    }
    if (url.pathname === "/api/transfers/recipient-identity") {
      const username = url.searchParams.get("username");
      return route.fulfill({ json: { ok: true, username, address, handle: username, photoUrl: null } });
    }
    if (url.pathname === "/api/transfers/recipient-suggestions") {
      const prefix = url.searchParams.get("prefix") ?? "";
      return route.fulfill({ json: { ok: true, suggestions: prefix.length >= 3 ? [{ username: prefix, wallet: address }] : [] } });
    }
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const name = names.get(request.headers()["next-action"]);
    const args = JSON.parse(request.postData() ?? "[]") as unknown[];
    let result: unknown;
    if (name === "myHandle") { result = "ariqhermawan"; hydrated(); }
    // D4: Send asks on mount for an unresolved server receipt; none in these fixtures.
    else if (name === "unresolvedSendReceipt") result = null;
    else if (name === "lookupRecipient") result = { ok: true, username: args[0], address };
    else if (name === "prepareUsernameSend") { preparations.push(args); result = options.prepare ? options.prepare(args) : preparedFor(args); }
    else if (name === "confirmUsernameSend") {
      confirmations.push(args);
      result = options.confirm ? options.confirm(args) : { ok: false, error: "Financial writes are blocked in this fixture" };
    } else if (name === "cancelUsernameSend") result = { ok: true };
    else { unexpected.push(name ?? "unknown"); result = { ok: false, error: `Unexpected Server Action ${name ?? "unknown"}` }; }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/send", { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Send money", exact: true })).toBeVisible();
  await hydration;
  return { main, preparations, confirmations, unexpected,
    amount: main.getByLabel("Amount · USD", { exact: true }), to: main.getByLabel("To", { exact: true }),
    review: page.getByRole("button", { name: "Review transfer", exact: true }) };
}

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The rollout and balance harnesses run only on development and CI servers");
});

test("rollout off (no phase cookie): Send is the XLM screen as before, even with a USDC balance cookie set", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { quote: "fresh", usdc: "250000000", xlm: XLM_FOR_FEES });
  await expect(f.main).toContainText("Send valueless Testnet XLM. Review the amount and username before confirming.");
  await expect(f.main).not.toContainText("Testnet USDC");
  await f.to.fill("imam");
  await f.amount.fill("5");
  // The XLM limit with its quote, exactly as before: 10 XLM less the 0.1 XLM fee ceiling, at $0.125.
  await expect.poll(moneyLine(f.main, "$1.23")).toBe("Available $1.23");
  // The ≈ figure is MoneyFlow (@number-flow/react): its whole text is its accessible name (its shadow DOM holds 0-9 for
  // each digit that can roll, so the text Playwright gathers is not the figure).
  const equivalent = f.main.getByRole("img", { name: "40.00", exact: true });
  await expect(equivalent).toBeVisible();
  await expect(equivalent.locator("..")).toHaveText(/^≈ .+ XLM$/);
  // $5 is 40 XLM; more than the 9.9 XLM that fits, so the XLM line answers, never a USDC one.
  await expect(f.main.locator("[data-shortfall]")).toHaveAttribute("data-shortfall", "balance");
  await f.amount.fill("1");
  await expect(f.review).toBeEnabled();
  await f.review.click();
  const review = f.main.getByRole("article", { name: "Transfer review details" });
  await review.getByText("Transfer details", { exact: true }).click();
  await expect(review).toContainText(/8\.0000000\s*Testnet XLM/);
  await expect(review).not.toContainText("(USDC)");
  // The request is the XLM screen's: an untagged stroops amount.
  expect(f.preparations).toEqual([["imam", "80000000", address]]);
  expect(f.confirmations).toEqual([]);
  expect(f.unexpected).toEqual([]);
});

test("rollout off: without a fresh CoinGecko quote the XLM screen still waits for one (today's gate is unchanged)", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { quote: "unavailable", usdc: "250000000" });
  await f.to.fill("imam");
  await f.amount.fill("5");
  await expect(f.main).toContainText("A fresh CoinGecko quote is unavailable.");
  await expect(f.review).toBeDisabled();
  expect(f.preparations).toEqual([]);
});

test("phase `default` (harness cookie): USDC Send needs no quote, sends a tagged USDC amount, and shows $ with no XLM", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES, quote: "unavailable",
    confirm: args => args.length === 2 && args[0] === intentId && args[1] === "USDC"
      ? { ok: true, asset: "USDC", to: address, hash, link, amountUnits: "125000000" }
      : { ok: false, error: "Unexpected confirmation" } });
  await expect(f.main).toContainText("Send Testnet USDC with no real value. Review the amount and username before confirming.");
  await expect(f.main).not.toContainText("XLM");
  // USDC available is exact dollars, with no CoinGecko state and no XLM equivalent, although the quote is unavailable.
  await expect.poll(moneyLine(f.main, "$25.00")).toBe("Available $25.00");
  await f.to.fill("imam");
  await f.amount.fill("12.5");
  await expect(f.main).not.toContainText("CoinGecko");
  await expect(f.main).not.toContainText("≈");
  await expect(f.review).toBeEnabled();
  await f.review.click();

  const review = f.main.getByRole("article", { name: "Transfer review details" });
  await expect(review.locator('[class*="summaryAmount"]')).toHaveText("$12.50");
  await expect.poll(moneyLine(review, "$25.00")).toBe("$25.00 available");
  await review.getByText("Transfer details", { exact: true }).click();
  await expect(review).toContainText("$12.50 (USDC)");
  // Owner decision (7 Dec 2026): a USDC user sees no XLM, so the review has no network-fee row.
  await expect(review).not.toContainText("Maximum network fee");
  await expect(review).not.toContainText("XLM");
  // [C9] The server converts the canonical dollars itself; the screen sends no quoted figure.
  expect(f.preparations).toEqual([["imam", { asset: "USDC", usd: "12.50" }, address]]);

  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(f.main.getByRole("status")).toContainText("You sent $12.50 to @imam");
  expect(f.confirmations).toEqual([[intentId, "USDC"]]);
  const receipt = f.main.getByRole("article", { name: "Transfer receipt details" });
  await receipt.getByText("Transfer details", { exact: true }).click();
  await expect(receipt).toContainText("$12.50 (USDC)");
  await expect(receipt).not.toContainText("USD estimate at review");
  await expect(receipt).not.toContainText("Maximum network fee");
  await expect(receipt).not.toContainText("XLM");
  await expect(f.main.locator(`a[href="${link}"]`)).toBeVisible();
  expect(f.unexpected).toEqual([]);
});

test("phase `default`: the USDC limit is exact dollars, and a trustline or the XLM fee is named; Review stays off", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "40000000", xlm: XLM_FOR_FEES });
  const line = f.main.locator("[data-shortfall]");
  await f.to.fill("imam");
  await f.amount.fill("5");
  await expect(line).toHaveAttribute("data-shortfall", "balance");
  await expect(line).toHaveText("More than your balance of $4.00.");
  await expect(f.review).toBeDisabled();
  // A quick amount above the USDC held is off; the network fee never lowers the USDC limit.
  await expect(page.getByRole("button", { name: "$5", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$2", exact: true })).toBeEnabled();
  await f.amount.fill("4");
  await expect(line).toHaveCount(0);
  await expect(f.review).toBeEnabled();
  expect(f.preparations).toEqual([]);
});

test("phase `default`: a wallet without a USDC trustline is told to enable USDC; Review stays off", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "none", xlm: XLM_FOR_FEES });
  await f.to.fill("imam");
  await f.amount.fill("5");
  await expect(f.main.locator("[data-shortfall]")).toHaveAttribute("data-shortfall", "no_trustline");
  await expect(f.main.locator("[data-shortfall]")).toHaveText("Enable USDC for this wallet first.");
  await expect(f.review).toBeDisabled();
  expect(f.preparations).toEqual([]);
});

test("phase `default`: too little XLM for the network fee says to contact support, with no XLM, whatever the USDC amount", async ({ page, baseURL }) => {
  // 0.05 XLM spendable against the 0.1 XLM fee ceiling, with $25.00 of USDC.
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: "10500000:10000000" });
  await f.to.fill("imam");
  await f.amount.fill("2");
  await expect(f.main.locator("[data-shortfall]")).toHaveAttribute("data-shortfall", "fee");
  await expect(f.main.locator("[data-shortfall]")).toHaveText("Network fees are running low. Contact Salapi support.");
  await expect(f.review).toBeDisabled();
  expect(f.preparations).toEqual([]);
});

test("phase `default`: a recipient who cannot receive USDC is answered under the username, and nothing is confirmed", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES,
    prepare: () => ({ ok: false, code: "usdc_shortfall", asset: "USDC", reason: "recipient_trustline", availableUnits: "250000000",
      xlmAvailableStroops: "100000000", feeStroops: "0", error: "@imam can't receive USDC yet." }) });
  await f.to.fill("imam");
  await f.amount.fill("5");
  await f.review.click();
  await expect(f.main.getByText("@imam can't receive USDC yet.", { exact: true })).toBeVisible();
  await expect(f.main.getByRole("article", { name: "Transfer review details" })).toHaveCount(0);
  await expect(f.main.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  expect(f.preparations).toHaveLength(1);
  expect(f.confirmations).toEqual([]);
});

test("phase `default`: a Send whose asset changed on the server is refused in words, never converted or confirmed", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES,
    prepare: () => ({ ok: false, code: "send_asset_changed", asset: "XLM", error: "Send now uses Testnet XLM. Review again." }) });
  await f.to.fill("imam");
  await f.amount.fill("5");
  await f.review.click();
  await expect(f.main.getByRole("alert")).toContainText("Send now uses Testnet XLM. Review again.");
  await expect(f.main.getByRole("article", { name: "Transfer review details" })).toHaveCount(0);
  expect(f.confirmations).toEqual([]);
});

// K10 (Ariq, 20 Dec 2026): with a Currency setting, USDC Send is typed in it while a CoinGecko rate is known. The local
// amount is only how it is typed: Review fixes exact USDC at a fresh rate, and the intent and receipt carry that USDC.
test("K10: typed in IDR, Review fixes the USDC at the rate (Rp 200.000 at Rp 16.000 is $12.50) and sends that USDC", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES, quote: "fresh", currency: "id",
    confirm: args => args.length === 2 && args[0] === intentId && args[1] === "USDC"
      ? { ok: true, asset: "USDC", to: address, hash, link, amountUnits: "125000000" }
      : { ok: false, error: "Unexpected confirmation" } });
  const amount = f.main.getByLabel("Amount · IDR", { exact: true });
  await expect(amount).toBeVisible();
  // Available in both currencies, the typed one first; local quick amounts.
  await expect.poll(moneyLine(f.main, "≈ Rp 400.000")).toMatch(/^Available ≈ Rp\s400\.000 · \$25\.00$/);
  await expect(page.getByRole("button", { name: "Rp 50k", exact: true })).toBeVisible();
  await expect(f.main).toContainText(/Rate 1 USDC ≈ Rp\s16\.000 from CoinGecko\. Review fixes the exact USDC\. Testnet USDC has no real value\./);
  await f.to.fill("imam");
  await amount.fill("200000");
  await expect(f.main.getByRole("img", { name: "≈ 12.50 USDC", exact: true })).toBeVisible();
  await expect(f.review).toBeEnabled();
  await f.review.click();

  const review = f.main.getByRole("article", { name: "Transfer review details" });
  await expect(review.locator('[class*="summaryAmount"]')).toHaveText("$12.50");
  await expect(review).toContainText(/Rp\s200\.000 at 1 USDC ≈ Rp\s16\.000/);
  // [C9] The server gets the locked dollars, never the local text or a rate.
  expect(f.preparations).toEqual([["imam", { asset: "USDC", usd: "12.50" }, address]]);
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect(f.main.getByRole("status")).toContainText("You sent $12.50 to @imam");
  expect(f.confirmations).toEqual([[intentId, "USDC"]]);
  expect(f.unexpected).toEqual([]);
});

test("K10: the chip flips the amount to USD and back, and without a rate only USD is offered", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES, quote: "fresh", currency: "id" });
  await f.main.getByLabel("Amount · IDR", { exact: true }).fill("200000");
  await page.getByRole("button", { name: "Type in USD", exact: true }).click();
  await expect(f.amount).toHaveValue("12.50");
  await expect(f.main.getByRole("img", { name: "≈ Rp 200.000", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Type in IDR", exact: true }).click();
  await expect(f.main.getByLabel("Amount · IDR", { exact: true })).toHaveValue("200.000");
  expect(f.preparations).toEqual([]);

  const none = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES, quote: "unavailable", currency: "id" });
  await expect(none.amount).toBeVisible();
  await expect(page.getByRole("button", { name: "Type in IDR", exact: true })).toHaveCount(0);
  await expect(none.main).toContainText("Send Testnet USDC with no real value. Review the amount and username before confirming.");
});

test("a Review read for longer than its 2 minutes is prepared again: Send uses the fresh one, and a stale one is never sent", async ({ page, baseURL }) => {
  await page.clock.install();
  // The server's 120 s intents, on the page's clock: each Review has its own id, and an expired one is refused.
  const issued: { id: string; at: number }[] = [];
  let now = 0, payer = sender;
  const wait = async (seconds: number) => { now += seconds; await page.clock.runFor(seconds * 1000); };
  const f = await fixture(page, baseURL, { phase: "default", usdc: "250000000", xlm: XLM_FOR_FEES, quote: "unavailable",
    prepare: args => {
      issued.push({ id: `11111111-1111-4111-8111-${String(issued.length + 1).padStart(12, "0")}`, at: now });
      return { ...preparedFor(args), sender: payer, intentId: issued.at(-1)!.id };
    },
    confirm: args => now - issued.find(intent => intent.id === args[0])!.at < 120
      ? { ok: true, asset: "USDC", to: address, hash, link, amountUnits: "50000000" }
      : { ok: false, error: "This confirmation expired or was already used. Review the action again." } });
  await f.to.fill("imam");
  await f.amount.fill("5");
  await f.review.click();
  const review = f.main.getByRole("article", { name: "Transfer review details" });
  const send = readyBar(page).getByRole("button", { name: "Send", exact: true });
  await expect(review).toBeVisible();
  // Read for 1:50: the same transfer is prepared again, without a word, and Review stays as it was.
  await wait(110);
  await expect.poll(() => issued.length).toBe(2);
  expect(f.preparations[1]).toEqual(f.preparations[0]);
  await expect(review).toBeVisible();
  await expect(f.main.getByRole("alert")).toHaveCount(0);
  // Another tab signed in as someone else: their wallet never takes this Review over. It keeps the transfer it has, and
  // says nothing, until that one runs out.
  payer = address;
  await wait(95);
  await expect.poll(() => issued.length).toBe(3);
  await wait(20);
  await expect(review).toBeVisible();
  // Send on a Review past its time never sends it: a fresh one is prepared, and the person taps Send again.
  payer = sender;
  await send.click();
  await expect(f.main.getByRole("alert")).toHaveText("Review refreshed. Check the amount and send again.");
  await expect(review).toBeVisible();
  expect(f.confirmations).toEqual([]);
  await send.click();
  await expect(f.main.getByRole("alert")).toHaveCount(0);
  expect(f.confirmations).toEqual([[issued[3].id, "USDC"]]);
  expect(f.unexpected).toEqual([]);
});
