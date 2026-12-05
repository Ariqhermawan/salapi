import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as spendCheck from "../lib/spend-check.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import * as balanceCopy from "../lib/i18n/insufficient-balance.ts";
import type { Locale } from "../lib/i18n/config.ts";

const { BALANCE_MESSAGES, BALANCE_UNAVAILABLE, NETWORK_FEE_ESTIMATE_STROOPS, USDC_BALANCE_REFUSED, USDC_TRUSTLINE_REFUSED, isBalanceUnavailable,
  isInsufficientBalance, isUsdcBalanceRefused, isUsdcTrustlineRefused } = spendCheck;
const { USDC_BALANCE_MESSAGES, USDC_BALANCE_UNAVAILABLE, USDC_SHORTFALL, isUsdcBalanceUnavailable, isUsdcRecipientReason, isUsdcShortfall,
  usdcBalanceUnavailableResult, usdcShortfallCopy, usdcShortfallResult, usdcSpendCheck, usdcSpendingFromResponse, usdcSubmitFailure,
  validUsdcSpending } = usdcSpend;
const { INSUFFICIENT_BALANCE_COPY, balanceText } = balanceCopy;
type Input = usdcSpend.UsdcSpendCheckInput;

const USDC = 10_000_000n; // units in one USDC
const XLM = 10_000_000n; // stroops in one XLM
const FEE = 120_000n; // 0.012 XLM, a typical prepared Soroban fee
// 25 USDC available on an authorized line, and 3 XLM available for fees.
const usdc = { trustline: true, authorized: true, availableUnits: (25n * USDC).toString() };
const xlm = { availableStroops: (3n * XLM).toString() };
const check = (overrides: Partial<Input> = {}) => usdcSpendCheck({ amountUnits: 10n * USDC, usdc, xlm, feeStroops: FEE, ...overrides });
const reason = (overrides: Partial<Input> = {}) => { const result = check(overrides); return result.ok ? "ok" : result.reason; };

test("an amount within USDC available and a fee within XLM available fit, to the unit and the stroop", () => {
  assert.deepEqual(check(), { ok: true });
  assert.deepEqual(check({ amountUnits: 25n * USDC }), { ok: true });
  assert.deepEqual(check({ amountUnits: 1n }), { ok: true });
  assert.deepEqual(check({ feeStroops: 3n * XLM }), { ok: true });
  assert.deepEqual(check({ feeStroops: 0n }), { ok: true });
});

test("balance compares the amount with USDC available only: the fee never lowers the USDC limit", () => {
  // The whole USDC balance is spendable with a fee, because the fee is XLM. The XLM rule (spendShortfall) would refuse it.
  assert.deepEqual(check({ amountUnits: 25n * USDC, feeStroops: NETWORK_FEE_ESTIMATE_STROOPS }), { ok: true });
  const gap = check({ amountUnits: 25n * USDC + 1n });
  assert.deepEqual(gap, { ok: false, reason: "balance", availableUnits: usdc.availableUnits, xlmAvailableStroops: xlm.availableStroops,
    feeStroops: FEE.toString() });
  assert.equal(reason({ amountUnits: usdcMoney.MAX_I128_UNITS }), "balance");
  assert.equal(reason({ amountUnits: 1n, usdc: { ...usdc, availableUnits: "0" } }), "balance");
});

test("fee compares the network fee with XLM available, independent of the amount", () => {
  const poor = { availableStroops: (FEE - 1n).toString() };
  for (const amountUnits of [1n, 10n * USDC, 25n * USDC]) {
    const gap = check({ amountUnits, xlm: poor });
    assert.equal(gap.ok, false);
    assert.equal(!gap.ok && gap.reason, "fee", `${amountUnits}`);
    assert.equal(!gap.ok && gap.availableUnits, usdc.availableUnits, "the USDC limit is untouched by the fee");
  }
  assert.deepEqual(check({ xlm: { availableStroops: FEE.toString() } }), { ok: true });
  // Before Review the screen leaves the 0.1 XLM ceiling: 0.05 XLM available is short whatever the amount.
  assert.equal(reason({ amountUnits: 1n, feeStroops: NETWORK_FEE_ESTIMATE_STROOPS, xlm: { availableStroops: "500000" } }), "fee");
  assert.equal(reason({ xlm: { availableStroops: "0" } }), "fee");
});

test("the wallet's own line comes first: no trustline, then not authorized", () => {
  const none = { trustline: false, authorized: false, availableUnits: "0" };
  const frozen = { trustline: true, authorized: false, availableUnits: "0" };
  assert.equal(reason({ usdc: none }), "no_trustline");
  assert.equal(reason({ usdc: frozen }), "unauthorized");
  // Even with no XLM, no recipient line and an amount past everything, the wallet's own line is named first.
  const everythingWrong: Partial<Input> = { amountUnits: 100n * USDC, xlm: { availableStroops: "0" }, recipient: null };
  assert.equal(reason({ usdc: none, ...everythingWrong }), "no_trustline");
  assert.equal(reason({ usdc: frozen, ...everythingWrong }), "unauthorized");
  assert.equal(reason({ ...everythingWrong }), "recipient_trustline");
  assert.equal(reason({ ...everythingWrong, recipient: { trustline: true, authorized: true } }), "balance");
  assert.equal(reason({ xlm: { availableStroops: "0" }, amountUnits: 100n * USDC }), "balance");
});

test("a recipient must hold an authorized line; an account that never existed counts as no trustline", () => {
  assert.deepEqual(check({ recipient: { trustline: true, authorized: true } }), { ok: true });
  assert.equal(reason({ recipient: null }), "recipient_trustline");
  assert.equal(reason({ recipient: { trustline: false, authorized: false } }), "recipient_trustline");
  assert.equal(reason({ recipient: { trustline: true, authorized: false } }), "recipient_unauthorized");
  // No recipient at all (a contract call: donate, contribute) checks no recipient line.
  assert.deepEqual(check({ recipient: undefined }), { ok: true });
});

test("a recipient whose trustline limit has no room for the amount is its own reason; an unknown limit is never refused on a guess", () => {
  const room = (headroomUnits: string | null | undefined) => ({ trustline: true, authorized: true, ...(headroomUnits === undefined ? {} : { headroomUnits }) });
  // $10 to a line with $9.9999999 of room: Stellar would refuse to credit it.
  assert.equal(reason({ recipient: room((10n * USDC - 1n).toString()) }), "recipient_line_full");
  assert.equal(reason({ recipient: room("0") }), "recipient_line_full");
  // Exactly enough room fits, to the unit; more room fits.
  assert.deepEqual(check({ recipient: room((10n * USDC).toString()) }), { ok: true });
  assert.deepEqual(check({ recipient: room("9223372036854775807") }), { ok: true });
  // A limit Horizon did not report (null) or a line read before headroom was known (left out) is not refused.
  assert.deepEqual(check({ recipient: room(null) }), { ok: true });
  assert.deepEqual(check({ recipient: room(undefined) }), { ok: true });
  // A missing or frozen line is named first; a full line comes before this wallet's own USDC amount.
  assert.equal(reason({ recipient: { trustline: false, authorized: false, headroomUnits: "0" } }), "recipient_trustline");
  assert.equal(reason({ recipient: { trustline: true, authorized: false, headroomUnits: "0" } }), "recipient_unauthorized");
  assert.equal(reason({ amountUnits: 100n * USDC, recipient: room("0") }), "recipient_line_full");
  assert.equal(reason({ usdc: { trustline: false, authorized: false, availableUnits: "0" }, recipient: room("0") }), "no_trustline");
  // A malformed headroom fails closed instead of passing the check.
  for (const headroomUnits of ["-1", "01", "1.5", "1e3", "9223372036854775808", 5 as never])
    assert.throws(() => check({ recipient: room(headroomUnits) }), /Invalid recipient line/, String(headroomUnits));
  assert.equal(isUsdcRecipientReason("recipient_line_full"), true);
  assert.equal(isUsdcRecipientReason("recipient_trustline"), true);
  assert.equal(isUsdcRecipientReason("recipient_unauthorized"), true);
  for (const other of ["balance", "fee", "no_trustline", "unauthorized", undefined]) assert.equal(isUsdcRecipientReason(other), false);
});

test("malformed amounts, fees and balances are refused instead of becoming usable money", () => {
  for (const amountUnits of [0n, -1n, usdcMoney.MAX_I128_UNITS + 1n, 1 as never, "1" as never]) assert.throws(() => check({ amountUnits }), RangeError);
  for (const feeStroops of [-1n, usdcMoney.MAX_I64_UNITS + 1n, 1 as never]) assert.throws(() => check({ feeStroops }), RangeError);
  for (const bad of [
    { usdc: { ...usdc, availableUnits: "-1" } }, { usdc: { ...usdc, availableUnits: "01" } }, { usdc: { ...usdc, availableUnits: "1.5" } },
    { usdc: { ...usdc, availableUnits: (usdcMoney.MAX_I64_UNITS + 1n).toString() } },
    { usdc: { trustline: false, authorized: false, availableUnits: "5" } }, { usdc: { trustline: false, authorized: true, availableUnits: "0" } },
    { usdc: { trustline: true, authorized: false, availableUnits: "5" } }, { usdc: { ...usdc, trustline: "yes" } as never },
    { usdc: null as never }, { xlm: { availableStroops: "-1" } }, { xlm: { availableStroops: "1e3" } }, { xlm: {} as never }, { xlm: null as never },
  ] as Partial<Input>[]) assert.throws(() => check(bad), /Invalid balance/, JSON.stringify(bad));
});

test("the spending response's optional usdc line is parsed fail-closed and never required", () => {
  assert.deepEqual(usdcSpendingFromResponse({ ok: true, usdc }), usdc);
  assert.deepEqual(usdcSpendingFromResponse({ ok: true, usdc: { trustline: false, authorized: false, availableUnits: "0" } }),
    { trustline: false, authorized: false, availableUnits: "0" });
  // Extra keys are dropped; only the three fields come back.
  assert.deepEqual(usdcSpendingFromResponse({ usdc: { ...usdc, secret: "x" } }), usdc);
  for (const response of [null, undefined, "x", {}, { usdc: null }, { usdc: [] }, { usdc: { ...usdc, availableUnits: 5 } },
    { usdc: { trustline: false, authorized: false, availableUnits: "1" } }, { usdc: { trustline: true, authorized: false, availableUnits: "1" } }]) {
    assert.equal(usdcSpendingFromResponse(response), null, JSON.stringify(response));
  }
  assert.equal(validUsdcSpending(usdc), true);
  assert.equal(validUsdcSpending({ trustline: true, authorized: false, availableUnits: "0" }), true);
});

test("each reason has its own English line with exact figures: USDC floored in $, the fee rounded up in XLM", () => {
  const figures = { availableUnits: "124999999", xlmAvailableStroops: "500001", feeStroops: "1000000" };
  const line = (reason: usdcSpend.UsdcShortfallReason, recipient?: string) =>
    usdcShortfallResult({ ok: false, reason, ...figures }, recipient).error;
  assert.equal(line("balance"), "That is more than your USDC balance of $12.49.");
  assert.equal(line("fee"), "You need up to 0.10 XLM for the Stellar network fee, and your wallet has 0.05 XLM available. Add XLM to continue.");
  assert.equal(line("no_trustline"), "Enable USDC for this wallet first.");
  assert.equal(line("unauthorized"), "Circle has not authorized this wallet's USDC.");
  assert.equal(line("recipient_trustline", "maria"), "@maria can't receive USDC yet.");
  assert.equal(line("recipient_unauthorized", "@maria"), "@maria can't receive USDC yet.");
  assert.throws(() => line("recipient_trustline"), /recipient username/);
  assert.throws(() => line("recipient_trustline", " @ "), /recipient username/);
  assert.equal(line("recipient_line_full", "@maria"), "@maria can't receive that much USDC right now. Their USDC limit is full.");
  assert.throws(() => line("recipient_line_full"), /recipient username/);
  // A fee of 120,000 stroops reads 0.02 (rounded up); XLM available reads floored.
  assert.equal(usdcShortfallCopy({ reason: "fee", availableUnits: "0", xlmAvailableStroops: "119999", feeStroops: "120000" }).vars.fee, "0.02");
  assert.equal(usdcShortfallCopy({ reason: "fee", availableUnits: "0", xlmAvailableStroops: "119999", feeStroops: "120000" }).vars.xlm, "0.01");
  // No USDC line ever tells the person to try a smaller amount.
  for (const message of Object.values(USDC_BALANCE_MESSAGES)) assert.doesNotMatch(message, /smaller amount/i);
});

test("USDC results are their own code, so the XLM screens never read them as an XLM shortfall", () => {
  const result = usdcShortfallResult({ ok: false, reason: "fee", availableUnits: "5", xlmAvailableStroops: "1", feeStroops: "2" });
  assert.deepEqual(result, { ok: false, code: USDC_SHORTFALL, asset: "USDC", reason: "fee", availableUnits: "5", xlmAvailableStroops: "1",
    feeStroops: "2", error: "You need up to 0.01 XLM for the Stellar network fee, and your wallet has 0.00 XLM available. Add XLM to continue." });
  assert.ok(isUsdcShortfall(result));
  assert.equal(isInsufficientBalance(result), false);
  const unavailable = usdcBalanceUnavailableResult();
  assert.deepEqual(unavailable, { ok: false, code: USDC_BALANCE_UNAVAILABLE, asset: "USDC", error: USDC_BALANCE_MESSAGES.unavailable });
  assert.ok(isUsdcBalanceUnavailable(unavailable));
  assert.equal(isUsdcShortfall(unavailable), false);
  assert.equal(isUsdcShortfall({ code: USDC_SHORTFALL }), false);
});

test("an amount of zero is refused, never \"fits\": a USDC SAC transfer of 0 succeeds on chain and moves nothing", () => {
  assert.throws(() => check({ amountUnits: 0n }), /Invalid USDC amount/);
  // Even with every line in order and nothing to pay, zero is not an amount.
  assert.throws(() => check({ amountUnits: 0n, feeStroops: 0n, recipient: { trustline: true, authorized: true } }), RangeError);
  assert.deepEqual(check({ amountUnits: 1n }), { ok: true });
});

test("USDC balance unavailable has its own code: the XLM screens' balance_unavailable guard never catches it", () => {
  const unavailable = usdcBalanceUnavailableResult();
  assert.equal(unavailable.code, "usdc_balance_unavailable");
  assert.notEqual(unavailable.code, BALANCE_UNAVAILABLE);
  // SendScreen and the XLM donate/contribute screens branch on isBalanceUnavailable and render XLM copy.
  assert.equal(isBalanceUnavailable(unavailable), false);
  assert.equal(isInsufficientBalance(unavailable), false);
  assert.ok(isUsdcBalanceUnavailable(unavailable));
  // And the XLM answer is never read as the USDC one.
  assert.equal(isUsdcBalanceUnavailable(spendCheck.balanceUnavailableResult()), false);
  assert.equal(isUsdcBalanceUnavailable({ code: USDC_BALANCE_UNAVAILABLE }), false, "the asset is part of the answer");
});

test("a failed direct USDC transfer rereads both lines and names whose trustline, in the design's words", () => {
  const recipientLine = { trustline: true, authorized: true };
  const failure = (text: string, overrides: Partial<usdcSpend.UsdcSubmitFailureInput> = {}) =>
    usdcSubmitFailure(text, { amountUnits: 10n * USDC, feeStroops: FEE, usdc, xlm, recipient: recipientLine, recipientName: "maria", ...overrides });
  const missing = "HostError: Error(Contract, #13)", deauthorized = "HostError: Error(Contract, #11)";
  // The recipient removed its line between Review and Confirm.
  const gone = failure(missing, { recipient: { trustline: false, authorized: false } });
  assert.ok(isUsdcShortfall(gone)); assert.equal(gone.reason, "recipient_trustline"); assert.equal(gone.error, "@maria can't receive USDC yet.");
  assert.equal(failure(missing, { recipient: null }).error, "@maria can't receive USDC yet.", "an account that is gone");
  const frozenRecipient = failure(deauthorized, { recipient: { trustline: true, authorized: false } });
  assert.ok(isUsdcShortfall(frozenRecipient)); assert.equal(frozenRecipient.reason, "recipient_unauthorized");
  // Circle froze this wallet's own line.
  const frozen = failure(deauthorized, { usdc: { trustline: true, authorized: false, availableUnits: "0" } });
  assert.ok(isUsdcShortfall(frozen)); assert.equal(frozen.reason, "unauthorized"); assert.equal(frozen.error, USDC_BALANCE_MESSAGES.unauthorized);
  const none = failure(missing, { usdc: { trustline: false, authorized: false, availableUnits: "0" } });
  assert.ok(isUsdcShortfall(none)); assert.equal(none.reason, "no_trustline"); assert.equal(none.error, USDC_BALANCE_MESSAGES.noTrustline);
  // The USDC spent elsewhere meanwhile: the USDC limit, never an XLM one.
  const spent = failure("HostError: Error(Contract, #10)", { usdc: { ...usdc, availableUnits: (5n * USDC).toString() } });
  assert.ok(isUsdcShortfall(spent)); assert.equal(spent.reason, "balance"); assert.equal(spent.error, "That is more than your USDC balance of $5.00.");
  // The XLM for the fee spent meanwhile: "add XLM", whatever the USDC amount.
  const fee = failure("txFailed", { xlm: { availableStroops: (FEE - 1n).toString() } });
  assert.ok(isUsdcShortfall(fee)); assert.equal(fee.reason, "fee");
});

test("a recipient whose limit filled up is named from the reread, never \"your USDC balance was too low\"", () => {
  // A full recipient line trips the SAC's balance error (#10): by its code alone it reads as this wallet's USDC.
  const limitText = "HostError: Error(Contract, #10) resulting balance is not within the allowed range";
  const input = (overrides: Partial<usdcSpend.UsdcSubmitFailureInput> = {}): usdcSpend.UsdcSubmitFailureInput =>
    ({ amountUnits: 10n * USDC, feeStroops: FEE, usdc, xlm, recipientName: "maria", ...overrides });
  for (const headroomUnits of ["0", (10n * USDC - 1n).toString()]) {
    const full = usdcSubmitFailure(limitText, input({ recipient: { trustline: true, authorized: true, headroomUnits } }));
    assert.ok(isUsdcShortfall(full), headroomUnits); assert.equal(full.reason, "recipient_line_full");
    assert.equal(full.error, "@maria can't receive that much USDC right now. Their USDC limit is full.");
    assert.notEqual(full.code, USDC_BALANCE_REFUSED);
  }
  // Room enough on the reread (a race), or a limit that is not known: the result codes decide, as before.
  for (const recipient of [{ trustline: true, authorized: true, headroomUnits: (10n * USDC).toString() }, { trustline: true, authorized: true, headroomUnits: null }])
    assert.deepEqual(usdcSubmitFailure(limitText, input({ recipient })),
      { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: "balance", error: BALANCE_MESSAGES.usdcBalance });
  // Without the username a recipient answer names, the result codes answer typed (as for a missing line).
  assert.equal(usdcSubmitFailure(limitText, input({ recipient: { trustline: true, authorized: true, headroomUnits: "0" }, recipientName: undefined })).code,
    USDC_BALANCE_REFUSED);
});

test("when the lines cannot be read again, a direct SAC #13 or #11 is still typed, never the generic rejection", () => {
  for (const [code, reason] of [["#13", "trustline_missing"], ["#11", "trustline_unauthorized"]] as const) {
    for (const overrides of [{ usdc: null }, { xlm: null }, { usdc: null, xlm: null }, {}, { recipientName: undefined, recipient: null }] as
      Partial<usdcSpend.UsdcSubmitFailureInput>[]) {
      const result = usdcSubmitFailure(`HostError: Error(Contract, ${code})`, { amountUnits: 10n * USDC, feeStroops: FEE, usdc, xlm, ...overrides });
      assert.ok(isUsdcTrustlineRefused(result), `${code} ${JSON.stringify(overrides)}`);
      assert.deepEqual(result, { ok: false, code: USDC_TRUSTLINE_REFUSED, asset: "USDC", reason, error: BALANCE_MESSAGES.trustline });
      assert.notEqual(result.error, BALANCE_MESSAGES.rejected);
      assert.equal(isInsufficientBalance(result), false); assert.equal(isUsdcShortfall(result), false);
    }
  }
  // Other failures keep the shared answers, and raw network text never passes.
  assert.deepEqual(usdcSubmitFailure("txBadSeq", { amountUnits: 10n * USDC, feeStroops: FEE, usdc: null, xlm: null }),
    { ok: false, error: BALANCE_MESSAGES.rejected });
  assert.deepEqual(usdcSubmitFailure("tx_insufficient_fee", { amountUnits: 10n * USDC, feeStroops: FEE, usdc, xlm }),
    { ok: false, error: BALANCE_MESSAGES.feeTooLow });
});

test("a failed USDC transfer never answers with the XLM insufficient_balance code, read again or not", () => {
  const input = (overrides: Partial<usdcSpend.UsdcSubmitFailureInput> = {}): usdcSpend.UsdcSubmitFailureInput =>
    ({ amountUnits: 10n * USDC, feeStroops: FEE, usdc, xlm, recipient: { trustline: true, authorized: true }, recipientName: "maria", ...overrides });
  // The re-read could not run (null lines), or it ran and everything fits now (a race): the result codes decide.
  for (const reread of [{ usdc: null, xlm: null }, { usdc: null }, { xlm: null }, {}] as Partial<usdcSpend.UsdcSubmitFailureInput>[]) {
    for (const text of ["HostError: Error(Contract, #10)", "op_underfunded", "HostError: resulting balance is not within the allowed range"]) {
      const result = usdcSubmitFailure(text, input(reread));
      assert.deepEqual(result, { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: "balance", error: BALANCE_MESSAGES.usdcBalance },
        `${text} ${JSON.stringify(reread)}`);
      assert.equal(isInsufficientBalance(result), false);
    }
    for (const text of ["txInsufficientBalance", "tx_insufficient_balance", "op_low_reserve"]) {
      const result = usdcSubmitFailure(text, input(reread));
      assert.ok(isUsdcBalanceRefused(result), `${text} ${JSON.stringify(reread)}`);
      assert.equal(isInsufficientBalance(result), false);
      // The shortage is the XLM fee: never "Your balance was too low".
      assert.deepEqual(result, { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: "fee", error: BALANCE_MESSAGES.usdcFee });
      assert.notEqual(result.ok === false && "error" in result ? result.error : "", BALANCE_MESSAGES.submitted);
    }
  }
  // When the re-read explains it, the figures come back instead (the USDC limit, or "add XLM" with both figures).
  assert.ok(isUsdcShortfall(usdcSubmitFailure("txInsufficientBalance", input({ xlm: { availableStroops: "0" } }))));
  assert.equal((usdcSubmitFailure("txInsufficientBalance", input({ xlm: { availableStroops: "0" } })) as usdcSpend.UsdcShortfallResult).reason, "fee");
});

test("every USDC line has Tagalog, Indonesian and Vietnamese with the same placeholders", () => {
  for (const message of Object.values(USDC_BALANCE_MESSAGES)) {
    assert.ok(Object.prototype.hasOwnProperty.call(INSUFFICIENT_BALANCE_COPY, message), message);
    const row: readonly string[] = INSUFFICIENT_BALANCE_COPY[message];
    assert.equal(row.length, 3);
    for (const text of row) {
      assert.ok(text.trim() && text !== message, message);
      assert.deepEqual(text.match(/\{\w+\}/g)?.sort() ?? [], message.match(/\{\w+\}/g)?.sort() ?? [], message);
      assert.equal(text.includes("—"), false);
    }
  }
  assert.equal(balanceText("id", USDC_BALANCE_MESSAGES.recipient, { user: "maria" }), "@maria belum bisa menerima USDC.");
  assert.equal(balanceText("vi", USDC_BALANCE_MESSAGES.balance, { balance: "$12.49" }), "Số tiền này vượt quá số dư USDC của bạn là $12.49.");
});

// lib/ui/shortfall-line.ts imports through the "@/" alias, so it runs in a VM against the real modules.
const shortfallSource = readFileSync(new URL("../lib/ui/shortfall-line.ts", import.meta.url), "utf8");
const shortfall = (() => {
  const exports = {} as typeof import("../lib/ui/shortfall-line.ts");
  const modules: Record<string, unknown> = { "@/lib/i18n/insufficient-balance": balanceCopy, "@/lib/spend-check": spendCheck,
    "@/lib/usdc-money": usdcMoney, "@/lib/usdc-spend-check": usdcSpend };
  runInNewContext(ts.transpileModule(shortfallSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, BigInt, require(name: string) { assert.ok(name in modules, `Unexpected ${name}`); return modules[name]; } });
  return exports;
})();

test("the USDC shortfall line: limit in exact dollars with no ≈ XLM, the fee in XLM with its own line, in each language", () => {
  const gap = (reason: usdcSpend.UsdcShortfallReason) => ({ reason, availableUnits: "124999999", xlmAvailableStroops: "500001", feeStroops: "1000000" });
  const expected: Record<Locale, Record<"balance" | "fee" | "no_trustline" | "unauthorized" | "recipient" | "recipientFull", string>> = {
    en: { balance: "That is more than your USDC balance of $12.49.",
      fee: "You need up to 0.10 XLM for the Stellar network fee, and your wallet has 0.05 XLM available. Add XLM to continue.",
      no_trustline: "Enable USDC for this wallet first.", unauthorized: "Circle has not authorized this wallet's USDC.",
      recipient: "@maria can't receive USDC yet.", recipientFull: "@maria can't receive that much USDC right now. Their USDC limit is full." },
    tl: { balance: "Higit ito sa USDC balance mo na $12.49.",
      fee: "Kailangan mo ng hanggang 0.10 XLM para sa Stellar network fee, at 0.05 XLM ang available sa wallet mo. Magdagdag ng XLM para magpatuloy.",
      no_trustline: "I-enable muna ang USDC para sa wallet na ito.", unauthorized: "Hindi pa inaawtorisa ng Circle ang USDC ng wallet na ito.",
      recipient: "Hindi pa makakatanggap ng USDC si @maria.",
      recipientFull: "Hindi makakatanggap si @maria ng ganoon kalaking USDC ngayon. Puno na ang USDC limit niya." },
    id: { balance: "Nominal ini melebihi saldo USDC kamu sebesar $12.49.",
      fee: "Kamu butuh hingga 0.10 XLM untuk biaya jaringan Stellar, dan wallet kamu punya 0.05 XLM yang tersedia. Tambahkan XLM untuk melanjutkan.",
      no_trustline: "Aktifkan USDC untuk wallet ini terlebih dahulu.", unauthorized: "Circle belum mengotorisasi USDC di wallet ini.",
      recipient: "@maria belum bisa menerima USDC.", recipientFull: "@maria tidak bisa menerima USDC sebanyak itu saat ini. Batas USDC-nya sudah penuh." },
    vi: { balance: "Số tiền này vượt quá số dư USDC của bạn là $12.49.",
      fee: "Bạn cần tối đa 0.10 XLM cho phí mạng Stellar, và ví của bạn có 0.05 XLM khả dụng. Hãy thêm XLM để tiếp tục.",
      no_trustline: "Hãy bật USDC cho ví này trước.", unauthorized: "Circle chưa cấp quyền USDC cho ví này.",
      recipient: "@maria chưa thể nhận USDC.", recipientFull: "@maria hiện không thể nhận số USDC lớn như vậy. Hạn mức USDC của họ đã đầy." },
  };
  for (const [locale, lines] of Object.entries(expected) as [Locale, (typeof expected)["en"]][]) {
    assert.equal(shortfall.usdcShortfallLine(locale, gap("balance")), lines.balance, locale);
    assert.equal(shortfall.usdcShortfallLine(locale, gap("fee")), lines.fee, locale);
    assert.equal(shortfall.usdcShortfallLine(locale, gap("no_trustline")), lines.no_trustline, locale);
    assert.equal(shortfall.usdcShortfallLine(locale, gap("unauthorized")), lines.unauthorized, locale);
    assert.equal(shortfall.usdcShortfallLine(locale, gap("recipient_trustline"), { recipient: "maria" }), lines.recipient, locale);
    assert.equal(shortfall.usdcShortfallLine(locale, gap("recipient_unauthorized"), { recipient: "@maria" }), lines.recipient, locale);
    assert.equal(shortfall.usdcShortfallLine(locale, gap("recipient_line_full"), { recipient: "maria" }), lines.recipientFull, locale);
    for (const line of Object.values(lines)) assert.doesNotMatch(line, /≈/);
  }
  // A screen's own prototype line for "more than your balance" gets the floored dollar limit.
  assert.equal(shortfall.usdcShortfallLine("en", gap("balance"), { balanceLine: limit => `More than your balance of ${limit}.` }),
    "More than your balance of $12.49.");
  assert.equal(shortfall.usdcShortfallLine("en", gap("fee"), { balanceLine: () => "unused" }), expected.en.fee);
});

test("the XLM shortfall line is unchanged for the legacy flows", () => {
  const xlmGap = { reason: "fee" as const, spendableStroops: "200000000", limitStroops: "199880000", reserveStroops: "10000000", feeStroops: "120000" };
  assert.equal(shortfall.shortfallLine("en", xlmGap, 0.25, limit => limit), "With the Stellar network fee of up to 0.02 XLM, you can use up to $4.99 (≈ 19.98 XLM).");
  assert.equal(shortfall.shortfallLine("en", { ...xlmGap, reason: "balance" }, null, limit => `More than ${limit}.`), "More than 19.98 XLM.");
});
