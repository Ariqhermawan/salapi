import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { moneyLine } from "./money-line";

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
  await expect.poll(moneyLine(page, "$50.00")).toBe("Salapi balance · $50.00");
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
  await expect.poll(moneyLine(page, "$50.00")).toBe("$50.00 available");
  await page.getByTestId("cause-v2-confirm-donation").click();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
});

// Owner decision (9 Dec 2026): Review is one screen with nothing under the pinned Confirm bar, ticked or not.
test("USDC cause: Review with a username fits one 390×844 screen and nothing sits under Confirm", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await mockActions(page, answers);
  await page.goto("/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await page.getByTestId("cause-v2-review-donation").click();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
  await expect(page.getByTestId("cause-v2-show-username")).toContainText("@rina_p");
  const fit = () => page.evaluate(() => {
    const main = document.getElementById("app-content")!;
    const last = document.querySelector('[data-testid="cause-v2-donate-review"]')!.lastElementChild!.getBoundingClientRect();
    const bar = document.querySelector('[data-testid="cause-v2-confirm-donation"]')!.parentElement!.getBoundingClientRect();
    return { scrollHeight: main.scrollHeight, clientHeight: main.clientHeight, lastBottom: last.bottom, barTop: bar.top };
  });
  for (const ticked of [false, true]) {
    if (ticked) await page.getByRole("checkbox", { name: "Donate anonymously" }).check();
    // Polled: the rows rise into place, so the first frame can sit a few pixels low.
    await expect.poll(async () => { const f = await fit(); return f.scrollHeight <= f.clientHeight && f.lastBottom <= f.barTop; }).toBe(true);
    const { scrollHeight, clientHeight, lastBottom, barTop } = await fit();
    expect(scrollHeight, "Review does not scroll").toBeLessThanOrEqual(clientHeight);
    expect(lastBottom, "the last line ends above the Confirm bar").toBeLessThanOrEqual(barTop);
  }
});

test("Review opens over Amount with no second page load; Back returns to Amount and cancels the reviewed intent", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const calls = await mockActions(page, { ...answers, causeV2CancelDonation: { ok: true } });
  await page.goto("/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  const documents: string[] = [];
  page.on("request", request => {
    if (request.resourceType() === "document" || request.headers()["rsc"] === "1") documents.push(new URL(request.url()).pathname);
  });
  await page.getByTestId("cause-v2-review-donation").click();
  await expect(page).toHaveURL(/\/donate\/v3-90001\/review\?amount=10$/);
  await expect(page.getByText("You send 10.00 USDC on Stellar Testnet.", { exact: true })).toBeVisible();
  // Prepare answered everything Review shows: the review route is never rendered on the server for it.
  expect(documents.filter(path => path.endsWith("/review"))).toEqual([]);
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(page).toHaveURL(/\/donate\/v3-90001(\?amount=10(\.00)?)?$/);
  await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
  await expect.poll(() => calls.filter(call => call.name === "causeV2CancelDonation").map(call => call.args)).toEqual([["intent-usdc-1"]]);
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(0);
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
  await expect.poll(moneyLine(page, "$50.00")).toBe("Salapi balance · $50.00");
  await page.goto("/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donate-archived")).toBeVisible();
});

// Owner decision (9 Dec 2026, "D1 · layar tunggu" Opsi A): while Confirm waits for Stellar, Review gives way to Figma 48a
// Sending; after 15 s its lines change; the answer opens Thank you on the same screen, with no second page load.
test("USDC cause: Confirm shows Sending, then Still sending after 15 s, then Thank you in place without loading the success page", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await page.clock.install();
  const calls = await mockActions(page, answers);
  let answer!: () => void;
  const answered = new Promise<void>(resolve => { answer = resolve; });
  // Registered last, so it answers Confirm first: held until the test lets it go.
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || actionNames().get(request.headers()["next-action"] ?? "") !== "causeV2ConfirmDonation") return route.fallback();
    await answered;
    return route.fallback();
  });
  const pageLoads: string[] = [];
  // A page load is a GET of the success route (the document or its RSC payload); Server Actions post to the address.
  page.on("request", request => { if (request.method() === "GET" && /\/donate\/v3-90001\/success/.test(request.url())) pageLoads.push(request.url()); });
  await page.goto("/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await page.getByTestId("cause-v2-review-donation").click();
  await expect(page).toHaveURL(/\/donate\/v3-90001\/review/);
  await page.getByTestId("cause-v2-confirm-donation").click();
  const sending = page.getByTestId("cause-v2-donate-sending");
  await expect(sending).toBeVisible();
  await expect(sending.getByRole("heading", { name: "Sending $10 to Harness cause for flow navigation" })).toBeVisible();
  await expect(sending.getByText("Keep this page open.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
  await page.clock.fastForward(15_000);
  await expect(sending.getByRole("heading", { name: "Still sending to Stellar" })).toBeVisible();
  await expect(sending.getByText("This is taking longer than usual. Keep this page open and don’t donate again.")).toBeVisible();
  answer();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  await expect(sending).toHaveCount(0);
  expect(pageLoads, "Thank you opens in place: no request for the success page").toEqual([]);
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
  // Back then Forward: Next restores Review's screen for this address, which the screen reads as Thank you (the status
  // read confirms it), never as an expired Review that says nothing was sent.
  await page.goBack();
  await expect(page).not.toHaveURL(/success/);
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  await expect(page.getByText("No donation was submitted.")).toHaveCount(0);
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
});
