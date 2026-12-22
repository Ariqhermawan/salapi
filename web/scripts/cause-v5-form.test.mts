import test from "node:test";
import assert from "node:assert/strict";
import { Account, Keypair, MuxedAccount } from "@stellar/stellar-sdk";
import { addressProblem, amountPlan, arrivalLimits, arrivedSince, earlierFirst, memoProblem, problemText, readBack, withAddress, withdrawalMark } from "../lib/cause-v5-form.ts";
import { grossForArrival, MIN_WITHDRAW, withdrawSplit } from "../lib/cause-v5-money.ts";
import { PREVIEW_ADDRESS, PREVIEW_STATES, previewActions, previewView } from "../lib/cause-v5-preview.ts";
import { CAUSE_V5_COPY, causeV5Copy, exchangeName } from "../lib/i18n/cause-v5.ts";

const usd = (dollars: number) => BigInt(Math.round(dollars * 100)) * 100_000n;
const range = (min: bigint, max: bigint) => ({ kind: "range" as const, minUnits: String(min), maxUnits: String(max) });
const FEE = 500;

test("only a full Stellar address passes, and a clear mistake is named while it is still typed", () => {
  const evm = "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4";
  assert.equal(addressProblem(PREVIEW_ADDRESS, true), null);
  assert.equal(addressProblem(` ${PREVIEW_ADDRESS} `, true), null);
  assert.equal(addressProblem("", true), null);
  assert.equal(addressProblem("GD7QHL", false), null);
  assert.equal(addressProblem("GD7QHL", true), "not_stellar");
  assert.equal(addressProblem(evm, false), "not_stellar");
  // One wrong letter keeps the shape but breaks the checksum.
  assert.equal(addressProblem(PREVIEW_ADDRESS.replace("GD7Q", "GD7R"), false), "not_stellar");
  const say = (address: string) => problemText(causeV5Copy("en"), "not_stellar", "Binance", address);
  assert.match(say(evm), /Ethereum or BNB Chain/);
  assert.match(say("TJRabPrwbZy45sbavfcjinPJC18kjpRTv8"), /Tron/);
  assert.match(say("GD7QHL"), /56 characters/);
});

test("a memo is checked as the exchange prints it, and an M address needs none", () => {
  const muxed = new MuxedAccount(new Account(PREVIEW_ADDRESS, "0"), "48217730").accountId();
  assert.equal(memoProblem("48217730", PREVIEW_ADDRESS), null);
  assert.equal(memoProblem("", PREVIEW_ADDRESS), null);
  assert.equal(memoProblem("048217730", PREVIEW_ADDRESS), "memo_leading_zero");
  assert.equal(memoProblem("x".repeat(29), PREVIEW_ADDRESS), "memo_invalid");
  assert.equal(memoProblem("48217730", muxed), "memo_with_muxed");
});

test("the amount someone types is what the exchange receives, between $15.00 and everything", () => {
  const rule = range(grossForArrival(MIN_WITHDRAW, FEE), usd(120));
  const limits = arrivalLimits(rule, FEE);
  assert.equal(limits.maxCents, usd(111.6));
  assert.equal(limits.half, usd(55.8));
  const fifty = amountPlan("50", rule, FEE);
  assert.equal(fifty.problem, null);
  assert.ok(fifty.arrive >= usd(50) && fifty.arrive - usd(50) < 10n, String(fifty.arrive));
  assert.equal(withdrawSplit(fifty.gross!, FEE).toCause, fifty.arrive);
  assert.equal(amountPlan("15", rule, FEE).gross, grossForArrival(MIN_WITHDRAW, FEE));
  assert.equal(amountPlan("14.99", rule, FEE).problem, "too_small");
  assert.equal(amountPlan("111.61", rule, FEE).problem, "too_much");
  assert.equal(amountPlan("", rule, FEE).problem, "empty");
  // "All" takes the whole pool, down to the last unit.
  assert.equal(amountPlan("111.60", rule, FEE).gross, usd(120));
});

test("less than $15.00 left can only be withdrawn whole, and half is offered only when it is $15.00 or more", () => {
  const last = range(usd(8), usd(8));
  assert.equal(arrivalLimits(last, FEE).onlyAll, true);
  assert.equal(amountPlan("", last, FEE).gross, usd(8));
  assert.equal(arrivalLimits(range(grossForArrival(MIN_WITHDRAW, FEE), usd(20)), FEE).half, null);
});

test("a withdrawal that failed or is still checked never counts as money that reached the exchange", () => {
  for (const state of ["failed", "checking", "not-sent"] as const) assert.equal(arrivedSince(previewView(state, "testnet").withdrawals, null), 0n, state);
  const sent = previewView("sent", "testnet");
  assert.equal(arrivedSince(sent.withdrawals, null), usd(15));
  assert.equal(arrivedSince(sent.withdrawals, sent.withdrawals[0].at), 0n);
  assert.equal(earlierFirst(sent, sent.withdrawals[0].address), null);
  assert.equal(earlierFirst(sent, "G".padEnd(56, "A"))?.id, sent.withdrawals[0].id);
});

test("another address starts without a memo; correcting a wrong one keeps it", () => {
  const other = Keypair.random().publicKey();
  const draft = { exchange: "binance" as const, address: PREVIEW_ADDRESS, memo: "48217730", noMemo: false };
  assert.equal(withAddress(draft, ` ${PREVIEW_ADDRESS} `).memo, "48217730", "the same account, pasted again");
  assert.deepEqual(withAddress({ ...draft, noMemo: true }, other), { exchange: "binance", address: other, memo: "", noMemo: false });
  assert.equal(withAddress({ ...draft, address: "" }, PREVIEW_ADDRESS).memo, "48217730", "the memo was typed first");
  assert.equal(withAddress({ ...draft, address: "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4" }, PREVIEW_ADDRESS).memo, "48217730");
});

test("a lost answer is over only when the payment's row changes", async () => {
  const before = previewView("f1", "testnet"), sending = previewView("checking", "testnet"), sent = previewView("sent", "testnet");
  assert.equal(withdrawalMark(before), withdrawalMark(previewView("f1", "testnet")));
  assert.notEqual(withdrawalMark(sending), withdrawalMark(sent));
  assert.equal(withdrawalMark(previewView("f0", "testnet")), "");
  const actions = { reconcile: async () => ({ ok: true as const, view: before }) };
  assert.deepEqual(await readBack(actions, "v5-1", () => true), { ok: true, view: before });
  assert.deepEqual(await readBack(actions, "v5-1", () => false), { ok: false, code: "checking", view: before });
  assert.deepEqual(await readBack({ reconcile: async () => { throw new Error("offline"); } }, "v5-1", () => true), { ok: false, code: "checking" });
});

test("the preview adds up: donated is what is left, what was withdrawn and nothing else", () => {
  for (const state of PREVIEW_STATES) for (const network of ["testnet", "mainnet"] as const) {
    const view = previewView(state, network);
    const out = view.withdrawals.filter(row => row.state !== "failed").reduce((sum, row) => sum + BigInt(row.grossUnits), 0n);
    assert.equal(BigInt(view.poolUnits) + out, BigInt(view.donatedUnits), `${state} ${network}`);
    assert.ok(previewActions(state, network));
  }
});

test("every sentence is there in four languages, with the same figures and no dash or test wording", () => {
  const slots = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join();
  for (const [english, words] of Object.entries(CAUSE_V5_COPY)) {
    assert.equal(words.length, 3, english);
    for (const text of [english, ...words]) {
      assert.ok(text.trim(), english);
      assert.equal([...new Set(slots(text).split(","))].join(), [...new Set(slots(english).split(","))].join(), `${english} → ${text}`);
      assert.doesNotMatch(text, /[–—]|\bQA\b/, text);
    }
  }
});

test("Testnet never names a real exchange or real money", () => {
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    assert.doesNotMatch(exchangeName(causeV5Copy(locale), "binance", true), /Binance/);
    assert.equal(exchangeName(causeV5Copy(locale), "binance", false), "Binance");
  }
});
