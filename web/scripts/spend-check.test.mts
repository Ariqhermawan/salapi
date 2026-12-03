import test from "node:test";
import assert from "node:assert/strict";
import { BALANCE_MESSAGES, INSUFFICIENT_BALANCE, insufficientBalanceResult, isInsufficientBalance, rawStellarText, spendShortfall,
  stellarBalanceFailure, stellarFailure } from "../lib/spend-check.ts";
import { INSUFFICIENT_BALANCE_COPY, balanceLimit, balanceMessage, balanceText } from "../lib/i18n/insufficient-balance.ts";

const XLM = 10_000_000n;
// 100 XLM in the wallet, a 1 XLM reserve (2 base units of 0.5 XLM), no liabilities: 99 XLM spendable.
const balance = { nativeStroops: (100n * XLM).toString(), reserveStroops: XLM.toString(), liabilitiesStroops: "0", availableStroops: (99n * XLM).toString() };

test("an amount within the spendable balance fits, to the stroop", () => {
  assert.equal(spendShortfall(99n * XLM, balance), null);
  assert.equal(spendShortfall(1n, balance), null);
});

test("over the whole balance is a balance shortfall that names what can be spent", () => {
  assert.deepEqual(spendShortfall(101n * XLM, balance), { reason: "balance", spendableStroops: (99n * XLM).toString(), reserveStroops: XLM.toString() });
});

test("enough in total but not past the reserve is a reserve shortfall", () => {
  assert.deepEqual(spendShortfall(99n * XLM + 1n, balance), { reason: "reserve", spendableStroops: (99n * XLM).toString(), reserveStroops: XLM.toString() });
  assert.equal(spendShortfall(100n * XLM, balance)?.reason, "reserve");
  // Selling liabilities are not spendable either; past them it is the balance again.
  const withLiabilities = { ...balance, liabilitiesStroops: (5n * XLM).toString(), availableStroops: (94n * XLM).toString() };
  assert.equal(spendShortfall(95n * XLM, withLiabilities)?.reason, "reserve");
  assert.equal(spendShortfall(96n * XLM, withLiabilities)?.reason, "balance");
});

test("the network fee counts: amount plus fee is what must fit", () => {
  const fee = 120_000n;
  assert.equal(spendShortfall(99n * XLM - fee + fee, balance), null);
  assert.equal(spendShortfall(99n * XLM + fee, balance)?.reason, "reserve");
});

test("an empty wallet and a balance read without reserve details both stay correct", () => {
  const empty = { nativeStroops: "0", reserveStroops: XLM.toString(), liabilitiesStroops: "0", availableStroops: "0" };
  assert.equal(spendShortfall(1n, empty)?.reason, "balance");
  assert.deepEqual(spendShortfall(2n * XLM, { availableStroops: XLM.toString() }), { reason: "balance", spendableStroops: XLM.toString(), reserveStroops: "0" });
  assert.throws(() => spendShortfall(1n, { availableStroops: "-1" }), /Invalid balance/);
});

test("a wallet with one trustline: 10 XLM, reserve 1.5 XLM, 8.5 XLM spendable", () => {
  // What /api/account/spending returns for (2 + 1 subentry) x 0.5 XLM base reserve.
  const read = { nativeStroops: (10n * XLM).toString(), reserveStroops: "15000000", liabilitiesStroops: "0", availableStroops: (10n * XLM - 15_000_000n).toString() };
  assert.equal(spendShortfall(8n * XLM, read), null);
  assert.equal(spendShortfall(10n * XLM, read)?.reason, "reserve");
  assert.equal(spendShortfall(11n * XLM, read)?.reason, "balance");
});

test("Stellar result codes for a short balance, the reserve and the fee are recognised; nothing else is", () => {
  for (const text of ["tx_insufficient_balance", '{"result":"txInsufficientBalance"}', "op_underfunded", "opUnderfunded",
    "HostError: resulting balance is not within the allowed range"]) assert.equal(stellarBalanceFailure(text), "insufficient_balance", text);
  assert.equal(stellarBalanceFailure("op_low_reserve"), "low_reserve");
  assert.equal(stellarBalanceFailure("opLowReserve"), "low_reserve");
  assert.equal(stellarBalanceFailure("tx_insufficient_fee"), "insufficient_fee");
  assert.equal(stellarBalanceFailure("txInsufficientFee"), "insufficient_fee");
  // #10 is the native asset contract's balance error, and only that contract's.
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #10)", { sac: true }), "insufficient_balance");
  assert.equal(stellarBalanceFailure("HostError: Error(Contract, #10)"), null);
  for (const text of ["tx_bad_seq", "Transaction status is unknown. Do not resubmit.", "", undefined]) assert.equal(stellarBalanceFailure(text), null);
});

test("a rejected submission becomes a typed shortfall or a sentence; raw network text never passes through", () => {
  const short = stellarFailure("Transaction failed on Testnet. hash=ab resultXdr=AAAA txInsufficientBalance", { balance });
  assert.ok(isInsufficientBalance(short));
  assert.equal(short.code, INSUFFICIENT_BALANCE);
  assert.equal(short.reason, "balance");
  assert.equal(short.spendableStroops, balance.availableStroops);
  assert.equal(short.error, BALANCE_MESSAGES.submitted);
  const reserve = stellarFailure("op_low_reserve");
  assert.ok(isInsufficientBalance(reserve) && reserve.reason === "reserve" && reserve.spendableStroops === null);
  assert.deepEqual(stellarFailure("tx_insufficient_fee"), { ok: false, error: BALANCE_MESSAGES.fee });
  for (const raw of ["Transaction failed on Testnet. hash=ab resultXdr=AAAAAAAA", '{"_attributes":{"feeCharged":"100"}}',
    "HostError: Error(Contract, #3)", "tx_bad_seq", "Error: boom\n    at prepare (/srv/app/lib/server/stellar.ts:12:3)"]) {
    assert.equal(rawStellarText(raw), true, raw);
    assert.deepEqual(stellarFailure(raw), { ok: false, error: BALANCE_MESSAGES.rejected }, raw);
  }
  assert.deepEqual(stellarFailure("Cause funding is closed. Refresh before donating."), { ok: false, error: "Cause funding is closed. Refresh before donating." });
  assert.equal(rawStellarText("Transaction status is unknown. Do not resubmit. Check Testnet hash ab."), false);
});

test("the typed result carries the reason, the limit and an English fallback", () => {
  const result = insufficientBalanceResult(spendShortfall(150n * XLM, balance));
  assert.deepEqual(result, { ok: false, code: "insufficient_balance", reason: "balance", spendableStroops: balance.availableStroops,
    reserveStroops: balance.reserveStroops, error: BALANCE_MESSAGES.balance });
  assert.equal(insufficientBalanceResult(spendShortfall(100n * XLM, balance)).error, BALANCE_MESSAGES.reserve);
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
  assert.equal(balanceMessage("id", BALANCE_MESSAGES.submitted), "Saldo kamu tidak cukup saat ini dikirim. Tidak ada yang berpindah.");
  assert.equal(balanceMessage("tl", "custom"), "custom");
  assert.equal(balanceText("tl", "Stellar keeps {reserve} XLM in your wallet as a minimum reserve, so you can use up to {limit}.",
    { reserve: "1.00", limit: balanceLimit("$12.40", "99.20") }),
  "Nagtatabi ang Stellar ng 1.00 XLM sa wallet mo bilang minimum reserve, kaya hanggang $12.40 (≈ 99.20 XLM) lang ang magagamit mo.");
  assert.equal(balanceLimit(null, "99.20"), "99.20 XLM");
});
