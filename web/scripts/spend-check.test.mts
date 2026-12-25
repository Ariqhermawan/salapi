import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { xdr } from "@stellar/stellar-sdk";
import { BALANCE_MESSAGES, BALANCE_UNAVAILABLE, INSUFFICIENT_BALANCE, NETWORK_FEE_ESTIMATE_STROOPS, balanceUnavailableResult, insufficientBalanceResult,
  isBalanceUnavailable, isInsufficientBalance, limitAmount, limitLabel, rawStellarText, spendLimit, spendShortfall, stellarBalanceFailure,
  stellarFailure, submitFailure, unknownFeeShortfall, usdCentsFloor, USDC_BALANCE_REFUSED, USDC_TRUSTLINE_REFUSED, isUsdcBalanceRefused, isUsdcTrustlineRefused,
  xlmCeil2, xlmFloor2 } from "../lib/spend-check.ts";
import { transactionResultCodes } from "../lib/stellar-result-codes.ts";
import { INSUFFICIENT_BALANCE_COPY, balanceMessage, balanceText } from "../lib/i18n/insufficient-balance.ts";

const XLM = 10_000_000n;
// 21 XLM held, a 1 XLM reserve, no liabilities: 20 XLM spendable. At $0.25 that is $5.00.
const balance = { nativeStroops: (21n * XLM).toString(), reserveStroops: XLM.toString(), liabilitiesStroops: "0", availableStroops: (20n * XLM).toString() };
const FEE = 120_000n; // 0.012 XLM, a typical prepared Soroban fee

test("an amount plus its fee within the spendable balance fits, to the stroop", () => {
  assert.equal(spendShortfall(20n * XLM - FEE, balance, FEE), null);
  assert.equal(spendShortfall(20n * XLM, balance), null);
});

test("when the amount alone fits but not with the fee, the fee is named with a usable limit below the amount", () => {
  // The review's repro: $5 at $0.25 is exactly the 20 XLM spendable; with the fee it does not fit.
  const gap = spendShortfall(20n * XLM, balance, FEE);
  assert.deepEqual(gap, { reason: "fee", spendableStroops: (20n * XLM).toString(), limitStroops: (20n * XLM - FEE).toString(),
    reserveStroops: XLM.toString(), feeStroops: FEE.toString() });
  assert.ok(BigInt(gap!.limitStroops!) < 20n * XLM, "the limit is below the amount refused");
});

test("over everything held is a balance shortfall; held but kept by the reserve is a reserve shortfall", () => {
  assert.equal(spendShortfall(40n * XLM, balance, FEE)?.reason, "balance");
  const reserve = spendShortfall(20n * XLM + 4n * 1_000_000n, balance, FEE);
  assert.equal(reserve?.reason, "reserve");
  // Every limit named is below the amount refused.
  for (const amount of [40n * XLM, 20n * XLM + 4_000_000n, 20n * XLM]) {
    const gap = spendShortfall(amount, balance, FEE)!;
    assert.ok(BigInt(gap.limitStroops!) < amount, `${amount}`);
  }
  // Selling liabilities are not spendable either; past them it is the balance again.
  const withLiabilities = { ...balance, liabilitiesStroops: (5n * XLM).toString(), availableStroops: (15n * XLM).toString() };
  assert.equal(spendShortfall(16n * XLM, withLiabilities)?.reason, "reserve");
  assert.equal(spendShortfall(17n * XLM, withLiabilities)?.reason, "balance");
});

test("the usable limit is spendable less the fee, never below zero", () => {
  assert.equal(spendLimit(balance, FEE), 20n * XLM - FEE);
  assert.equal(spendLimit({ availableStroops: "50" }, FEE), 0n);
  assert.equal(spendLimit(balance), 20n * XLM);
  // A screen with the fixed fee ceiling never offers the full balance as an amount.
  assert.equal(spendShortfall(20n * XLM, balance, NETWORK_FEE_ESTIMATE_STROOPS)?.reason, "fee");
  assert.throws(() => spendShortfall(1n, { availableStroops: "-1" }), /Invalid balance/);
});

test("a simulation that fails after the amount fitted names the fee and no limit", () => {
  const gap = unknownFeeShortfall(balance);
  assert.equal(gap.reason, "fee"); assert.equal(gap.limitStroops, null); assert.equal(gap.feeStroops, null);
  const result = insufficientBalanceResult(gap);
  assert.equal(result.error, BALANCE_MESSAGES.feeShort); assert.equal(result.limitStroops, null);
});

test("limits are floored in dollars and XLM; fees are rounded up", () => {
  assert.equal(xlmFloor2(199_999_999n), "19.99");
  assert.equal(xlmFloor2(200_000_000n), "20.00");
  assert.equal(xlmCeil2(120_000n), "0.02");
  assert.equal(xlmCeil2(100_000n), "0.01");
  assert.equal(usdCentsFloor(20n * XLM - FEE, 0.25), 499n); // $4.997 floors to $4.99
  assert.equal(limitAmount(20n * XLM - FEE, 0.25), "$4.99");
  assert.equal(limitLabel(20n * XLM - FEE, 0.25), "$4.99 (≈ 19.98 XLM)");
  assert.equal(limitLabel(12_345_678_901n, 0.125), "$154.32 (≈ 1,234.56 XLM)");
  assert.equal(limitLabel(20n * XLM, null), "20.00 XLM");
});

/** A real TransactionResult as the RPC returns it (decoded), not a string. */
function txResult(result: xdr.TransactionResultResult) {
  return new xdr.TransactionResult({ feeCharged: 100n, result, ext: xdr.TransactionResultExt.v0() });
}
const trapped = xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped()));
const refundableFee = xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(xdr.InvokeHostFunctionResult.invokeHostFunctionInsufficientRefundableFee()));
const underfunded = xdr.OperationResult.opInner(xdr.OperationResultTr.payment(xdr.PaymentResult.paymentUnderfunded()));
const feeBumpInner = (inner: xdr.InnerTransactionResultResult) => xdr.TransactionResultResult.txFeeBumpInnerFailed(new xdr.InnerTransactionResultPair({
  transactionHash: Buffer.alloc(32), result: new xdr.InnerTransactionResult({ feeCharged: 100n, result: inner, ext: xdr.InnerTransactionResultExt.v0() }) }));

test("decoded Stellar results become result-code names, including fee-bump inner results and each operation's code", () => {
  assert.deepEqual(transactionResultCodes(txResult(xdr.TransactionResultResult.txInsufficientBalance())), ["txInsufficientBalance"]);
  assert.deepEqual(transactionResultCodes(txResult(xdr.TransactionResultResult.txInsufficientFee())), ["txInsufficientFee"]);
  assert.deepEqual(transactionResultCodes(txResult(xdr.TransactionResultResult.txFailed([trapped]))), ["txFailed", "invokeHostFunctionTrapped"]);
  assert.deepEqual(transactionResultCodes(txResult(xdr.TransactionResultResult.txFailed([underfunded]))), ["txFailed", "paymentUnderfunded"]);
  assert.deepEqual(transactionResultCodes(txResult(feeBumpInner(xdr.InnerTransactionResultResult.txInsufficientBalance()))), ["txFeeBumpInnerFailed", "txInsufficientBalance"]);
  assert.deepEqual(transactionResultCodes(txResult(xdr.TransactionResultResult.txFailed([refundableFee]))), ["txFailed", "invokeHostFunctionInsufficientRefundableFee"]);
  assert.deepEqual(transactionResultCodes(null), []);
});

/** The error text lib/server/stellar.ts builds from a decoded result. */
const failed = (result: xdr.TransactionResultResult) => `Transaction failed on Testnet (${transactionResultCodes(txResult(result)).join(", ")}). hash=${"a".repeat(64)}`;

test("decoded balance, reserve and fee codes are recognised; other codes are not balance failures", () => {
  assert.equal(stellarBalanceFailure(failed(xdr.TransactionResultResult.txInsufficientBalance())), "insufficient_balance");
  assert.equal(stellarBalanceFailure(failed(feeBumpInner(xdr.InnerTransactionResultResult.txInsufficientBalance()))), "insufficient_balance");
  assert.equal(stellarBalanceFailure(failed(xdr.TransactionResultResult.txFailed([underfunded]))), "insufficient_balance");
  assert.equal(stellarBalanceFailure(failed(xdr.TransactionResultResult.txInsufficientFee())), "insufficient_fee");
  assert.equal(stellarBalanceFailure(failed(xdr.TransactionResultResult.txFailed([refundableFee]))), "insufficient_fee");
  assert.equal(stellarBalanceFailure("op_low_reserve"), "low_reserve");
  assert.equal(stellarBalanceFailure("HostError: resulting balance is not within the allowed range"), "insufficient_balance");
  // #10 is the native asset contract's balance error, and only that contract's.
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #10)", { sac: true }), "insufficient_balance");
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #10)"), null);
  assert.equal(stellarBalanceFailure(failed(xdr.TransactionResultResult.txFailed([trapped]))), null);
  assert.equal(stellarBalanceFailure(failed(xdr.TransactionResultResult.txBadSeq())), null);
});

test("a direct Stellar Asset Contract call (USDC Send) also names a missing trustline (#13) and a deauthorized balance (#11)", () => {
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #13)", { sac: "direct" }), "trustline_missing");
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #11)", { sac: "direct" }), "trustline_unauthorized");
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #10)", { sac: "direct" }), "insufficient_balance");
  // Other numbers, and look-alikes, are not SAC answers.
  for (const text of ["HostError: Error(Contract, #130)", "HostError: Error(Contract, #1)", "HostError: Error(Contract, #3)"])
    assert.equal(stellarBalanceFailure(text, { sac: "direct" }), null, text);
  // Only for direct calls: through Cause v2 (#13 BelowThreshold, #10 NotDonor) or Vault v4 (guardian errors) they mean
  // nothing, and the native-SAC flag keeps today's #10-only reading.
  for (const options of [{}, { sac: false }, { sac: true }]) {
    assert.equal(stellarBalanceFailure("HostError: Error(Contract, #13)", options), null, JSON.stringify(options));
    assert.equal(stellarBalanceFailure("HostError: Error(Contract, #11)", options), null, JSON.stringify(options));
  }
  // On a direct call they come back typed, with their own code and the trustline line, never the generic rejection.
  // Whose line it is cannot be read from the code: USDC Send reads both lines again (usdcSubmitFailure) to name it.
  for (const [code, reason] of [["#13", "trustline_missing"], ["#11", "trustline_unauthorized"]] as const) {
    const text = `HostError: Error(Contract, ${code})`;
    const typed = { ok: false, code: USDC_TRUSTLINE_REFUSED, asset: "USDC", reason, error: BALANCE_MESSAGES.trustline };
    assert.deepEqual(stellarFailure(text, { sac: "direct" }), typed);
    assert.deepEqual(submitFailure(text, { sac: "direct", amountStroops: XLM, feeStroops: FEE, balance }), typed);
    assert.ok(isUsdcTrustlineRefused(stellarFailure(text, { sac: "direct" })));
    assert.equal(isInsufficientBalance(stellarFailure(text, { sac: "direct" })), false);
    // Through any other contract the numbers mean nothing: the generic answer, as before.
    assert.deepEqual(stellarFailure(text, { sac: true }), { ok: false, error: BALANCE_MESSAGES.rejected });
    assert.deepEqual(stellarFailure(text), { ok: false, error: BALANCE_MESSAGES.rejected });
  }
  // #10 is the SAC's own balance error: on a direct call that is the USDC amount, typed as USDC, never the XLM answer.
  assert.deepEqual(stellarFailure("HostError: Error(Contract, #10)", { sac: "direct" }),
    { ok: false, code: USDC_BALANCE_REFUSED, asset: "USDC", reason: "balance", error: BALANCE_MESSAGES.usdcBalance });
  assert.ok(isInsufficientBalance(stellarFailure("HostError: Error(Contract, #10)", { sac: true })), "the native SAC keeps the XLM answer");
});

test("a direct SAC call never gets the XLM insufficient_balance answer: USDC names the asset that was short", () => {
  // The USDC amount: the SAC's balance error, an underfunded operation, or the host's balance text.
  for (const text of ["HostError: Error(Contract, #10)", "op_underfunded", "paymentUnderfunded",
    "HostError: resulting balance is not within the allowed range", failed(xdr.TransactionResultResult.txFailed([underfunded]))]) {
    for (const result of [stellarFailure(text, { sac: "direct" }), submitFailure(text, { sac: "direct", amountStroops: XLM, feeStroops: FEE, balance })]) {
      assert.ok(isUsdcBalanceRefused(result), text);
      assert.equal(isInsufficientBalance(result), false, text);
      assert.equal(result.reason, "balance", text);
      assert.equal(result.error, BALANCE_MESSAGES.usdcBalance, text);
    }
  }
  // The XLM side: the transaction could not pay its fee, or a reserve. Never "Your balance was too low".
  for (const text of ["tx_insufficient_balance", "txInsufficientBalance", failed(xdr.TransactionResultResult.txInsufficientBalance()), "op_low_reserve"]) {
    for (const result of [stellarFailure(text, { sac: "direct" }), submitFailure(text, { sac: "direct", amountStroops: XLM, feeStroops: FEE, balance: null })]) {
      assert.ok(isUsdcBalanceRefused(result), text);
      assert.equal(isInsufficientBalance(result), false, text);
      assert.equal(result.reason, "fee", text);
      assert.equal(result.error, BALANCE_MESSAGES.usdcFee, text);
      assert.notEqual(result.error, BALANCE_MESSAGES.submitted);
      assert.match(result.error, /Network fees.*Contact Salapi support/); assert.doesNotMatch(result.error, /XLM/);
    }
  }
  // The XLM flows are unchanged: the same texts on the native SAC or a contract are the XLM answers.
  assert.ok(isInsufficientBalance(stellarFailure("txInsufficientBalance", { sac: true })));
  const reserve = stellarFailure("op_low_reserve");
  assert.ok(isInsufficientBalance(reserve) && reserve.reason === "reserve");
  assert.equal(isUsdcBalanceRefused(stellarFailure("HostError: Error(Contract, #10)", { sac: true })), false);
});

test("a failed direct SAC call never runs the one-balance XLM rule: its amount is USDC, not stroops", () => {
  // 20 USDC (200,000,000 units) against 10 XLM spendable: as stroops it would "not fit", but the units are USDC.
  const poorInXlm = { ...balance, availableStroops: (10n * XLM).toString() };
  const usdcUnits = 20n * 10_000_000n;
  const trapped = "HostError: Error(WasmVm, InvalidAction)";
  assert.deepEqual(submitFailure(trapped, { sac: "direct", amountStroops: usdcUnits, feeStroops: FEE, balance: poorInXlm }),
    { ok: false, error: BALANCE_MESSAGES.rejected });
  for (const code of ["#13", "#11"]) {
    const result = submitFailure(`HostError: Error(Contract, ${code})`, { sac: "direct", amountStroops: usdcUnits, feeStroops: FEE, balance: poorInXlm });
    assert.equal(isInsufficientBalance(result), false, code);
    assert.ok(isUsdcTrustlineRefused(result), code);
  }
  // The XLM flows keep the reread: the same figures on the native SAC are a balance answer with today's limit.
  const xlmResult = submitFailure(trapped, { sac: true, amountStroops: usdcUnits, feeStroops: FEE, balance: poorInXlm });
  assert.ok(isInsufficientBalance(xlmResult));
  assert.equal(xlmResult.limitStroops, (10n * XLM - FEE).toString());
});

test("a failed submission rereads the wallet: a trapped Soroban call that no longer fits is a balance answer with today's limit", () => {
  // The fee was charged and the balance moved: now 19.99 XLM spendable, and 20 XLM + fee no longer fits.
  const after = { ...balance, availableStroops: (20n * XLM - 100_000n).toString(), nativeStroops: (21n * XLM - 100_000n).toString() };
  const result = submitFailure(failed(xdr.TransactionResultResult.txFailed([trapped])), { amountStroops: 20n * XLM - FEE, feeStroops: FEE, balance: after });
  assert.ok(isInsufficientBalance(result));
  assert.equal(result.reason, "fee"); assert.equal(result.limitStroops, (20n * XLM - 100_000n - FEE).toString());
  assert.equal(result.error, BALANCE_MESSAGES.submitted);
  // Enough now: the trapped call was not about the balance, and no network code passes through.
  assert.deepEqual(submitFailure(failed(xdr.TransactionResultResult.txFailed([trapped])), { amountStroops: XLM, feeStroops: FEE, balance }),
    { ok: false, error: BALANCE_MESSAGES.rejected });
  // A decoded balance code with the wallet unreadable is still a balance answer, with no limit.
  const unknown = submitFailure(failed(xdr.TransactionResultResult.txInsufficientBalance()), { amountStroops: XLM, feeStroops: FEE, balance: null });
  assert.ok(isInsufficientBalance(unknown) && unknown.limitStroops === null && unknown.spendableStroops === null);
  assert.deepEqual(submitFailure(failed(xdr.TransactionResultResult.txInsufficientFee()), { amountStroops: XLM, feeStroops: FEE, balance }),
    { ok: false, error: BALANCE_MESSAGES.feeTooLow });
});

test("raw network text never passes through; people sentences do", () => {
  for (const raw of [failed(xdr.TransactionResultResult.txBadSeq()), "Transaction rejected by Testnet (txBadAuth). hash=ab",
    '{"_attributes":{"feeCharged":"100"}}', "HostError: Error(Contract, #3)", "tx_bad_seq", "Error: boom\n    at prepare (/srv/app/lib/server/stellar.ts:12:3)"]) {
    assert.equal(rawStellarText(raw), true, raw);
    assert.deepEqual(stellarFailure(raw), { ok: false, error: BALANCE_MESSAGES.rejected }, raw);
  }
  assert.deepEqual(stellarFailure("Cause funding is closed. Refresh before donating."), { ok: false, error: "Cause funding is closed. Refresh before donating." });
  assert.equal(rawStellarText("Transaction status is unknown. Do not resubmit. Check Testnet hash ab."), false);
});

test("a lost connection reads as a plain sentence, and only a step before Confirm says nothing was sent", () => {
  for (const raw of ["Request failed with status code 503", "timeout of 10000ms exceeded", "The operation was aborted due to timeout", "This operation was aborted",
    "fetch failed", "TypeError: fetch failed", "Network Error", "read ECONNRESET", "Too many requests", "Unexpected token '<', \"<html>\" is not valid JSON", "Unexpected end of JSON input",
    // Stellar's SDK says this for any account read that failed, also a 503.
    "Account not found: GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND"]) {
    for (const sac of [undefined, true, "direct"] as const) {
      assert.deepEqual(stellarFailure(raw, { sac, preparing: true }), { ok: false, error: "The connection failed. Nothing was sent. Try again." }, raw);
      assert.deepEqual(stellarFailure(raw, { sac }), { ok: false, error: "The connection failed. Check Activity before you try again." }, raw);
    }
    assert.deepEqual(submitFailure(raw, { amountStroops: XLM, feeStroops: FEE, balance }), { ok: false, error: BALANCE_MESSAGES.connectionLost }, raw);
  }
  // Salapi's own sentences are left as they are.
  for (const words of ["This confirmation expired or was already used. Review the action again.", "Network fees can't be covered right now. Nothing was sent. Try again later."])
    assert.deepEqual(stellarFailure(words, { preparing: true }), { ok: false, error: words });
  // Every step that only prepares says so; the steps after it do not.
  const actions = ["../app/actions.ts", "../app/cause-v2-actions.ts"].map(path => readFileSync(new URL(path, import.meta.url), "utf8")).join("\n");
  assert.equal((actions.match(/return stellarFailure\([^\n]*preparing: true \}\);/g) ?? []).length, 3);
  assert.doesNotMatch(actions, /could not be confirmed\."[^\n]*preparing/);
});

test("the typed results carry the reason, the figures and an English fallback", () => {
  const result = insufficientBalanceResult(spendShortfall(40n * XLM, balance, FEE));
  assert.deepEqual(result, { ok: false, code: INSUFFICIENT_BALANCE, reason: "balance", spendableStroops: balance.availableStroops,
    limitStroops: (20n * XLM - FEE).toString(), reserveStroops: balance.reserveStroops, feeStroops: FEE.toString(), error: BALANCE_MESSAGES.balance });
  assert.equal(insufficientBalanceResult(spendShortfall(20n * XLM + 4_000_000n, balance, FEE)).error, BALANCE_MESSAGES.reserve);
  assert.equal(insufficientBalanceResult(spendShortfall(20n * XLM, balance, FEE)).error, BALANCE_MESSAGES.feeShort);
  const unavailable = balanceUnavailableResult();
  assert.deepEqual(unavailable, { ok: false, code: BALANCE_UNAVAILABLE, error: BALANCE_MESSAGES.unavailable });
  assert.ok(isBalanceUnavailable(unavailable)); assert.ok(!isInsufficientBalance(unavailable));
});

test("every balance line has Tagalog, Indonesian and Vietnamese with the same placeholders, and covers each server message", () => {
  for (const message of Object.values(BALANCE_MESSAGES)) assert.ok(message in INSUFFICIENT_BALANCE_COPY, message);
  for (const [key, row] of Object.entries(INSUFFICIENT_BALANCE_COPY)) {
    for (const text of row) {
      assert.ok(text.trim() && text !== key, key);
      assert.deepEqual(text.match(/\{\w+\}/g)?.sort() ?? [], key.match(/\{\w+\}/g)?.sort() ?? [], key);
      assert.equal(text.includes("—"), false);
    }
  }
  assert.equal(balanceMessage("id", BALANCE_MESSAGES.unavailable), "Saldo kamu yang tersedia belum bisa dipastikan. Transfer tidak disiapkan.");
  assert.equal(balanceMessage("tl", "custom"), "custom");
  assert.equal(balanceText("tl", "With the Stellar network fee of up to {fee} XLM, you can use up to {limit}.", { fee: "0.02", limit: "$4.99 (≈ 19.98 XLM)" }),
    "Kasama ang Stellar network fee na hanggang 0.02 XLM, hanggang $4.99 (≈ 19.98 XLM) lang ang magagamit mo.");
});
