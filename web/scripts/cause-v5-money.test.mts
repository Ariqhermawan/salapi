import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import {
  MAX_ORGANIZER_FEE_BPS, MIN_WITHDRAW, classifyExchangeAddress, fee, grossForArrival, parseExchangeMemo, pool, tipSplit, withdrawRule,
  withdrawSplit,
} from "../lib/cause-v5-money.ts";
import { limitsCopy } from "../lib/i18n/limits.ts";

// Fixtures come from contracts/cause-campaign-v5/src/test.rs; each test names the contract test it copies.
// Amounts are stroops: $1.00 = 10,000,000. The contract tests run at a 5% organizer fee (organizer_fee_bps 500).

const split = (vault: bigint, salapi: bigint, organizer: bigint, toCause: bigint) => ({ vault, salapi, organizer, toCause });

test("fee rounds down, exactly like the contract's amount * bps / 10_000", () => {
  assert.equal(fee(12_345n, 100), 123n);
  assert.equal(fee(12_345n, 500), 617n);
  assert.equal(fee(99n, 100), 0n);
  assert.equal(fee(100n, 100), 1n);
  assert.equal(fee(19n, 500), 0n);
  assert.equal(fee(20n, 500), 1n);
  assert.equal(fee(0n, 500), 0n);
  assert.throws(() => fee(-1n, 100), RangeError);
});

test("tipSplit: Salapi's two parts of 1% now, the rest held for the organizer", () => {
  // a_tip_pays_one_percent_each_at_once_and_holds_the_rest_for_the_organizer: tip 1_999 -> 19, 19, 1_961 held.
  assert.deepEqual(tipSplit(1_999n), { vault: 19n, salapi: 19n, organizer: 1_961n });
  assert.deepEqual(tipSplit(0n), { vault: 0n, salapi: 0n, organizer: 0n });
  assert.deepEqual(tipSplit(1n), { vault: 0n, salapi: 0n, organizer: 1n });
  assert.deepEqual(tipSplit(99n), { vault: 0n, salapi: 0n, organizer: 99n });
  assert.deepEqual(tipSplit(100n), { vault: 1n, salapi: 1n, organizer: 98n });
  // $2.00 tip: 2 cents each, $1.96 held.
  assert.deepEqual(tipSplit(20_000_000n), { vault: 200_000n, salapi: 200_000n, organizer: 19_600_000n });
});

test("withdrawSplit matches the contract tests' splits", () => {
  // withdraw_splits_fees_rounding_down_and_sends_the_rest_to_the_cause_wallet:
  // 12_345 -> 123 + 123 (floor of 123.45), 617 held (floor of 617.25), 11_482 to the cause wallet.
  assert.deepEqual(withdrawSplit(12_345n, 500), split(123n, 123n, 617n, 11_482n));
  // Same test: below 100 stroops every fee rounds to 0 and the cause gets it all.
  assert.deepEqual(withdrawSplit(19n, 500), split(0n, 0n, 0n, 19n));
  // withdraw_needs_a_fresh_server_permission_for_this_cause_amount_and_note: 1_000 - 10 - 10 - 50 to the cause wallet.
  assert.deepEqual(withdrawSplit(1_000n, 500), split(10n, 10n, 50n, 930n));
  // income_waits_for_a_proof_and_is_claimed_once_by_the_creator: 20_000 holds 1_000, 10_000 holds 500.
  assert.equal(withdrawSplit(20_000n, 500).organizer, 1_000n);
  assert.equal(withdrawSplit(10_000n, 500).organizer, 500n);
});

test("Salapi's 2% is the two parts the contract pays, each rounded down, never 2% worked out once", () => {
  // $12.3456789: 1_234_567 twice. 2% of it in one go would say 2_469_135, a stroop nobody paid.
  for (const { vault, salapi } of [withdrawSplit(123_456_789n, 500), tipSplit(123_456_789n)]) assert.equal(vault + salapi, 2_469_134n);
  assert.equal(fee(123_456_789n, 200), 2_469_135n);
});

test("withdrawSplit rounding at single stroops, and the parts always add up", () => {
  assert.deepEqual(withdrawSplit(1n, 500), split(0n, 0n, 0n, 1n));
  assert.deepEqual(withdrawSplit(20n, 500), split(0n, 0n, 1n, 19n));
  // The arrival drops where the fees step up: 99 delivers 95, 100 delivers 93.
  assert.deepEqual(withdrawSplit(99n, 500), split(0n, 0n, 4n, 95n));
  assert.deepEqual(withdrawSplit(100n, 500), split(1n, 1n, 5n, 93n));
  assert.deepEqual(withdrawSplit(100n, 0), split(1n, 1n, 0n, 98n));
  for (const bps of [0, 50, 250, 500]) {
    for (let gross = 0n; gross <= 1_000n; gross += 1n) {
      const s = withdrawSplit(gross, bps);
      assert.equal(s.vault + s.salapi + s.organizer + s.toCause, gross);
    }
  }
});

test("only organizer fees the contract accepts: 0% to 5% in 0.5% steps", () => {
  for (const bad of [501, 550, 25, -50, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => withdrawSplit(1_000n, bad), RangeError, String(bad));
    assert.throws(() => grossForArrival(1_000n, bad), RangeError, String(bad));
  }
  assert.throws(() => withdrawSplit(-1n, 500), RangeError);
});

test("grossForArrival: $15.00 arriving at a 5% organizer fee costs $16.1290322", () => {
  const gross = grossForArrival(MIN_WITHDRAW, 500);
  assert.equal(gross, 161_290_322n);
  assert.equal(withdrawSplit(gross, 500).toCause, 150_000_000n);
  assert.equal(withdrawSplit(gross - 1n, 500).toCause, 149_999_999n);
  // The other fees the contract allows.
  assert.equal(grossForArrival(MIN_WITHDRAW, 0), 153_061_224n);
  assert.equal(grossForArrival(MIN_WITHDRAW, 250), 157_068_061n);
  assert.equal(grossForArrival(0n, 500), 0n);
  assert.equal(grossForArrival(-5n, 500), 0n);
  assert.equal(grossForArrival(1n, 500), 1n);
});

test("grossForArrival is the smallest gross that delivers, checked against every gross by brute force", () => {
  const limit = 5_000n;
  for (const bps of [0, 50, 250, 500]) {
    // best[g] = the most any gross up to g delivers; the answer is the first g where it reaches the arrival.
    let best = 0n;
    let gross = 0n;
    for (let arrive = 1n; arrive <= limit * 9n / 10n; arrive += 1n) {
      while (best < arrive) {
        gross += 1n;
        const delivered = withdrawSplit(gross, bps).toCause;
        if (delivered > best) best = delivered;
      }
      assert.equal(grossForArrival(arrive, bps), gross, `arrive ${arrive} at ${bps} bps`);
    }
  }
  // Far past Number.MAX_SAFE_INTEGER the answer stays exact.
  const big = 9_007_199_254_740_993_000n;
  const gross = grossForArrival(big, 500);
  assert.ok(withdrawSplit(gross, 500).toCause >= big);
  assert.ok(withdrawSplit(gross - 1n, 500).toCause < big);
  assert.ok(withdrawSplit(gross - 2n, 500).toCause < big);
  assert.ok(withdrawSplit(gross - 3n, 500).toCause < big);
});

test("pool is what was never taken out, refunded or forfeited", () => {
  // a_later_donor_never_pays_for_an_earlier_donors_refund (dusty): 10_000 in, 9_901 out, 99 forfeited -> 0 left.
  assert.equal(pool({ donated: 10_000n, withdrawn: 9_901n, refunded: 0n, forfeited: 99n }), 0n);
  // withdraw_splits_fees_rounding_down_and_sends_the_rest_to_the_cause_wallet: 50_000 in, 12_345 and 19 out.
  assert.equal(pool({ donated: 50_000n, withdrawn: 12_364n, refunded: 0n, forfeited: 0n }), 37_636n);
  assert.equal(pool({ donated: 600_000n, withdrawn: 300_000n, refunded: 150_000n, forfeited: 0n }), 150_000n);
});

test("withdrawRule: nothing to withdraw", () => {
  for (const verified of [false, true]) {
    assert.deepEqual(withdrawRule({ pool: 0n, verified, organizerFeeBps: 500 }), { kind: "none" });
    assert.deepEqual(withdrawRule({ pool: -1n, verified, organizerFeeBps: 500 }), { kind: "none" });
  }
});

test("withdrawRule: a new address gets one fixed test that arrives as $15.00, or the whole pool", () => {
  const rule = (pool: bigint, organizerFeeBps = 500) => withdrawRule({ pool, verified: false, organizerFeeBps });
  // $100 in the pool: the test takes $16.1290322 and delivers exactly $15.00.
  assert.deepEqual(rule(1_000_000_000n), { kind: "test", gross: 161_290_322n, arrive: 150_000_000n });
  // A pool of exactly what delivers $15.00: the same test, the whole pool.
  assert.deepEqual(rule(161_290_322n), { kind: "test", gross: 161_290_322n, arrive: 150_000_000n });
  // One stroop short of that: the whole pool, arriving one stroop under $15.00.
  assert.deepEqual(rule(161_290_321n), { kind: "test", gross: 161_290_321n, arrive: 149_999_999n });
  // A pool of exactly $15.00 gross cannot deliver $15.00 after fees: the whole pool, $13.95 arrives.
  assert.deepEqual(rule(MIN_WITHDRAW), { kind: "test", gross: 150_000_000n, arrive: 139_500_000n });
  assert.deepEqual(rule(100_000_000n), { kind: "test", gross: 100_000_000n, arrive: 93_000_000n });
  assert.deepEqual(rule(1n), { kind: "test", gross: 1n, arrive: 1n });
  // At 0% the test always delivers at least $15.00.
  const zero = rule(1_000_000_000n, 0);
  assert.equal(zero.kind, "test");
  if (zero.kind === "test") assert.ok(zero.arrive >= MIN_WITHDRAW && zero.gross === grossForArrival(MIN_WITHDRAW, 0));
});

test("withdrawRule: a verified address withdraws $15.00 or more, gross bounds, up to the whole pool", () => {
  const rule = (pool: bigint) => withdrawRule({ pool, verified: true, organizerFeeBps: 500 });
  assert.deepEqual(rule(1_000_000_000n), { kind: "range", min: 161_290_322n, max: 1_000_000_000n });
  assert.deepEqual(rule(161_290_322n), { kind: "range", min: 161_290_322n, max: 161_290_322n });
  // The pool cannot deliver $15.00: withdraw all is the only amount.
  assert.deepEqual(rule(161_290_321n), { kind: "range", min: 161_290_321n, max: 161_290_321n });
  assert.deepEqual(rule(MIN_WITHDRAW), { kind: "range", min: 150_000_000n, max: 150_000_000n });
  assert.deepEqual(rule(1n), { kind: "range", min: 1n, max: 1n });
  // A typed arrival maps into the bounds through grossForArrival.
  const range = rule(1_000_000_000n);
  if (range.kind !== "range") throw new Error("expected a range");
  assert.equal(grossForArrival(MIN_WITHDRAW, 500), range.min);
  assert.ok(grossForArrival(MIN_WITHDRAW - 1n, 500) < range.min);
  // Withdraw all delivers $93.00, yet one stroop less delivers 2 stroops more (a fee step), so arrivals up to
  // 930_000_002 stay in bounds and only 930_000_003 needs more than the pool.
  assert.equal(withdrawSplit(range.max, 500).toCause, 930_000_000n);
  assert.equal(withdrawSplit(range.max - 1n, 500).toCause, 930_000_002n);
  assert.equal(grossForArrival(930_000_000n, 500), range.max - 3n);
  assert.equal(grossForArrival(930_000_002n, 500), range.max - 1n);
  assert.ok(grossForArrival(930_000_003n, 500) > range.max);
});

test("classifyExchangeAddress: G and M StrKeys only", () => {
  const keypair = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7));
  const g = "GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57";
  const m = "MDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCYAAAAAAAAAAAPPPRY";
  assert.equal(keypair.publicKey(), g);
  assert.equal(g.length, 56);
  assert.equal(m.length, 69);
  assert.equal(classifyExchangeAddress(""), "empty");
  assert.equal(classifyExchangeAddress(g), "stellar");
  assert.equal(classifyExchangeAddress(` ${g}\n`), "stellar");
  assert.equal(classifyExchangeAddress(m), "stellar_muxed");
  assert.equal(classifyExchangeAddress(`\t${m} `), "stellar_muxed");
  for (const bad of [
    "   ", "\n",
    `${g.slice(0, -1)}A`, // checksum broken
    g.slice(0, -1), `${g}A`, g.toLowerCase(), `${g.slice(0, 20)} ${g.slice(20)}`,
    `${m.slice(0, -1)}A`, m.slice(0, -1),
    keypair.secret(), // a secret seed pasted by mistake
    "CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR", // a contract, not an account
    "0x52908400098527886E0F7030069857D2E4169EE7",
    "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq",
    "TN3W4H6rK2ce4vX9YnFQHwKENnHjoxb3m9",
    "salapi.eth", "ariq*salapi.app", "@ariq", "G",
  ]) {
    assert.equal(classifyExchangeAddress(bad), "not_stellar", JSON.stringify(bad));
  }
});

test("parseExchangeMemo: none, u64 id, text of at most 28 bytes, or invalid", () => {
  assert.deepEqual(parseExchangeMemo(""), { type: "none" });
  assert.deepEqual(parseExchangeMemo("   "), { type: "none" });
  assert.deepEqual(parseExchangeMemo("104857600"), { type: "id", value: 104_857_600n });
  assert.deepEqual(parseExchangeMemo(" 42\n"), { type: "id", value: 42n });
  assert.deepEqual(parseExchangeMemo("0"), { type: "id", value: 0n });
  assert.deepEqual(parseExchangeMemo("18446744073709551615"), { type: "id", value: 18_446_744_073_709_551_615n });
  assert.deepEqual(parseExchangeMemo("18446744073709551616"), { type: "invalid", reason: "id_too_large" });
  // MEMO_ID keeps no leading zeros, so "0123" would reach the exchange as another customer's 123.
  for (const zeros of ["0123", "00", "018446744073709551615"]) assert.deepEqual(parseExchangeMemo(zeros), { type: "invalid", reason: "leading_zero" });
  assert.deepEqual(parseExchangeMemo("ABC-123"), { type: "text", value: "ABC-123" });
  assert.deepEqual(parseExchangeMemo("-5"), { type: "text", value: "-5" });
  assert.deepEqual(parseExchangeMemo("1.5"), { type: "text", value: "1.5" });
  assert.deepEqual(parseExchangeMemo(" padded memo "), { type: "text", value: "padded memo" });
  assert.deepEqual(parseExchangeMemo("a".repeat(28)), { type: "text", value: "a".repeat(28) });
  assert.deepEqual(parseExchangeMemo("a".repeat(29)), { type: "invalid", reason: "text_too_long" });
  // Bytes, not characters: 9 three-byte characters fit (27), 10 do not (30).
  assert.deepEqual(parseExchangeMemo("ệ".repeat(9)), { type: "text", value: "ệ".repeat(9) });
  assert.deepEqual(parseExchangeMemo("ệ".repeat(10)), { type: "invalid", reason: "text_too_long" });
  // Full-width digits are not ASCII digits, so they are text.
  assert.deepEqual(parseExchangeMemo("１２３"), { type: "text", value: "１２３" });
});

test("Limits says the organizer fee Create really allows, at level 0 as at every other", () => {
  const screen = readFileSync(new URL("../components/screens/LimitsScreen.tsx", import.meta.url), "utf8");
  const level0 = screen.slice(screen.indexOf("{c.level0}"), screen.indexOf("{c.identityCheck}"));
  assert.match(level0, /title=\{c\.organizerFee\}[^]*\{c\.feeUpTo5\}/);
  for (const locale of ["en", "tl", "id", "vi"] as const) assert.match(limitsCopy(locale).feeUpTo5, new RegExp(`\\b${MAX_ORGANIZER_FEE_BPS / 100}%`));
});
