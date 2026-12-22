import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { Account, Keypair, MuxedAccount } from "@stellar/stellar-sdk";
import { addressProblem, amountPlan, arrivalLimits, arrivedSince, earlierFirst, isMemoCode, memoFromQr, memoProblem, problemText, readBack, shownSteps, withAddress, withdrawalMark } from "../lib/cause-v5-form.ts";
import { grossForArrival, MIN_WITHDRAW, withdrawSplit } from "../lib/cause-v5-money.ts";
import { PREVIEW_ADDRESS, PREVIEW_STATES, previewActions, previewView } from "../lib/cause-v5-preview.ts";
import { GIVE_NOW, giveView, refundStatus } from "../lib/cause-v5-give-preview.ts";
import { CAUSE_V5_COPY, causeV5Copy, exchangeName } from "../lib/i18n/cause-v5.ts";
import { CAUSE_V5_GIVE_COPY } from "../lib/i18n/cause-v5-give.ts";
import { CAUSE_V5_REFUND_COPY } from "../lib/i18n/cause-v5-refund.ts";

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

test("the memo's own QR fills in a memo only, and anything else in it is refused", () => {
  assert.deepEqual(memoFromQr(" 48217730 ", "binance"), { memo: "48217730" });
  assert.deepEqual(memoFromQr("18446744073709551615", "binance"), { memo: "18446744073709551615" });
  assert.deepEqual(memoFromQr("18446744073709551616", "binance"), { problem: "memo_invalid" });
  assert.deepEqual(memoFromQr("0048217", "binance"), { problem: "memo_leading_zero" });
  assert.deepEqual(memoFromQr("salapi-cause", "other"), { memo: "salapi-cause" });
  assert.deepEqual(memoFromQr("x".repeat(28), "other"), { memo: "x".repeat(28) });
  assert.deepEqual(memoFromQr("x".repeat(29), "other"), { problem: "memo_invalid" });
  // Binance's memo is a number, so words from its QR mean the wrong code was scanned.
  for (const [text, exchange] of [["salapi-cause", "binance"], ["", "binance"], ["", "other"], ["https://exchange.example/m/1", "other"], ["12\n34", "other"], ["số 12", "other"]] as const)
    assert.deepEqual(memoFromQr(text, exchange), { problem: "memo_qr_other" }, text);
  const muxed = new MuxedAccount(new Account(PREVIEW_ADDRESS, "0"), "7").accountId();
  for (const text of [PREVIEW_ADDRESS, `web+stellar:pay?destination=${PREVIEW_ADDRESS}&memo=5`, muxed, "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4"])
    for (const exchange of ["binance", "other"] as const) assert.deepEqual(memoFromQr(text, exchange), { problem: "memo_qr_address" }, text);
  assert.ok(isMemoCode("memo_qr_address") && isMemoCode("memo_qr_other") && !isMemoCode("no_account"));
});

test("a memo in the address field and an address missing on this network each say why", () => {
  const t = causeV5Copy("en");
  assert.match(problemText(t, "not_stellar", "Binance", "48217730"), /^This is a memo, not an address/);
  assert.match(problemText(t, "no_account", "your exchange", PREVIEW_ADDRESS, true), /Stellar Testnet.*Mainnet only/);
  assert.match(problemText(t, "no_account", "Binance", PREVIEW_ADDRESS), /no account at this address on Stellar yet/);
  assert.match(problemText(t, "no_trustline", "your exchange", PREVIEW_ADDRESS, true), /isn't set up to hold USDC on Stellar Testnet/);
  assert.match(problemText(t, "no_trustline", "Binance", PREVIEW_ADDRESS), /isn't set up to hold USDC/);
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

test("the page points at one next step, and never at one a stopped cause has closed", () => {
  const steps = (state: (typeof PREVIEW_STATES)[number]) => Object.values(shownSteps(previewView(state, "testnet"))).join();
  assert.equal(steps("f0"), "open,locked,locked");
  assert.equal(steps("checking"), "open,locked,locked");
  assert.equal(steps("not-sent"), "open,locked,locked", "photos wait until the money reached the exchange");
  assert.equal(steps("sent"), "open,open,locked");
  assert.equal(steps("f1"), "done,open,locked", "more is left to withdraw, and the photos come first");
  assert.equal(steps("f2"), "done,done,open");
  assert.equal(steps("moved"), "done,done,done");
  assert.equal(steps("again"), "done,open,locked");
  assert.equal(steps("frozen"), "locked,locked,locked");
  assert.equal(steps("frozen-held"), "locked,locked,locked");
  assert.equal(previewView("frozen-held", "testnet").withdrawals[0].state, "not_sent");
  // Unread rows are not "nothing arrived": the server's own step stands.
  assert.equal(shownSteps({ ...previewView("f1", "testnet"), withdrawals: [], recordsAvailable: false }).proof, "open");
});

test("every sentence is there in four languages, with the same figures and no dash or test wording", () => {
  const slots = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join();
  for (const [english, words] of [...Object.entries(CAUSE_V5_COPY), ...Object.entries(CAUSE_V5_GIVE_COPY), ...Object.entries(CAUSE_V5_REFUND_COPY)]) {
    assert.equal(words.length, 3, english);
    for (const text of [english, ...words]) {
      assert.ok(text.trim(), english);
      assert.equal([...new Set(slots(text).split(","))].join(), [...new Set(slots(english).split(","))].join(), `${english} → ${text}`);
      assert.doesNotMatch(text, /[–—]|\bQA\b/, text);
    }
  }
});

test("Donate never promises a refund: those words are only on a cause whose refunds are open, and every sentence for donors is on a screen", () => {
  const read = (name: string) => readFileSync(new URL(`../components/${name}.tsx`, import.meta.url), "utf8");
  const donating = ["cause/DonorFeeInfo", "cause-v5/DonateAfter", "cause-v5/DonateScreen"].map(read).join("\n"), page = ["cause-v5/DonorScreen", "cause-v5/RefundCard"].map(read).join("\n");
  const screens = donating + page;
  assert.ok(!donating.includes("cause-v5-refund"));
  for (const english of Object.keys(CAUSE_V5_REFUND_COPY)) assert.ok(page.includes(JSON.stringify(english)), `unused: ${english}`);
  for (const english of Object.keys(CAUSE_V5_GIVE_COPY)) {
    assert.doesNotMatch(english, /refund|money back/i);
    assert.ok(screens.includes(JSON.stringify(english)), `unused: ${english}`);
  }
});

test("the sample donor page adds up: what was given is what left plus what is still there", () => {
  for (const name of ["", "new", "goal", "way", "many", "closed", "frozen"]) {
    const view = giveView(name);
    assert.equal(BigInt(view.donatedUnits), BigInt(view.withdrawnUnits) + BigInt(view.poolUnits), name);
    for (const row of view.withdrawals ?? []) {
      assert.equal(BigInt(row.grossUnits), [row.arriveUnits, row.vaultUnits, row.salapiUnits, row.organizerUnits].reduce((sum, part) => sum + BigInt(part), 0n), name);
      assert.ok(row.at < GIVE_NOW);
    }
  }
});

test("the sample refunds add up", () => {
  for (const name of ["closed", "frozen", "frozen-more", "closed-done"]) {
    const status = refundStatus(name);
    assert.ok(status.ok);
    for (const refund of [status.offer, status.last?.state === "confirmed" ? status.last.receipt : null]) if (refund)
      assert.equal(BigInt(refund.payoutUnits), BigInt(refund.shareUnits) - BigInt(refund.vaultUnits) - BigInt(refund.salapiUnits) + BigInt(refund.incomeUnits), name);
  }
});

test("Testnet never names a real exchange or real money", () => {
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    assert.doesNotMatch(exchangeName(causeV5Copy(locale), "binance", true), /Binance/);
    assert.equal(exchangeName(causeV5Copy(locale), "binance", false), "Binance");
  }
});
