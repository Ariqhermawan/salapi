import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatCauseDate } from "../lib/cause-date.ts";
import { causeV2DonateAmount, causeV2DonateGatePath, causeV2DonatePath } from "../lib/cause-v2-route.ts";
import { causeDonationCents, causeDonationShares, causeV2Finished, causeV2FundingOpen, causeV2ProgressPercent, causeV2Reach,
  causeV2StatusWord, causeDaysLeft } from "../lib/cause-v2-view.ts";
import { CAUSE_V42_COPY, causeCopy } from "../lib/i18n/cause-v42.ts";
import { EXPIRED_INTENT, readCauseV2Review, REVIEW_AUTO_REFRESHES, REVIEW_REFRESH_LEAD_MS, REVIEW_TTL_MS, reviewDeadline,
  reviewRefreshDelay } from "../lib/cause-v2-donation-review.ts";
import { CONFIRMATION_INTENT_TTL_SECONDS } from "../lib/confirmation-intent.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const hash = "a".repeat(64);

// v2-4 was created at 2026-11-30 22:54:51 UTC: 1 Dec 05:54 in Jakarta and 06:54 in Manila.
const CREATED = "1796079291";

test("cause dates follow the viewer's zone, so a cause created on 1 Dec WIB never reads 30 Nov", () => {
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "Asia/Jakarta" }), "1 Dec 2026");
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "Asia/Manila" }), "1 Dec 2026");
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "UTC" }), "30 Nov 2026");
  assert.equal(formatCauseDate(CREATED, "id", { timeZone: "Asia/Jakarta" }), "1 Des 2026");
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "Asia/Jakarta", withYear: false }), "1 Dec");
  assert.equal(formatCauseDate("0", "en"), "");
  assert.equal(formatCauseDate("not-a-number", "en"), "");
  // The page passes no zone, so the browser's own applies; nothing on the cause or donate surface pins UTC again.
  for (const file of ["../components/screens/CauseV2DetailScreen.tsx", "../components/screens/CauseV2DonationScreen.tsx",
    "../components/cause/CauseParts.tsx", "../lib/cause-date.ts"])
    assert.doesNotMatch(source(file), /timeZone:\s*"UTC"/, file);
  assert.match(source("../components/cause/CauseParts.tsx"), /formatCauseDate\(seconds, locale, \{ withYear \}\)/);
});

test("donate steps live on their own routes and a guest signs in before the amount form", () => {
  assert.equal(causeV2DonatePath("4"), "/donate/v2-4");
  assert.equal(causeV2DonatePath("4", "amount", { amount: "5" }), "/donate/v2-4?amount=5");
  assert.equal(causeV2DonatePath("4", "review", { amount: "12.50" }), "/donate/v2-4/review?amount=12.50");
  assert.equal(causeV2DonatePath("4", "success", { tx: hash, amount: "5" }), `/donate/v2-4/success?tx=${hash}`);
  assert.equal(causeV2DonatePath("4", "amount", { amount: "1e9" }), "/donate/v2-4");
  assert.equal(causeV2DonatePath("4", "success", { tx: "nope" }), "/donate/v2-4/success");
  // A Review link cannot be confirmed by another session, so the guest returns to Amount with the amount kept.
  assert.equal(causeV2DonateGatePath("4", "review", { amount: "5" }), "/donate/v2-4?amount=5");
  assert.equal(causeV2DonateGatePath("4", "success", { tx: hash }), `/donate/v2-4/success?tx=${hash}`);
  assert.equal(causeV2DonateAmount("10"), "10");
  assert.equal(causeV2DonateAmount("10.123"), undefined);
  assert.equal(causeV2DonateAmount(["10"]), undefined);

  const route = source("../components/screens/CauseV2DonationRoute.tsx");
  assert.match(route, /const account = await readAccountWallet\(\);\n\s+if \(!account\.ok && account\.code === "guest"\)\n\s+redirect\(`\/signin\?\$\{new URLSearchParams\(\{ next: causeV2DonateGatePath\(parsed\.routeId, step/);
  // The gate answers before the cause is awaited (its public read starts beside the session's), so a guest never sees
  // the amount form first.
  assert.ok(route.indexOf("redirect(`/signin") < route.indexOf("await detailRead"));
  const detailAlias = source("../app/cause/[id]/page.tsx");
  assert.match(detailAlias, /if \(donate === "1"\) redirect\(`\/donate\/\$\{id\}`\);/);
  for (const step of ["donate/[id]/(amount)/page.tsx", "donate/[id]/review/page.tsx", "donate/[id]/success/page.tsx"])
    assert.match(source(`../app/${step}`), /if \(\/\^v\[23\]-\/\.test\(id\)\)\n\s+return <CauseV2DonationRoute routeId=\{id\}/, step);
  assert.match(source("../app/cause/[id]/donate/page.tsx"), /redirect\(causeV2DonatePath\(id, "amount"/);
  assert.match(source("../app/cause/[id]/donate/[step]/page.tsx"), /redirect\(causeV2DonatePath\(id, value,/);
  // [C2] A full route id builds its own deployment's steps; a bare id keeps meaning Cause v2.
  assert.equal(causeV2DonatePath("v3-4", "review", { amount: "5" }), "/donate/v3-4/review?amount=5");
  assert.equal(causeV2DonateGatePath("v3-4", "review", { amount: "5" }), "/donate/v3-4?amount=5");
  assert.equal(causeV2DonatePath("v2-4"), "/donate/v2-4");
  // The detail page's Donate opens the flow instead of scrolling to an inline form.
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /href=\{`\/donate\/\$\{savedId\}`\} data-testid="cause-v2-donate"/);
  assert.doesNotMatch(detail, /cause-v2-donation-usd|Support this cause/);
});

test("sample causes and their donate steps exist only in local preview", () => {
  for (const file of ["cause/[id]/page.tsx", "cause/[id]/feedback/page.tsx", "cause/[id]/report/page.tsx",
    "donate/[id]/(amount)/page.tsx", "donate/[id]/review/page.tsx", "donate/[id]/success/page.tsx"]) {
    const page = source(`../app/${file}`);
    assert.match(page, /if \(isLocalPreview && \(?PROTOTYPE_CAUSES\.some\(cause => cause\.id === id\)/, file);
    assert.doesNotMatch(page, /redirect\("\/campaigns\?mode=testnet"\)/, file);
  }
  assert.match(source("../components/screens/PrototypeDonationScreen.tsx"), /<Link href="\/causes">Browse causes<\/Link>/);
  assert.match(source("../app/cause/[id]/not-found.tsx"), /<CauseMissing \/>/);
  assert.match(source("../app/donate/[id]/not-found.tsx"), /<CauseMissing \/>/);
  assert.match(source("../components/CauseMissing.tsx"), /href="\/causes"/);
});

test("Review splits the typed USD amount by the exact on-chain fee shares and the parts add up", () => {
  // $10 with a 5% organizer fee: 1% vault, 1% platform, 5% organizer, 93% to the cause.
  const split = causeDonationCents(1000, { gross: "400000000", vault: "4000000", salapi: "4000000", organizer: "20000000" });
  assert.deepEqual(split, { youPay: 1000, vault: 10, salapi: 10, organizerFee: 50, campaignReceives: 930 });
  // An amount whose parts round: the four lines still sum to what the donor pays.
  const odd = causeDonationCents(333, { gross: "133200000", vault: "1332000", salapi: "1332000", organizer: "3996000" });
  assert.equal(odd.vault + odd.salapi + odd.organizerFee + odd.campaignReceives, 333);
  assert.deepEqual(causeDonationCents(0, { gross: "1", vault: "0", salapi: "0", organizer: "0" }),
    { youPay: 0, vault: 0, salapi: 0, organizerFee: 0, campaignReceives: 0 });
});

test("each part's share comes from the exact chain split, shows a decimal only when needed and adds up to 100%", () => {
  // USDC units (7 decimals). Ariq's tester: $17 at a 2.5% organizer fee read "Cause receives 95%" (1623 of 1700 cents).
  const usd = (cents: bigint, bps: bigint) => { const gross = cents * 100_000n;
    return { gross: String(gross), organizer: String(gross * bps / 10_000n), vault: String(gross / 100n), salapi: String(gross / 100n) }; };
  assert.deepEqual(causeDonationShares(usd(1700n, 250n), "en"), { organizer: "2.5%", vault: "1%", salapi: "1%", cause: "95.5%" });
  assert.deepEqual(causeDonationShares(usd(1700n, 0n), "en"), { organizer: "0%", vault: "1%", salapi: "1%", cause: "98%" });
  assert.deepEqual(causeDonationShares(usd(1700n, 500n), "en"), { organizer: "5%", vault: "1%", salapi: "1%", cause: "93%" });
  // The decimal mark follows the app language.
  assert.equal(causeDonationShares(usd(1700n, 250n), "id").cause, "95,5%");
  assert.equal(causeDonationShares(usd(1700n, 250n), "vi").cause, "95,5%");
  assert.equal(causeDonationShares(usd(1700n, 250n), "tl").cause, "95.5%");
  // A gift whose parts are a stroop off a round share (the contract floors) still reads whole basis points, and the four
  // always add up to 100%: the cause gets what the fees leave.
  const odd = { gross: "123456789", organizer: String(123456789n * 250n / 10_000n), vault: "1234567", salapi: "1234567" };
  assert.deepEqual(causeDonationShares(odd, "en"), { organizer: "2.5%", vault: "1%", salapi: "1%", cause: "95.5%" });
  for (const bps of [0n, 1n, 125n, 250n, 333n, 500n, 1000n]) for (const cents of [1n, 17n, 333n, 1700n, 99_999n]) {
    const shares = causeDonationShares(usd(cents, bps), "en");
    const sum = Object.values(shares).reduce((total, label) => total + Math.round(Number(label.replace("%", "")) * 100), 0);
    assert.equal(sum, 10_000, `${cents} cents at ${bps} bps: ${JSON.stringify(shares)}`);
  }
});

test("the amount step validates on the client and never shows raw stroops", () => {
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  const css = source("../components/screens/PrototypeDonationScreen.module.css");
  // A text field with a decimal keypad at 56px: no native stepper and no iOS focus zoom.
  assert.match(screen, /<input id="cause-donation-amount" data-testid="cause-v2-donation-amount"\n\s+inputMode="decimal"/);
  assert.doesNotMatch(screen, /type="number"/);
  assert.match(css, /\.amountInput input \{[^}]*font-size: 56px/);
  assert.match(css, /\.amountInput input \{ font-size: 52px; \}/);
  assert.match(screen, /const PRESETS = \[200, 500, 1000, 2000\];/);
  assert.match(screen, /disabled=\{tooSmall \|\| insufficient \|\| busy/);
  assert.match(screen, /t\("Enter \$1 or more\."\)/);
  assert.match(screen, /t\("That is more than your Salapi balance of \{balance\}\."/);
  // Add money goes through the Top up mark, so coming back pops to this Amount entry (prototype useAddMoney).
  assert.match(screen, /const addMoney = useAddMoney\(\);/);
  assert.match(screen, /t\("Your wallet is empty"\)/);
  assert.match(screen, /t\("Your balance is under \$1"\)/);
  // Paused and ended causes say why instead of showing an active form.
  assert.match(screen, /t\("Donations are paused"\) : t\("This cause has ended"\)/);
  // Money is shown through the formatters, never as stroop integers.
  assert.doesNotMatch(screen, /stroops<\/|\} stroops|XLM stroops/);
  assert.match(screen, /formatXlmDisplay\(preview\.amountStroops, 7\)/);
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.doesNotMatch(detail, /\} stroops|feeStroops\}/);
});

test("figures, status words and reach come from the verified campaign and the server clock", () => {
  const now = "1800000000";
  const config = { creator: "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT", beneficiary: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
    token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", organizerFeeBps: 500, recurring: false,
    fundingDeadline: String(1800000000 + 18 * 86_400 - 60) };
  const base = { state: "Funding" as const, paused: false, config, netTotal: "862070000", goal: "1540000000", fundingClosedAt: "0", donorCount: 41 };
  assert.equal(causeV2FundingOpen(base, now), true);
  assert.equal(causeV2Finished(base, now), false);
  // Whole days, rounded down like the Causes list: a minute short of 18 days is 17.
  assert.deepEqual(causeV2Reach(base, now), { daysLeft: 17, lastDaySeconds: null, closedAt: null, donors: 41 });
  assert.equal(causeV2Reach({ ...base, config: { ...config, fundingDeadline: String(1800000000 + 18 * 86_400) } }, now).daysLeft, 18);
  assert.equal(causeV2ProgressPercent(base), 55.97);
  assert.equal(causeV2StatusWord(base, now), "Funding");
  assert.equal(causeV2StatusWord({ ...base, paused: true }, now), "Paused");
  // The deadline passed while the chain still reads Funding: the cause is closed to donations.
  const late = { ...base, config: { ...config, fundingDeadline: "1799999999" } };
  assert.equal(causeV2FundingOpen(late, now), false);
  assert.equal(causeV2StatusWord(late, now), "Awaiting proof");
  assert.equal(causeV2Finished({ ...base, netTotal: base.goal }, now), true);
  assert.equal(causeV2StatusWord({ ...base, state: "Approved" as const }, now), "Proof approved");
  assert.equal(causeV2StatusWord({ ...base, state: "Refundable" as const }, now), "Refund available");
});

test("every cause and donate phrase has Tagalog, Indonesian and Vietnamese", () => {
  for (const [key, row] of Object.entries(CAUSE_V42_COPY)) {
    assert.equal(row.length, 3, key);
    for (const text of row) assert.ok(text.trim().length > 0, key);
    const names = (key.match(/\{\w+\}/g) ?? []).sort();
    for (const text of row) assert.deepEqual((text.match(/\{\w+\}/g) ?? []).sort(), names, `${key} → ${text}`);
  }
  assert.equal(causeCopy("tl")("Review donation"), "I-review ang donasyon");
  assert.equal(causeCopy("id")("Amount · USD"), "Jumlah · USD");
  assert.equal(causeCopy("en")("{n} days left", { n: 18 }), "18 days left");
  assert.equal(causeCopy("tl")("{n} days left", { n: 18 }), "18 araw na lang");
});

test("Donate checks the spendable balance (amount, then amount plus network fee) and answers a shortfall with a typed code", () => {
  const actions = source("../app/cause-v2-actions.ts");
  const prepare = actions.slice(actions.indexOf("export async function causeV2PrepareDonation"), actions.indexOf("export async function causeV2ConfirmDonation"));
  assert.match(prepare, /const beforeFee = spendShortfall\(amount, spending\.balance\);\n\s*if \(beforeFee\) return insufficientBalanceResult\(beforeFee\);/);
  assert.match(prepare, /spendShortfall\(amount, spending\.balance, BigInt\(prepared\.feeStroops\)\)/);
  assert.match(prepare, /insufficientBalanceResult\(unknownFeeShortfall\(spending\.balance\)\)/);
  assert.doesNotMatch(prepare, /Number\(amountUsd\)/, "USD cents are parsed as integers");
  const confirm = actions.slice(actions.indexOf("export async function causeV2ConfirmDonation"), actions.indexOf("export async function causeV2PrepareRelease"));
  assert.match(confirm, /submitFailure\(result\.error, \{ amountStroops: amount, feeStroops: BigInt\(intent\.feeStroops\), balance: fresh\?\.ok \? fresh\.balance : null \}\)/);
  assert.doesNotMatch(confirm, /pending: result\.pending, hash, link: txLink\(hash\), error: result\.error/, "a rejected submission is never passed through raw");
});

test("the Donate amount step names the limit or the reserve, and a balance rejection at Review is not shown as a receipt", () => {
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  // The route's server-started read stands in for the first fetch only (perf round 4).
  assert.match(screen, /useSpendingBalance\(step === "success" \? null : "\/api\/account\/spending", harnessBalance, initialReads\?\.spending \?\? null\)/);
  assert.match(screen, /spendShortfall\(estimatedStroops, spendable, feeAllowance\)/);
  assert.match(screen, /lineForShortfall\(locale, gap, price, limit => t\("That is more than your Salapi balance of \{balance\}\.", \{ balance: limit \}\)\)/);
  assert.match(screen, /> usableStroops;/);
  assert.match(screen, /disabled=\{presetOff\(value\)\}/);
  // Only ok, or a submission still pending with its hash, opens Success; a balance rejection is handled first.
  assert.ok(screen.indexOf("if (isInsufficientBalance(result)) {") < screen.indexOf("if (hash && \"pending\" in result && result.pending === true) { toSuccess(hash); return; }"));
  assert.doesNotMatch(screen, /Number\(BigInt\(availableStroops\)\) \/ 10_000_000 \* price/, "balance cents come from bigint stroops");
});

test("a Donate confirm rejected with a hash but not pending (tx_insufficient_fee) stays on Review and never opens Success", () => {
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  const start = screen.indexOf("const confirm = async () => {");
  const confirm = screen.slice(start, screen.indexOf("\n  const ", start + 10));
  // The only Success paths: ok, or pending === true with a hash (or the recovery read of a pending operation).
  const toSuccess = confirm.match(/toSuccess\([^)]*\)/g) ?? [];
  // Only a confirmed result hands its receipt to Success; a pending hash never does.
  assert.deepEqual(toSuccess, ["toSuccess(result.hash, result)", "toSuccess(hash)", "toSuccess(pending.pending.transactionHash)", "toSuccess(pending.pending.transactionHash)"]);
  assert.match(confirm, /if \(hash && "pending" in result && result\.pending === true\) \{ toSuccess\(hash\); return; \}/);
  assert.match(confirm, /if \(hash\) \{\n\s*try \{ sessionStorage\.removeItem\(causeV2ReviewKey\(id\)\); \}[^\n]*\n\s*setPreview\(null\); setRecoveryError\(balanceMessage\(locale, result\.error\)\);\n\s*return;/);
  // The server answers tx_insufficient_fee with a sentence, pending false, and its hash.
  const actions = source("../app/cause-v2-actions.ts");
  const submit = actions.slice(actions.indexOf("export async function causeV2ConfirmDonation"), actions.indexOf("export async function causeV2PrepareRelease"));
  assert.match(submit, /pending: false as const, hash, link: txLink\(hash\)/);
});

test("every screen counts whole days left the same way, rounded down (prototype: 7.7 hours left is the Last day)", () => {
  const now = "1800000000";
  assert.equal(causeDaysLeft(String(1800000000 + 18 * 86_400 - 60), now), 17);
  assert.equal(causeDaysLeft(String(1800000000 + 18 * 86_400), now), 18);
  assert.equal(causeDaysLeft(String(1800000000 + 7.7 * 3600), now), 0);
  assert.equal(causeDaysLeft("1799999999", now), 0);
  // The Causes list (floor inline), the Home peek and the Cause v1 page use the same rule; none rounds up.
  assert.ok(source("../components/screens/CauseV1CausesScreen.tsx").includes("Number(remainingSeconds / 86_400n)"));
  assert.ok(source("../components/CausePeek.tsx").includes("causeDaysLeft(cause.fundingDeadline, now)"));
  assert.ok(source("../components/screens/CauseV1DetailScreen.tsx").includes("Math.floor(remainingMs / 86_400_000)"));
  for (const path of ["../components/CausePeek.tsx", "../components/screens/CauseV1DetailScreen.tsx", "../lib/cause-v2-view.ts"]) {
    const text = source(path);
    assert.ok(!text.includes("86_399n") && !text.includes("Math.ceil(remainingMs"), path);
  }
});

test("Review prepares a donation again 15 s before its 120 s intent expires, at most 10 times on its own, never from a hidden tab", () => {
  // Testers #13, #20, #28 (19 Dec 2026) read Review for over 2 minutes and Confirm sent them back to Amount.
  const now = Date.parse("2026-12-19T05:00:00.000Z");
  const deadline = now + 120_000;
  const shown = { visible: true, refreshes: 0 };
  assert.equal(REVIEW_TTL_MS, CONFIRMATION_INTENT_TTL_SECONDS * 1000, "the intent's own life");
  assert.equal(REVIEW_REFRESH_LEAD_MS, 15_000);
  assert.equal(REVIEW_AUTO_REFRESHES, 10);
  assert.equal(reviewRefreshDelay(deadline, now, shown), 105_000, "a fresh Review refreshes 15 s before its end");
  assert.equal(reviewRefreshDelay(deadline, now + 105_000, shown), 0);
  assert.equal(reviewRefreshDelay(deadline, now + 300_000, shown), 0, "past its expiry: now");
  assert.equal(reviewRefreshDelay(deadline, now, { visible: false, refreshes: 0 }), null, "a hidden tab sets no timer");
  assert.equal(reviewRefreshDelay(deadline, now, { visible: true, refreshes: 9 }), 105_000);
  assert.equal(reviewRefreshDelay(deadline, now, { visible: true, refreshes: 10 }), null, "an idle tab stops after 10");
  // The donor's own act (the tab back, Confirm) is held back by neither: due means prepare again, else Confirm sends.
  assert.equal(reviewRefreshDelay(deadline, now + 110_000), 0);
  assert.equal(reviewRefreshDelay(deadline, now + 60_000), 45_000, "time left: Confirm sends as before");
  assert.equal(reviewRefreshDelay(NaN, now), 0, "an unreadable expiry is never sent");
  // Confirm knows the server's own answer for an expired intent.
  const thrown = /throw new Error\("(This confirmation expired[^"]*)"\)/.exec(source("../lib/server/confirmationIntent.ts"))?.[1] ?? "";
  assert.match(thrown, EXPIRED_INTENT);
  for (const notice of ["Review refreshed. Check the amount and confirm again.", "Review refreshed with new figures. Check them before you confirm."] as const)
    assert.ok(CAUSE_V42_COPY[notice].every(Boolean), `"${notice}" in every language`);
});

test("a Review runs out 120 s after Prepare was asked on this device's clock, whatever the server's clock says", () => {
  // Review 19 Dec 2026: read against the server's expiresAt, a device clock 105 s ahead saw every Review as due, so it
  // prepared again without end and Confirm never sent. Counted from askedAt, the clock's offset moves nothing.
  const asked = Date.parse("2026-12-19T05:00:00.000Z");
  const ahead = { expiresAt: new Date(asked + 120_000 - 105_000).toISOString(), askedAt: asked };
  assert.equal(reviewDeadline(ahead), asked + 120_000);
  assert.equal(reviewRefreshDelay(reviewDeadline(ahead), asked + 1_000), 104_000, "time left: Confirm sends");
  const behind = { expiresAt: new Date(asked + 120_000 + 90_000).toISOString(), askedAt: asked };
  assert.equal(reviewRefreshDelay(reviewDeadline(behind), asked + 110_000), 0, "a clock behind still refreshes in time");
  // A Review saved before askedAt (an open tab across this deploy) has only expiresAt.
  assert.equal(reviewDeadline({ expiresAt: new Date(asked).toISOString() }), asked);
  assert.equal(reviewDeadline({ expiresAt: new Date(asked).toISOString(), askedAt: Number.NaN }), asked);
  // Restored on such a clock, the saved Review is still the one this tab may confirm, until its own 120 s are up.
  const page = { campaignId: "5", routeId: "v2-5", contractId: "C1" };
  const saved = JSON.stringify({ ok: true, intentId: "intent-1", campaignId: "5", routeId: "v2-5", contractId: "C1", amountUsd: "10.00",
    amountStroops: "1", netStroops: "1", vaultFeeStroops: "0", salapiFeeStroops: "0", organizerFeeStroops: "0", feeStroops: "1",
    expiresAt: new Date(asked - 5_000).toISOString(), askedAt: asked });
  assert.equal(readCauseV2Review(saved, page, asked + 1_000)?.intentId, "intent-1", "a clock 125 s ahead no longer loses the Review");
  assert.equal(readCauseV2Review(saved, page, asked + 120_000), null, "120 s after it was asked, it is gone");
});
