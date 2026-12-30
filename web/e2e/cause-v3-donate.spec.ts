import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { causeCopy } from "../lib/i18n/cause-v42";
import { openDonate, readyDonate, tapThrough } from "./helpers";

// DESIGN.md PR-09: donating to a USDC cause on the real `/donate/v3-90001` routes (the dev/CI harness twin [C21]). The
// harness cookies set the wallet: `salapi_e2e_balance` is the XLM that pays the network fee, `salapi_e2e_usdc` the Circle
// USDC line. Server Actions are mocked, so nothing is signed or sent. The market quote is unavailable on purpose: a USDC
// gift is exact and needs none (the owner removes CoinGecko after the flip).

const hash = "d".repeat(64);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
/** The harness v3 cause's fixture contract (lib/server/e2eHarness.ts), which the prepared donation names [C2]. */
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

test("USDC cause: the exact USDC balance, no quote, no XLM fee line; one Donate tap sends exact USDC and Success confirms", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const calls = await mockActions(page, answers);
  await openDonate(page, "/donate/v3-90001");
  const amount = page.getByTestId("cause-v2-donation-amount");
  await expect(amount).toBeVisible();
  await expect(page.getByTestId("cause-v2-balance")).toContainText("Salapi balance");
  await expect(page.getByTestId("cause-v2-balance").getByRole("img", { name: "$50.00", exact: true }).first()).toBeVisible();
  // Owner decision (7 Dec 2026): a USDC donor sees no XLM, so there is no network-fee hint.
  await expect(page.getByTestId("cause-v2-usdc-fee-hint")).toHaveCount(0);
  // No XLM estimate under the typed dollars, even with no quote at all.
  await amount.fill("60");
  await expect(page.getByText("That is more than your Salapi balance of $50.00.")).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeDisabled();
  await expect(page.getByText(/≈ .* XLM/)).toHaveCount(0);
  await amount.fill("10");
  // K2 (R9): every fee shows at entry, before anything is prepared, and the pay panel says what the tap pays.
  const fees = page.getByTestId("cause-v2-donate-fees");
  await expect(fees).toContainText("@harness_org");
  await expect(fees).toContainText("Organizer fee");
  await expect(fees.getByRole("img", { name: "$0.50", exact: true })).toBeVisible();
  // Ariq, 25 Dec 2026: the contract's two parts of 1% are one Salapi fee, never a row for disaster relief.
  const salapi = fees.locator(":scope > div").filter({ hasText: "Platform fee" });
  await expect(salapi).toContainText("Salapi");
  await expect(salapi).toContainText("2%");
  await expect(salapi.getByRole("img", { name: "$0.20", exact: true })).toBeVisible();
  await expect(page.locator(".causeReceives, [class*=causeReceives]").getByRole("img", { name: "$9.30", exact: true })).toBeVisible();
  await expect(page.getByText(/disaster/i)).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-you-pay").getByRole("img", { name: "$10.00", exact: true })).toBeVisible();
  await expect(page.getByText("From Salapi balance", { exact: true })).toBeVisible();
  await expect(page.getByText(/Network fee|You send/)).toHaveCount(0);
  expect(calls.filter(call => call.name === "causeV2PrepareDonation")).toHaveLength(0);
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
  await readyDonate(page).click();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  await expect(page.getByText("Gets 2% of this gift")).toBeVisible();
  await expect(page.getByText(/disaster/i)).toHaveCount(0);
  expect(calls.find(call => call.name === "causeV2PrepareDonation")?.args).toEqual(["v3-90001", "10.00"]);
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
});

// salapi.app, 20 Dec 2026: Confirm's answer lost on the way must never leave Donate offering a second gift. The review is
// read back (causeV2CheckDonation, never Confirmed again): a gift it sent opens Thank you, now or after a reload.
test("USDC cause: a Confirm whose answer is lost is read back and opens Thank you; a reload does the same, and Donate waits until it can", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const lost = { ...answers, causeV2CheckDonation: { ok: false, error: "Donation status could not be verified. Check it before trying again." } as unknown };
  const calls = await mockActions(page, lost);
  // Registered last, so asked first: Confirm's request reaches nothing and its answer never comes back.
  await page.route("**/*", route => actionNames().get(route.request().headers()["next-action"] ?? "") === "causeV2ConfirmDonation"
    ? route.abort("connectionreset") : route.fallback());
  await openDonate(page, "/donate/v3-90001?amount=10");
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled({ timeout: 30_000 });
  await readyDonate(page).click();
  // The read-back cannot be read: Donate waits, saying so, and nothing is sent again.
  await expect(page.getByText("Donation status could not be verified. Check it before trying again.")).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeDisabled();
  expect(calls.filter(call => call.name === "causeV2CheckDonation").map(call => call.args)).toEqual([["intent-usdc-1"]]);
  // Reloaded once the gift is known: the review is read back first, and its Thank you opens.
  lost.causeV2CheckDonation = { ok: true, donation: answers.causeV2ConfirmDonation };
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  // A lost answer read back at once opens Thank you in place.
  await openDonate(page, "/donate/v3-90001?amount=10");
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled({ timeout: 30_000 });
  await readyDonate(page).click();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  expect(calls.filter(call => call.name === "causeV2CheckDonation")).toHaveLength(3);
  expect(calls.filter(call => call.name === "causeV2PrepareDonation")).toHaveLength(2);
});

// 25 Dec 2026: with a weak signal both said the browser's own "Failed to fetch", in English in every language.
test("USDC cause: a request that drops is said in the donor's language, before anything is sent and while the status is read", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await page.context().addCookies([{ name: "salapi_locale", value: "id", url: baseURL! }]);
  const calls = await mockActions(page, answers);
  await page.route("**/*", route => ["causeV2PrepareDonation", "causeV2CheckOperation"].includes(actionNames().get(route.request().headers()["next-action"] ?? "") ?? "")
    ? route.abort("connectionreset") : route.fallback());
  await openDonate(page, "/donate/v3-90001?amount=10");
  await readyDonate(page).click();
  const said = page.locator("#app-content");
  await expect(said.getByRole("alert")).toHaveText("Koneksi gagal. Tidak ada yang dikirim. Coba lagi.");
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(0);
  await page.goto(`/donate/v3-90001/success?tx=${hash}`);
  await expect(said).toContainText("Status donasi gagal dicek.");
  await expect(said).not.toContainText("fetch");
});

// 25 Dec 2026: a donor short of money went to Add money and came back to a named gift, without the extra tip.
test("USDC cause: Add money names what is missing, and Back brings the amount, the tip and Donate anonymously as they were", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "15000000");
  await mockActions(page, { ...answers, organizerTipsAvailable: true });
  await page.goto("/donate/v3-90001");
  const amount = page.getByTestId("cause-v2-donation-amount"), hidden = page.getByRole("checkbox", { name: "Donate anonymously" }), pill = page.getByTestId("cause-v2-tip-pill");
  await expect(hidden).toBeEnabled();
  await amount.fill("5");
  await hidden.check();
  // A reload keeps it too, as it keeps the amount.
  await expect(page).toHaveURL(/anon=1/);
  await page.reload();
  await expect(hidden).toBeChecked();
  await expect(amount).toHaveValue("5");
  await pill.click();
  const sheet = page.getByRole("dialog", { name: "Add an extra tip" });
  await sheet.getByRole("button", { name: "$1", exact: true }).click();
  await sheet.getByRole("button", { name: /^Add/ }).last().click();
  await expect(pill).toHaveText("Extra tip $1");
  await page.getByRole("button", { name: "Add money", exact: true }).first().click();
  // $5 and the $1 tip, with $1.50 there.
  await expect(page).toHaveURL(/\/topup\?.*need=4\.50/);
  await page.goBack();
  await expect(amount).toHaveValue("5");
  await expect(hidden).toBeChecked();
  await expect(pill).toHaveText("Extra tip $1");
});

// #584 (owner, 19-20 Dec 2026): on the one-screen Donate, each fee's i opens that row's own doodle story. Salapi's says where each half of the 2% goes.
test("USDC cause: each fee's i on Donate opens its own story, and nothing is prepared", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const calls = await mockActions(page, answers), drawings = new Set<string>();
  page.on("request", request => { const name = /story-[\w-]+\.png/.exec(request.url())?.[0]; if (name) drawings.add(name); });
  await openDonate(page, "/donate/v3-90001?amount=10");
  await expect(page.getByTestId("cause-v2-donate-fees")).toContainText("@harness_org");
  // Ariq's recording, 30 Dec 2026: an i opened on an empty box for over a second. What each opens on is here before the tap.
  await expect.poll(() => [...drawings].sort()).toEqual(["story-split-v5.png", "story-team.png", "story-work.png"]);
  for (const [button, story, art] of [["What is the organizer fee?", "Why an organizer fee?", "story-work.png"],
    ["What is the platform fee?", "Why a platform fee?", "story-team.png"], ["What does the cause receive?", "Where your donation goes", "story-split-v5.png"]] as const) {
    await page.getByRole("button", { name: button }).click();
    const sheet = page.getByRole("dialog", { name: story });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(`img[src*="${art}"]`).first()).toBeAttached();
    if (story === "Why a platform fee?") await expect(sheet).toContainText("On this earlier cause, the other half goes to Salapi's disaster aid fund. Its contract fixed that, so it can't be changed.");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: story })).toHaveCount(0);
  }
  expect(calls.filter(call => /Prepare|Confirm/.test(call.name))).toHaveLength(0);
});

// K1 (Ariq, 19 Dec 2026, mockup R9): the extra tip is typed on its own sheet and sent as its own payment after the donation.
test("USDC cause: an extra tip adds to You pay, and goes as a second payment once the donation confirmed", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  // The harness cause's organizer wallet (lib/server/e2eHarness.ts); $1 is 10,000,000 USDC units.
  const organizer = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
  const calls = await mockActions(page, { ...answers, organizerTipsAvailable: true,
    prepareOrganizerTip: { ok: true, intentId: "tip-1", asset: "USDC", amountUnits: "10000000", recipient: organizer, showUsername: true, sender: "GDONOR" },
    confirmOrganizerTip: { ok: true, hash: "e".repeat(64), tipId: "tip-row-1", routed: true } });
  await openDonate(page, "/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  const pill = page.getByTestId("cause-v2-tip-pill");
  await expect(pill).toHaveText("Add an extra tip");
  await pill.click();
  const sheet = page.getByRole("dialog", { name: "Add an extra tip" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Tip @harness_org")).toBeVisible();
  // Both parts of the tip, Salapi's 2% too, follow the amount (owner, 26 Dec 2026).
  const split = sheet.getByRole("group", { name: "98% goes to the organizer, 2% to Salapi." });
  await sheet.getByRole("button", { name: "$1", exact: true }).click();
  await expect(split.getByRole("img", { name: "$0.98", exact: true })).toBeVisible();
  await expect(split.getByRole("img", { name: "$0.02", exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Add $1 tip" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(pill).toHaveText("Extra tip $1");
  await expect(page.getByTestId("cause-v2-you-pay").getByRole("img", { name: "$11.00", exact: true })).toBeVisible();
  await expect(page.getByText("incl. $1 tip")).toBeVisible();
  await expect(page.getByTestId("donate-tip-split")).toHaveText("$0.98 to @harness_org, $0.02 to Salapi (2%)");
  await readyDonate(page).click();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByTestId("cause-v2-tip-status")).toHaveAttribute("data-state", "sent");
  await expect(page.getByTestId("cause-v2-tip-status")).toHaveText("Tip sent$0.98 to @harness_org, $0.02 to Salapi (2%)");
  const names = calls.map(call => call.name).filter(name => /Donation|OrganizerTip$/.test(name) && name !== "causeV2CancelDonation");
  expect(names).toEqual(["causeV2PrepareDonation", "causeV2ConfirmDonation", "prepareOrganizerTip", "confirmOrganizerTip"]);
  expect(calls.find(call => call.name === "causeV2PrepareDonation")?.args).toEqual(["v3-90001", "10.00"]);
  // The tip goes to the organizer's own wallet, shown by name as the donation was (Donate anonymously left unticked).
  expect(calls.find(call => call.name === "prepareOrganizerTip")?.args).toEqual(["harness_org", { asset: "USDC", usd: "1.00" }, organizer, true]);
});

// 24 Dec 2026: Donate lies under the sheets' last buttons, and it pays in one tap.
test("USDC cause: one tap too many on a sheet over Donate sends nothing", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const calls = await mockActions(page, { ...answers, organizerTipsAvailable: true }), sent = () => calls.filter(call => call.name === "causeV2PrepareDonation");
  await openDonate(page, "/donate/v3-90001?amount=10");
  await expect(readyDonate(page)).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("cause-v2-tip-pill").click();
  await tapThrough(page.getByRole("dialog").getByRole("button", { name: "No tip" }), "Donate");
  await expect(readyDonate(page)).toBeEnabled();
  expect(sent()).toHaveLength(0);
  await page.getByRole("button", { name: "What is the platform fee?" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Slide 3", exact: true }).click();
  await tapThrough(page.getByRole("dialog").getByRole("button", { name: "Got it" }), "Donate");
  await expect(readyDonate(page)).toBeEnabled();
  expect(sent()).toHaveLength(0);
  await readyDonate(page).click();
  await expect.poll(() => sent().length).toBe(1);
});

// salapi.app, 20 Dec 2026: Ariq's $2 tip went through, but its Confirm was answered a second time ("already used") and the
// screen said "Tip not sent" with Send tip, which would have paid it again. Confirm now answers a Confirm sent again with
// the earlier submission (pending, its hash): Stellar is asked at once and the tip reads as sent. With no hash, its status
// is unknown. Neither ever offers Send tip.
test("USDC cause: a tip whose Confirm answers with an earlier submission is checked at once, and never offers Send tip", async ({ page, baseURL }) => {
  const organizer = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
  const tipHash = "e".repeat(64);
  const prepareTip = { ok: true, intentId: "tip-1", asset: "USDC", amountUnits: "10000000", recipient: organizer, showUsername: true, sender: "GDONOR" };
  const again = { ok: false, pending: true, hash: tipHash, link: `https://stellar.expert/explorer/testnet/tx/${tipHash}`, receiptId: "tip-1",
    error: `Transaction status is unknown. Do not resubmit. Check Testnet hash ${tipHash}.` };
  const unread = { ok: false, pending: true, hash: null, link: null, receiptId: null,
    error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." };
  for (const [confirm, check, state] of [[again, { ok: true, hash: tipHash, tipId: "tip-row-1" }, "sent"],
    [again, { ok: false, pending: true, hash: tipHash, error: "Still confirming" }, "pending"], [unread, null, "unknown"]] as const) {
    await wallet(page, baseURL, "500000000");
    const calls = await mockActions(page, { ...answers, organizerTipsAvailable: true, prepareOrganizerTip: prepareTip,
      confirmOrganizerTip: confirm, ...(check ? { checkSubmittedOrganizerTip: check } : {}) });
    await openDonate(page, "/donate/v3-90001");
    await page.getByTestId("cause-v2-donation-amount").fill("10");
    await page.getByTestId("cause-v2-tip-pill").click();
    const sheet = page.getByRole("dialog", { name: "Add an extra tip" });
    await sheet.getByRole("button", { name: "$1", exact: true }).click();
    await sheet.getByRole("button", { name: "Add $1 tip" }).click();
    await readyDonate(page).click();
    const status = page.getByTestId("cause-v2-tip-status");
    await expect(status).toHaveAttribute("data-state", state);
    await expect(page.getByTestId("cause-v2-tip-retry"), state).toHaveCount(0);
    await expect(status.getByText("Tip not sent")).toHaveCount(0);
    if (state !== "sent") await expect(status.getByText("Tip status unknown")).toBeVisible();
    const names = calls.map(call => call.name).filter(name => /OrganizerTip$/.test(name));
    expect(names, state).toEqual(check ? ["prepareOrganizerTip", "confirmOrganizerTip", "checkSubmittedOrganizerTip"] : ["prepareOrganizerTip", "confirmOrganizerTip"]);
    if (check) expect(calls.find(call => call.name === "checkSubmittedOrganizerTip")?.args).toEqual(["tip-1", tipHash]);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
    await page.evaluate(() => sessionStorage.clear());
  }
});

// 26 Dec 2026: while an earlier tip to this organizer has no known result, the new one is not sent. The screen offered only
// Send tip, refused again each time; it now offers the earlier tip's check, whose result is never taken for the new tip's.
for (const locale of ["en", "tl", "id", "vi"] as const) test(`USDC cause: an earlier tip nobody knows about is checked first, then the new tip can be sent (${locale})`, async ({ page, baseURL }, testInfo) => {
  const t = causeCopy(locale), organizer = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY", amount = "$1";
  const earlier = "33333333-3333-4333-8333-333333333333", earlierHash = "e".repeat(64);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await wallet(page, baseURL, "500000000");
  await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
  const replies: Record<string, unknown> = { ...answers, organizerTipsAvailable: true, causeDonorCommentState: { ok: true, status: "open", own: [] },
    prepareOrganizerTip: { ok: false, pending: true, hash: earlierHash, receiptId: earlier, error: "An earlier transfer is still being checked. Nothing new was sent." },
    checkSubmittedOrganizerTip: { ok: false, expired: true, error: "This transaction expired before it reached Testnet. Nothing was sent." },
    confirmOrganizerTip: { ok: true, hash: "f".repeat(64), tipId: "tip-row-1", routed: true } };
  const calls = await mockActions(page, replies);
  await openDonate(page, "/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await page.getByTestId("cause-v2-tip-pill").click();
  await page.getByTestId("cause-v2-tip-amount").fill("1");
  await page.getByTestId("cause-v2-tip-add").click();
  await readyDonate(page).click();
  // The card's buttons, from when a press on them counts (components/PressGuard.tsx).
  const status = page.getByTestId("cause-v2-tip-status"), ready = page.locator('[data-ready][data-testid="cause-v2-tip-status"]');
  const check = ready.getByTestId("cause-v2-tip-check"), send = ready.getByTestId("cause-v2-tip-retry");
  /** Every word inside the card and the card inside the screen, which does not scroll, on a short and a usual phone. */
  const fits = async (name: string) => {
    await page.locator('[data-testid="cause-v2-donation-status"] figure > div').evaluate(photo => photo.removeAttribute("data-bare"));
    for (const size of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await expect.poll(() => status.evaluate(card => {
        const box = card.getBoundingClientRect(), main = document.getElementById("app-content")!;
        return [...card.querySelectorAll<HTMLElement>("strong, small, button")].every(part => { const at = part.getBoundingClientRect();
          return at.top >= box.top && at.bottom <= box.bottom && at.left >= box.left && at.right <= box.right; })
          && box.left >= 0 && box.right <= innerWidth && main.scrollHeight <= main.clientHeight;
      }), `${name} ${size.width}`).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`tip-${name}-${locale}-${size.width}x${size.height}.png`) });
    }
  };
  await expect(status).toHaveText(t("Tip not sent") + t("An earlier tip is still being checked. This {amount} tip was not sent.", { amount }) + t("Check earlier tip"));
  await expect(status.getByTestId("cause-v2-tip-retry")).toHaveCount(0);
  await fits("earlier");
  await check.click();
  await expect(status).toHaveText(t("Tip not sent") + t("Your earlier tip was not sent. This {amount} tip was not sent either.", { amount }) + t("Send tip"));
  await fits("earlier-gone");
  // Refused once more, and this time the earlier one went through: the new amount still reads as not sent, until it is.
  await send.click();
  await expect(check).toBeVisible();
  replies.checkSubmittedOrganizerTip = { ok: true, hash: earlierHash, link, tipId: null };
  await check.click();
  await expect(status).toHaveText(t("Tip not sent") + t("Your earlier tip went through. This {amount} tip was not sent.", { amount }) + t("Send tip"));
  await fits("earlier-sent");
  expect(calls.filter(call => call.name === "checkSubmittedOrganizerTip").map(call => call.args)).toEqual([[earlier, earlierHash], [earlier, earlierHash]]);
  expect(calls.filter(call => call.name === "confirmOrganizerTip")).toEqual([]);
  replies.prepareOrganizerTip = { ok: true, intentId: "tip-new", asset: "USDC", amountUnits: "10000000", recipient: organizer, showUsername: true, sender: "GDONOR" };
  await send.click();
  await expect(status).toHaveAttribute("data-state", "sent");
  expect(calls.filter(call => call.name === "confirmOrganizerTip").map(call => call.args)).toEqual([["tip-new", "USDC", organizer, true]]);
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
});

// Ariq, 20 Dec 2026 ("gambar 2 dan 3 itu masi bisa di scroll harus nya engga"): Thank you with a tip line and the comment
// card (K4 option B, approved 19 Dec) still fits one screen on every phone, with nothing under Share and Done. A real
// cause has a cover photo (the harness cause has none), so the card keeps the photo's room; the photo gives way first.
for (const locale of ["en", "tl"]) test(`USDC cause: Thank you with its tip line and the comment card fits one screen on every phone, nothing under the bar (${locale})`, async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
  const organizer = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
  const calls = await mockActions(page, { ...answers, organizerTipsAvailable: true, causeDonorCommentState: { ok: true, status: "open", own: [] },
    prepareOrganizerTip: { ok: true, intentId: "tip-1", asset: "USDC", amountUnits: "10000000", recipient: organizer, showUsername: true, sender: "GDONOR" },
    confirmOrganizerTip: { ok: true, hash: "e".repeat(64), tipId: "tip-row-1", routed: true } });
  await openDonate(page, "/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await page.getByTestId("cause-v2-tip-pill").click();
  await page.getByTestId("cause-v2-tip-amount").fill("1");
  await page.getByTestId("cause-v2-tip-add").click();
  await readyDonate(page).click();
  await expect(page.getByTestId("cause-v2-tip-status")).toHaveAttribute("data-state", "sent");
  const card = page.getByTestId("cause-donor-comment-add");
  await expect(card).toBeVisible();
  expect(calls.map(call => call.name), "this page confirmed the gift: the card waits for no answer").not.toContain("causeDonorCommentState");
  if (locale === "en") {
    await expect(card).toContainText("Add a comment");
    await expect(card).toContainText("Say something to the organizer");
  }
  await page.locator('[data-testid="cause-v2-donation-status"] [data-bare]').evaluate(photo => photo.removeAttribute("data-bare"));
  const fit = () => page.evaluate(() => {
    const main = document.getElementById("app-content")!;
    const bar = document.querySelector('[data-testid="cause-v2-donation-done"]')!.parentElement!.getBoundingClientRect();
    const status = document.querySelector('[data-testid="cause-v2-donation-status"]')!;
    const parts = [...status.children].filter(part => part.getBoundingClientRect().height > 0 && !part.matches("[data-give]"));
    const photo = status.querySelector<HTMLElement>("figure > div")!;
    return { scroll: main.scrollHeight, client: main.clientHeight, bar: bar.top, bottom: Math.max(...parts.map(part => part.getBoundingClientRect().bottom)),
      photo: photo.getBoundingClientRect().height, trimmed: photo.style.height !== "", room: status.querySelector("[data-give]")!.getBoundingClientRect().height };
  });
  // The gift's phones in e2e/one-page-screens.spec.ts (GIFT_PHONES).
  for (const size of [{ width: 390, height: 844 }, { width: 412, height: 915 }, { width: 360, height: 800 }, { width: 412, height: 805 },
    { width: 412, height: 780 }, { width: 375, height: 667 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    const at = `${size.width} × ${size.height}`;
    // Fits, with nothing under the bar; and a screen with room left past the doodle's least 8 px keeps the photo whole.
    await expect.poll(async () => { const f = await fit(); return f.scroll <= f.client && f.bottom <= f.bar && (f.room < 10 || !f.trimmed); }, at).toBe(true);
    expect((await fit()).photo, `${at}: the cover keeps some room`).toBeGreaterThanOrEqual(40);
  }
});

// Owner decision (9 Dec 2026), kept for the one Donate screen (K2): nothing sits under the pinned pay panel, ticked or not.
test("USDC cause: Donate with a username fits one 390×844 screen and nothing sits under the pay panel", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await mockActions(page, answers);
  await openDonate(page, "/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
  const fit = () => page.evaluate(() => {
    const main = document.getElementById("app-content")!;
    const last = document.querySelector('[data-testid="cause-v2-show-username"]')!.getBoundingClientRect();
    const bar = document.querySelector('[data-testid="cause-v2-confirm-donation"]')!.parentElement!.getBoundingClientRect();
    return { scrollHeight: main.scrollHeight, clientHeight: main.clientHeight, lastBottom: last.bottom, barTop: bar.top };
  });
  for (const ticked of [false, true]) {
    if (ticked) await page.getByRole("checkbox", { name: "Donate anonymously" }).check();
    // Polled: the rows rise into place, so the first frame can sit a few pixels low.
    await expect.poll(async () => { const f = await fit(); return f.scrollHeight <= f.clientHeight && f.lastBottom <= f.barTop; }).toBe(true);
    const { scrollHeight, clientHeight, lastBottom, barTop } = await fit();
    expect(scrollHeight, "Donate does not scroll").toBeLessThanOrEqual(clientHeight);
    expect(lastBottom, "the anonymous row ends above the pay panel").toBeLessThanOrEqual(barTop);
  }
});

// K2: there is no Review step. An old Review link (a bookmark, a tab from before) lands on Donate with its amount, and
// nothing is prepared until the donor taps Donate.
test("an old Review address opens Donate with the amount kept, and prepares nothing", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  const calls = await mockActions(page, answers);
  await openDonate(page, "/donate/v3-90001/review?amount=10.00");
  await expect(page).toHaveURL(/\/donate\/v3-90001\?amount=10(\.00)?$/);
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveValue(/^10(\.00)?$/);
  await expect(page.getByTestId("cause-v2-you-pay").getByRole("img", { name: "$10.00", exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
  expect(calls.filter(call => /^causeV2(Prepare|Confirm)Donation$/.test(call.name))).toHaveLength(0);
});

test("USDC cause: no trustline offers Enable USDC instead of an amount; an unauthorized line says Circle has not authorized it", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "none");
  const calls = await mockActions(page, answers);
  await openDonate(page, "/donate/v3-90001");
  await expect(page.getByTestId("cause-v2-usdc-blocked")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Enable USDC to give to this cause" })).toBeVisible();
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-enable-usdc")).toBeVisible();
  await wallet(page, baseURL, "unauthorized");
  await openDonate(page, "/donate/v3-90001");
  await expect(page.getByText("Circle has not authorized this wallet's USDC.")).toBeVisible();
  expect(calls.filter(call => call.name === "causeV2PrepareDonation")).toHaveLength(0);
});

test("USDC cause: a server USDC shortfall (the network fee) is said under the amount, with no XLM and nothing confirmed", async ({ page, baseURL }) => {
  await wallet(page, baseURL, "500000000");
  await mockActions(page, { ...answers, causeV2PrepareDonation: { ok: false, code: "usdc_shortfall", asset: "USDC", reason: "fee",
    availableUnits: "500000000", xlmAvailableStroops: "50000", feeStroops: "100000",
    error: "Network fees are running low. Contact Salapi support." } });
  await openDonate(page, "/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await readyDonate(page).click();
  await expect(page.getByText("Network fees are running low. Contact Salapi support.", { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/\/success/);
});

test("rollout off: a Cause v2 (XLM) gift is unchanged — no USDC fee hint, the XLM spend rule and copy", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: baseURL! }]);
  await mockActions(page, answers);
  await openDonate(page, "/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
  await expect(page.getByTestId("cause-v2-usdc-fee-hint")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-usdc-blocked")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-donate-archived")).toHaveCount(0);
});

test("phase `default` (harness cookie): the USDC cause takes the gift while Cause v2 is the archive", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
  await wallet(page, baseURL, "500000000");
  await mockActions(page, answers);
  await openDonate(page, "/donate/v3-90001");
  await expect(page.getByTestId("cause-v2-balance").getByRole("img", { name: "$50.00", exact: true }).first()).toBeVisible();
  await openDonate(page, "/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donate-archived")).toBeVisible();
});

// Owner decision (9 Dec 2026, "D1 · layar tunggu" Opsi A): while Donate waits for Stellar, the screen gives way to Figma 48a
// Sending; after 15 s its lines change; the answer opens Thank you on the same screen, with no second page load.
test("USDC cause: Donate shows Sending, then Still sending after 15 s, then Thank you in place without loading the success page", async ({ page, baseURL }) => {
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
  await openDonate(page, "/donate/v3-90001");
  await page.getByTestId("cause-v2-donation-amount").fill("10");
  await readyDonate(page).click();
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
  // Back then Forward: Next restores Donate's screen for this address, which the screen reads as Thank you (the status
  // read confirms it), never as a Donate form that says nothing was sent.
  await page.goBack();
  await expect(page).not.toHaveURL(/success/);
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  await expect(page.getByText("No donation was submitted.")).toHaveCount(0);
  expect(calls.filter(call => call.name === "causeV2ConfirmDonation")).toHaveLength(1);
});
