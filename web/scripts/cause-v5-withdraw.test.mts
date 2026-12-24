// Cause v5 withdrawals, end to end over a fake Stellar and a fake database (scripts/cause-v5-world.mts): one test per
// case of when a payment may be made again, and every refusal before money moves.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Account, MuxedAccount } from "@stellar/stellar-sdk";
import { withdrawSplit } from "../lib/cause-v5-money.ts";
import { expiredUnseen, forwardOutcome, neverLanded, withdrawalNote, withdrawalState, withdrawOutcome } from "../lib/cause-v5-withdrawal.ts";
import {
  ATTESTOR, CAUSE_WALLET, causeWalletOpened, code, EXCHANGE, FEE_WALLETS, FIRST, FIRST_GROSS, key, LAUNCHED, newAddress, ORGANIZER, paid, PRACTICE, report, review, SALAPI, sendAgain, type Setup, state, STRANGER, TO, USD, withdraw, world,
} from "./cause-v5-world.mts";
import { IDS, source } from "./usdc-registry-fixture.mts";

/** The review of "Send again" on its own, for a Confirm that comes later. */
async function reviewAgain(w: ReturnType<typeof world>) {
  const ready = await w.actions.causeV5PrepareSendAgain(String(w.rows()[0].id));
  assert.ok(ready.ok, JSON.stringify(ready.ok ? null : ready.code));
  return ready;
}

// ── The page ───────────────────────────────────────────────────────────────────────────────────────────────────────

test("the organizer's page: theirs alone, not there while the switch is off, and a cause that cannot be read says so", async () => {
  const w = world();
  const drawn = await w.manage("v5-7");
  assert.ok(typeof drawn !== "string");
  assert.deepEqual([drawn.screen, (drawn.props.view as { routeId: string }).routeId, drawn.props.withdraw], ["ManageScreen", "v5-7", undefined]);
  assert.deepEqual(Object.values(drawn.props.actions as object).filter(action => typeof action !== "function"), []);
  const sheet = await w.manage("v5-7", ["withdraw"], true);
  assert.deepEqual(typeof sheet !== "string" && sheet.props.withdraw, { scan: true });
  for (const [id, parts] of [["v5-07", []], ["v5-x", []], ["v5-7", ["edit"]], ["v5-7", ["withdraw", "more"]]] as [string, string[]][])
    assert.equal(await w.manage(id, parts), "not found", `${id}/${parts.join("/")}`);
  w.chain.rpcDown = true;
  const down = await w.manage("v5-7");
  assert.equal(typeof down !== "string" && down.screen, "Unreadable", "there may be money in it, so never \"not found\"");
  w.chain.rpcDown = false;
  w.viewer.signedIn = false;
  assert.equal(await w.manage("v5-7", ["withdraw"]), "sign in, then /manage/v5-7/withdraw");
  assert.equal(await world({ owner: STRANGER, address: key(9).publicKey() }).manage("v5-7"), "not found");
  const off = world({ phase: "off" });
  assert.deepEqual([await off.manage("v5-7"), off.calls], ["not found", []], "off: nothing is read");
});

// ── Rules ──────────────────────────────────────────────────────────────────────────────────────────────────────────

test("when a payment may be made again: one answer per case", () => {
  const row = { forwardSequence: 42n, forwardMaxTime: 1_000n };
  const missing = (ledgerTime: bigint) => ({ status: "NOT_FOUND" as const, ledgerTime, oldestTime: 0n });
  const after = (sequence: bigint, landed: boolean | null = null) => ({ sequence, landed });
  assert.deepEqual(forwardOutcome({ status: "SUCCESS", at: 1 }, row, null), { status: "forwarded" });
  assert.deepEqual(forwardOutcome({ status: "FAILED" }, row, null), { status: "held", sequence: 43n }, "failed on chain: its number is used up");
  assert.deepEqual(forwardOutcome(null, row, after(41n)), { status: "checking" }, "Stellar could not be asked");
  for (const time of [900n, 1_000n, 1_030n]) assert.deepEqual(forwardOutcome(missing(time), row, after(41n)), { status: "checking" }, `it may still land at ${time}`);
  assert.deepEqual(forwardOutcome(missing(1_031n), row, null), { status: "checking" }, "the account could not be read");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(41n)), { status: "held", sequence: 42n }, "expired and its number unused: the SAME number");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(40n)), { status: "checking" }, "an account behind the payment proves nothing");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(42n)), { status: "checking" }, "the number was used and nobody knows by what");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(42n, true)), { status: "forwarded" });
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(42n, false)), { status: "held", sequence: 43n });
  assert.equal(expiredUnseen(null, 1n), false);
  const seen = (oldestTime: bigint, ledgerTime = 1_031n) => neverLanded({ status: "NOT_FOUND", ledgerTime, oldestTime }, 1_000n);
  assert.deepEqual([seen(850n), seen(851n), seen(0n, 1_030n), neverLanded(null, 0n)], [true, false, false, false],
    "absence is final only for a node that kept every ledger the payment was valid in");
});

test("the contract's withdraw is settled by its own count when its hash is unknown", () => {
  const row = { index: 2, withdrawMaxTime: 1_000n };
  const late = { status: "NOT_FOUND" as const, ledgerTime: 1_031n, oldestTime: 0n };
  assert.equal(withdrawOutcome({ status: "SUCCESS", at: 1 }, row, null), "held");
  assert.equal(withdrawOutcome({ status: "FAILED" }, row, 2), "not_withdrawn");
  assert.equal(withdrawOutcome(late, row, 2), "not_withdrawn");
  assert.equal(withdrawOutcome(late, row, 3), "held", "a permit fits one index, so the count says it landed");
  assert.equal(withdrawOutcome(late, row, 1), "checking");
  assert.equal(withdrawOutcome(late, row, null), "checking");
  assert.equal(withdrawOutcome({ status: "NOT_FOUND", ledgerTime: 1_030n, oldestTime: 0n }, row, 2), "checking");
  assert.equal(withdrawOutcome(null, row, 2), "checking");
});

test("states and notes", () => {
  const states = (["withdrawing", "not_withdrawn", "held", "forwarding"] as const).map(status => withdrawalState({ status, first: true, seen: false }));
  assert.deepEqual(states, ["checking", "failed", "not_sent", "checking"]);
  assert.equal(withdrawalState({ status: "forwarded", first: true, seen: false }), "sent");
  assert.equal(withdrawalState({ status: "forwarded", first: true, seen: true }), "arrived");
  assert.equal(withdrawalState({ status: "forwarded", first: false, seen: false }), "arrived");
  assert.deepEqual(withdrawalNote("  Bought 40 books  "), { ok: true, note: "Bought 40 books" });
  assert.deepEqual(withdrawalNote("📚".repeat(140)), { ok: true, note: "📚".repeat(140) }, "140 characters as the contract counts them");
  assert.deepEqual(withdrawalNote("a".repeat(141)), { ok: false, code: "note_too_long" });
  for (const blank of ["", "   ", undefined, 5, "x\ud800"]) assert.deepEqual(withdrawalNote(blank), { ok: false, code: "note_required" });
});

test("the permit has exactly the contract's fields", () => {
  const rust = source("../../contracts/cause-campaign-v5/src/lib.rs"), signer = source("../lib/server/causeV5Attestation.ts");
  const named = (text: string) => [...text.matchAll(/(\w+): (?:\.\.\.)?sc\./g)].map(match => match[1]);
  const between = (from: string, to: string) => signer.slice(signer.indexOf(from), signer.indexOf(to, signer.indexOf(from)));
  for (const [struct, own] of [["WithdrawAttestation", "const withdrawMessage"], ["CreateAttestation", "const createMessage"]] as const) {
    const fields = [...rust.slice(rust.indexOf(`pub struct ${struct} {`)).split("\n}")[0].matchAll(/^\s+pub (\w+):/gm)].map(match => match[1]);
    assert.deepEqual([...named(between("causeV2Struct({", "});")), ...named(between(own, "});"))].toSorted(), fields.toSorted());
  }
  assert.match(rust, /WITHDRAW_ATTESTATION_DOMAIN: &str = "salapi:cause:v5:withdraw:1"/);
  assert.match(rust, /CREATE_ATTESTATION_DOMAIN: &str = "salapi:cause:v5:create:1"/);
  assert.match(rust, /MAX_ATTESTATION_AGE_SECONDS: u64 = 300/);
});

// ── The whole way ──────────────────────────────────────────────────────────────────────────────────────────────────

test("a first withdrawal sends $15 with the memo, and the rest opens once the organizer saw it arrive", async () => {
  const w = world();
  const first = await review(w);
  const split = withdrawSplit(FIRST_GROSS, 300);
  assert.equal(first.first, true);
  assert.equal(first.note, "First small withdrawal to check the address", "the server writes it, whatever was typed");
  assert.equal(first.arriveUnits, split.toCause.toString());
  assert.ok(split.toCause >= 150_000_000n);
  assert.equal(BigInt(first.grossUnits), BigInt(first.arriveUnits) + BigInt(first.vaultUnits) + BigInt(first.salapiUnits) + BigInt(first.organizerUnits));
  assert.equal(w.rows().length, 0, "a review saves no withdrawal");

  const sent = await w.actions.causeV5ConfirmWithdraw(first.intentId);
  assert.ok(sent.ok);
  assert.equal(state(sent.view), "sent");
  assert.deepEqual(w.chain.exchangePayments, [{ amount: "15.0000000", memo: "123456", sequence: "42", to: EXCHANGE.publicKey() }]);
  assert.equal(sent.view.poolUnits, (100n * USD - FIRST_GROSS).toString());
  assert.deepEqual(sent.view.can.withdraw, { allowed: false, reason: "arrival_not_confirmed" });
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "arrival_not_confirmed");
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(first.intentId)), "checking", "a review is used once, and that one did send money");

  const seen = await w.actions.causeV5MarkSeen(sent.view.withdrawals[0].id);
  assert.ok(seen.ok);
  assert.equal(state(seen.view), "arrived");
  assert.equal(seen.view.destination?.verified, true);
  assert.deepEqual(seen.view.rule, { kind: "range", minUnits: FIRST_GROSS.toString(), maxUnits: (100n * USD - FIRST_GROSS).toString() });
  assert.deepEqual(seen.view.firstRule.kind, "first", "another address starts over");

  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, grossUnits: (FIRST_GROSS - 1n).toString() })), "invalid_amount");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, grossUnits: (100n * USD).toString() })), "invalid_amount");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, note: " " })), "note_required");
  const rest = await withdraw(w, { grossUnits: seen.view.poolUnits, note: "Bought 40 books" });
  assert.equal(state(rest), "arrived", "a verified address needs no second confirmation");
  assert.equal(rest.poolUnits, "0");
  assert.equal(rest.steps.withdraw, "done");
  assert.equal(rest.steps.proof, "open");
  assert.equal(w.chain.exchangePayments.length, 2);

  const donors = await w.views.publicCauseV5(7n);
  assert.deepEqual(donors?.withdrawals?.map(row => [row.index, row.note]), [[1, "Bought 40 books"], [0, "First small withdrawal to check the address"]]);
  for (const secret of [EXCHANGE.publicKey(), "123456", CAUSE_WALLET.publicKey()]) assert.ok(!JSON.stringify(donors).includes(secret), "the exchange stays private");
});

test("the same address with another memo is a new address; less than $15 left may all go", async () => {
  const w = world({ donated: 10n * USD });
  const all = await review(w, { grossUnits: (10n * USD).toString() });
  assert.equal(all.grossUnits, (10n * USD).toString());
  const view = (await w.actions.causeV5ConfirmWithdraw(all.intentId));
  assert.ok(view.ok);
  await w.actions.causeV5MarkSeen(view.view.withdrawals[0].id);
  w.chain.donated += 100n * USD;
  const other = await review(w, { memo: "123457" });
  assert.equal(other.first, true);
  const known = await review(w, { grossUnits: (50n * USD).toString(), note: "Books" });
  assert.equal(known.first, false);
});

test("an exchange payment nobody saw land is looked up, never sent again", async () => {
  const w = world();
  w.chain.forward = "landed-unseen";
  w.chain.forgets = "payments";
  const view = await withdraw(w);
  assert.equal(state(view), "checking");
  assert.deepEqual(view.can.withdraw, { allowed: false, reason: "withdrawal_in_flight" });
  const id = view.withdrawals[0].id;
  assert.equal(await code(sendAgain(w, id)), "checking");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, memo: "9" })), "withdrawal_in_flight");
  w.chain.now += 10_000n; // long expired, and still unknown to the RPC: the account's number and Horizon answer
  w.chain.horizonDown = true;
  assert.equal(await code(sendAgain(w, id)), "checking", "a used number and no Horizon proves nothing");
  w.chain.horizonDown = false;
  const settled = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(settled.ok);
  assert.equal(state(settled.view), "sent");
  assert.equal(w.chain.forwards.length, 1);
  assert.deepEqual(paid(w), ["15.0000000"]);
});

test("a payment that never landed waits for its expiry, then goes again on the same number, once", async () => {
  const w = world();
  w.chain.forward = "lost";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.forward = "ok";
  assert.equal(await code(sendAgain(w, id)), "checking", "the first one may still land");
  w.chain.now += 149n;
  assert.equal(await code(sendAgain(w, id)), "checking");
  w.chain.now += 2n;
  const settled = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(settled.ok);
  assert.equal(state(settled.view), "not_sent");
  assert.equal(w.chain.forwards.length, 1, "reconcile sends nothing");
  const answers = await Promise.all([sendAgain(w, id), sendAgain(w, id), sendAgain(w, id)]);
  assert.ok(answers.some(answer => answer.ok));
  assert.equal(w.chain.forwards.length, 2, "three taps, one more payment");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "42"], "the old and the new envelope exclude each other");
  assert.deepEqual(paid(w), ["15.0000000"]);
  const more = await sendAgain(w, id);
  assert.deepEqual([more.ok || more.code, state(more.view)], ["checking", "sent"], "already sent: nothing more happens, and the page shows it");
  assert.equal(w.chain.forwards.length, 2);
});

test("a payment that failed on Stellar goes again on the next number", async () => {
  const w = world();
  w.chain.forward = "failed";
  const view = await withdraw(w);
  assert.equal(state(view), "not_sent");
  w.chain.forward = "ok";
  w.chain.behind = 1n;
  assert.equal(await code(sendAgain(w, view.withdrawals[0].id)), "unavailable", "a node that has not seen the failure still offers the used number");
  assert.equal(w.chain.forwards.length, 1);
  w.chain.behind = 0n;
  assert.equal(await code(sendAgain(w, view.withdrawals[0].id)), "ok");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "43"]);
  assert.equal(paid(w).length, 1);
});

test("a payment Stellar refused after it was saved waits for its expiry too, then goes on the same number", async () => {
  const w = world();
  w.chain.forward = "refused";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.forward = "ok";
  assert.equal(await code(sendAgain(w, id)), "checking");
  w.chain.now += 151n;
  assert.equal(await code(sendAgain(w, id)), "ok");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "42"]);
  assert.equal(paid(w).length, 1);
});

test("a payment the fee sponsor refuses never left: it waits again at once, the reason is given, and one tap later it pays once", async () => {
  const w = world();
  w.chain.afterWithdraw = () => { w.chain.sponsorRefuses = true; };
  assert.equal(state(await withdraw(w)), "not_sent", "not \"checking\": Stellar never saw it");
  w.chain.now += 1n;
  const refused = await sendAgain(w);
  assert.deepEqual([refused.ok || refused.code, state(refused.view), w.rows()[0].status, w.chain.forwards.length], ["network_fee", "not_sent", "held", 0]);
  // Nothing has to expire first: another address, or the same one, right away.
  const elsewhere = await newAddress(w, ELSEWHERE);
  assert.ok(elsewhere.ok);
  assert.equal(state((await w.actions.causeV5ConfirmAddress(elsewhere.intentId)).view), "not_sent");
  Object.assign(w.chain, { sponsorRefuses: false, now: w.chain.now + 1n });
  assert.equal(await code(sendAgain(w)), "ok");
  assert.deepEqual([w.chain.forwards.map(transaction => transaction.sequence), w.chain.exchangePayments.map(({ to }) => to)], [["42"], [ELSEWHERE.address]], "every try was for the one number it was given");
});

test("when the withdrawal worked and the payment after it was refused at once, the card says why", async () => {
  const stops: Array<[string, (w: ReturnType<typeof world>) => void]> = [
    ["network_fee", w => { w.chain.sponsorRefuses = true; }], ["no_trustline", w => { w.chain.lines.set(EXCHANGE.publicKey(), "no_trustline"); }],
    ["under_review", w => { report(w, "under_review"); }], ["frozen", w => { Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); }],
  ];
  for (const [reason, stop] of stops) {
    const w = world();
    w.chain.afterWithdraw = () => stop(w);
    const view = await withdraw(w);
    assert.deepEqual([state(view), view.withdrawals[0].refused], ["not_sent", reason]);
    assert.equal((await w.actions.causeV5Reconcile("v5-7")).view?.withdrawals[0].refused, undefined, "a later look at the page does not repeat what may be over");
  }
  // The same after naming another address. The one before it, that arrived, is left alone.
  const w = world();
  await withdraw(w);
  await w.actions.causeV5MarkSeen(String(w.rows()[0].id));
  w.chain.forward = "failed";
  await withdraw(w, { grossUnits: (20n * USD).toString() });
  const ready = await newAddress(w, ELSEWHERE);
  assert.ok(ready.ok);
  w.chain.sponsorRefuses = true;
  const { view } = await w.actions.causeV5ConfirmAddress(ready.intentId);
  assert.deepEqual(view?.withdrawals.map(row => [row.state, row.refused]), [["not_sent", "network_fee"], ["arrived", undefined]]);
  assert.equal((await withdraw(world())).withdrawals[0].refused, undefined);
});

test("a payment whose number something else used is never sent again by the app", async () => {
  const w = world();
  w.chain.forward = "lost";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.sequence += 1n;
  w.chain.forward = "ok";
  for (const wait of [151n, 30n * 86_400n]) {
    w.chain.now += wait;
    assert.equal(await code(sendAgain(w, id)), "checking");
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "withdrawal_in_flight");
  }
  assert.equal(w.chain.forwards.length, 1);
  // The owner's repair in the migration's header.
  Object.assign(w.rows()[0], { status: "held", forward_sequence: null });
  assert.equal(await code(sendAgain(w, id)), "ok");
  assert.equal(paid(w).length, 1);
});

test("an unconfirmed address takes one small first payment, however many causes ask", async () => {
  for (const forward of ["ok", "lost", "failed"] as const) {
    const w = world();
    w.chain.forward = forward;
    await withdraw(w);
    w.rows()[0].campaign_id = "8"; // their other cause
    w.chain.count = 0; w.chain.withdrawn = 0n;
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "arrival_not_confirmed", forward);
    assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, memo: "654321" })), "ok", "another account at the exchange is another address");
  }
});

test("a cause wallet that moved on under a repeated payment sends nothing", async () => {
  const w = world();
  w.chain.forward = "lost";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.now += 200n;
  await w.actions.causeV5Reconcile("v5-7");
  w.chain.sequence += 1n;
  w.chain.forward = "ok";
  assert.equal(await code(sendAgain(w, id)), "unavailable");
  assert.equal(w.chain.forwards.length, 1);
  assert.equal(w.rows()[0].status, "held");
});

test("a withdrawal nobody saw land: found later it goes on, and one that never landed frees the cause", async () => {
  const found = world();
  found.chain.withdraw = "landed-unseen";
  found.chain.forgets = "all";
  const view = await withdraw(found);
  assert.equal(state(view), "checking");
  assert.equal(found.chain.forwards.length, 0);
  assert.equal((await found.views.publicCauseV5(7n))?.withdrawals?.length, 1, "donors see it as soon as the contract counts it");
  found.chain.forgets = "none";
  const settled = await found.actions.causeV5Reconcile("v5-7");
  assert.ok(settled.ok);
  assert.equal(state(settled.view), "not_sent");
  assert.equal(await code(sendAgain(found, view.withdrawals[0].id)), "ok");
  assert.equal(paid(found).length, 1);

  const lost = world();
  lost.chain.withdraw = "lost";
  assert.equal(state(await withdraw(lost)), "checking");
  assert.equal(await code(lost.actions.causeV5PrepareWithdraw(FIRST)), "withdrawal_in_flight");
  lost.chain.now += 151n;
  const failed = await lost.actions.causeV5Reconcile("v5-7");
  assert.ok(failed.ok);
  assert.equal(state(failed.view), "failed");
  assert.deepEqual(failed.view.can.withdraw, { allowed: true });
  assert.deepEqual((await lost.views.publicCauseV5(7n))?.withdrawals, []);
  lost.chain.withdraw = "ok";
  const again = await withdraw(lost);
  assert.deepEqual(again.withdrawals.map(row => row.state), ["sent"], "a withdrawal that never happened is only told while it is the latest");
  assert.equal(paid(lost).length, 1);
});

test("two reviews confirmed at once withdraw once", async () => {
  const w = world();
  const [a, b] = [await review(w), await review(w)];
  const answers = await Promise.all([code(w.actions.causeV5ConfirmWithdraw(a.intentId)), code(w.actions.causeV5ConfirmWithdraw(b.intentId))]);
  assert.deepEqual(answers.toSorted(), ["ok", "withdrawal_in_flight"]);
  assert.equal(w.chain.withdrawSubmits, 1);
  assert.equal(paid(w).length, 1);
});

test("a review that no longer fits the cause is refused at Confirm, with nothing saved or sent", async () => {
  const counted = world();
  const one = await review(counted);
  counted.chain.count = 1; counted.chain.withdrawn = 1n;
  assert.equal(await code(counted.actions.causeV5ConfirmWithdraw(one.intentId)), "expired");
  const frozen = world();
  const two = await review(frozen);
  frozen.chain.state = "Frozen"; frozen.chain.frozenAt = frozen.chain.now;
  assert.equal(await code(frozen.actions.causeV5ConfirmWithdraw(two.intentId)), "frozen");
  const grown = world({ donated: 10n * USD });
  const three = await review(grown, { grossUnits: (10n * USD).toString() });
  grown.chain.donated = 100n * USD;
  assert.equal(await code(grown.actions.causeV5ConfirmWithdraw(three.intentId)), "invalid_amount");
  const closed = world();
  closed.chain.now = 1_900_000_000n + 5_184_000n;
  assert.equal(await code(closed.actions.causeV5PrepareWithdraw(FIRST)), "withdrawals_closed");
  for (const w of [counted, frozen, grown, closed]) { assert.equal(w.rows().length, 0); assert.equal(w.chain.withdrawSubmits, 0); }
});

test("held money of a frozen cause is not sent on", async () => {
  const w = world();
  w.chain.forward = "failed";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now; w.chain.forward = "ok";
  assert.equal(await code(sendAgain(w, id)), "frozen");
  assert.equal(w.chain.forwards.length, 1);
  // Frozen in the seconds between the two payments of one Confirm.
  const between = world();
  between.chain.afterWithdraw = () => { between.chain.state = "Frozen"; between.chain.frozenAt = between.chain.now; };
  assert.equal(state(await withdraw(between)), "not_sent");
  assert.equal(between.chain.forwards.length, 0);
});

test("a withdrawal waits while the team reviews a report, not from the moment it comes in", async () => {
  const w = world(), other = report(w, "under_review", "v5-70"), row = report(w);
  const ready = await review(w), early = await review(w);
  row.status = "under_review";
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "under_review");
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(early.intentId)), "under_review", "a review from before it");
  assert.deepEqual([w.rows().length, w.chain.withdrawSubmits], [0, 0]);
  const page = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(page.ok);
  assert.deepEqual([page.view.can.withdraw, page.view.can.send], [{ allowed: false, reason: "under_review" }, { allowed: false, reason: "under_review" }]);
  // No number of days ends it: only the team does.
  w.chain.now += 90n * 86_400n;
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "under_review");
  w.chain.now -= 90n * 86_400n;
  for (const closed of ["resolved", "no_action"]) { row.status = closed; assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "ok", closed); }
  w.chain.broken.add("cause_reports:read");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unavailable", "reports nobody can read stop it too");
  w.chain.broken.clear();
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(ready.intentId)), "ok");
  assert.equal(other.status, "under_review");
});

test("money already in the cause wallet waits there too, its outcome is still told, and it goes on once the report is closed", async () => {
  const w = world();
  w.chain.forward = "failed";
  const id = (await withdraw(w)).withdrawals[0].id;
  const row = report(w, "under_review");
  w.chain.forward = "ok";
  assert.equal(await code(sendAgain(w, id)), "under_review");
  w.chain.broken.add("cause_reports:read");
  assert.equal(await code(sendAgain(w, id)), "unavailable");
  w.chain.broken.clear();
  assert.equal(w.chain.forwards.length, 1);
  row.status = "no_action";
  assert.equal(await code(sendAgain(w, id)), "ok");
  assert.equal(paid(w).length, 1);
  // The review starts in the seconds between the two payments of one Confirm.
  const between = world();
  between.chain.afterWithdraw = () => { report(between, "under_review"); };
  assert.equal(state(await withdraw(between)), "not_sent");
  assert.equal(between.chain.forwards.length, 0);
  // A payment that was on its way when the review started: reading what became of it is never refused.
  const sent = world();
  sent.chain.forward = "landed-unseen"; sent.chain.forgets = "payments";
  await withdraw(sent);
  report(sent, "under_review");
  sent.chain.forgets = "none";
  const told = await sent.actions.causeV5Reconcile("v5-7");
  assert.ok(told.ok);
  assert.equal(state(told.view), "sent");
});

test("a review of a report from before the cause was launched stops neither of the two payments", async () => {
  const w = world();
  report(w, "under_review", "v5-7", LAUNCHED - 1n);
  assert.equal(state(await withdraw(w)), "sent");
  const held = world();
  held.chain.forward = "failed";
  const id = (await withdraw(held)).withdrawals[0].id;
  report(held, "under_review", "v5-7", LAUNCHED - 1n);
  held.chain.forward = "ok";
  assert.equal(await code(sendAgain(held, id)), "ok");
});

test("both Salapi wallets a withdrawal pays are asked at Review, before anything is signed, and again at Confirm, before anything is saved", async () => {
  for (const wallet of FEE_WALLETS) for (const line of ["no_account", "no_trustline", "unauthorized"] as const) {
    const w = world();
    w.chain.lines.set(wallet, line);
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unavailable", `${wallet} ${line}`);
    assert.ok(!causeWalletOpened(w), "refused before the cause wallet is set up");
    assert.ok(w.calls.some(call => call.startsWith("log:") && call.includes("fee wallet")), "the log says which wallets to look at");
    w.chain.lines.delete(wallet);
    const ready = await review(w);
    w.chain.lines.set(wallet, line);
    assert.equal(await code(w.actions.causeV5ConfirmWithdraw(ready.intentId)), "unavailable", `${wallet} ${line}`);
    assert.deepEqual([w.rows().length, w.chain.withdrawSubmits], [0, 0], "nothing saved, nothing sent");
    w.chain.lines.delete(wallet);
    assert.equal(state(await withdraw(w)), "sent");
  }
});

/** Somewhere else: another exchange account, with its own memo. */
const ELSEWHERE = { exchange: "binance" as const, address: key(13).publicKey(), memo: "777" };
/** A withdrawal whose money waits in the cause wallet, because its payment to the exchange failed on Stellar. */
async function held(setup?: Setup, input?: Partial<typeof FIRST>) {
  const w = world(setup);
  w.chain.forward = "failed";
  assert.equal(state(await withdraw(w, input)), "not_sent");
  w.chain.forward = "ok";
  return w;
}
const moveTo = async (w: ReturnType<typeof world>, to = ELSEWHERE) => {
  const ready = await newAddress(w, to);
  assert.ok(ready.ok, JSON.stringify(ready));
  return w.actions.causeV5ConfirmAddress(ready.intentId);
};

test("an address that can no longer be paid: the organizer names another, and the money goes there once", async () => {
  for (const [change, refusal] of [[{ memoRequired: true }, "memo_required"], [{}, "no_trustline"], [{}, "no_account"]] as const) {
    const w = world();
    w.chain.afterWithdraw = () => {
      Object.assign(w.chain.exchange, change);
      if (refusal !== "memo_required") w.chain.lines.set(EXCHANGE.publicKey(), refusal);
    };
    assert.equal(state(await withdraw(w, { memo: "" })), "not_sent");
    const id = String(w.rows()[0].id), before = { ...w.rows()[0] };
    assert.equal(await code(sendAgain(w, id)), refusal);
    const ready = await newAddress(w, ELSEWHERE);
    assert.ok(ready.ok);
    assert.deepEqual([ready.arriveUnits, ready.first], [String(15n * USD), true]);
    assert.deepEqual([w.rows()[0].destination, w.chain.forwards.length], [EXCHANGE.publicKey(), 0], "a review changes nothing");
    const moved = await w.actions.causeV5ConfirmAddress(ready.intentId);
    assert.ok(moved.ok);
    assert.equal(state(moved.view), "sent");
    assert.deepEqual(w.chain.exchangePayments.map(({ to, memo, amount }) => ({ to, memo, amount })), [{ to: ELSEWHERE.address, memo: "777", amount: "15.0000000" }]);
    assert.deepEqual([moved.view.destination?.address, moved.view.destination?.memo, moved.view.destination?.exchange], [ELSEWHERE.address, "777", "binance"]);
    assert.deepEqual(w.rows()[0].earlier_addresses, [{ exchange: before.exchange, destination: before.destination, memo: "", practice: false, first_to_address: true }]);
    assert.equal(w.chain.withdrawSubmits, 1, "the contract is not asked again");
    assert.equal(await code(w.actions.causeV5ConfirmAddress(ready.intentId)), "checking", "the same tap again");
    assert.equal(await code(newAddress(w, TO)), "withdrawal_in_flight", "and it cannot be called back");
    assert.equal(w.chain.forwards.length, 1);
  }
});

test("all of the held money goes to the new address at once, also above $15, and nothing more until they saw it", async () => {
  const w = world();
  await withdraw(w);
  await w.actions.causeV5MarkSeen(String(w.rows()[0].id));
  w.chain.forward = "failed";
  assert.equal(state(await withdraw(w, { grossUnits: String(60n * USD), note: "Lamp heads" })), "not_sent");
  w.chain.forward = "ok";
  const arrive = String(w.rows()[1].arrive_units);
  const moved = await moveTo(w);
  assert.ok(moved.ok);
  assert.equal(BigInt(w.chain.exchangePayments[1].amount.replace(".", "")), BigInt(arrive));
  assert.ok(BigInt(arrive) > 50n * USD);
  assert.equal(state(moved.view), "sent", "the page asks whether it arrived");
  assert.equal(moved.view.withdrawals[0].note, "Lamp heads", "donors still read what it is for");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, ...ELSEWHERE })), "arrival_not_confirmed");
  await w.actions.causeV5MarkSeen(String(w.rows()[1].id));
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, ...ELSEWHERE, grossUnits: String(20n * USD) })), "ok", "seen there, it is their address");
  // Back to an address they already confirmed: nothing to ask.
  w.chain.forward = "failed";
  await withdraw(w, { ...ELSEWHERE, grossUnits: String(20n * USD) });
  w.chain.forward = "ok";
  const back = await moveTo(w, { ...ELSEWHERE, ...TO } as typeof ELSEWHERE);
  assert.ok(back.ok);
  assert.equal(state(back.view), "arrived");
});

test("a second tap of a change of address that already paid is never told nothing was sent, whatever cannot be read", async () => {
  const w = await held(), ready = await newAddress(w, ELSEWHERE);
  assert.ok(ready.ok);
  assert.equal(await code(w.actions.causeV5ConfirmAddress(ready.intentId)), "ok");
  for (const down of ["cause_v5_withdrawals:read", "wallets:read"]) {
    w.chain.broken.add(down);
    assert.equal(await code(w.actions.causeV5ConfirmAddress(ready.intentId)), "checking", down);
    w.chain.broken.clear();
  }
  w.chain.rpcDown = true;
  assert.equal(await code(w.actions.causeV5ConfirmAddress(ready.intentId)), "checking", "Stellar");
  assert.equal(w.chain.exchangePayments.length, 1);
});

test("the address changes only while the money waits in the cause wallet", async () => {
  const cases: Array<[string, (w: ReturnType<typeof world>) => void]> = [
    ["withdrawing", w => { w.chain.withdraw = "lost"; }], ["not_withdrawn", w => { w.chain.withdraw = "failed"; }],
    ["forwarding", w => { w.chain.forward = "lost"; }], ["forwarded", () => {}],
  ];
  for (const [status, arrange] of cases) {
    const w = world();
    arrange(w);
    await withdraw(w);
    assert.equal(w.rows()[0].status, status);
    assert.equal(await code(newAddress(w, ELSEWHERE)), "withdrawal_in_flight", status);
    assert.deepEqual([w.rows()[0].destination, w.rows()[0].earlier_addresses], [EXCHANGE.publicKey(), []]);
  }
  // A review from before the payment went out changes nothing after it.
  const w = await held(), ready = await newAddress(w, ELSEWHERE);
  assert.ok(ready.ok);
  await sendAgain(w, String(w.rows()[0].id));
  const late = await w.actions.causeV5ConfirmAddress(ready.intentId);
  assert.ok(!late.ok && late.code === "withdrawal_in_flight");
  assert.equal(state(late.view), "sent", "and it answers with the cause as it is");
  assert.deepEqual(w.chain.exchangePayments.map(payment => payment.to), [EXCHANGE.publicKey()]);
});

test("no other address while the cause is stopped or under review, for someone else, or one that cannot be paid", async () => {
  const w = await held(), id = String(w.rows()[0].id), ready = await newAddress(w, ELSEWHERE);
  assert.ok(ready.ok);
  const row = report(w, "under_review");
  assert.equal(await code(newAddress(w, ELSEWHERE)), "under_review");
  assert.equal(await code(w.actions.causeV5ConfirmAddress(ready.intentId)), "under_review", "a review from before it");
  row.status = "no_action";
  for (const [to, expected] of [[{ address: ORGANIZER.publicKey() }, "own_wallet"], [{ address: CAUSE_WALLET.publicKey() }, "own_wallet"],
    [{ address: "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4" }, "not_stellar"], [{ memo: "" }, "memo_required"], [{ memo: "01" }, "memo_leading_zero"]] as const)
    assert.equal(await code(newAddress(w, { ...ELSEWHERE, ...to })), expected);
  w.chain.exchange.limit = "14.9999999";
  assert.equal(await code(newAddress(w, ELSEWHERE)), "unauthorized", "no room for all of it");
  w.chain.exchange.limit = "922337203685.4775807";
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(newAddress(w, ELSEWHERE)), "not_found");
  w.viewer.signedIn = false;
  assert.equal(await code(newAddress(w, ELSEWHERE)), "signed_out");
  Object.assign(w.viewer, { ownerId: String(w.rows()[0].owner_id), address: ORGANIZER.publicKey(), signedIn: true });
  const reviewed = await newAddress(w, ELSEWHERE);
  assert.ok(reviewed.ok);
  Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now });
  assert.equal(await code(newAddress(w, ELSEWHERE)), "frozen");
  assert.equal(await code(w.actions.causeV5ConfirmAddress(reviewed.intentId)), "frozen");
  assert.deepEqual([w.rows()[0].destination, w.chain.exchangePayments.length], [EXCHANGE.publicKey(), 0]);
  // An address still waiting for "Yes, I see it" from another cause gets no second payment nobody has seen.
  const two = await held();
  two.tables.cause_v5_withdrawals.unshift({ ...two.rows()[0], id: randomUUID(), campaign_id: "8", status: "forwarded", destination: ELSEWHERE.address, memo: "777" });
  assert.equal(await code(newAddress(two, ELSEWHERE)), "arrival_not_confirmed");
  assert.equal(await code(newAddress(two, { ...ELSEWHERE, memo: "778" })), "ok", "another account there");
  assert.equal(await code(w.actions.causeV5PrepareAddress({ withdrawalId: id, ...TO, address: 5 as unknown as string })), "not_stellar");
});

test("Send again and another address at the same moment: one payment, to the address on record", async () => {
  // Send again read the old address, and the organizer changed it before that payment was saved.
  const w = await held(), id = String(w.rows()[0].id), sent = w.chain.forwards.length, old = await reviewAgain(w);
  w.chain.beforePayment = () => { w.chain.beforePayment = () => {}; Object.assign(w.rows()[0], { destination: ELSEWHERE.address, memo: ELSEWHERE.memo }); };
  assert.equal(await code(w.actions.causeV5ConfirmSendAgain(old.intentId)), "not_sent");
  assert.equal(w.chain.forwards.length, sent, "the old address is not paid any more");
  assert.equal(await code(sendAgain(w, id)), "ok");
  assert.deepEqual(w.chain.exchangePayments.map(payment => payment.to), [ELSEWHERE.address]);
  // The same, one moment earlier: Confirm had read the row, and the payment was not begun.
  const early = await held(), mine = await reviewAgain(early), before = early.chain.forwards.length, reports = early.tables.cause_reports;
  Object.defineProperty(early.tables, "cause_reports", { configurable: true, get() {
    Object.defineProperty(early.tables, "cause_reports", { value: reports });
    Object.assign(early.rows()[0], { destination: ELSEWHERE.address, memo: ELSEWHERE.memo });
    return reports;
  } });
  assert.equal(await code(early.actions.causeV5ConfirmSendAgain(mine.intentId)), "not_sent");
  assert.deepEqual([early.rows()[0].destination, early.chain.forwards.length], [ELSEWHERE.address, before], "an address the review did not show is not paid");
  for (const order of [0, 1, 2]) {
    const both = await held(), ready = await newAddress(both, ELSEWHERE), other = await newAddress(both, { ...ELSEWHERE, memo: "778" });
    assert.ok(ready.ok && other.ok);
    const again = () => sendAgain(both, String(both.rows()[0].id));
    const taps = [again, () => both.actions.causeV5ConfirmAddress(ready.intentId), () => both.actions.causeV5ConfirmAddress(other.intentId)];
    await Promise.all([...taps.slice(order), ...taps.slice(0, order)].map(tap => tap()));
    if (both.rows()[0].status === "held") await again();
    assert.deepEqual(both.chain.exchangePayments.map(({ to, memo }) => [to, memo]), [[both.rows()[0].destination, both.rows()[0].memo]], `order ${order}`);
  }
});

test("a new address keeps the number of the last attempt, and an older review never brings a dropped address back", async () => {
  const w = world();
  w.chain.forward = "lost";
  await withdraw(w);
  w.chain.now += 151n;
  await w.actions.causeV5Reconcile("v5-7");
  assert.equal(w.rows()[0].status, "held");
  const dropped = await newAddress(w, ELSEWHERE), kept = await newAddress(w, { ...ELSEWHERE, memo: "778" }), other = await newAddress(w, { ...ELSEWHERE, memo: "779" });
  assert.ok(dropped.ok && kept.ok && other.ok);
  w.chain.horizonDown = true;
  assert.equal(await code(w.actions.causeV5ConfirmAddress(other.intentId)), "unavailable", "an address nobody can check changes nothing");
  assert.equal(w.rows()[0].memo, "123456");
  w.chain.horizonDown = false;
  w.chain.beforePayment = () => { w.chain.beforePayment = () => {}; throw new Error("the RPC went away"); };
  const saved = await w.actions.causeV5ConfirmAddress(kept.intentId);
  assert.ok(saved.ok);
  assert.deepEqual([state(saved.view), w.rows()[0].memo], ["not_sent", "778"], "the address is saved, and the money still waits");
  assert.equal(await code(w.actions.causeV5ConfirmAddress(dropped.intentId)), "expired", "reviewed for the address before this one");
  assert.equal(w.rows()[0].memo, "778");
  w.chain.forward = "ok";
  assert.equal(await code(sendAgain(w, String(w.rows()[0].id))), "ok");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "42"], "the old and the new payment exclude each other");
  assert.deepEqual(w.chain.exchangePayments.map(({ to, memo }) => [to, memo]), [[ELSEWHERE.address, "778"]]);
});

test("a review of one kind confirms nothing of the other, and before the migration no address changes", async () => {
  const w = await held(), ready = await newAddress(w, ELSEWHERE);
  assert.ok(ready.ok);
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(ready.intentId)), "expired");
  const other = world(), withdrawal = await review(other);
  assert.equal(await code(other.actions.causeV5ConfirmAddress(withdrawal.intentId)), "not_found");
  assert.deepEqual([w.chain.exchangePayments.length, other.chain.withdrawSubmits], [0, 0]);
  const early = await held({ addressFixed: true });
  const asked = await newAddress(early, ELSEWHERE);
  assert.ok(asked.ok);
  assert.equal(await code(early.actions.causeV5ConfirmAddress(asked.intentId)), "unavailable");
  assert.deepEqual([early.rows()[0].destination, early.chain.exchangePayments.length], [EXCHANGE.publicKey(), 0]);
  assert.equal(await code(sendAgain(early, String(early.rows()[0].id))), "ok", "the old address still works");
});

// ── "Send again" is reviewed first, like every payment (docs/operations/cause-v5-money-rules.md, rule 16) ─────────────

test("Send again says what waits and where it goes, moves nothing before its Confirm, and pays once however often that is tapped", async () => {
  const w = await held(), { attempts, sent } = { attempts: w.rows()[0].forward_attempts, sent: w.chain.forwards.length };
  const ready = await reviewAgain(w), saved = w.intents.get(ready.intentId)!;
  assert.deepEqual([ready.amountUnits, ready.exchange, ready.address, ready.memo], [w.rows()[0].arrive_units, TO.exchange, TO.address, TO.memo]);
  assert.equal(ready.expiresAt, Number(w.chain.now + 120n) * 1000);
  assert.deepEqual([saved.action, w.rows()[0].status, w.rows()[0].forward_attempts, w.chain.forwards.length], ["cause_v5_withdraw", "held", attempts, sent], "a review moves nothing");
  const taps = await Promise.all([1, 2, 3].map(() => w.actions.causeV5ConfirmSendAgain(ready.intentId)));
  assert.equal(taps.filter(answer => answer.ok).length, 1, "one of the three used the review");
  const later = await w.actions.causeV5ConfirmSendAgain(ready.intentId);
  assert.deepEqual([later.ok || later.code, state(later.view)], ["checking", "sent"], "and a later tap is told how it stands");
  assert.deepEqual([w.chain.forwards.length, paid(w)], [sent + 1, ["15.0000000"]]);
});

test("a Confirm of Send again whose answer got lost is looked up, never paid a second time", async () => {
  for (const outcome of ["landed-unseen", "late", "lost", "refused"] as const) {
    const w = await held(), ready = await reviewAgain(w), other = await reviewAgain(w), sent = w.chain.forwards.length;
    w.chain.forward = outcome;
    if (outcome === "landed-unseen") w.chain.forgets = "payments";
    assert.equal(await code(w.actions.causeV5ConfirmSendAgain(ready.intentId)), "checking", outcome);
    w.chain.forward = "ok";
    for (const one of [ready, other]) assert.equal(await code(w.actions.causeV5ConfirmSendAgain(one.intentId)), "checking", `${outcome}: the first may still land`);
    assert.equal(await code(w.actions.causeV5PrepareSendAgain(String(w.rows()[0].id))), "checking", `${outcome}: and it can't be reviewed meanwhile`);
    assert.equal(w.chain.forwards.length, sent + 1, outcome);
    if (outcome === "late") w.landLate();
    w.chain.now += 200n;
    w.chain.forgets = "none";
    await w.actions.causeV5Reconcile("v5-7");
    if (w.rows()[0].status === "held") assert.equal(await code(sendAgain(w)), "ok", outcome);
    assert.deepEqual([w.rows()[0].status, paid(w)], ["forwarded", ["15.0000000"]], `${outcome}: once`);
  }
  // The payment went out and then nothing could be saved: "checking", never a failure that sounds like nothing was sent.
  const w = await held(), ready = await reviewAgain(w), push = w.chain.forwards.push.bind(w.chain.forwards);
  w.chain.forwards.push = (...sent) => { w.chain.broken.add("cause_v5_withdrawals:update"); return push(...sent); };
  assert.equal(await code(w.actions.causeV5ConfirmSendAgain(ready.intentId)), "checking");
  w.chain.broken.clear();
  assert.equal(await code(w.actions.causeV5ConfirmSendAgain(ready.intentId)), "checking");
  assert.deepEqual(paid(w), ["15.0000000"]);
});

test("a review of Send again from an older tab pays nothing: too old, an earlier attempt, another address, or not theirs", async () => {
  const late = await held(), old = await reviewAgain(late);
  late.chain.now += 121n;
  assert.equal(await code(late.actions.causeV5ConfirmSendAgain(old.intentId)), "expired");
  // Another tab tried it meanwhile, and that payment failed too: the money waits as before, and this review is of the time before.
  const tried = await held(), before = await reviewAgain(tried);
  tried.chain.forward = "failed";
  assert.equal(await code(sendAgain(tried)), "not_sent");
  tried.chain.forward = "ok";
  assert.equal(await code(tried.actions.causeV5ConfirmSendAgain(before.intentId)), "expired");
  // The address was changed meanwhile, and the payment there failed.
  const moved = await held(), there = await reviewAgain(moved), ready = await newAddress(moved, ELSEWHERE);
  assert.ok(ready.ok);
  moved.chain.beforePayment = () => { moved.chain.beforePayment = () => {}; throw new Error("the RPC went away"); };
  assert.equal(await code(moved.actions.causeV5ConfirmAddress(ready.intentId)), "ok");
  assert.deepEqual([moved.rows()[0].status, moved.rows()[0].destination], ["held", ELSEWHERE.address]);
  assert.equal(await code(moved.actions.causeV5ConfirmSendAgain(there.intentId)), "expired", "never to the address on record now, which it did not show");
  const theirs = await held(), one = await reviewAgain(theirs);
  Object.assign(theirs.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(theirs.actions.causeV5ConfirmSendAgain(one.intentId)), "expired");
  theirs.viewer.signedIn = false;
  assert.equal(await code(theirs.actions.causeV5ConfirmSendAgain(one.intentId)), "signed_out");
  for (const w of [late, tried, moved, theirs]) assert.deepEqual([w.rows()[0].status, paid(w)], ["held", []]);
  // And a new review pays it.
  for (const w of [late, tried]) assert.deepEqual([await code(sendAgain(w)), paid(w)], ["ok", ["15.0000000"]]);
});

test("what stops money also stops a Send again that was already reviewed", async () => {
  const cases: Array<[string, (w: ReturnType<typeof world>) => void]> = [
    ["frozen", w => Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now })], ["under_review", w => { report(w, "under_review"); }],
    ["no_trustline", w => { w.chain.exchange.trustline = false; }], ["no_account", w => { w.chain.exchange.missing = true; }],
    ["unavailable", w => { w.chain.rpcDown = true; }],
  ];
  for (const [refusal, stop] of cases) {
    const w = await held(), ready = await reviewAgain(w), sent = w.chain.forwards.length;
    stop(w);
    assert.equal(await code(w.actions.causeV5ConfirmSendAgain(ready.intentId)), refusal);
    assert.notEqual(await code(w.actions.causeV5PrepareSendAgain(String(w.rows()[0].id))), "ok", refusal);
    assert.deepEqual([w.chain.forwards.length, paid(w), w.rows()[0].status], [sent, [], "held"], refusal);
  }
  const own = await held();
  for (const id of ["not-an-id", randomUUID(), 5 as unknown as string]) assert.equal(await code(own.actions.causeV5PrepareSendAgain(id)), "not_found");
  assert.equal(await code(own.actions.causeV5ConfirmSendAgain(randomUUID())), "expired");
});

test("an address the exchange cannot credit is refused before anything moves", async () => {
  const muxed = new MuxedAccount(new Account(EXCHANGE.publicKey(), "0"), "77").accountId();
  const own = new MuxedAccount(new Account(ORGANIZER.publicKey(), "0"), "77").accountId();
  const cases: Array<[Setup["exchange"], Partial<typeof FIRST>, string]> = [
    [{}, { memo: "0123" }, "memo_leading_zero"], [{}, { memo: "18446744073709551616" }, "memo_invalid"], [{}, { memo: "a".repeat(29) }, "memo_invalid"],
    [{ memoRequired: true }, { memo: "" }, "memo_required"], [{}, { memo: " ", exchange: "binance" }, "memo_required"], [{}, { address: muxed }, "memo_with_muxed"],
    [{}, { address: ORGANIZER.publicKey() }, "own_wallet"], [{}, { address: CAUSE_WALLET.publicKey() }, "own_wallet"], [{}, { address: own, memo: "" }, "own_wallet"],
    [{}, { address: IDS.v5 }, "not_stellar"], [{}, { address: ORGANIZER.secret() }, "not_stellar"], [{}, { address: "" }, "not_stellar"],
    [{ trustline: false }, {}, "no_trustline"], [{ missing: true }, {}, "no_account"],
  ];
  for (const [exchange, input, expected] of cases) {
    const w = world({ exchange });
    assert.equal(await code(w.actions.causeV5CheckDestination({ ...FIRST, ...input })), expected);
    assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, ...input })), expected);
    assert.equal(w.intents.size, 0);
  }
  for (const input of [{ memo: "" }, { address: muxed, memo: "" }, { memo: "dépôt 42" }]) {
    const w = world();
    assert.equal(await code(w.actions.causeV5CheckDestination({ ...FIRST, ...input })), "ok", JSON.stringify(input));
    assert.equal(state(await withdraw(w, input)), "sent");
    assert.equal(w.chain.exchangePayments[0].to, input.address ?? EXCHANGE.publicKey());
  }
});

test("an exchange account with no room for the money is refused before anything moves", async () => {
  const w = world({ exchange: { limit: "14.9999999" } });
  assert.equal(await code(w.actions.causeV5CheckDestination(FIRST)), "ok", "no amount is known yet");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unauthorized");
  w.chain.exchange.limit = "15.0000000";
  assert.equal(state(await withdraw(w)), "sent");
});

test("an exchange account that changed since the review: nothing leaves the cause, or the money waits in its wallet", async () => {
  for (const [change, expected] of [[{ memoRequired: true }, "memo_required"], [{ trustline: false }, "no_trustline"], [{ missing: true }, "no_account"]] as const) {
    const early = world();
    const ready = await review(early, { memo: "" });
    Object.assign(early.chain.exchange, change);
    assert.equal(await code(early.actions.causeV5ConfirmWithdraw(ready.intentId)), expected);
    assert.equal(early.chain.withdrawSubmits, 0);
    assert.equal(early.rows().length, 0);
  }
  const w = world();
  const ready = await review(w, { memo: "" });
  w.chain.afterWithdraw = () => { w.chain.exchange.memoRequired = true; };
  const result = await w.actions.causeV5ConfirmWithdraw(ready.intentId);
  assert.ok(result.ok);
  assert.equal(state(result.view), "not_sent");
  assert.equal((await w.views.publicCauseV5(7n))?.withdrawals?.[0].forwarded, false, "donors are not told it was paid out");
  assert.equal(await code(sendAgain(w, result.view.withdrawals[0].id)), "memo_required");
  assert.equal(w.chain.forwards.length, 0);
});

test("only the cause's organizer, signed in, with a wallet the server can sign for", async () => {
  const guest = world();
  guest.viewer.signedIn = false;
  assert.equal(await code(guest.actions.causeV5Reconcile("v5-7")), "signed_out");
  assert.equal(await code(guest.actions.causeV5PrepareWithdraw(FIRST)), "signed_out");
  assert.equal(await code(sendAgain(guest, randomUUID())), "signed_out");
  const w = world();
  w.chain.forward = "failed";
  const ready = await review(w);
  const id = (await withdraw(w)).withdrawals[0].id;
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "not_owner");
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(ready.intentId)), "expired");
  assert.equal(await code(sendAgain(w, id)), "not_found");
  assert.equal(await code(w.actions.causeV5MarkSeen(id)), "not_found");
  const asked = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(!asked.ok && asked.view === undefined, "a stranger is told nothing of the organizer's page");
  assert.equal(await code(world({ custody: "turnkey" }).actions.causeV5PrepareWithdraw(FIRST)), "passkey_wallet");
  const early = world();
  early.chain.forward = "lost";
  assert.equal(await code(early.actions.causeV5MarkSeen((await withdraw(early)).withdrawals[0].id)), "checking", "nobody has seen money that is still on its way");
  for (const bad of ["v4-7", "7", "v5-0", null, {}] as string[]) assert.equal(await code(w.actions.causeV5Reconcile(bad)), "not_found", String(bad));
});

test("a permit key that is not the contract's own signs nothing", async () => {
  for (const attestorSecret of [SALAPI.secret(), "", `${ATTESTOR.secret()}X`]) {
    const w = world({ attestorSecret });
    w.calls.length = 0;
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unavailable");
    assert.equal(w.intents.size, 0);
    assert.ok(!causeWalletOpened(w), "nor is the cause wallet set up for a withdrawal that cannot be signed");
    assert.ok(!w.calls.some(call => call.includes(ATTESTOR.secret()) || call.includes(SALAPI.secret())), "no key in the log");
  }
});

test("while the switch is off every action refuses before it signs in or reads anything", async () => {
  for (const phase of ["off", "", "on"]) {
    const w = world({ phase });
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "not_found");
    assert.equal(await code(w.actions.causeV5Reconcile("v5-7")), "not_found");
    assert.equal(await code(w.actions.causeV5CheckDestination(FIRST)), "unavailable");
    assert.deepEqual(w.calls, []);
    assert.equal(await w.views.publicCauseV5(7n), null);
    assert.deepEqual(w.calls, []);
  }
});

test("before the migration the page still shows the contract's figures, with every button off", async () => {
  const w = world({ tableMissing: true });
  const result = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(result.ok);
  assert.equal(result.view.recordsAvailable, false);
  assert.equal(result.view.poolUnits, (100n * USD).toString());
  for (const capability of Object.values(result.view.can)) assert.deepEqual(capability, { allowed: false, reason: "unavailable" });
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unavailable");
  w.chain.count = 1; w.chain.withdrawn = USD;
  assert.equal((await w.views.publicCauseV5(7n))?.withdrawals, null, "unread, never empty");
});

test("the practice exchange has one memo per organizer, and a withdrawal to it is marked as practice", async () => {
  const w = world({ practice: true });
  const page = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(page.ok && page.view.practiceDestination);
  const { address, memo } = page.view.practiceDestination;
  assert.equal(address, PRACTICE.publicKey());
  assert.match(memo, /^[1-9]\d{8}$/);
  const view = await withdraw(w, { address, memo });
  assert.equal(view.withdrawals[0].practice, true);
  assert.equal(world().actions !== undefined && (await withdraw(world())).withdrawals[0].practice, false);
});
