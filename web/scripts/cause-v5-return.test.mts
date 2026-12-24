// Money of a stopped Cause v5 cause that goes back to its donors: whose it is, to the unit, and the payments that carry it,
// over the fake Stellar and database of scripts/cause-v5-world.mts.
import test from "node:test";
import assert from "node:assert/strict";
import { MAX_SHARES_PER_UNIT, OUTSIDE, outsideBefore, returnParts, sharesBeforeLast, splitExactly, type CauseGift, type CauseTakenOut } from "../lib/cause-v5-returns.ts";
import type { CauseV5Return } from "../lib/cause-v5-view.ts";
import { activityContextHref, USDC_ACTIVITY_ASSET, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { IDS } from "./usdc-registry-fixture.mts";
import { DAYS_LATER, DONORS, FIRST_GROSS, GIVER, key, ORGANIZER, OWNER, USD, world, type Outcome, type Setup, type World } from "./cause-v5-world.mts";

// ── Whose money it is ────────────────────────────────────────────────────────────────────────────────────────────────

function generator(seed: number) {
  let state = seed >>> 0;
  return (below: number) => {
    state = (state + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}
type Rng = ReturnType<typeof generator>;
/** Any whole number of up to `digits` digits, small ones as likely as big ones. */
const some = (rng: Rng, digits: number) => BigInt("1" + "0".repeat(rng(digits))) * BigInt(1 + rng(9)) + BigInt(rng(1_000_000));
const sum = (values: Iterable<bigint>) => [...values].reduce((total, value) => total + value, 0n);
const gap = (a: bigint, b: bigint) => a > b ? a - b : b - a;

test("the parts add up to the money, to the unit, and none is a whole unit away from its exact share", () => {
  const rng = generator(20261224);
  for (let turn = 0; turn < 4_000; turn++) {
    const weights = new Map(Array.from({ length: 1 + rng(40) }, (_, at): [string, bigint] => [`G${at}`, rng(6) ? some(rng, 18) : 0n])), units = some(rng, 14);
    const total = sum(weights.values());
    if (total === 0n) { assert.throws(() => splitExactly(units, weights)); continue; }
    const parts = splitExactly(units, weights);
    assert.equal(sum(parts.values()), units, `turn ${turn}: the parts are the whole`);
    for (const [name, part] of parts) assert.ok(gap(part * total, units * weights.get(name)!) < total, `turn ${turn}: ${name} is off by a unit or more`);
    // The same people always get the same parts, in whatever order they were read.
    const shuffled = new Map([...weights].map(entry => ({ entry, at: rng(1e9) })).sort((a, b) => a.at - b.at).map(({ entry }) => entry));
    assert.deepEqual([...splitExactly(units, shuffled)].sort(), [...parts].sort());
  }
  // One unit that three people share alike goes to the first by name, and only that one.
  assert.deepEqual([...splitExactly(100n, new Map([["c", 1n], ["a", 1n], ["b", 1n]]))], [["c", 33n], ["a", 34n], ["b", 33n]]);
});

/** The same history kept as plain money, with 30 digits to spare: a withdrawal takes from everyone alike. */
function plainMoney(gifts: CauseGift[], outs: CauseTakenOut[]): { held: Map<string, bigint>; pool: bigint } {
  const FINE = 10n ** 30n, inOrder = outs.toSorted((a, b) => a.order < b.order ? -1 : 1), last = inOrder.pop()!;
  let held = new Map<string, bigint>(), pool = 0n;
  for (const event of [...gifts, ...inOrder].filter(one => one.order < last.order).sort((a, b) => a.order < b.order ? -1 : 1)) {
    if ("donor" in event) { held.set(event.donor, (held.get(event.donor) ?? 0n) + event.amount * FINE); pool += event.amount; continue; }
    const left = pool - event.gross;
    held = left < 100n ? new Map() : new Map([...held].map(([donor, units]) => [donor, units * left / pool]));
    pool = left < 100n ? 0n : left;
  }
  return { held: new Map([...held].map(([donor, units]) => [donor, units / FINE])), pool };
}

test("each donor's part is their share just before the withdrawal, through emptied pools and halved shares, and a later gift has none", () => {
  const rng = generator(4242), seen = { emptied: 0, halved: 0, later: 0 };
  for (let turn = 0; turn < 1_500; turn++) {
    const gifts: CauseGift[] = [], outs: CauseTakenOut[] = [], big = rng(3) === 0;
    let order = 1n, pool = 0n;
    const give = () => { const amount = 1_000n + some(rng, big ? 17 : 10); gifts.push({ donor: `G${rng(6)}`, amount, order: order++ }); pool += amount; };
    give();
    for (let step = 0; step < 25; step++) {
      if (rng(3) || pool < 1_000n) { give(); continue; }
      // All of it, all but a little, or any part.
      const gross = [pool, pool - BigInt(rng(400)), pool * BigInt(1 + rng(99)) / 100n][rng(3)];
      outs.push({ gross, order: order++ }); pool -= gross;
      if (pool < 100n) { pool = 0n; seen.emptied++; }
    }
    if (pool < 1_000n) give();
    const gross = pool * BigInt(1 + rng(100)) / 100n || 1n, before = pool;
    outs.push({ gross, order: order++ });
    const late = `L${turn}`;
    if (rng(2)) { gifts.push({ donor: late, amount: 50n * USD, order: order++ }); seen.later++; }
    const plain = plainMoney(gifts, outs), { shares, pool: replayed, short } = sharesBeforeLast(gifts, outs);
    assert.deepEqual([replayed, plain.pool, short], [before, before, 0n]);
    if (sum(shares.values()) < plain.pool * MAX_SHARES_PER_UNIT / 2n && big) seen.halved++;
    const arrive = gross - gross * 5n / 100n || 1n, parts = returnParts({ gifts, outs, outside: 0n, arrive });
    assert.equal(sum(parts.values()), arrive, `turn ${turn}: the parts are the whole`);
    assert.ok(!parts.has(late) && !parts.has(OUTSIDE), `turn ${turn}: a part for money that was not in it`);
    // A share is never worth less than a unit, so each withdrawal before it can round a donor by a unit or two.
    for (const [donor, held] of plain.held) assert.ok(gap(parts.get(donor) ?? 0n, held * arrive / before) <= BigInt(2 * outs.length + 2), `turn ${turn}: ${donor}`);
  }
  assert.ok(seen.emptied > 100 && seen.halved > 100 && seen.later > 500, JSON.stringify(seen));
});

test("a gift made outside the app never raises a donor's part, wherever it stood, and never stops the others", () => {
  const rng = generator(77);
  for (let turn = 0; turn < 1_500; turn++) {
    const all: CauseGift[] = [], outs: CauseTakenOut[] = [];
    let order = 1n, pool = 0n;
    const give = () => { const amount = 10_000n + some(rng, 10); all.push({ donor: rng(4) ? `G${rng(4)}` : "outside", amount, order: order++ }); pool += amount; };
    give(); give();
    for (let step = 0; step < 12; step++) {
      if (rng(3) || pool < 1_000n) { give(); continue; }
      const gross = [pool, pool - BigInt(rng(400)), pool * BigInt(1 + rng(99)) / 100n][rng(3)];
      outs.push({ gross, order: order++ }); pool -= gross;
      if (pool < 100n) pool = 0n;
    }
    if (pool < 1_000n) give();
    const gross = pool * BigInt(1 + rng(100)) / 100n || 1n;
    outs.push({ gross, order: order++ });
    const gifts = all.filter(gift => gift.donor !== "outside"), outside = sum(all.filter(gift => gift.donor === "outside").map(gift => gift.amount));
    const arrive = gross - gross * 5n / 100n || 1n;
    if (outside === 0n) continue;
    const parts = returnParts({ gifts, outs, outside, arrive }), whole = returnParts({ gifts: all, outs, outside: 0n, arrive });
    assert.equal(sum(parts.values()), arrive);
    for (const [donor, units] of parts) if (donor !== OUTSIDE) assert.ok(units <= (whole.get(donor) ?? 0n) + BigInt(100 * outs.length), `turn ${turn}: ${donor} got ${units}, not ${whole.get(donor)}`);
  }
});

test("money that comes after the withdrawal moves nobody's part, once what the contract had been given by then is kept", () => {
  const rng = generator(31), seen = { turns: 0, lower: 0 };
  for (let turn = 0; turn < 1_500; turn++) {
    const gifts: CauseGift[] = [], outs: CauseTakenOut[] = [];
    let order = 1n, pool = 0n, outside = 0n;
    for (let step = 0; step < 10; step++) {
      const amount = 10_000n + some(rng, 10);
      if (step === 0 || rng(4)) gifts.push({ donor: `G${rng(4)}`, amount, order: order++ });
      else outside += amount;
      pool += amount;
      if (rng(3) || step === 9) continue;
      const gross = pool * BigInt(1 + rng(99)) / 100n;
      outs.push({ gross, order: order++ });
      pool = pool - gross < 100n ? 0n : pool - gross;
    }
    if (pool < 1_000n) continue;
    const gross = pool * BigInt(1 + rng(100)) / 100n || 1n, arrive = gross - gross * 5n / 100n || 1n;
    outs.push({ gross, order: order++ });
    const then = sum(gifts.map(gift => gift.amount)) + outside, exact = returnParts({ gifts, outs, outside, arrive });
    // Afterwards: a gift in the app, and money straight to the contract, some of it before anybody looked how much there was.
    const early = BigInt(rng(2)) * some(rng, 12), late = some(rng, 13), after = [...gifts, { donor: "late", amount: 50n * USD, order: order++ }];
    const before = (kept: bigint | null) => outsideBefore({ gifts: after, outs, donated: then + early + late + 50n * USD, then: kept });
    assert.deepEqual([before(then), before(then + early), before(null)], [outside, outside + early, outside + early + late], `turn ${turn}`);
    assert.deepEqual([...returnParts({ gifts: after, outs, outside: before(then), arrive })].sort(), [...exact].sort(), `turn ${turn}: later money moved a part`);
    seen.turns++;
    if ((returnParts({ gifts: after, outs, outside: before(null), arrive }).get(OUTSIDE) ?? 0n) > (exact.get(OUTSIDE) ?? 0n)) seen.lower++;
  }
  assert.ok(seen.turns > 800 && seen.lower > 800, JSON.stringify(seen));
});

test("records that do not explain what the contract holds split nothing", () => {
  const gifts = [{ donor: "a", amount: 100n * USD, order: 1n }], outs = [{ gross: 60n * USD, order: 2n }];
  assert.deepEqual([...returnParts({ gifts, outs, outside: 0n, arrive: 57n * USD })], [["a", 57n * USD]]);
  assert.throws(() => returnParts({ gifts, outs, outside: -1n, arrive: 57n * USD }), "more gifts on record than the contract got");
  assert.throws(() => returnParts({ gifts, outs: [{ gross: 101n * USD, order: 2n }], outside: 0n, arrive: 57n * USD }), "a withdrawal of more than there was");
  assert.throws(() => returnParts({ gifts, outs, outside: 0n, arrive: 0n }));
  assert.throws(() => returnParts({ gifts, outs: [], outside: 0n, arrive: 1n }));
});

// ── Paying it ────────────────────────────────────────────────────────────────────────────────────────────────────────

const ID = "v5-7", [A, B, C] = DONORS.map(signer => signer.publicKey());
const code = async (result: Promise<{ ok: boolean; code?: string }>) => { const answer = await result; return answer.ok ? "ok" : answer.code; };
const EXCHANGE = { exchange: "other" as const, address: key(11).publicKey(), memo: "4021" };
const as = (w: World, address: string) => { w.viewer.address = address; w.viewer.ownerId = address === ORGANIZER.publicKey() ? OWNER : GIVER; return w; };
async function give(w: World, donor: string, amountUsd: string) {
  const review = await as(w, donor).gifts.causeV5PrepareGift({ routeId: ID, amountUsd, tipUsd: "0" });
  assert.ok(review.ok, JSON.stringify(review));
  assert.ok((await w.gifts.causeV5ConfirmGift(review.intentId, false)).ok);
}
async function withdraw(w: World, grossUnits: bigint) {
  const review = await as(w, ORGANIZER.publicKey()).actions.causeV5PrepareWithdraw({ routeId: ID, ...EXCHANGE, grossUnits: grossUnits.toString(), note: "Books" });
  assert.ok(review.ok, JSON.stringify(review));
  await w.actions.causeV5ConfirmWithdraw(review.intentId);
}
function stop(w: World) { Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); w.chain.now += 60n; }
/** A gives $60 and B $40; a first withdrawal reached the exchange. Then $50 is taken out and does not get there, C gives
 *  $100 after that, and Salapi stops the cause. $47.50 waits in the cause wallet: $28.50 is A's, $19.00 is B's. */
async function stopped(setup: Setup = {}, second: Outcome = "failed"): Promise<World> {
  const w = world({ phase: "default", donated: 0n, ...setup });
  await give(w, A, "60"); await give(w, B, "40");
  await withdraw(w, FIRST_GROSS);
  assert.equal(await code(w.actions.causeV5MarkSeen(String(w.rows()[0].id))), "ok");
  w.chain.forward = second;
  await withdraw(w, 50n * USD);
  w.chain.forward = "ok";
  await give(w, C, "100");
  stop(w);
  return w;
}
const ARRIVE = 475_000_000n;
const statusOf = async (w: World, donor: string) => { const status = await as(w, donor).refunds.causeV5RefundStatus(ID); assert.ok(status.ok, JSON.stringify(status)); return status; };
const backOf = async (w: World, donor: string) => { const { back } = await statusOf(w, donor); return back && back !== "unavailable" ? [back.units, back.state] : back; };
const take = (w: World, donor: string) => as(w, donor).refunds.causeV5TakeReturn(ID);
async function taken(w: World, donor: string): Promise<CauseV5Return> { const answer = await take(w, donor); assert.ok(answer.ok, JSON.stringify(answer)); return answer.back; }
const paid = (w: World) => w.chain.returned.map(({ to, amount }) => [to, amount]);

test("each donor whose money was in the stopped withdrawal takes back their part, once, and a later donor has none", async () => {
  const w = await stopped();
  assert.equal(w.rows().at(-1)!.arrive_units, ARRIVE.toString());
  assert.deepEqual([await backOf(w, A), await backOf(w, B), await backOf(w, C)], [["285000000", "waiting"], ["190000000", "waiting"], null]);
  assert.deepEqual([w.rows().at(-1)!.status, w.chain.returned.length, w.chain.stepSubmits], ["returning", 0, 3], "looking moves nothing");
  const back = await taken(w, A);
  assert.deepEqual([back.units, back.state, back.at], ["285000000", "confirmed", Number(w.chain.now) * 1000]);
  assert.equal(w.chain.transactions.get(back.hash!)?.status, "SUCCESS");
  assert.deepEqual(await taken(w, A), back, "asked again, it answers with the same payment");
  assert.equal((await taken(w, B)).state, "confirmed");
  assert.equal(await code(take(w, C)), "nothing_to_refund");
  assert.deepEqual(w.chain.returned.map(({ to, amount, memo }) => [to, amount, memo]), [[A, "28.5000000", ""], [B, "19.0000000", ""]]);
  assert.deepEqual([await backOf(w, A), await backOf(w, B)], [["285000000", "confirmed"], ["190000000", "confirmed"]]);
});

test("nothing of a stopped cause goes to the exchange any more, before or after donors take theirs", async () => {
  const w = await stopped(), id = String(w.rows().at(-1)!.id), sent = w.chain.forwards.length, actions = () => as(w, ORGANIZER.publicKey()).actions;
  const refused = async () => {
    assert.equal(await code(actions().causeV5PrepareSendAgain(id)), "frozen");
    assert.equal(await code(actions().causeV5PrepareAddress({ withdrawalId: id, ...EXCHANGE, memo: "9" })), "frozen");
    await actions().causeV5Reconcile(ID);
    assert.deepEqual([w.chain.forwards.length, w.chain.exchangePayments.length], [sent, 1]);
  };
  await refused(); await taken(w, A); await refused();
  assert.equal(w.rows().at(-1)!.status, "returning");
  // The cause's own page and the organizer's say where it goes, and neither says it is on its way.
  const view = await w.views.publicCauseV5(7n);
  assert.deepEqual(view?.withdrawals?.map(out => [out.arriveUnits, out.forwarded, out.stopped]), [[ARRIVE.toString(), false, true], [w.rows()[0].arrive_units, true, undefined]]);
  const page = await actions().causeV5Reconcile(ID);
  assert.ok(page.ok);
  assert.equal(page.view.withdrawals[0].state, "not_sent");
});

test("a payment nobody saw land is looked up, never sent twice, and one that never landed is offered again", async () => {
  for (const [outcome, first] of [["landed-unseen", "confirmed"], ["lost", "checking"], ["late", "checking"]] as const) {
    const w = await stopped();
    w.chain.giveBack = outcome;
    assert.equal((await taken(w, A)).state, first, outcome);
    if (first === "confirmed") { assert.equal(w.chain.returned.length, 1); continue; }
    w.chain.giveBack = "ok";
    // Still open: neither they nor another donor of this cause can be paid until it is known.
    assert.deepEqual([(await taken(w, A)).state, await code(take(w, B)), w.chain.returned.length], ["checking", "return_busy", 0]);
    if (outcome === "late") {
      assert.ok(w.landLate());
      assert.deepEqual([await backOf(w, A), paid(w)], [["285000000", "confirmed"], [[A, "28.5000000"]]]);
    } else {
      w.chain.now += 400n; // Past its last second: it can never land.
      assert.deepEqual(await backOf(w, A), ["285000000", "waiting"]);
    }
    await taken(w, A); await taken(w, B);
    assert.deepEqual(paid(w), [[A, "28.5000000"], [B, "19.0000000"]], outcome);
  }
});

test("refused or failed on Stellar: nothing moved, the donor is told so, and the next try pays once", async () => {
  for (const outcome of ["failed", "refused"] as const) {
    const w = await stopped();
    w.chain.giveBack = outcome;
    const answer = await code(take(w, A));
    if (outcome === "failed") assert.equal(answer, "unavailable");
    w.chain.giveBack = "ok"; w.chain.now += 400n;
    assert.equal((await taken(w, A)).state, "confirmed");
    await taken(w, B);
    assert.deepEqual(paid(w), [[A, "28.5000000"], [B, "19.0000000"]], outcome);
  }
});

test("a payment back the fee sponsor refuses never left: the donor is told so, and nobody waits for it to expire", async () => {
  const w = await stopped();
  w.chain.sponsorRefuses = true;
  assert.equal(await code(take(w, A)), "network_fee");
  assert.deepEqual(await backOf(w, A), ["285000000", "waiting"]);
  w.chain.sponsorRefuses = false;
  assert.deepEqual([(await taken(w, B)).state, (await taken(w, A)).state], ["confirmed", "confirmed"]);
  assert.deepEqual(paid(w), [[B, "19.0000000"], [A, "28.5000000"]]);
});

test("a node that has not seen the last payment yet is not asked to send one that could never land", async () => {
  const w = await stopped(); // The exchange payment failed on Stellar: its number is used.
  w.chain.behind = 1n;
  assert.equal(await code(take(w, A)), "unavailable");
  assert.deepEqual(w.tables.cause_v5_returns.map(row => [row.status, row.attempts]), [["waiting", 0], ["waiting", 0]]);
  w.chain.behind = 0n; await taken(w, A); w.chain.behind = 1n;
  assert.equal(await code(take(w, B)), "unavailable");
  w.chain.behind = 0n; await taken(w, B);
  assert.deepEqual(paid(w), [[A, "28.5000000"], [B, "19.0000000"]]);
});

test("days later, when the RPC forgot the payment, Stellar's history still says it landed", async () => {
  const w = await stopped();
  w.chain.giveBack = "late";
  assert.equal((await taken(w, A)).state, "checking");
  assert.ok(w.landLate());
  w.chain.now += DAYS_LATER; w.chain.giveBack = "ok";
  w.chain.horizonDown = true;
  assert.equal((await taken(w, A)).state, "checking", "an unread history is no answer");
  w.chain.horizonDown = false;
  assert.deepEqual([await backOf(w, A), (await taken(w, A)).state, w.chain.returned.length], [["285000000", "confirmed"], "confirmed", 1]);
});

test("two tabs, and two donors in the same moment: everybody is paid once", async () => {
  const w = await stopped();
  // The very first readers work the parts out together: they are saved once.
  as(w, A); const one = w.refunds.causeV5TakeReturn(ID), two = w.refunds.causeV5TakeReturn(ID);
  as(w, B); const three = w.refunds.causeV5TakeReturn(ID);
  for (const answer of await Promise.all([one, two, three])) assert.ok(answer.ok || answer.code === "return_busy", JSON.stringify(answer));
  assert.equal(w.tables.cause_v5_returns.length, 2);
  await taken(w, A); await taken(w, B);
  assert.deepEqual(paid(w).sort(), [[A, "28.5000000"], [B, "19.0000000"]].sort());
});

test("a donor who can't hold USDC yet waits, and takes theirs once they can", async () => {
  const w = await stopped();
  w.chain.lines.set(A, "no_trustline");
  assert.equal(await code(take(w, A)), "no_trustline");
  assert.deepEqual([w.chain.returned.length, (await taken(w, B)).state], [0, "confirmed"], "and holds nobody else up");
  w.chain.lines.clear(); w.chain.now += DAYS_LATER;
  assert.equal((await taken(w, A)).state, "confirmed");
  // A year later the contract is closed. What waits in the cause wallet is still theirs.
  const later = await stopped();
  later.chain.state = "Closed"; later.chain.now += 400n * 86_400n;
  assert.equal((await taken(later, A)).state, "confirmed");
});

test("a payment to the exchange that was under way at the stop is settled first: it arrived, or it goes back", async () => {
  const arrived = await stopped({}, "late");
  assert.equal((await statusOf(arrived, A)).back, "unavailable", "not known yet");
  assert.ok(arrived.landLate());
  assert.deepEqual([await backOf(arrived, A), await code(take(arrived, A))], [null, "nothing_to_refund"]);
  assert.deepEqual([arrived.rows().at(-1)!.status, arrived.tables.cause_v5_returns.length], ["forwarded", 0]);
  const never = await stopped({}, "lost");
  assert.equal(await code(take(never, A)), "unavailable");
  never.chain.now += 400n;
  await taken(never, A); await taken(never, B);
  assert.deepEqual([paid(never), never.chain.exchangePayments.length], [[[A, "28.5000000"], [B, "19.0000000"]], 1]);
});

test("the contract's refund and this part are two payments, and neither waits for the other", async () => {
  const w = await stopped();
  w.chain.owed = { share: 20n * USD, income: 1n * USD };
  const status = await statusOf(w, A);
  assert.deepEqual([status.offer?.payoutUnits, status.back], ["210000000", { units: "285000000", state: "waiting", hash: null, at: 0 }]);
  const me = { ownerId: GIVER, address: A };
  assert.deepEqual((await w.openRefunds(me)).refunds.map(refund => refund.payoutUnits), ["495000000"], "the inbox adds them up, as the card does");
  const review = await w.refunds.causeV5PrepareRefund(ID);
  assert.ok(review.ok);
  assert.ok((await w.refunds.causeV5ConfirmRefund(review.intentId)).ok);
  assert.deepEqual((await w.openRefunds(me)).refunds.map(refund => refund.payoutUnits), ["285000000"]);
  await taken(w, A);
  assert.deepEqual([(await w.openRefunds(me)).refunds, w.chain.refunds.length, paid(w)], [[], 1, [[A, "28.5000000"]]]);
});

test("in Activity the money back names its cause, by either hash of its payment, and only the donor's own", async () => {
  const w = await stopped();
  const back = await taken(w, A), [row] = w.tables.cause_v5_returns.filter(part => part.wallet_address === A);
  const labels = w.load<typeof import("../lib/server/walletActivityReturn.ts")>("lib/server/walletActivityReturn.ts");
  const received = (hash: unknown, change: Partial<WalletActivityItem> = {}): WalletActivityItem => ({ id: "1:payment", hash: String(hash), createdAt: "2026-12-24T08:00:00Z", direction: "received",
    amountStroops: back.units, counterparty: B, kind: "payment", asset: USDC_ACTIVITY_ASSET, fee: { status: "unavailable" }, ...change });
  const contextOf = async (wallet: string, item: WalletActivityItem) => labels.markCauseReturns([item], await labels.readCauseReturns(wallet, [item]))[0].context;
  row.payment_inner_hash = "e".repeat(64); // A sponsored payment has two.
  for (const hash of [back.hash, row.payment_inner_hash]) {
    const context = await contextOf(A, received(hash));
    assert.deepEqual({ ...context }, { type: "campaign-refund", contractId: IDS.v5, referenceId: "7", title: null, causeVersion: 5 });
    assert.equal(activityContextHref(context), "/cause/v5-7");
  }
  // Another wallet's payment, another payment, money that went out, or a row that already says what it is.
  assert.equal(await contextOf(B, received(back.hash)), undefined);
  assert.equal(await contextOf(A, received("d".repeat(64))), undefined);
  assert.equal(await contextOf(A, received(back.hash, { direction: "sent" })), undefined);
  for (const broken of ["cause_v5_returns:read", "cause_v5_withdrawals:read"]) {
    w.chain.broken.add(broken);
    assert.equal(await contextOf(A, received(back.hash)), undefined, broken);
    w.chain.broken.clear();
  }
});

test("while a part can't be worked out nothing is saved, the card says so, and the contract's refund still works", async () => {
  // Before 20261224130000 is applied.
  const early = await stopped({ returnsMissing: true });
  early.chain.owed = { share: 20n * USD, income: 0n };
  const status = await statusOf(early, A);
  assert.deepEqual([status.back, status.offer?.payoutUnits, early.rows().at(-1)!.status], ["unavailable", "200000000", "held"]);
  assert.equal(await code(take(early, A)), "unavailable");
  assert.equal((await early.openRefunds({ ownerId: GIVER, address: A })).complete, false);
  const review = await early.refunds.causeV5PrepareRefund(ID);
  assert.ok(review.ok && (await early.refunds.causeV5ConfirmRefund(review.intentId)).ok);
  assert.deepEqual([early.chain.refunds.length, early.chain.returned.length], [1, 0]);
  // Horizon's history has not passed the stop, or is away: a gift could be missing from it.
  const w = await stopped();
  w.chain.horizonBehind = 45n;
  assert.deepEqual([await backOf(w, A), w.tables.cause_v5_returns.length, w.rows().at(-1)!.status], ["unavailable", 0, "held"]);
  w.chain.horizonBehind = 0n; w.chain.horizonDown = true;
  assert.equal(await backOf(w, A), "unavailable");
  w.chain.horizonDown = false;
  // The request died right after the withdrawal was turned around: the next reader saves the parts.
  w.chain.broken.add("cause_v5_returns:insert");
  assert.deepEqual([await backOf(w, A), w.rows().at(-1)!.status, w.tables.cause_v5_returns.length], ["unavailable", "returning", 0]);
  w.chain.broken.clear();
  await taken(w, A); await taken(w, B);
  assert.deepEqual(paid(w), [[A, "28.5000000"], [B, "19.0000000"]]);
});

test("a payment that can't be saved is not sent", async () => {
  const w = await stopped();
  await backOf(w, A);
  w.chain.broken.add("cause_v5_returns:update");
  assert.equal(await code(take(w, A)), "unavailable");
  assert.equal(w.chain.returned.length, 0);
  w.chain.broken.clear();
  assert.equal((await taken(w, A)).state, "confirmed");
});

test("gifts made outside the app keep their own part, which nobody can take here", async () => {
  const w = world({ phase: "default", donated: 0n });
  await give(w, A, "60"); w.chain.donated += 40n * USD;
  w.chain.forward = "failed";
  await withdraw(w, FIRST_GROSS);
  stop(w);
  await taken(w, A);
  const arrive = BigInt(String(w.rows()[0].arrive_units)), rows = w.tables.cause_v5_returns;
  assert.deepEqual(rows.map(row => [row.wallet_address, row.status, row.units]), [[A, "paid", (arrive * 60n / 100n).toString()], [null, "waiting", (arrive - arrive * 60n / 100n).toString()]]);
  assert.equal(await backOf(w, B), null);
});

const savedParts = (w: World) => w.tables.cause_v5_returns.map(row => [row.wallet_address, row.units]);
const FAIR = [[A, "285000000"], [B, "190000000"]];

test("money sent straight to the contract after the withdrawal takes nothing from its donors, however much it is", async () => {
  for (const late of [100n, 1_000n, 10_000n]) {
    const w = await stopped();
    w.chain.donated += late * USD;
    await taken(w, A); await taken(w, B);
    assert.deepEqual([savedParts(w), paid(w)], [FAIR, [[A, "28.5000000"], [B, "19.0000000"]]], `$${late}`);
  }
  // A withdrawal from before that figure was kept: still on the careful side, and still to the unit.
  const old = await stopped();
  old.rows().at(-1)!.donated_units = null; old.chain.donated += 100n * USD;
  await taken(old, A);
  const units = old.tables.cause_v5_returns.map(row => BigInt(String(row.units)));
  assert.ok(units[0] > 0n && units[0] < 285_000_000n && sum(units) === ARRIVE, JSON.stringify(savedParts(old)));
});

test("what the contract had been given is read from a node that has the withdrawal, and nothing is sent on before that", async () => {
  const w = world({ phase: "default", donated: 0n });
  await give(w, A, "60");
  w.chain.afterWithdraw = () => { w.chain.count -= 1; };
  await withdraw(w, FIRST_GROSS);
  assert.deepEqual([w.rows()[0].status, w.rows()[0].donated_units, w.chain.forwards.length], ["withdrawing", null, 0]);
  w.chain.count += 1;
  await w.actions.causeV5Reconcile(ID);
  assert.deepEqual([w.rows()[0].status, w.rows()[0].donated_units], ["held", (60n * USD).toString()]);
});

test("a donor who deleted their account leaves the others' parts as they were, and their own part stays theirs", async () => {
  const w = await stopped();
  w.leave(B);
  assert.ok(!w.tables.cause_campaign_v2_operations.some(row => row.wallet_address === B));
  await taken(w, A);
  assert.deepEqual([savedParts(w), paid(w)], [FAIR, [[A, "28.5000000"]]]);
  // The account went while the gifts were being read: one found in both places counts once.
  const both = await stopped(), kept = [...both.tables.cause_campaign_v2_operations];
  both.leave(B);
  both.tables.cause_campaign_v2_operations = kept;
  await taken(both, A);
  assert.deepEqual(savedParts(both), FAIR);
});

test("a cause stopped while the payment to the exchange was being signed: it is not sent, and the money goes back", async () => {
  const w = world({ phase: "default", donated: 0n });
  await give(w, A, "60"); await give(w, B, "40");
  w.chain.beforePayment = () => { w.chain.beforePayment = () => {}; Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); };
  await withdraw(w, FIRST_GROSS);
  assert.deepEqual([w.rows()[0].status, w.chain.forwards.length], ["forwarding", 0], "saved, and not sent");
  w.chain.now += 400n;
  await taken(w, A); await taken(w, B);
  assert.deepEqual([w.chain.exchangePayments.length, w.chain.returned.length, w.rows()[0].status], [0, 2, "returning"]);
  // While the cause can't be read, nobody knows whether it was stopped.
  const blind = world({ phase: "default", donated: 0n });
  await give(blind, A, "60");
  blind.chain.beforePayment = () => { blind.chain.beforePayment = () => {}; blind.chain.rpcDown = true; };
  await withdraw(blind, FIRST_GROSS);
  assert.deepEqual([blind.rows()[0].status, blind.chain.forwards.length], ["forwarding", 0]);
});

const underWay = (w: World, wallet: string) => w.load<typeof import("../lib/server/causeV5Returns.ts")>("lib/server/causeV5Returns.ts").returnUnderWay(wallet);

test("an account whose part is on its way can't be deleted until Stellar says what became of it", async () => {
  const w = await stopped();
  assert.equal(await underWay(w, A), false, "nothing was worked out yet");
  w.chain.giveBack = "late";
  await taken(w, A);
  assert.deepEqual([await underWay(w, A), await underWay(w, B)], [true, false]);
  assert.ok(w.landLate());
  assert.equal(await underWay(w, A), false, "it landed: the balance says so now");
  w.chain.broken.add("cause_v5_returns:read");
  await assert.rejects(underWay(w, A), "not known is not no");
  assert.equal(await underWay(await stopped({ returnsMissing: true }), A), false, "before 20261224130000");
});

test("a part on its way is judged by the saved wallet of its own cause, also once new causes go to a newer contract", async () => {
  const w = await stopped();
  w.chain.giveBack = "late";
  await taken(w, A);
  // The withdrawal and its wallet are cause 8 of the contract before. Cause 8 of the one in use now has another wallet, whose
  // numbers are far ahead: asked about that one, nobody could say the payment never landed.
  const old = { contract_id: IDS.v4, campaign_id: "8" }, now = w.campaign(), other = key(200).publicKey();
  Object.assign(w.rows().at(-1)!, old); Object.assign(w.tables.cause_wallets[0], old);
  w.chain.launched.push({ ...now, id: 8n, config: { ...now.config, cause_wallet: other } });
  w.chain.sequences.set(other, 1_000n);
  assert.equal(await underWay(w, A), true, "it can still land");
  w.chain.now += 400n;
  assert.equal(await underWay(w, A), false, "its time passed, and it never did");
  // Not known is not no.
  const blind = await stopped();
  blind.chain.giveBack = "late";
  await taken(blind, A);
  blind.chain.broken.add("cause_wallets:read");
  await assert.rejects(underWay(blind, A));
});

test("money that waits for a stopped cause's donors does not hold back another cause with the same address", async () => {
  for (const [frozen, answer] of [[false, "arrival_not_confirmed"], [true, "ok"]] as const) {
    const w = world({ phase: "default", donated: 0n });
    await give(w, A, "60");
    w.chain.forward = "failed"; await withdraw(w, FIRST_GROSS); w.chain.forward = "ok";
    // That withdrawal is cause 8's, of the same organizer.
    w.chain.launched.push({ ...w.campaign(), id: 8n, state: [frozen ? "Frozen" : "Open"], frozen_at: frozen ? w.chain.now : null });
    w.rows()[0].campaign_id = "8"; Object.assign(w.chain, { withdrawn: 0n, count: 0 });
    const review = as(w, ORGANIZER.publicKey()).actions.causeV5PrepareWithdraw({ routeId: ID, ...EXCHANGE, grossUnits: FIRST_GROSS.toString(), note: "Books" });
    assert.deepEqual([await code(review), w.rows()[0].status], [answer, "held"], "looking writes nothing");
  }
});

test("nothing to give back: no withdrawal, all of them arrived, or not stopped", async () => {
  const none = world({ phase: "default", donated: 0n });
  await give(none, A, "60"); stop(none);
  assert.equal(await backOf(none, A), null);
  const all = await stopped({}, "ok");
  assert.deepEqual([await backOf(all, A), await code(take(all, A)), all.rows().at(-1)!.status], [null, "nothing_to_refund", "forwarded"]);
  const open = world({ phase: "default", donated: 0n });
  await give(open, A, "60");
  open.chain.forward = "failed"; await withdraw(open, FIRST_GROSS);
  open.chain.state = "Refunding";
  assert.equal(await backOf(open, A), null);
  assert.deepEqual([await code(take(open, A)), open.rows()[0].status], ["nothing_to_refund", "held"], "its organizer can still send it on");
});
