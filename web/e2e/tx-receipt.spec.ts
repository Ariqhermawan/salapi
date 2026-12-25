import { expect, test } from "@playwright/test";

// A withdrawal to an exchange, a refund and a reward open /tx/<hash>. On 23 Dec 2026 it named only the hash: not how much
// moved, nor where to. Horizon is answered here with what it said of that withdrawal, under made-up wallets and with the
// longest memo number there is. The figure reads to the cent, as in every list; one with smaller units has them in a row.

const hash = "7e2fa92feabc65c33a38e4e9a70ea8655bb0067f374eb380b6abe74c8b806e5f";
const cause = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", exchange = "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX";
const payment = { type: "payment", transaction_hash: hash, transaction_successful: true, created_at: "2026-12-22T22:34:32Z", from: cause, to: exchange,
  amount: "31.5000003", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  transaction: { memo_type: "id", memo: "17238605902238605902" } };

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Horizon is answered by the test");
});

test("a withdrawal's receipt shows the amount, both wallets, the memo and the date, and fits the phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://horizon-testnet.stellar.org/**", route => route.fulfill({ json: { _embedded: { records: [payment] } } }));
  await page.goto(`/tx/${hash}`);
  const moves = page.getByTestId("tx-moves");
  await expect(page.getByText("$31.50", { exact: true })).toBeVisible({ timeout: 30_000 });
  for (const text of ["Exact amount", "$31.5000003", "From", "To", "Memo", "17238605902238605902", "Date"]) await expect(moves.getByText(text, { exact: true })).toBeVisible();
  await expect(moves.getByRole("button", { name: /recipient/i })).toContainText(exchange.slice(-4));
  // The ID is shortened with a copy button; the explorer's link has it in full.
  await expect(page.getByText(hash, { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll").toBeLessThanOrEqual(0);
});

test("a receipt that also paid Salapi leads with what the person got, and says the fee in one row", async ({ page }) => {
  // A Cause v5 withdrawal: the contract pays Salapi's fee in two halves, then the organizer (25 Dec 2026: three unnamed amounts).
  const contract = "CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL", { asset_type, asset_code, asset_issuer } = payment;
  const paid = [["0.2150537", "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA"], ["0.2150537", "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT"], ["20.0000000", exchange]];
  await page.route("https://horizon-testnet.stellar.org/**", route => route.fulfill({ json: { _embedded: { records: [{ ...payment, type: "invoke_host_function", transaction: {},
    asset_balance_changes: paid.map(([amount, to]) => ({ asset_type, asset_code, asset_issuer, type: "transfer", from: contract, to, amount })) }] } } }));
  await page.goto(`/tx/${hash}`);
  await expect(page.getByText("$20.00", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tx-moves")).toHaveText(/^FromCD6VO6I6.*ToGAOSAZ6E.*Platform fee\$0\.43Date/);
  await expect(page.getByRole("heading", { level: 1, name: "Receipt" })).toBeVisible();
  // Opened by itself, it has no page to go back to: Activity.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/activity$/);
});

test.describe("the web version on a computer", () => {
  test.use({ isMobile: false, hasTouch: false });

  test("the receipt is a card in the middle under the web menu, not a phone in an empty window", async ({ page, baseURL }) => {
    // In Tagalog, the longest words. The payment has every row there is: its exact amount and a memo too.
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }, { name: "salapi_locale", value: "tl", url: baseURL! }]);
    await page.route("https://horizon-testnet.stellar.org/**", route => route.fulfill({ json: { _embedded: { records: [payment] } } }));
    for (const viewport of [{ width: 1280, height: 800 }, { width: 1024, height: 768 }, { width: 1536, height: 709 }]) {
      await page.setViewportSize(viewport);
      await page.goto(`/tx/${hash}`);
      await expect(page.getByText("$31.50", { exact: true })).toBeVisible({ timeout: 30_000 });
      const card = (await page.locator("[data-web-receipt]").boundingBox())!, menu = (await page.locator("nav.sl-tabbar").boundingBox())!;
      expect(menu.y, "the menu stands in the top row").toBeLessThan(40);
      expect(card.y).toBeGreaterThanOrEqual(menu.y + menu.height);
      expect(card.y + card.height, "it ends inside the window").toBeLessThanOrEqual(viewport.height);
      expect(Math.abs(card.x + card.width / 2 - viewport.width / 2), "in the middle").toBeLessThan(12);
      expect(await page.locator("[data-web-receipt]").evaluate(node => [node.scrollHeight - node.clientHeight, node.scrollWidth - node.clientWidth]), `nothing cut at ${viewport.width} × ${viewport.height}`).toEqual([0, 0]);
    }
  });
});

test("a record that cannot be read leaves the receipt as it was: its ID and the explorer, with no figure", async ({ page }) => {
  await page.route("https://horizon-testnet.stellar.org/**", route => route.fulfill({ status: 404, json: { status: 404 } }));
  await page.goto(`/tx/${hash}`);
  await expect(page.getByText(/^The explorer provides transaction status/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tx-moves")).toHaveCount(0);
  await expect(page.locator(`a[href$="/tx/${hash}"]`).first()).toBeVisible();
});
