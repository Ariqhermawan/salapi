// Fee and tips of a Cause v5 sent on to the exchange (docs/operations/cause-v5-money-rules.md, rules 25 to 30), over the fake
// Stellar and database of scripts/cause-v5-world.mts: the claim pays the Personal wallet, then that wallet pays the exchange.
import test from "node:test";
import assert from "node:assert/strict";
import { withdrawSplit } from "../lib/cause-v5-money.ts";
import type { CauseV5OrganizerView, CauseV5ViewResult } from "../lib/cause-v5-view.ts";
import { code, DAYS_LATER, EXCHANGE, FIRST_GROSS, key, report, sendAgain, sendIncomeAgain, sha256, STRANGER, TO, USD, withdraw, world, type Outcome, type Setup, type World } from "./cause-v5-world.mts";

const FEE = withdrawSplit(FIRST_GROSS, 300).organizer, TIPS = 3n * USD, AMOUNT = FEE + TIPS;
const dollars = (units: bigint) => `${units / USD}.${String(units % USD).padStart(7, "0")}`;
const ROUTE = "v5-7";

function prove(w: World): void {
  const { chain } = w;
  chain.proofs.push({ hash: sha256(`proof ${chain.proofs.length}`).toString("hex"), at: chain.now });
  Object.assign(chain, { claimable: chain.claimable + chain.income, income: 0n, proven: chain.withdrawn });
}
/** One withdrawal arrived at the exchange, its photos are posted, and the fee and tips are open. */
async function open(setup: Setup = {}, seen = true): Promise<World> {
  const w = world(setup);
  w.chain.income = TIPS;
  await withdraw(w);
  if (seen) assert.equal(await code(w.actions.causeV5MarkSeen(String(w.rows()[0].id))), "ok");
  prove(w);
  return w;
}
const prepare = (w: World) => w.actions.causeV5PrepareIncomeSend(ROUTE);
async function review(w: World): Promise<string> {
  const ready = await prepare(w);
  assert.ok(ready.ok, JSON.stringify(ready.ok ? null : ready.code));
  return ready.intentId;
}
const send = async (w: World) => w.actions.causeV5ConfirmIncomeSend(await review(w));
const seenBy = (result: CauseV5ViewResult): CauseV5OrganizerView => { assert.ok(result.view, JSON.stringify(result.ok || result.code)); return result.view; };
const now = async (w: World) => seenBy(await w.actions.causeV5Reconcile(ROUTE));
const again = (w: World) => sendIncomeAgain(w);
/** The review of "Send again" on its own, for a Confirm that comes later. */
async function reviewAgain(w: World) {
  const ready = await w.actions.causeV5PrepareIncomeAgain(String(w.sends().at(-1)!.id));
  assert.ok(ready.ok, JSON.stringify(ready.ok ? null : ready.code));
  return ready;
}
const PAID = { amount: dollars(AMOUNT), memo: TO.memo, to: TO.address };
const landed = (w: World) => w.chain.sentOn.map(({ amount, memo, to }) => ({ amount, memo, to }));

test("one approval claims the fee and tips into Personal, then sends exactly that to the confirmed address and memo", async () => {
  const w = await open();
  const ready = await prepare(w);
  assert.ok(ready.ok);
  assert.deepEqual([ready.amountUnits, ready.exchange, ready.address, ready.memo], [AMOUNT.toString(), TO.exchange, TO.address, TO.memo]);
  assert.deepEqual([w.chain.stepSubmits, w.chain.onwards.length], [0, 0], "nothing moves before the approval");
  const view = seenBy(await w.actions.causeV5ConfirmIncomeSend(ready.intentId));
  assert.deepEqual(w.chain.incomePayments, [AMOUNT], "claimed once");
  assert.deepEqual(landed(w), [PAID], "sent once, whole, with no small first payment");
  assert.equal(w.chain.personal, 0n, "nothing stays behind");
  assert.deepEqual([view.income.last?.state, view.income.last?.amountUnits, view.income.sentUnits, view.income.movedUnits], ["sent", AMOUNT.toString(), AMOUNT.toString(), "0"]);
  assert.equal(view.income.last?.hash, w.sends()[0].forward_hash, "the receipt is the exchange payment's");
  assert.equal(w.chain.withdrawSubmits, 1, "the donations are not touched");
  assert.deepEqual(w.tables.wallet_activity_withdrawals.map(row => row.transaction_hash), [w.sends()[0].forward_hash], "Activity calls it a withdrawal");
});

test("without an address the organizer saw money arrive at, there is no button, the reason is given, and Personal still works", async () => {
  const w = await open({}, false);
  const { income } = await now(w);
  assert.deepEqual([income.can, income.destination], [{ allowed: false, reason: "address_not_confirmed" }, null]);
  assert.equal(await code(prepare(w)), "address_not_confirmed");
  const move = await w.actions.causeV5PrepareShare(ROUTE);
  assert.ok(move.ok);
  const view = seenBy(await w.actions.causeV5ConfirmShare(move.intentId));
  assert.deepEqual([view.income.movedUnits, view.income.sentUnits, w.chain.personal, w.sends().length], [AMOUNT.toString(), "0", AMOUNT, 0]);
});

test("the last withdrawal decides the address: a newer one nobody confirmed is not used, and neither is the old one", async () => {
  const w = await open();
  w.chain.donated += 100n * USD;
  await withdraw(w, { address: key(12).publicKey(), memo: "77" });
  assert.equal(await code(prepare(w)), "address_not_confirmed");
  await w.actions.causeV5MarkSeen(String(w.rows().at(-1)!.id));
  await send(w);
  assert.deepEqual(landed(w).map(({ to, memo }) => [to, memo]), [[key(12).publicKey(), "77"]]);
});

test("the amount sent is what the contract said it paid, never what the screen or an earlier read said", async () => {
  const w = await open(), rows = w.sends(), push = rows.push.bind(rows);
  // A second proof lands in the instant between the last read and the claim.
  rows.push = (...added) => { w.chain.claimable += USD; return push(...added); };
  const view = seenBy(await send(w));
  assert.deepEqual(w.chain.incomePayments, [AMOUNT + USD]);
  assert.deepEqual(landed(w), [{ ...PAID, amount: dollars(AMOUNT + USD) }]);
  assert.equal(view.income.last?.amountUnits, (AMOUNT + USD).toString());
});

test("a review counts only for the figures and the place it was made for", async () => {
  const changed = await open(), old = await review(changed);
  changed.chain.claimable += USD;
  assert.equal(await code(changed.actions.causeV5ConfirmIncomeSend(old)), "expired");
  // The two reviews of one claim are not interchangeable: what was approved for Personal is never sent on, or the other way.
  const w = await open(), toExchange = await review(w), move = await w.actions.causeV5PrepareShare(ROUTE);
  assert.ok(move.ok);
  assert.equal(await code(w.actions.causeV5ConfirmIncomeSend(move.intentId)), "expired");
  assert.equal(await code(w.actions.causeV5ConfirmShare(toExchange)), "expired");
  const late = await open(), lateReview = await review(late);
  late.chain.now += 121n;
  assert.equal(await code(late.actions.causeV5ConfirmIncomeSend(lateReview)), "expired");
  for (const { chain, sends } of [changed, w, late]) assert.deepEqual([chain.stepSubmits, chain.onwards.length, sends().length], [0, 0, 0]);
});

test("a payment that stops halfway leaves the money in Personal, says so, and Send again pays once", async () => {
  const states: Record<Exclude<Outcome, "ok">, string> = { failed: "not_sent", refused: "checking", lost: "checking", late: "checking", "landed-unseen": "sent" };
  for (const [outcome, state] of Object.entries(states) as Array<[Outcome, string]>) {
    const w = await open();
    w.chain.onward = outcome;
    const result = await send(w);
    assert.ok(result.ok, `${outcome}: the claim landed, and the saved row tells the rest`);
    assert.equal(result.view.income.last?.state, state, outcome);
    if (state === "checking") {
      assert.equal(await code(again(w)), "checking", `${outcome}: not sent again while the first may still land`);
      if (outcome === "late") w.landLate();
      w.chain.now += 180n;
      assert.equal((await now(w)).income.last?.state, outcome === "late" ? "sent" : "not_sent", outcome);
    }
    if (outcome !== "late" && outcome !== "landed-unseen") {
      const { income } = await now(w);
      assert.deepEqual([income.last?.amountUnits, income.movedUnits, w.chain.personal], [AMOUNT.toString(), "0", AMOUNT], `${outcome}: safe in Personal`);
      assert.deepEqual(landed(w), [], outcome);
      w.chain.onward = "ok";
      assert.equal(seenBy(await again(w)).income.last?.state, "sent", outcome);
    }
    assert.deepEqual([landed(w), w.chain.incomePayments], [[PAID], [AMOUNT]], `${outcome}: once`);
    const more = await again(w);
    assert.deepEqual([more.ok || more.code, more.view?.income.last?.state], ["checking", "sent"], `${outcome}: one more tap sends nothing, and says it is there`);
    assert.deepEqual([landed(w), w.chain.personal], [[PAID], 0n], outcome);
  }
});

test("a sponsored exchange payment counts under either of its two hashes, and is sent again only when both are gone", async () => {
  for (const lands of [true, false]) {
    const w = await open();
    w.chain.onward = "late";
    await send(w);
    const row = w.sends()[0], bump = "e".repeat(64);
    row.forward_hash = bump;
    if (lands) w.landLate(); else w.chain.late.length = 0;
    assert.equal((await now(w)).income.last?.state, lands ? "sent" : "checking");
    w.chain.now += 180n;
    assert.equal((await now(w)).income.last?.state, lands ? "sent" : "not_sent");
    w.chain.onward = "ok";
    assert.equal(await code(again(w)), lands ? "checking" : "ok");
    assert.deepEqual(landed(w), [PAID]);
    assert.ok(!w.tables.wallet_activity_withdrawals.some(label => label.transaction_hash === bump), "Activity knows it by the hash it landed under");
  }
});

test("a claim nobody saw land is looked up, never repeated, and nothing is sent on without the organizer", async () => {
  for (const outcome of ["landed-unseen", "late", "lost", "failed", "refused"] as const) {
    const w = await open();
    w.chain.step = outcome;
    const first = await send(w);
    assert.deepEqual(w.chain.incomePayments, outcome === "landed-unseen" ? [AMOUNT] : [], outcome);
    if (outcome === "landed-unseen") { assert.deepEqual(landed(w), [PAID], "Stellar knew it a moment later"); continue; }
    if (outcome === "failed") { assert.deepEqual([first.ok, first.view?.income.last?.state], [false, "failed"]); }
    else {
      assert.equal(first.view?.income.last?.state, "checking", outcome);
      assert.equal(await code(prepare(w)), "checking", outcome);
      if (outcome === "late") w.landLate();
      w.chain.now += 180n;
    }
    w.chain.step = "ok";
    const { income } = await now(w);
    if (outcome === "late") {
      assert.deepEqual([income.last?.state, income.last?.amountUnits, landed(w).length], ["not_sent", AMOUNT.toString(), 0], "reading never sends");
      assert.equal(await code(again(w)), "ok");
    } else {
      assert.deepEqual([income.last?.state, income.can.allowed, w.chain.personal], ["failed", true, 0n], outcome);
      assert.equal(await code(send(w)), "ok", outcome);
    }
    assert.deepEqual([w.chain.incomePayments, landed(w)], [[AMOUNT], [PAID]], outcome);
  }
});

test("a claim Stellar no longer describes leaves the money in Personal instead of a guessed amount, and the card says so", async () => {
  const w = await open();
  w.chain.step = "late";
  await send(w);
  w.landLate();
  w.chain.now += DAYS_LATER;
  const { income } = await now(w);
  assert.deepEqual([income.last?.state, income.last?.amountUnits, income.movedUnits, w.chain.personal, landed(w).length], ["unknown_amount", null, AMOUNT.toString(), AMOUNT, 0]);
  assert.equal(w.sends()[0].status, "kept");
  assert.equal(await code(again(w)), "not_found", "and Salapi sends no guess");
});

test("a claim that never landed is told by its own record once a later claim raised the contract's figure", async () => {
  const w = await open();
  w.chain.step = "lost";
  await send(w);
  w.chain.now += 180n;
  // The step is closed as failed, and the send beside it can't be saved in that moment.
  w.chain.broken.add("cause_v5_income_sends:update");
  await now(w).catch(() => null);
  Object.assign(w.chain, { step: "ok" });
  const move = await w.actions.causeV5PrepareShare(ROUTE);
  assert.ok(move.ok);
  assert.equal(await code(w.actions.causeV5ConfirmShare(move.intentId)), "ok");
  w.chain.broken.clear();
  w.chain.now += DAYS_LATER;
  const { income } = await now(w);
  assert.deepEqual([w.sends()[0].status, income.last, income.movedUnits, landed(w).length], ["not_claimed", null, AMOUNT.toString(), 0]);
});

test("two taps and two tabs claim once and pay the exchange once", async () => {
  const w = await open(), [one, two] = [await review(w), await review(w)];
  await Promise.all([one, one, two].map(id => w.actions.causeV5ConfirmIncomeSend(id)));
  w.chain.now += 180n;
  await now(w);
  if (w.sends().at(-1)?.status !== "sent") await send(w);
  assert.deepEqual([w.chain.incomePayments, landed(w)], [[AMOUNT], [PAID]]);
  const halfway = await open();
  halfway.chain.onward = "failed";
  await send(halfway);
  halfway.chain.onward = "ok";
  await Promise.all([again(halfway), again(halfway), again(halfway)]);
  assert.deepEqual([landed(halfway), halfway.chain.personal], [[PAID], 0n]);
});

test("a slow tap that read the money as waiting never pays after another one, or Keep it in Personal, was quicker", async () => {
  for (const quicker of ["again", "keep"] as const) {
    const w = await open();
    w.chain.onward = "failed";
    await send(w);
    const id = String(w.sends()[0].id);
    Object.assign(w.chain, { onward: "ok", personal: 10n * AMOUNT });
    const slow = await reviewAgain(w);
    // Enough in Personal for a second payment, and the slow one takes its number only now: nothing but the saved row stops it.
    w.chain.beforePayment = async () => {
      w.chain.beforePayment = () => undefined;
      assert.equal(await code(quicker === "again" ? again(w) : w.actions.causeV5KeepIncome(id)), "ok");
    };
    assert.equal(await code(w.actions.causeV5ConfirmIncomeAgain(slow.intentId)), quicker === "again" ? "ok" : "checking");
    const paid = quicker === "again" ? 1n : 0n;
    assert.deepEqual([BigInt(landed(w).length), w.chain.personal, w.sends()[0].status], [paid, (10n - paid) * AMOUNT, quicker === "again" ? "sent" : "kept"], quicker);
  }
});

test("Move to Personal and Send to exchange tapped together move the money one way only", async () => {
  const w = await open(), toExchange = await review(w), move = await w.actions.causeV5PrepareShare(ROUTE);
  assert.ok(move.ok);
  await Promise.all([w.actions.causeV5ConfirmShare(move.intentId), w.actions.causeV5ConfirmIncomeSend(toExchange)]);
  assert.ok(w.chain.incomePayments.length <= 1);
  assert.equal(w.chain.personal + BigInt(landed(w).length) * AMOUNT, w.chain.claimed, "in Personal or at the exchange, never both");
});

test("before the migration the button is hidden, and Move to Personal works as before", async () => {
  const w = await open({ incomeTableMissing: true });
  const { income, can } = await now(w);
  assert.deepEqual([income.can, income.last, can.claim.allowed], [{ allowed: false, reason: "unavailable" }, null, true]);
  assert.equal(await code(prepare(w)), "unavailable");
  const move = await w.actions.causeV5PrepareShare(ROUTE);
  assert.ok(move.ok);
  assert.equal(seenBy(await w.actions.causeV5ConfirmShare(move.intentId)).income.movedUnits, AMOUNT.toString());
});

test("a send that can't be saved is never submitted", async () => {
  const w = await open(), id = await review(w);
  w.chain.broken.add("cause_v5_income_sends:insert");
  assert.equal(await code(w.actions.causeV5ConfirmIncomeSend(id)), "unavailable");
  assert.deepEqual([w.chain.stepSubmits, w.chain.claimable], [0, AMOUNT]);
  w.chain.broken.clear();
  w.chain.now += 1n;
  assert.equal(await code(send(w)), "ok", "and it can be reviewed again at once");
});

test("a stopped or reviewed cause sends nothing to an exchange, and its open fee and tips still move to Personal", async () => {
  for (const stop of ["frozen", "under_review"] as const) {
    const halt = (w: World) => { if (stop === "frozen") Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); else report(w, "under_review"); };
    const before = await open();
    halt(before);
    const view = await now(before);
    assert.deepEqual([view.income.can, view.can.claim.allowed], [{ allowed: false, reason: stop }, true]);
    assert.equal(await code(prepare(before)), stop);
    // It happens in between: the claim already paid Personal, so the money waits there.
    const w = await open();
    w.chain.afterClaim = () => halt(w);
    assert.equal(seenBy(await send(w)).income.last?.state, "not_sent", stop);
    assert.equal(await code(again(w)), stop);
    assert.deepEqual([w.chain.onwards.length, w.chain.personal], [0, AMOUNT], stop);
    assert.equal(await code(w.actions.causeV5KeepIncome(String(w.sends()[0].id))), "ok", stop);
  }
});

test("an address that can't take the money any more is refused before the claim, and before the payment", async () => {
  // Whatever is wrong with the saved address, this page has no field to mend it: one answer, and the money can stay in Personal.
  for (const line of ["no_account", "no_trustline", "unauthorized"] as const) {
    const before = await open();
    before.chain.lines.set(EXCHANGE.publicKey(), line);
    assert.equal(await code(prepare(before)), "saved_address", line);
  }
  const asks = await open();
  asks.rows()[0].memo = ""; asks.chain.exchange.memoRequired = true;
  assert.equal(await code(prepare(asks)), "saved_address", "it started to ask for a memo");
  asks.chain.horizonDown = true;
  assert.equal(await code(prepare(asks)), "unavailable", "nobody could look");
  const w = await open();
  w.chain.afterClaim = () => { w.chain.lines.set(EXCHANGE.publicKey(), "no_trustline"); };
  assert.equal(seenBy(await send(w)).income.last?.state, "not_sent");
  assert.equal(await code(again(w)), "saved_address");
  w.chain.lines.clear();
  assert.equal(await code(again(w)), "ok");
  assert.deepEqual(landed(w), [PAID]);
});

test("Keep it in Personal ends the send for good, and a later proof can be sent on its own", async () => {
  const w = await open();
  w.chain.onward = "failed";
  await send(w);
  const { id } = w.sends()[0], view = seenBy(await w.actions.causeV5KeepIncome(String(id)));
  assert.deepEqual([view.income.last, view.income.movedUnits, w.chain.personal], [null, AMOUNT.toString(), AMOUNT]);
  assert.notEqual(await code(again(w)), "ok");
  assert.notEqual(await code(w.actions.causeV5KeepIncome(String(id))), "ok");
  w.chain.onward = "ok";
  w.chain.income = USD;
  prove(w);
  const next = seenBy(await send(w));
  assert.deepEqual([next.income.sentUnits, next.income.movedUnits, w.chain.personal], [USD.toString(), AMOUNT.toString(), AMOUNT]);
});

test("money already spent from Personal is not sent, and nothing is submitted for it", async () => {
  const w = await open();
  w.chain.onward = "failed";
  await send(w);
  Object.assign(w.chain, { onward: "ok", personal: AMOUNT - 1n });
  assert.equal(await code(again(w)), "not_in_personal");
  assert.equal(w.chain.onwards.length, 1);
  w.chain.personal += 1n;
  assert.equal(await code(again(w)), "ok");
});

/** The claim landed and its payment to the exchange did not. */
async function halfway(): Promise<World> {
  const w = await open();
  w.chain.onward = "failed";
  await send(w);
  w.chain.onward = "ok";
  assert.equal((await now(w)).income.last?.state, "not_sent");
  return w;
}

test("the organizer who already sent it from Home ends it with Keep it in Personal, and their other money stays", async () => {
  const w = await halfway(), id = String(w.sends()[0].id);
  // Their own payment from Home takes the wallet's next number. Nothing on Stellar says which dollars it was made of.
  w.chain.personal += 50n * USD - AMOUNT;
  w.chain.sequences.set(w.viewer.address, w.chain.sequences.get(w.viewer.address)! + 1n);
  const { last } = (await now(w)).income;
  assert.deepEqual([last?.state, last?.again, last?.address, last?.memo, last?.amountUnits], ["not_sent", { allowed: true }, TO.address, TO.memo, AMOUNT.toString()], "the review has all it shows");
  assert.equal(seenBy(await w.actions.causeV5KeepIncome(id)).income.last, null);
  assert.equal(await code(again(w)), "not_found");
  assert.deepEqual([w.chain.personal, landed(w).length], [50n * USD, 0]);
});

test("Send again never pays an address the organizer has left, confirmed or not", async () => {
  const w = await halfway(), next = { address: key(12).publicKey(), memo: "77" };
  w.chain.donated += 100n * USD;
  await withdraw(w, next);
  for (const confirmed of [false, true]) {
    if (confirmed) assert.equal(await code(w.actions.causeV5MarkSeen(String(w.rows().at(-1)!.id))), "ok");
    assert.deepEqual((await now(w)).income.last?.again, { allowed: false, reason: "address_not_confirmed" });
    assert.equal(await code(again(w)), "address_not_confirmed");
    assert.deepEqual([landed(w).length, w.chain.personal], [0, AMOUNT]);
  }
  // The same account with another memo is another person's.
  const memo = await halfway();
  memo.chain.donated += 100n * USD;
  await withdraw(memo, { memo: "4242" });
  assert.equal(await code(again(memo)), "address_not_confirmed");
  assert.equal(await code(w.actions.causeV5KeepIncome(String(w.sends()[0].id))), "ok");
  w.chain.income = USD;
  prove(w);
  assert.equal(await code(send(w)), "ok");
  assert.deepEqual(landed(w).map(({ to, memo: tag }) => [to, tag]), [[next.address, next.memo]], "later fee and tips go to the new one");
});

test("fee and tips wait while the last withdrawal has not arrived, also at an address confirmed before", async () => {
  const w = await open(), held = await halfway();
  for (const { chain } of [w, held]) { chain.donated += 100n * USD; chain.forward = "failed"; }
  for (const one of [w, held]) { await withdraw(one); assert.equal(one.rows().at(-1)?.status, "held"); }
  const { income } = await now(w);
  assert.deepEqual([income.can, income.destination], [{ allowed: false, reason: "withdrawal_in_flight" }, null]);
  assert.equal(await code(prepare(w)), "withdrawal_in_flight");
  assert.deepEqual((await now(held)).income.last?.again, { allowed: false, reason: "withdrawal_in_flight" });
  assert.equal(await code(again(held)), "withdrawal_in_flight");
  for (const one of [w, held]) { one.chain.forward = "ok"; assert.equal(await code(sendAgain(one)), "ok"); }
  assert.equal(await code(send(w)), "ok");
  assert.equal(await code(again(held)), "ok");
  for (const one of [w, held]) assert.deepEqual(landed(one), [PAID]);
});

test("a payment the fee sponsor refuses never left: it waits again at once, and the reason is given", async () => {
  const w = await open();
  w.chain.afterClaim = () => { w.chain.sponsorRefuses = true; };
  assert.equal(seenBy(await send(w)).income.last?.state, "not_sent", "not \"checking\": Stellar never saw it");
  w.chain.now += 1n;
  const refused = await again(w);
  assert.deepEqual([refused.ok ? "ok" : refused.code, refused.view?.income.last?.state, w.chain.onwards.length], ["network_fee", "not_sent", 0]);
  // Something else uses the number it was built on, and the RPC forgets: nothing is stuck, for it was never sent.
  w.chain.sequences.set(w.viewer.address, w.chain.sequences.get(w.viewer.address)! + 1n);
  Object.assign(w.chain, { sponsorRefuses: false, now: w.chain.now + DAYS_LATER });
  assert.equal(await code(again(w)), "ok");
  assert.deepEqual([landed(w), w.chain.personal], [[PAID], 0n]);
});

test("Send again of the fee and tips says what waits and where it goes, and its one review pays once", async () => {
  const w = await halfway(), ready = await reviewAgain(w), sent = w.chain.onwards.length;
  assert.deepEqual([ready.amountUnits, ready.exchange, ready.address, ready.memo, ready.expiresAt], [AMOUNT.toString(), TO.exchange, TO.address, TO.memo, Number(w.chain.now + 120n) * 1000]);
  assert.deepEqual([w.intents.get(ready.intentId)!.action, w.sends()[0].status, w.chain.onwards.length], ["cause_v5_claim", "held", sent], "a review moves nothing");
  w.chain.personal = 10n * AMOUNT;
  const taps = await Promise.all([1, 2, 3].map(() => w.actions.causeV5ConfirmIncomeAgain(ready.intentId)));
  assert.equal(taps.filter(answer => answer.ok).length, 1);
  assert.equal(await code(w.actions.causeV5ConfirmIncomeAgain(ready.intentId)), "checking");
  assert.deepEqual([landed(w), w.chain.personal], [[PAID], 9n * AMOUNT]);
  for (const outcome of ["landed-unseen", "late", "lost"] as const) {
    const lost = await halfway(), one = await reviewAgain(lost), other = await reviewAgain(lost);
    Object.assign(lost.chain, { onward: outcome, forgets: outcome === "landed-unseen" ? "all" : "none", personal: 10n * AMOUNT });
    assert.equal(await code(lost.actions.causeV5ConfirmIncomeAgain(one.intentId)), "checking", outcome);
    lost.chain.onward = "ok";
    for (const { intentId } of [one, other]) assert.equal(await code(lost.actions.causeV5ConfirmIncomeAgain(intentId)), "checking", `${outcome}: the first may still land`);
    if (outcome === "late") lost.landLate();
    Object.assign(lost.chain, { forgets: "none", now: lost.chain.now + 200n });
    if ((await now(lost)).income.last?.state === "not_sent") assert.equal(await code(again(lost)), "ok", outcome);
    assert.deepEqual([landed(lost), lost.chain.personal], [[PAID], 9n * AMOUNT], `${outcome}: once`);
  }
});

test("a review of Send again from an older tab, or of a time before something stopped it, pays nothing", async () => {
  const stops: Array<[string, (w: World) => unknown]> = [
    ["expired", w => { w.chain.now += 121n; }],
    ["expired", async w => { w.chain.onward = "failed"; assert.equal(await code(again(w)), "not_sent"); w.chain.onward = "ok"; }],
    ["not_found", w => w.actions.causeV5KeepIncome(String(w.sends()[0].id))],
    ["frozen", w => Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now })], ["under_review", w => report(w, "under_review")],
    ["address_not_confirmed", async w => { w.chain.donated += 100n * USD; await withdraw(w, { memo: "4242" }); }],
    ["saved_address", w => w.chain.lines.set(EXCHANGE.publicKey(), "no_trustline")],
    ["not_in_personal", w => { w.chain.personal = AMOUNT - 1n; }],
    ["passkey_wallet", w => { w.tables.wallets[0].custody = "turnkey"; }],
    ["expired", w => Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() })],
  ];
  for (const [index, [refusal, stop]] of stops.entries()) {
    const w = await halfway(), ready = await reviewAgain(w);
    w.chain.personal = 10n * AMOUNT;
    await stop(w);
    const sent = w.chain.onwards.length;
    assert.equal(await code(w.actions.causeV5ConfirmIncomeAgain(ready.intentId)), refusal, `case ${index}`);
    assert.deepEqual([w.chain.onwards.length, landed(w)], [sent, []], `case ${index}`);
  }
});

test("no Confirm accepts a review of another kind", async () => {
  type Kind = { cause: () => Promise<World>; review: (w: World) => Promise<{ ok: boolean; intentId?: string }>; confirm: (w: World) => (intentId: string) => Promise<{ ok: boolean; code?: string }> };
  const waiting = async () => { const w = world(); w.chain.forward = "failed"; await withdraw(w); w.chain.forward = "ok"; return w; };
  const kinds: Record<string, Kind> = {
    withdraw: { cause: async () => world(), review: w => w.actions.causeV5PrepareWithdraw({ routeId: ROUTE, ...TO, grossUnits: FIRST_GROSS.toString(), note: "" }), confirm: w => w.actions.causeV5ConfirmWithdraw },
    address: { cause: waiting, review: w => w.actions.causeV5PrepareAddress({ withdrawalId: String(w.rows()[0].id), ...TO, memo: "77" }), confirm: w => w.actions.causeV5ConfirmAddress },
    sendAgain: { cause: waiting, review: w => w.actions.causeV5PrepareSendAgain(String(w.rows()[0].id)), confirm: w => w.actions.causeV5ConfirmSendAgain },
    share: { cause: open, review: w => w.actions.causeV5PrepareShare(ROUTE), confirm: w => w.actions.causeV5ConfirmShare },
    income: { cause: open, review: prepare, confirm: w => w.actions.causeV5ConfirmIncomeSend },
    incomeAgain: { cause: halfway, review: reviewAgain, confirm: w => w.actions.causeV5ConfirmIncomeAgain },
  };
  const moves = ({ chain }: World) => [chain.withdrawSubmits, chain.stepSubmits, chain.forwards.length, chain.onwards.length];
  for (const [made, { cause, review: make, confirm: right }] of Object.entries(kinds)) for (const [used, { confirm }] of Object.entries(kinds)) {
    const w = await cause(), ready = await make(w), before = moves(w);
    assert.ok(ready.ok && ready.intentId, made);
    const answer = await confirm(w)(ready.intentId);
    if (confirm(w) === right(w)) { assert.ok(answer.ok, made); assert.notDeepEqual(moves(w), before, made); continue; }
    assert.equal(answer.ok, false, `${used} took a review of ${made}`);
    if (used.endsWith("Again")) assert.equal(answer.code, "expired", `${used} given a review of ${made}`);
    assert.deepEqual(moves(w), before, `${used} took a review of ${made}`);
  }
});

test("when the claim worked and the payment after it was refused at once, the card says why", async () => {
  const stops: Array<[string, (w: World) => void]> = [
    ["network_fee", w => { w.chain.sponsorRefuses = true; }], ["saved_address", w => { w.chain.lines.set(EXCHANGE.publicKey(), "no_trustline"); }],
    ["under_review", w => { report(w, "under_review"); }], ["frozen", w => { Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); }],
  ];
  for (const [reason, stop] of stops) {
    const w = await open();
    w.chain.afterClaim = () => stop(w);
    const result = await send(w);
    assert.ok(result.ok, `${reason}: the claim worked`);
    assert.deepEqual([result.view.income.last?.state, result.view.income.last?.refused], ["not_sent", reason]);
    assert.equal((await now(w)).income.last?.refused, undefined, "a later look at the page does not repeat what may be over");
  }
  const w = await open();
  assert.equal(seenBy(await send(w)).income.last?.refused, undefined);
});

test("records that can't be read say so: nothing is called moved to Personal, and nothing is sent", async () => {
  const sent = await open(), checking = await open(), held = await halfway();
  await send(sent);
  checking.chain.onward = "lost";
  await send(checking);
  for (const w of [sent, checking, held]) {
    const before = (await now(w)).income;
    w.chain.broken.add("cause_v5_income_sends:read");
    const { income } = await now(w);
    assert.deepEqual([income.recordsAvailable, income.last, income.movedUnits, income.sentUnits, income.can], [false, null, "0", "0", { allowed: false, reason: "unavailable" }]);
    w.chain.broken.clear();
    assert.deepEqual((await now(w)).income, before, "and all of it is back with the records");
    assert.equal(before.recordsAvailable, true);
  }
  assert.equal((await now(await open({ incomeTableMissing: true }))).income.recordsAvailable, true, "before the migration there is nothing to read");
});

test("a node that has not seen the claim yet is asked again, and never gets a payment on an old number", async () => {
  const w = await open();
  w.chain.stale = 2;
  assert.equal(seenBy(await send(w)).income.last?.state, "sent");
  const slow = await open();
  slow.chain.stale = 99;
  assert.equal(seenBy(await send(slow)).income.last?.state, "not_sent");
  assert.equal(slow.chain.onwards.length, 0);
  slow.chain.stale = 0;
  assert.equal(await code(again(slow)), "ok");
});

test("only the organizer can send, repeat or keep it, and a wallet Salapi can't sign for is told so", async () => {
  const w = await open();
  w.chain.onward = "failed";
  await send(w);
  const id = String(w.sends()[0].id);
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  for (const act of [w.actions.causeV5PrepareIncomeAgain, w.actions.causeV5KeepIncome]) {
    assert.equal(await code(act(id)), "not_found");
    assert.equal(await code(act("not-an-id")), "not_found");
  }
  assert.notEqual(await code(prepare(w)), "ok");
  assert.deepEqual([w.sends()[0].status, w.chain.onwards.length], ["held", 1]);
  w.viewer.signedIn = false;
  assert.equal(await code(w.actions.causeV5PrepareIncomeAgain(id)), "signed_out");
  const passkey = await open();
  passkey.tables.wallets[0].custody = "turnkey";
  assert.equal(await code(prepare(passkey)), "passkey_wallet");
  // Moved to a passkey while the money waits in Personal: it can only stay there.
  const moved = await halfway();
  moved.tables.wallets[0].custody = "turnkey";
  assert.deepEqual((await now(moved)).income.last?.again, { allowed: false, reason: "passkey_wallet" });
  assert.equal(await code(again(moved)), "passkey_wallet");
  assert.equal(await code(moved.actions.causeV5KeepIncome(String(moved.sends()[0].id))), "ok");
  assert.deepEqual([landed(moved).length, moved.chain.personal], [0, AMOUNT]);
});

test("the exchange's address and memo stay with the organizer: the cause's public page never holds them", async () => {
  const w = await open({ phase: "default" });
  await send(w);
  const page = JSON.stringify(await w.donorPage("v5-7"), (_key, value: unknown) => typeof value === "bigint" ? value.toString() : value);
  assert.ok(page.length > 200);
  for (const secret of [TO.address, String(w.sends()[0].forward_hash)]) assert.ok(!page.includes(secret));
});
