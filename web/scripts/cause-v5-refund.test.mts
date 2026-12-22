// A donor taking their money back from a Cause v5 cause, over the fake Stellar and database of scripts/cause-v5-world.mts.
import test from "node:test";
import assert from "node:assert/strict";
import type { CauseV5Refund, CauseV5RefundReceipt, CauseV5RefundResult, CauseV5RefundStatus } from "../lib/cause-v5-view.ts";
import { DONOR, GIVER, SALAPI, STRANGER, USD, key, world, type Setup, type World } from "./cause-v5-world.mts";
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
  w.chain.sponsorRefuses = true;
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId)), "network_fee");
  w.chain.sponsorRefuses = false; w.chain.step = "failed"; w.chain.now += 1n;
  assert.equal(await codeOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId)), "unavailable");
  w.chain.step = "ok"; w.chain.now += 1n;
  await receiptOf(w.refunds.causeV5ConfirmRefund((await review(w)).intentId));
  assert.equal(w.chain.refunds.length, 1);
});

test("a wallet that cannot receive USDC is told before anything is prepared, and so is Salapi's side of the fee", async () => {
  for (const [line, code] of [["no_account", "no_trustline"], ["no_trustline", "no_trustline"], ["unauthorized", "unauthorized"]] as const) {
    const w = donor();
    w.chain.lines.set(DONOR.publicKey(), line);
    assert.equal(await codeOf(w.refunds.causeV5PrepareRefund(ID)), code);
    const fee = donor();
    fee.chain.lines.set(SALAPI.publicKey(), line);
    assert.equal(await codeOf(fee.refunds.causeV5PrepareRefund(ID)), "unavailable");
    const stopped = donor("Frozen");
    stopped.chain.lines.set(SALAPI.publicKey(), line);
    assert.equal(await codeOf(stopped.refunds.causeV5PrepareRefund(ID)), "ok", "a stopped cause pays Salapi nothing");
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
