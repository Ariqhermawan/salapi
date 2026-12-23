// A donor taking their money back from a Cause v5 cause, over the fake Stellar and database of scripts/cause-v5-world.mts.
import test from "node:test";
import assert from "node:assert/strict";
import type { CauseV5Refund, CauseV5RefundReceipt, CauseV5RefundResult, CauseV5RefundStatus } from "../lib/cause-v5-view.ts";
import { DAYS_LATER, DONOR, FEE_WALLETS, GIVER, lostTwin, ORGANIZER, STRANGER, USD, key, world, type Setup, type World } from "./cause-v5-world.mts";
import { IDS } from "./usdc-registry-fixture.mts";

/** A cause whose refunds are open: this donor's part of what was never withdrawn is $40.00. */
function donor(state: "Refunding" | "Frozen" = "Refunding", setup: Setup = {}): World {
  const w = world({ owner: GIVER, address: DONOR.publicKey(), phase: "default", ...setup });
  w.chain.state = state; w.chain.owed = { share: 40n * USD, income: 3n * USD };
  if (state === "Frozen") w.chain.frozenAt = w.chain.now;
  return w;
}
const ID = "v5-7";
const codeOf = async (result: Promise<{ ok: boolean; code?: string }>) => { const answer = await result; return answer.ok ? "ok" : answer.code; };
async function review(w: World) {
  const result = await w.refunds.causeV5PrepareRefund(ID);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}
async function refundOf(result: Promise<CauseV5RefundResult>): Promise<CauseV5Refund> {
  const answer = await result;
  assert.ok(answer.ok, JSON.stringify(answer));
  return answer.refund;
}
async function receiptOf(result: Promise<CauseV5RefundResult>): Promise<CauseV5RefundReceipt> {
  const refund = await refundOf(result);
  assert.equal(refund.state, "confirmed");
  return (refund as Extract<CauseV5Refund, { state: "confirmed" }>).receipt;
}
async function statusOf(w: World): Promise<Extract<CauseV5RefundStatus, { ok: true }>> {
  const status = await w.refunds.causeV5RefundStatus(ID);
  assert.ok(status.ok, JSON.stringify(status));
  return status;
}
const figures = (refund: { shareUnits: string; vaultUnits: string; salapiUnits: string; incomeUnits: string; payoutUnits: string }) =>
  [refund.shareUnits, refund.vaultUnits, refund.salapiUnits, refund.incomeUnits, refund.payoutUnits];

test("a refund 60 days after the deadline: 1% and 1% off, one payment, and the same receipt after a reload", async () => {
  const w = donor();
  const before = await statusOf(w);
  assert.deepEqual(before.offer && figures(before.offer), ["400000000", "4000000", "4000000", "0", "392000000"]);
  assert.equal(before.last, null);
  assert.equal(before.closesAt, (1_900_000_000 + 60 * 86_400 + 365 * 86_400) * 1000, "a year after refunds opened");
  const ready = await review(w);
  assert.deepEqual([figures(ready), ready.title, ready.routeId], [["400000000", "4000000", "4000000", "0", "392000000"], "Books for Barangay Malaya", ID]);
  assert.equal(w.chain.stepSubmits, 0, "a review sends nothing");
  const receipt = await receiptOf(w.refunds.causeV5ConfirmRefund(ready.intentId));
  assert.deepEqual(w.chain.refunds, [{ donor: DONOR.publicKey(), payout: 392_000_000n }]);
  assert.deepEqual(figures(receipt), figures(ready));
  const [row] = w.tables.cause_campaign_v2_operations;
  assert.deepEqual([row.action, row.status, row.contract_id, row.campaign_id, row.owner_id, row.amount_stroops], ["refund", "confirmed", IDS.v5, "7", GIVER, "392000000"]);
  assert.deepEqual(await receiptOf(w.refunds.causeV5CheckRefund(receipt.hash)), receipt);
  const after = await statusOf(w);
  assert.deepEqual([after.offer, after.last], [null, { state: "confirmed", receipt }]);
  assert.equal(await codeOf(w.refunds.causeV5PrepareRefund(ID)), "nothing_to_refund");
});

test("the inbox names each open refund once, with the card's own figure, and none before, after, or for anyone else", async () => {
  const w = donor(), me = { ownerId: GIVER, address: DONOR.publicKey() };
  const told = async (who = me) => { const { refunds, complete } = await w.openRefunds(who); assert.equal(complete, true); return refunds; };
  w.chain.state = "Open";
  for (let gift = 0; gift < 2; gift++) {
    const ready = await w.gifts.causeV5PrepareGift({ routeId: ID, amountUsd: "20", tipUsd: "0" });
    assert.ok(ready.ok); assert.ok((await w.gifts.causeV5ConfirmGift(ready.intentId, false)).ok);
  }
  assert.deepEqual(await told(), [], "not open yet");
  w.chain.state = "Refunding";
  assert.deepEqual(await told(), [{ campaignId: "7", title: "Books for Barangay Malaya", payoutUnits: (await statusOf(w)).offer!.payoutUnits, openedAt: 1_900_000_000n + 60n * 86_400n }]);
  assert.deepEqual(await told({ ownerId: STRANGER, address: ORGANIZER.publicKey() }), [], "its organizer gave nothing");
  await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  assert.deepEqual(await told(), [], "taken back");
  // Stopped after that: the contract owes the held tips and fee as a second refund, and the card offers it too.
  w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now;
  assert.deepEqual((await told()).map(refund => [refund.payoutUnits, refund.openedAt]), [["30000000", w.chain.now]]);
  await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  assert.deepEqual(await told(), []);
});

test("a refund the inbox could not read is never read as no refund", async () => {
  const w = donor(), me = { ownerId: GIVER, address: DONOR.publicKey() };
  w.chain.state = "Open";
  const ready = await w.gifts.causeV5PrepareGift({ routeId: ID, amountUsd: "40", tipUsd: "0" });
  assert.ok(ready.ok); assert.ok((await w.gifts.causeV5ConfirmGift(ready.intentId, false)).ok);
  w.chain.state = "Refunding";
  // A second cause Stellar has no readable record of: the first one still shows, and the answer says it is not whole.
  const rows = w.tables.cause_campaign_v2_operations;
  rows.push({ ...rows[0], operation_id: "other", campaign_id: "99", transaction_hash: "f".repeat(64) });
  const partial = await w.openRefunds(me);
  assert.deepEqual([partial.refunds.map(refund => refund.campaignId), partial.complete], [["7"], false]);
  rows.pop();
  // However many causes came after it, the oldest gift is still asked about: its refund opens first.
  const later = Array.from({ length: 45 }, (_, index) => ({ ...rows[0], operation_id: `later-${index}`, campaign_id: String(100 + index),
    transaction_hash: index.toString(16).padStart(64, "0"), created_at: new Date(Date.parse(String(rows[0].created_at)) + 1_000 * (index + 1)).toISOString() }));
  rows.push(...later);
  assert.deepEqual((await w.openRefunds(me)).refunds.map(refund => refund.campaignId), ["7"]);
  rows.splice(-later.length);
  w.chain.rpcDown = true;
  assert.deepEqual(await w.openRefunds(me), { refunds: [], complete: false });
  w.chain.rpcDown = false; w.chain.broken.add("cause_campaign_v2_operations:read");
  assert.deepEqual(await w.openRefunds(me), { refunds: [], complete: false });
  // Switched off, Cause v5 does not exist: an answer, with nothing read.
  const off = world({ owner: GIVER, address: DONOR.publicKey(), phase: "off" });
  assert.deepEqual([await off.openRefunds(me), off.calls], [{ refunds: [], complete: true }, []]);
});

test("a stopped cause pays back with no cut, and the held tips and fee to a donor who had already taken the rest", async () => {
  const stopped = donor("Frozen");
  assert.deepEqual(figures(await receiptOf(stopped.refunds.causeV5ConfirmRefund((await review(stopped)).intentId))), ["400000000", "0", "0", "30000000", "430000000"]);
  assert.equal((await statusOf(stopped)).closesAt, Number(stopped.chain.frozenAt! + 365n * 86_400n) * 1000, "a year from the day it was stopped");

  const w = donor();
  const first = await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  w.chain.now += 60n; w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now;
  const status = await statusOf(w);
  assert.deepEqual([status.offer && figures(status.offer), status.last?.state], [["0", "0", "0", "30000000", "30000000"], "confirmed"]);
  const second = await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  assert.notEqual(second.hash, first.hash);
  assert.deepEqual(w.chain.refunds.map(refund => refund.payout), [392_000_000n, 30_000_000n]);
  assert.equal((await statusOf(w)).offer, null, "each part is paid once");
});

test("a cause stopped between Review and Confirm pays more, and the receipt says what was paid", async () => {
  for (const step of ["ok", "landed-unseen"] as const) {
    const w = donor();
    const ready = await review(w);
    w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now; w.chain.step = step;
    if (step !== "ok") assert.equal((await refundOf(w.refunds.causeV5ConfirmRefund(ready.intentId))).state, "checking");
    assert.deepEqual(figures(await receiptOf(w.refunds.causeV5ConfirmRefund(ready.intentId))), ["400000000", "0", "0", "30000000", "430000000"]);
    assert.equal(w.tables.cause_campaign_v2_operations[0].status, "confirmed");
  }
  // Stopped after the figures were read again, just before it landed, and seen only by asking for it later.
  const late = donor();
  const { intentId } = await review(late);
  late.chain.step = "landed-unseen"; late.chain.forgets = "all";
  const from = late.tables.cause_campaign_v2_operations, push = from.push.bind(from);
  from.push = (...rows) => { late.chain.state = "Frozen"; late.chain.frozenAt = late.chain.now; return push(...rows); };
  const open = await refundOf(late.refunds.causeV5ConfirmRefund(intentId));
  assert.equal(open.state, "checking");
  late.chain.forgets = "none";
  assert.equal((await receiptOf(late.refunds.causeV5CheckRefund((open as { hash: string }).hash))).payoutUnits, "430000000", "the contract's own answer, not the reviewed one");
});

test("a cause stopped while the refund was on its way, and the RPC forgot what it paid: the receipt still says it", async () => {
  for (const [stopped, paid] of [["before it landed", ["400000000", "0", "0", "30000000", "430000000"]], ["after it landed", ["400000000", "4000000", "4000000", "0", "392000000"]]] as const) {
    const w = donor(), { intentId } = await review(w);
    w.chain.step = "late";
    assert.equal((await refundOf(w.refunds.causeV5ConfirmRefund(intentId))).state, "checking");
    const stop = () => { w.chain.now += 10n; w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now; w.chain.now += 10n; };
    if (stopped === "before it landed") stop();
    const at = Number(w.chain.now) * 1000;
    w.landLate();
    if (stopped === "after it landed") stop();
    w.chain.now += DAYS_LATER;
    const { last, offer } = await statusOf(w);
    assert.ok(last?.state === "confirmed");
    assert.deepEqual([figures(last.receipt), last.receipt.at], [[...paid], at], stopped);
    assert.equal(offer?.payoutUnits ?? null, stopped === "after it landed" ? "30000000" : null, "what is left to take");
  }
});

test("a refund whose twin from another tab landed holds nothing up, and never answers a later review", async () => {
  const w = donor(), [one, two] = [await review(w), await review(w)];
  // Reviewed a second apart, so not the same transaction.
  const other = w.intents.get(two.intentId)!;
  w.chain.now += 1n;
  other.transactionXdr = w.intents.get((await review(w)).intentId)!.transactionXdr;
  await receiptOf(w.refunds.causeV5ConfirmRefund(one.intentId));
  lostTwin(w, two.intentId);
  w.chain.now += DAYS_LATER;
  w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now;
  const later = await review(w);
  assert.equal(later.payoutUnits, "30000000", "the held tips and fee, once the cause is stopped");
  w.chain.owed.income -= 2n;
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund(later.intentId)), "expired", "less than reviewed: not the old refund's receipt");
  assert.equal((await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId))).incomeUnits, "29999998");
});

test("the held tips and fee, reviewed after a stop, are not answered with the old refund while its lost twin is still open", async () => {
  const w = donor(), [one, two] = [await review(w), await review(w)];
  await receiptOf(w.refunds.causeV5ConfirmRefund(one.intentId));
  w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now += 60n;
  const { offer, last } = await statusOf(w);
  assert.deepEqual([offer?.payoutUnits, last?.state], ["30000000", "confirmed"]);
  const later = await review(w);
  lostTwin(w, two.intentId);
  assert.equal((await receiptOf(w.refunds.causeV5ConfirmRefund(later.intentId))).payoutUnits, "30000000");
  assert.equal(w.chain.refunds.length, 2);
});

test("only the held tips and fee, in a refund the RPC forgot", async () => {
  const w = donor();
  await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now += 60n;
  const { intentId } = await review(w);
  w.chain.step = "landed-unseen";
  await w.refunds.causeV5ConfirmRefund(intentId);
  w.chain.now += DAYS_LATER;
  const { last } = await statusOf(w);
  assert.deepEqual(last?.state === "confirmed" && figures(last.receipt), ["0", "0", "0", "30000000", "30000000"]);
});

test("the other tab's refund is the answer also while Stellar can't be read", async () => {
  const w = donor(), [one, two, three] = [await review(w), await review(w), await review(w)];
  w.chain.step = "landed-unseen";
  await w.refunds.causeV5ConfirmRefund(one.intentId);
  w.chain.step = "ok"; w.chain.broken.add("cause_campaign_v2_operations:update");
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund(three.intentId)), "refund_checking", "it landed, and that could not be recorded");
  w.chain.broken.clear();
  const { last } = await statusOf(w), paid = last?.state === "confirmed" && last.receipt;
  assert.ok(paid);
  // Longer than the contract's own facts are remembered.
  w.chain.now += 70n; w.chain.rpcDown = true;
  assert.deepEqual(await receiptOf(w.refunds.causeV5ConfirmRefund(two.intentId)), paid);
});

test("stopped in the very second the refund landed: with a part of the held tips and fee, it came after the stop", async () => {
  const w = donor(), { intentId } = await review(w);
  w.chain.step = "late";
  await w.refunds.causeV5ConfirmRefund(intentId);
  w.chain.now += 10n; w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now;
  w.landLate();
  w.chain.now += DAYS_LATER;
  const { last } = await statusOf(w);
  assert.deepEqual(last?.state === "confirmed" && figures(last.receipt), ["400000000", "0", "0", "30000000", "430000000"]);
});

test("a refund that would pay less than reviewed is not sent", async () => {
  const w = donor();
  const ready = await review(w);
  w.chain.owed.share -= 100n;
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund(ready.intentId)), "expired");
  assert.equal(w.chain.stepSubmits, 0);
});

test("a refund nobody saw land is looked up, never sent again, and nothing is offered until it is known", async () => {
  const w = donor();
  const { intentId } = await review(w);
  w.chain.step = "landed-unseen"; w.chain.forgets = "all";
  const first = await refundOf(w.refunds.causeV5ConfirmRefund(intentId));
  assert.equal(first.state, "checking");
  assert.deepEqual(await refundOf(w.refunds.causeV5ConfirmRefund(intentId)), first, "Confirm again says the same");
  const waiting = await statusOf(w);
  assert.deepEqual([waiting.offer, waiting.last], [null, first]);
  assert.equal(await codeOf(w.refunds.causeV5PrepareRefund(ID)), "refund_checking");
  // Days later the RPC no longer knows it: the contract's record and Horizon settle it, with the reviewed figures.
  w.chain.now += 10_000n; w.chain.horizonDown = true;
  assert.equal((await refundOf(w.refunds.causeV5CheckRefund((first as { hash: string }).hash))).state, "checking");
  w.chain.horizonDown = false;
  assert.equal((await receiptOf(w.refunds.causeV5CheckRefund((first as { hash: string }).hash))).payoutUnits, "392000000");
  assert.deepEqual([w.chain.stepSubmits, w.chain.refunds.length], [1, 1]);
});

test("a refund that never landed says so after it expired, and is offered again", async () => {
  const w = donor();
  w.chain.step = "lost";
  const { hash } = await refundOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId)) as { hash: string };
  w.chain.now += 151n;
  assert.deepEqual(await refundOf(w.refunds.causeV5CheckRefund(hash)), { state: "failed", hash });
  const status = await statusOf(w);
  assert.deepEqual([status.offer?.payoutUnits, status.last], ["392000000", null]);
  w.chain.step = "ok";
  await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  assert.equal(w.chain.refunds.length, 1);
});

test("two tabs taking it at once pay once, and both say so", async () => {
  // Reviewed in the same second both hold the very same transaction; a second apart, two with the same number.
  for (const apart of [0n, 1n]) {
    const w = donor(), one = await review(w);
    w.chain.now += apart;
    const two = await review(w);
    const said = await Promise.all([w.refunds.causeV5ConfirmRefund(one.intentId), w.refunds.causeV5ConfirmRefund(two.intentId)]);
    assert.equal(w.chain.refunds.length, 1);
    assert.equal(w.tables.cause_campaign_v2_operations.length, apart ? 2 : 1);
    for (const answer of said) assert.ok(answer.ok ? answer.refund.state !== "failed" : answer.code === "refund_checking", JSON.stringify(answer));
    assert.equal((await statusOf(w)).last?.state, "confirmed");
  }
  const later = donor(), stale = await review(later);
  const taken = await receiptOf(later.refunds.causeV5ConfirmRefund((await review(later)).intentId));
  assert.deepEqual(await receiptOf(later.refunds.causeV5ConfirmRefund(stale.intentId)), taken, "nothing is left for the other review, and it says where the money went");
  assert.equal(later.chain.stepSubmits, 1);
  assert.deepEqual((await statusOf(later)).last, { state: "confirmed", receipt: taken });
});

test("refused by Stellar or the fee sponsor: nothing moved, and it can be reviewed again", async () => {
  const w = donor();
  w.chain.broken.add("reviews:limit");
  assert.equal(await codeOf(w.refunds.causeV5PrepareRefund(ID)), "too_many_reviews");
  w.chain.broken.clear();
  w.chain.sponsorRefuses = true;
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId)), "network_fee");
  w.chain.sponsorRefuses = false; w.chain.step = "failed"; w.chain.now += 1n;
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId)), "unavailable");
  w.chain.step = "ok"; w.chain.now += 1n;
  await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  assert.equal(w.chain.refunds.length, 1);
});

test("a wallet that cannot receive USDC is told before anything is prepared, and so is each Salapi wallet a fee goes to", async () => {
  for (const [line, code] of [["no_account", "no_trustline"], ["no_trustline", "no_trustline"], ["unauthorized", "unauthorized"]] as const) {
    const w = donor();
    w.chain.lines.set(DONOR.publicKey(), line);
    assert.equal(await codeOf(w.refunds.causeV5PrepareRefund(ID)), code);
    for (const receiver of FEE_WALLETS) {
      const fee = donor();
      fee.chain.lines.set(receiver, line);
      assert.equal(await codeOf(fee.refunds.causeV5PrepareRefund(ID)), "unavailable", receiver);
      assert.ok(fee.calls.some(call => call.startsWith("log:") && call.includes("fee wallet")), "the log says which wallets to look at");
      const stopped = donor("Frozen");
      stopped.chain.lines.set(receiver, line);
      assert.equal(await codeOf(stopped.refunds.causeV5PrepareRefund(ID)), "ok", "a stopped cause pays Salapi nothing");
    }
  }
});

test("no refund before it opens, none for someone who never gave, and one that cannot be read is not 'nothing'", async () => {
  for (const state of ["Open", "Paused", "Ended"]) {
    const w = donor();
    w.chain.state = state;
    assert.deepEqual([await codeOf(w.refunds.causeV5RefundStatus(ID)), await codeOf(w.refunds.causeV5PrepareRefund(ID))], ["not_open", "not_open"], state);
  }
  const other = donor("Refunding", { owner: STRANGER, address: key(9).publicKey() });
  assert.deepEqual([(await statusOf(other)).offer, await codeOf(other.refunds.causeV5PrepareRefund(ID))], [null, "nothing_to_refund"]);
  const down = donor();
  down.chain.rpcDown = true;
  assert.equal(await codeOf(down.refunds.causeV5RefundStatus(ID)), "unavailable");
  const unread = donor();
  unread.chain.broken.add("cause_campaign_v2_operations:read");
  assert.equal(await codeOf(unread.refunds.causeV5RefundStatus(ID)), "unavailable");
});

test("what the database cannot save is never sent, and what it cannot record is never offered again", async () => {
  const w = donor();
  w.chain.broken.add("cause_campaign_v2_operations:insert");
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId)), "unavailable");
  assert.equal(w.chain.stepSubmits, 0);
  w.chain.broken.clear();
  const ready = await review(w);
  w.chain.broken.add("cause_campaign_v2_operations:update");
  assert.equal((await refundOf(w.refunds.causeV5ConfirmRefund(ready.intentId))).state, "checking");
  w.chain.broken.add("cause_campaign_v2_operations:read");
  assert.deepEqual(await refundOf(w.refunds.causeV5ConfirmRefund(ready.intentId)), { state: "checking", hash: null });
  w.chain.broken.clear();
  await receiptOf(w.refunds.causeV5ConfirmRefund(ready.intentId));
  assert.equal(w.chain.refunds.length, 1);
});

test("a refund belongs to its donor alone, a review of another kind is refused, and nothing answers while the switch is off", async () => {
  const w = donor();
  const spare = await review(w), { hash } = await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  // The same saved action as an older cause's refund: only this file's own kind is taken.
  const foreign = w.intents.get(spare.intentId)!;
  Object.assign(foreign, { payload: { ...foreign.payload as object, kind: "cause_v2_refund" } });
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund(spare.intentId)), "expired");
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await codeOf(w.refunds.causeV5CheckRefund(hash)), "not_found");
  w.viewer.signedIn = false;
  assert.deepEqual([await codeOf(w.refunds.causeV5RefundStatus(ID)), await codeOf(w.refunds.causeV5PrepareRefund(ID))], ["signed_out", "signed_out"]);
  assert.equal(await codeOf(donor().refunds.causeV5PrepareRefund("v4-7")), "not_found");
  const off = donor("Refunding", { phase: "off" });
  assert.deepEqual([await codeOf(off.refunds.causeV5RefundStatus(ID)), await codeOf(off.refunds.causeV5PrepareRefund(ID)), await codeOf(off.refunds.causeV5CheckRefund(hash))], ["not_found", "not_found", "not_found"]);
  assert.deepEqual(off.calls, []);
  assert.equal(w.chain.refunds.length, 1);
});
