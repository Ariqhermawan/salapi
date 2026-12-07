import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// DESIGN.md PR-09: donating to a USDC cause on the real `/donate/v3-90001` routes (the dev/CI harness twin [C21]). The
// harness cookies set the wallet: `salapi_e2e_balance` is the XLM that pays the network fee, `salapi_e2e_usdc` the Circle
// USDC line. Server Actions are mocked, so nothing is signed or sent. The market quote is unavailable on purpose: a USDC
// gift is exact and needs none (the owner removes CoinGecko after the flip).

const hash = "d".repeat(64);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
/** The harness v3 cause's fixture contract (lib/server/e2eHarness.ts), which the saved Review must name [C2]. */
const harnessV3Contract = "CAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGGJH";

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
});

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** Answers the named Server Actions and records each call with its arguments; any other action gets an error result. */
async function mockActions(page: Page, answers: Record<string, unknown>) {
  const calls: Array<{ name: string; args: unknown }> = [];
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    // Read per request: a development server adds each action to the manifest when its route first compiles.
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    let args: unknown = null;
    try { args = JSON.parse(request.postData() ?? "null"); } catch { args = request.postData(); }
    calls.push({ name, args });
    const result = Object.hasOwn(answers, name) ? answers[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return calls;
}

async function wallet(page: Page, baseURL: string | undefined, usdc: string, xlmStroops = "1000000000") {
  await page.context().addCookies([
    { name: "salapi_e2e_balance", value: xlmStroops, url: baseURL! },
    { name: "salapi_e2e_usdc", value: usdc, url: baseURL! },
  ]);
}

const preview = { ok: true, intentId: "intent-usdc-1", campaignId: "90001", routeId: "v3-90001", contractId: harnessV3Contract,
  title: "Harness cause for flow navigation", asset: "USDC", amountUsd: "10.00", amountStroops: "100000000", netStroops: "93000000",
  vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "5000000", feeStroops: "100000",
  expiresAt: new Date(Date.now() + 600_000).toISOString() };

const answers = {
  causeV1SignedInState: { ok: true, available: true, signedIn: true },
  causeV2ReadPendingOperation: { ok: true, pending: null },
  causeV2CancelDonation: { ok: true },
  myHandle: "rina_p",
  causeV2PrepareDonation: preview,
  causeV2ConfirmDonation: { ok: true, campaignId: "90001", title: preview.title, action: "donate", amountUsd: "10.00", asset: "USDC",
    grossStroops: "100000000", vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "5000000", netStroops: "93000000",
    transactionHash: hash, transactionLink: link, hash, link },
  causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash, link, receipt: { campaignId: "90001", action: "donate", transactionHash: hash,
    amountUsd: "10.00", asset: "USDC", grossStroops: "100000000", vaultFeeStroops: "1000000", salapiFeeStroops: "1000000",
    organizerFeeStroops: "5000000", netStroops: "93000000" } },
};

test("USDC cause: the exact USDC balance, no quote, no XLM fee line; Review sends exact USDC and Success confirms", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const calls = await mockActions(page, answers);
  await page.goto("/donate/v3-90001");
  const amount = page.getByTestId("cause-v2-donation-amount");
  await expect(amount).toBeVisible();
  await expect(page.getByText("Salapi balance · $50.00")).toBeVisible();
  // Owner decision (7 Dec 2026): a USDC donor sees no XLM, so there is no network-fee hint.
  await expect(page.getByTestId("cause-v2-usdc-fee-hint")).toHaveCount(0);
  // No XLM estimate under the typed dollars, even with no quote at all.
  await amount.fill("60");
  await expect(page.getByText("That is more than your Salapi balance of $50.00.")).toBeVisible();
  await expect(page.getByTestId("cause-v2-review-donation")).toBeDisabled();
  await expect(page.getByText(/≈ .* XLM/)).toHaveCount(0);
  await amount.fill("10");
  await expect(page.getByTestId("cause-v2-review-donation")).toBeEnabled();
  await page.getByTestId("cause-v2-review-donation").click();
  await expect(page).toHaveURL(/\/donate\/v3-90001\/review/);
  expect(calls.find(call => call.name === "causeV2PrepareDonation")?.args).toEqual(["v3-90001", "10.00"]);
  await expect(page.getByText("You send 10.00 USDC on Stellar Testnet.", { exact: true })).toBeVisible();
  await expect(page.getByText(/Network fee up to/)).toHaveCount(0);
  await expect(page.getByText("$50.00 available")).toBeVisible();
  await page.getByTestId("cause-v2-confirm-donation").click();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
});

test("USDC cause: no trustline offers Enable USDC instead of an amount; an unauthorized line says Circle has not authorized it", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "none");
  const calls = await mockActions(page, answers);
  await page.goto("/donate/v3-90001");
  await expect(page.getByTestId("cause-v2-usdc-blocked")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Enable USDC to give to this cause" })).toBeVisible();
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-enable-usdc")).toBeVisible();
  await wallet(page, baseURL, "unauthorized");
  await page.goto("/donate/v3-90001");
  await expect(page.getByText("Circle has not authorized this wallet's USDC.")).toBeVisible();
  expect(calls.filter(call => call.name === "causeV2PrepareDonation")).toHaveLength(0);
});

test("USDC cause: a server USDC shortfall (the network fee) is said under the amount, with no XLM and no Review", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await mockActions(page, { ...answers, causeV2PrepareDonation: { ok: false, code: "usdc_shortfall", asset: "USDC", reason: "fee",
    availableUnits: "500000000", xlmAvailableStroops: "50000", feeStroops: "100000",
    error: "Network fees are running low. Contact Salapi support." } });
  await page.goto("/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await page.getByTestId("cause-v2-review-donation").click();
  await expect(page.getByText("Network fees are running low. Contact Salapi support.", { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/\/review/);
});

test("rollout off: a Cause v2 (XLM) gift is unchanged — no USDC fee hint, the XLM spend rule and copy", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: baseURL! }]);
  await mockActions(page, answers);
  await page.goto("/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
  await expect(page.getByTestId("cause-v2-usdc-fee-hint")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-usdc-blocked")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-donate-archived")).toHaveCount(0);
});

test("phase `default` (harness cookie): the USDC cause takes the gift while Cause v2 is the archive", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
  await wallet(page, baseURL, "500000000");
  await mockActions(page, answers);
  await page.goto("/donate/v3-90001");
  await expect(page.getByText("Salapi balance · $50.00")).toBeVisible();
  await page.goto("/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donate-archived")).toBeVisible();
});
