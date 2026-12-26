// The money rules of Cause v5 that the server must keep (docs/operations/cause-v5-money-rules.md), tried by random walks over
// the fake Stellar and database of scripts/cause-v5-world.mts. The seeds are fixed, so a failing walk replays exactly. Stellar
// lands payments late or unseen, the RPC, Horizon and the database go down, and people tap twice and in two tabs.
import test from "node:test";
import assert from "node:assert/strict";
import { Networks, scValToNative, type Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { grossForArrival, MIN_WITHDRAW, withdrawSplit } from "../lib/cause-v5-money.ts";
import { code, control, DONOR, DONORS, GIVER, key, ORGANIZER, OWNER, report, sendAgain, sendIncomeAgain, sha256, USD, world, type Outcome, type World } from "./cause-v5-world.mts";

type Rng = (below: number) => number;
/** mulberry32. */
function generator(seed: number): Rng {
  let state = seed >>> 0;
  return below => {
    state = (state + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}
const pick = <T,>(rng: Rng, from: readonly T[]): T => from[rng(from.length)];
const OUTCOMES: readonly Outcome[] = ["ok", "ok", "ok", "landed-unseen", "late", "late", "lost", "failed", "refused"];
const landed = (w: World, hash: unknown) => w.chain.transactions.get(String(hash))?.status === "SUCCESS";

/** Something outside the app changes: a node or the database goes away or comes back, time passes, a late payment lands. */
function weather(w: World, rng: Rng): void {
  const { chain } = w;
  chain.step = pick(rng, OUTCOMES); chain.withdraw = pick(rng, OUTCOMES); chain.forward = pick(rng, OUTCOMES); chain.onward = pick(rng, OUTCOMES);
  // Most troubles are short.
  if (rng(5) < 2) { Object.assign(chain, { rpcDown: false, horizonDown: false, sponsorRefuses: false }); chain.broken.clear(); }
  switch (rng(12)) {
    case 0: chain.rpcDown = !chain.rpcDown; break;
    case 1: chain.horizonDown = !chain.horizonDown; break;
    case 2: chain.sponsorRefuses = !chain.sponsorRefuses; break;
    // Days later: what was on its way landed or not, the RPC no longer knows it, and Horizon may be away at that moment.
    case 3: if (rng(2)) while (w.landLate()); chain.now += 700_000n; chain.horizonDown = rng(2) === 0; break;
    case 4: chain.broken.clear(); if (rng(2)) chain.broken.add(`${pick(rng, ["cause_campaign_v2_operations", "cause_v5_withdrawals", "cause_v5_income_sends"])}:${pick(rng, ["insert", "update", "read"])}`); break;
    case 5: case 6: chain.now += BigInt(1 + rng(60)); break;
    case 7: chain.now += BigInt(100 + rng(200)); break;
    default: w.landLate();
  }
}
/** Every service answers again, soon or only after the RPC forgot it all, and nothing sent before can land any more. */
function calm(w: World, rng: Rng): void {
  Object.assign(w.chain, { rpcDown: false, horizonDown: false, sponsorRefuses: false, step: "ok", withdraw: "ok", forward: "ok", onward: "ok", late: [] });
  w.chain.broken.clear();
  w.chain.now += rng(2) ? 600n : 700_000n;
}

/** The app's records never say more, or less, than Stellar: `confirmed` landed, and `failed` never did and never will. */
function recordsAreTrue(w: World, at: string): void {
  for (const row of w.tables.cause_campaign_v2_operations) {
    if (row.status === "confirmed") assert.ok(landed(w, row.transaction_hash), `${at}: ${row.action} recorded, not on Stellar`);
    if (row.status === "failed") assert.ok(!landed(w, row.transaction_hash), `${at}: ${row.action} recorded as failed, and Stellar took it`);
    if (row.status !== "confirmed" || row.action !== "refund") continue;
    const { at: when, value } = w.chain.transactions.get(String(row.transaction_hash))!, receipt = row.receipt as Record<string, string>;
    const paid = scValToNative(value!) as Record<string, bigint>;
    assert.deepEqual([receipt.shareUnits, receipt.vaultUnits, receipt.salapiUnits, receipt.incomeUnits, receipt.payoutUnits],
      [paid.share, paid.vault_fee, paid.salapi_fee, paid.income, paid.payout].map(String), `${at}: the receipt is not what the contract paid`);
    assert.equal(Date.parse(String(row.confirmed_at)), when * 1000, `${at}: the receipt has another time than Stellar`);
  }
}

// ── A donor ──────────────────────────────────────────────────────────────────────────────────────────────────────

type Paid = { state: string; hash: string | null } | null;
type Answer = { ok: true; paid: Paid } | { ok: false; code: string };
type Shown = { state: string; hash?: string | null; receipt?: { hash: string } };
type Donor = { w: World; count: () => number; /** Everything this person wanted is paid: any more would be too much. */ settled: () => boolean;
  review: (tab: number) => Promise<{ ok: boolean; code?: string; intentId?: string }>;
  confirm: (intentId: string) => Promise<Answer>; cancel: (intentId: string) => Promise<{ ok: boolean }>; open: () => Promise<Answer>; seen: (hash: string) => Promise<unknown> };

const read = (value: Shown | null): Paid => value && { state: value.state, hash: value.receipt?.hash ?? value.hash ?? null };

function givingDonor(): Donor {
  const w = world({ owner: GIVER, address: DONOR.publicKey(), phase: "default" });
  const paid = (result: Awaited<ReturnType<typeof w.gifts.causeV5ConfirmGift>> | Awaited<ReturnType<typeof w.gifts.causeV5PendingGift>>): Answer =>
    result.ok ? { ok: true, paid: read(result.gift) } : !("code" in result) ? { ok: false, code: "balance" }
      : "gift" in result && result.gift ? { ok: true, paid: read(result.gift) } : { ok: false, code: result.code };
  return { w, count: () => w.chain.gifts.length, settled: () => w.chain.gifts.length > 0,
    // Two of the three tabs hold the same amount: reviewed in the same second, theirs is the very same transaction.
    review: tab => w.gifts.causeV5PrepareGift({ routeId: "v5-7", amountUsd: String(25 + (tab === 2 ? 0 : tab)), tipUsd: "2.50" }),
    confirm: async intentId => paid(await w.gifts.causeV5ConfirmGift(intentId, false)), cancel: w.gifts.causeV5CancelGift,
    open: async () => paid(await w.gifts.causeV5PendingGift("v5-7")), seen: hash => w.gifts.causeV5CheckGift(hash) };
}

function refundingDonor(): Donor {
  const w = world({ owner: GIVER, address: DONOR.publicKey(), phase: "default" }), { chain } = w;
  Object.assign(chain, { state: "Refunding", now: 1_900_000_000n + 61n * 86_400n, owed: { share: 40n * USD, income: 3n * USD } });
  return { w, count: () => chain.refunds.length, settled: () => chain.taken.share > 0n && (chain.state !== "Frozen" || chain.taken.income > 0n),
    review: () => w.refunds.causeV5PrepareRefund("v5-7"), cancel: w.refunds.causeV5CancelRefund, seen: async () => null,
    confirm: async intentId => { const result = await w.refunds.causeV5ConfirmRefund(intentId); return result.ok ? { ok: true, paid: read(result.refund) } : { ok: false, code: result.code }; },
    open: async () => { const result = await w.refunds.causeV5RefundStatus("v5-7"); return result.ok ? { ok: true, paid: read(result.last) } : { ok: false, code: result.code }; } };
}

const numberOf = (xdr: unknown) => BigInt((TransactionBuilder.fromXDR(String(xdr), Networks.TESTNET) as Transaction).sequence);

/**
 * Someone who wants to be paid, or to pay, once, in three tabs, and does what the app says: tap again after "nothing was
 * sent", look again after "checking", look at Activity when the app lost the thread, stop once it is confirmed. Answers get
 * lost on the way to the phone too. Whatever happens, no more lands than was wanted.
 */
async function onePaymentWanted(donor: Donor, seed: number): Promise<"paid" | "not paid"> {
  const { w } = donor, { chain } = w, rng = generator(seed);
  let reviews: string[] = [];
  /** What "nothing was sent" was said of, and what had landed before the taps of this step. */
  const refused = new Set<string>(), before = new Set<string>();
  const xdrOf = (intentId: string) => String(w.intents.get(intentId)!.transactionXdr), hashOf = (intentId: string) => sha256(xdrOf(intentId)).toString("hex");
  const rowOf = (hash: unknown) => w.tables.cause_campaign_v2_operations.find(row => row.transaction_hash === hash);
  const lost = () => rng(8) === 0;
  let done = false;
  const told = async (answer: Answer, intentId: string | null, at: string) => {
    if (answer.ok && answer.paid?.state === "confirmed") {
      const { hash } = answer.paid;
      assert.ok(landed(w, hash), `${at}: called confirmed, not on Stellar`);
      if (intentId) assert.ok(numberOf(rowOf(hash)!.transaction_xdr) >= numberOf(xdrOf(intentId)), `${at}: answered with a payment from before this review`);
      done = donor.settled();
      if (!lost()) await donor.seen(String(hash));
    }
    // Any other answer to Confirm than these reads "nothing was sent".
    const open = answer.ok ? answer.paid?.state !== "failed" : /_checking$/.test(answer.code);
    if (!intentId || open) return;
    // A review that expired, or was taken back, never sent anything: that is true of this tap, though another tab's identical
    // payment had landed by then. The next Review shows that one.
    // And while the app's own records can't be read, no tap is sent, and none can know what another tab sent.
    const unread = !answer.ok && answer.code === "unavailable" && chain.broken.has("cause_campaign_v2_operations:read");
    if (!unread && (answer.ok || !/^(expired|unsent)$/.test(answer.code) || !before.has(hashOf(intentId)))) refused.add(hashOf(intentId));
    // Told "nothing was sent", the next tap starts with a new review.
    reviews = reviews.filter(other => other !== intentId);
  };
  for (let step = 0; step < 45 && !done; step++) {
    const at = `seed ${seed}, step ${step}`, doing = rng(10);
    weather(w, rng);
    // Salapi stops the cause: what is left to take back grows by the held tips and fee, and nothing is cut any more.
    if (chain.state === "Refunding" && rng(25) === 0) Object.assign(chain, { state: "Frozen", frozenAt: chain.now });
    if (doing < 4) {
      const review = await donor.review(rng(3));
      if (lost()) continue; // "nothing was sent. Try again."
      if (review.ok) reviews.push(review.intentId!);
      else if (/_checking$|^nothing_to_refund$/.test(review.code ?? "")) { const open = await donor.open(); if (!lost()) await told(open, null, at); }
    } else if (doing < 8 && reviews.length) {
      // One tap, the same tap twice, or two tabs at once.
      const taps = [pick(rng, reviews.slice(-3)), ...(rng(2) ? [pick(rng, reviews.slice(-3))] : [])];
      // A payment already known to have failed is no news: an old tab says so whatever another tab does meanwhile.
      const old = new Set(w.tables.cause_campaign_v2_operations.filter(row => row.status === "failed").map(row => row.transaction_hash));
      // A later tap may still send the same transaction.
      for (const hash of taps.map(hashOf)) { refused.delete(hash); if (landed(w, hash)) before.add(hash); }
      const answers = await Promise.all(taps.map(intentId => donor.confirm(intentId)));
      for (const [tap, answer] of answers.entries()) {
        if (!lost()) { await told(answer, taps[tap], at); continue; }
        // The answer never came. A review that can still be cancelled was never sent; otherwise what is open is shown, or
        // "it may have gone through, check Activity".
        if ((await donor.cancel(taps[tap])).ok) { await told({ ok: false, code: "unsent" }, taps[tap], at); continue; }
        const open = await donor.open();
        if (open.ok && open.paid) await told(open, null, at); else done = true;
      }
      // An expired review says so at once: the next Review shows the payment that landed. So does one on an older number,
      // when the other tab's payment lands in the very instant of this tap.
      const older = (tap: number) => taps.some(other => numberOf(xdrOf(other)) > numberOf(xdrOf(taps[tap])));
      const again = answers.some((answer, tap) => !older(tap) && (answer.ok ? answer.paid?.state === "failed" && !old.has(hashOf(taps[tap])) : !/_checking$|^expired$/.test(answer.code)));
      const reachable = !chain.rpcDown && !chain.horizonDown && !chain.broken.size;
      assert.ok(done || !again || !reachable || !donor.settled(), `${at}: "nothing was sent, try again" to someone whose payment landed`);
    } else { const open = await donor.open(); if (!lost()) await told(open, null, at); }
    tooMuch(at);
    for (const hash of refused) assert.ok(!landed(w, hash), `${at}: "nothing was sent", and Stellar took it`);
    recordsAreTrue(w, at);
  }
  function tooMuch(at: string) { assert.ok(donor.count() <= (chain.state === "Frozen" ? 2 : 1), `${at}: paid ${donor.count()} times`); }
  while (w.landLate());
  tooMuch(`seed ${seed}, in the end`);
  for (const hash of refused) assert.ok(!landed(w, hash), `seed ${seed}: "nothing was sent", and Stellar took it later`);
  calm(w, rng);
  // The donor opens the cause again until it has nothing new to tell. Then every payment on Stellar is on record, and one that
  // stays open lost its number to one of them, so it can never land.
  for (let time = 0; time < 5; time++) {
    const last = await donor.open();
    assert.ok(last.ok && last.paid?.state !== "checking", `seed ${seed}: every outcome is known in the end`);
    if (last.ok && last.paid?.hash) await donor.seen(last.paid.hash);
  }
  const rows = w.tables.cause_campaign_v2_operations, confirmed = rows.filter(row => row.status === "confirmed");
  assert.equal(confirmed.length, donor.count(), `seed ${seed}: every payment on Stellar is on record, once`);
  for (const row of rows) assert.ok(row.status === "failed" || confirmed.some(other => numberOf(other.transaction_xdr) === numberOf(row.transaction_xdr)), `seed ${seed}: an outcome stays open`);
  recordsAreTrue(w, `seed ${seed}, end`);
  return donor.count() ? "paid" : "not paid";
}

for (const [name, donor] of [["gives", givingDonor], ["takes their money back", refundingDonor]] as const)
  test(`a donor who ${name} once, in any tabs and whatever Stellar does, never pays or is paid twice, and is never told wrong`, async () => {
    const ends: string[] = [];
    for (let seed = 1; seed <= 150; seed++) ends.push(await onePaymentWanted(donor(), seed));
    const paid = ends.filter(end => end === "paid").length;
    assert.ok(paid > 60 && paid < 150, `the walks end both ways: ${paid} of 150 paid`);
  });

// ── The organizer ────────────────────────────────────────────────────────────────────────────────────────────────

const PLACES = [11, 12].map(byte => ({ exchange: "other" as const, address: key(byte).publicKey(), memo: String(byte) }));
/** Where held money may go instead: one of theirs, or two nobody withdrew to. */
const ELSEWHERE = [...PLACES, ...[13, 14].map(byte => ({ exchange: "other" as const, address: key(byte).publicKey(), memo: String(byte) }))];
const FEE_BPS = 300, FIRST = grossForArrival(MIN_WITHDRAW, FEE_BPS);

const HOLD = 23 * 86_400;
const openReports = (w: World) => w.tables.cause_reports.filter(row => row.status === "received" || row.status === "under_review");
/** Somebody reports the cause, or the team moves a report on. */
function moderation(w: World, rng: Rng): void {
  const open = openReports(w);
  if (rng(20) === 0) { report(w); return; }
  const row = open.length ? pick(rng, open) : null;
  // A review ends soon; a report nobody has read yet may lie there for weeks.
  if (!row || rng(row.status === "under_review" ? 3 : 25)) return;
  row.status = row.status === "received" ? "under_review" : pick(rng, ["resolved", "no_action"]);
}
const routeForm = () => { const form = new FormData(); form.set("routeId", "v5-7"); return form; };

/** What must hold after every step of a cause's life. */
function organizerRules(w: World, at: string, frozenForwards: number | null): void {
  const { chain } = w, rows = w.rows(), sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);
  assert.ok(chain.withdrawn <= chain.donated, `${at}: withdrew more than was given`);
  const out = rows.filter(row => landed(w, row.withdraw_hash));
  assert.equal(sum(out.map(row => BigInt(String(row.gross_units)))), chain.withdrawn, `${at}: every withdrawal is on record, once`);
  for (const row of rows) {
    const split = withdrawSplit(BigInt(String(row.gross_units)), FEE_BPS);
    assert.equal(split.vault + split.salapi + split.organizer + split.toCause, BigInt(String(row.gross_units)), `${at}: the parts are the whole`);
    assert.equal(BigInt(String(row.arrive_units)), split.toCause, `${at}: the exchange gets what the cause wallet got`);
    const payments = chain.paidFor.filter(id => id === row.id).length;
    assert.ok(payments <= 1, `${at}: one withdrawal paid the exchange ${payments} times`);
    if (row.status === "forwarded") assert.equal(payments, 1, `${at}: called sent, and it was not`);
    if (row.status === "held") assert.equal(payments, 0, `${at}: offered to send again, and it was sent`);
    if (row.status === "not_withdrawn") assert.ok(!landed(w, row.withdraw_hash) && payments === 0, `${at}: called failed, and it went out`);
    if (payments) assert.ok(landed(w, row.withdraw_hash), `${at}: paid from money that never left the cause`);
  }
  for (const [turn, { to, memo }] of chain.exchangePayments.entries()) {
    const row = rows.find(({ id }) => id === chain.paidFor[turn])!;
    assert.deepEqual([to, memo], [row.destination, row.memo], `${at}: the exchange payment went to another address than the one on record`);
  }
  const received = sum(out.map(row => BigInt(String(row.arrive_units))));
  const paid = sum(chain.exchangePayments.map(payment => BigInt(payment.amount.replace(".", ""))));
  assert.ok(paid <= received, `${at}: the cause wallet paid more than it got`);
  // The fee and the tips: out of what was held, once, and only what a proof unlocked.
  assert.equal(sum(chain.incomePayments), chain.claimed, `${at}: a claim paid twice`);
  assert.ok(rows.filter(row => ["withdrawing", "held", "forwarding"].includes(String(row.status))).length <= 1, `${at}: two withdrawals open`);
  for (const place of ELSEWHERE) {
    const theirs = out.filter(row => row.destination === place.address), seen = theirs.some(row => row.seen_at);
    // Held money the organizer sent somewhere else goes whole (Ariq, 24 Dec 2026), and is still the only payment there.
    if (!seen && theirs.length) assert.ok(theirs.length === 1 && (BigInt(String(theirs[0].gross_units)) <= FIRST || (theirs[0].earlier_addresses as unknown[]).length > 0),
      `${at}: more than the first small payment to an address nobody confirmed`);
  }
  // On its way to the exchange: each claim once, whole, to a place its organizer saw money arrive at, out of Personal alone.
  for (const row of w.sends()) {
    const payments = chain.sentOn.filter(({ id }) => id === row.id), claimed = landed(w, row.claim_hash);
    assert.ok(payments.length <= 1, `${at}: one claim paid the exchange ${payments.length} times`);
    if (row.status === "sent") assert.equal(payments.length, 1, `${at}: fee and tips called sent, and they were not`);
    if (["held", "kept", "not_claimed"].includes(String(row.status))) assert.equal(payments.length, 0, `${at}: "${row.status}", and it was sent`);
    assert.ok(row.status === "claiming" || claimed === (row.status !== "not_claimed"), `${at}: "${row.status}" is not what became of the claim`);
    if (row.amount_units !== null) assert.equal(BigInt(String(row.amount_units)), scValToNative(chain.transactions.get(String(row.claim_hash))!.value!), `${at}: another amount than the claim paid`);
    for (const { amount, to, memo } of payments) {
      assert.deepEqual([BigInt(amount.replace(".", "")), to, memo], [BigInt(String(row.amount_units)), row.destination, row.memo], `${at}: another payment than the one on record`);
      assert.ok(rows.some(other => other.seen_at && other.destination === to && other.memo === memo), `${at}: fee and tips sent where nobody saw money arrive`);
    }
  }
  assert.ok(w.sends().filter(row => ["claiming", "held", "sending"].includes(String(row.status))).length <= 1, `${at}: two sends open`);
  if (frozenForwards !== null) assert.equal(chain.forwards.length + chain.onwards.length, frozenForwards, `${at}: a frozen cause's money was sent on`);
  recordsAreTrue(w, at);
}

test("an organizer who taps anything, twice, at any time: no withdrawal, fee or exchange payment goes out twice or past what is there", async () => {
  const seen = { payments: 0, claims: 0, resent: 0, frozen: 0, reviewed: 0, paused: 0, photosHeld: 0, photosFree: 0, moved: 0, movedWhole: 0, sentOn: 0, sentOnAgain: 0, kept: 0 };
  for (let seed = 1; seed <= 240; seed++) {
    const rng = generator(seed * 7919), w = world({ donated: BigInt(20 + rng(200)) * USD + BigInt(rng(10_000_000)) }), { chain, actions } = w;
    const reviews: string[] = [], moves: string[] = [], shares: string[] = [], sends: string[] = [], resends: string[] = [], onAgain: string[] = [];
    let frozenForwards: number | null = null, spent = 0n;
    const twice = async (run: () => Promise<unknown>) => { await Promise.all(rng(3) ? [run()] : [run(), run()]); };
    const newest = () => String(w.rows().at(-1)?.id ?? "none"), newestSend = () => String(w.sends().at(-1)?.id ?? "none");
    if (seed % 4 < 2) { // Half of the causes start with an address their organizer saw money arrive at.
      const review = await actions.causeV5PrepareWithdraw({ routeId: "v5-7", ...PLACES[0], grossUnits: FIRST.toString(), note: "" });
      assert.ok(review.ok);
      await actions.causeV5ConfirmWithdraw(review.intentId);
      await actions.causeV5MarkSeen(newest());
    }
    for (let step = 0; step < 80; step++) {
      weather(w, rng);
      if (seed % 2 === 0) moderation(w, rng); // Half of the causes are never reported.
      // An admin holds every third cause for a while.
      const paused = seed % 3 === 0 && step >= 25 && step < 40;
      if (seed % 3 === 0 && (step === 25 || step === 40)) control(w, paused ? "hold" : "release");
      const claims = chain.stepSubmits;
      const at = `seed ${seed}, step ${step}`, reviewing = openReports(w).some(row => row.status === "under_review");
      const out = chain.withdrawSubmits + chain.forwards.length + chain.onwards.length, reviewed = reviews.length + moves.length + sends.length + resends.length + onAgain.length;
      const onwards = chain.onwards.length;
      const doing = w.rows().at(-1)?.status === "held" && rng(2) === 0 ? 25 : ["claiming", "sending", "held"].includes(String(w.sends().at(-1)?.status)) && rng(3) === 0 ? 28 : rng(30);
      if (doing < 5) {
        const gross = pick(rng, [FIRST, FIRST, chain.donated - chain.withdrawn, chain.donated, BigInt(16 + rng(60)) * USD]);
        const review = await actions.causeV5PrepareWithdraw({ routeId: "v5-7", ...pick(rng, PLACES), grossUnits: gross.toString(), note: "Books" });
        if (review.ok) reviews.push(review.intentId);
      } else if (doing < 10 && reviews.length) {
        const tabs = [pick(rng, reviews.slice(-3)), pick(rng, reviews.slice(-3))];
        await Promise.all((rng(2) ? tabs : tabs.slice(1)).map(intentId => actions.causeV5ConfirmWithdraw(intentId)));
      } else if (doing < 13) {
        // Its Confirm may be of an older review, from a tab left open.
        const again = await actions.causeV5PrepareSendAgain(newest());
        if (again.ok) resends.push(again.intentId);
        await twice(() => actions.causeV5ConfirmSendAgain(resends.at(-1 - +(rng(4) === 0)) ?? "none"));
      } else if (doing < 15) await twice(() => actions.causeV5Reconcile("v5-7"));
      else if (doing < 17) await actions.causeV5MarkSeen(newest());
      else if (doing < 20) {
        // A gift with a tip, or a proof posted from another device.
        if (rng(2)) { chain.donated += 5n * USD; chain.income += BigInt(rng(5_000_000)); }
        else if (chain.withdrawn > chain.proven && chain.state !== "Frozen") {
          chain.proofs.push({ hash: sha256(`${seed}/${step}`).toString("hex"), at: chain.now });
          Object.assign(chain, { claimable: chain.claimable + chain.income, income: 0n, proven: chain.withdrawn });
        }
      } else if (doing < 22) {
        const share = await actions.causeV5PrepareShare("v5-7");
        if (share.ok) shares.push(share.intentId);
        if (shares.length) await twice(() => actions.causeV5ConfirmShare(pick(rng, shares.slice(-2))));
      } else if (doing < 24) {
        // Without a photo: "invalid_photos" is the answer of a cause that takes a proof now.
        const answer = await code(actions.causeV5PrepareProof(routeForm()));
        // The oldest report still open counts: a newer one never starts the days over.
        const oldest = Math.min(...openReports(w).map(row => Date.parse(String(row.created_at)) / 1000)), held = oldest + HOLD > Number(chain.now) && oldest !== Infinity;
        if (answer === "open_report") { assert.ok(held, `${at}: photos held past day 23, or by no report`); seen.photosHeld++; }
        if (answer === "invalid_photos") { assert.ok(!held, `${at}: photos taken while an open report holds them`); seen.photosFree++; }
      } else if (doing > 28) {
        // Something else from the same Personal wallet, in the same moment: it takes the next number and some of the money.
        const part = BigInt(rng(Number(chain.personal / 2n) + 1));
        chain.personal -= part; spent += part;
        chain.sequences.set(w.viewer.address, (chain.sequences.get(w.viewer.address) ?? 9n) + 1n);
      } else if (doing > 27) {
        const again = await actions.causeV5PrepareIncomeAgain(newestSend());
        if (again.ok) onAgain.push(again.intentId);
        await twice(() => rng(6) ? actions.causeV5ConfirmIncomeAgain(onAgain.at(-1 - +(rng(4) === 0)) ?? "none") : actions.causeV5KeepIncome(newestSend()));
      } else if (doing > 25) {
        const send = await actions.causeV5PrepareIncomeSend("v5-7");
        if (send.ok) sends.push(send.intentId);
        // In two tabs, or with Move to Personal in the other one.
        await Promise.all([...sends.slice(-1 - rng(2)).map(intentId => actions.causeV5ConfirmIncomeSend(intentId)), ...(shares.length && !rng(4) ? [actions.causeV5ConfirmShare(shares.at(-1)!)] : [])]);
      } else if (doing > 24) {
        // Another address for money that waits in the cause wallet, sometimes in two tabs, or while Send again is tapped too.
        const move = await actions.causeV5PrepareAddress({ withdrawalId: newest(), ...pick(rng, ELSEWHERE) });
        if (move.ok) moves.push(move.intentId);
        const taps = moves.length ? [pick(rng, moves.slice(-3)), pick(rng, moves.slice(-3))].slice(rng(2)) : [];
        await Promise.all([...taps.map(intentId => actions.causeV5ConfirmAddress(intentId)), ...(taps.length && rng(3) === 0 ? [sendAgain(w)] : [])]);
      } else if (step > 40 && frozenForwards === null && rng(3) === 0) {
        Object.assign(chain, { state: "Frozen", frozenAt: chain.now });
        frozenForwards = chain.forwards.length + chain.onwards.length; seen.frozen++;
      }
      if (paused) { assert.equal(chain.stepSubmits, claims, `${at}: fee and tips claimed while an admin holds the cause`); seen.paused++; }
      if (reviewing || paused) {
        assert.deepEqual([chain.withdrawSubmits + chain.forwards.length + chain.onwards.length, reviews.length + moves.length + sends.length + resends.length + onAgain.length], [out, reviewed], `${at}: money was reviewed or sent while the team reviews a report or holds the cause`);
        if (doing < 13 || doing > 24) seen.reviewed++;
      }
      organizerRules(w, at, frozenForwards);
      for (const { operations: [payment], memo } of chain.onwards.slice(onwards)) {
        const last = w.rows().filter(row => row.status !== "not_withdrawn").at(-1)!;
        assert.ok(payment.type === "payment" && last.status === "forwarded" && last.destination === payment.destination && last.memo === String(memo.value ?? ""),
          `${at}: fee and tips sent elsewhere than where the last withdrawal arrived`);
      }
      const onward = chain.sentOn.reduce((sum, payment) => sum + BigInt(payment.amount.replace(".", "")), 0n);
      assert.equal(chain.personal + onward + spent, chain.claimed, `${at}: every claim is in Personal, at the exchange or spent, and in one place only`);
    }
    while (w.landLate());
    organizerRules(w, `seed ${seed}, landed`, frozenForwards);
    calm(w, rng);
    // The team closes every report: nothing stays behind because of one.
    for (const row of openReports(w)) row.status = "no_action";
    await actions.causeV5Reconcile("v5-7");
    if (frozenForwards === null && w.rows().at(-1)?.status === "held") await sendAgain(w);
    if (w.sends().at(-1)?.status === "held") {
      await sendIncomeAgain(w);
      if (w.sends().at(-1)?.status === "held") await actions.causeV5KeepIncome(newestSend());
    }
    organizerRules(w, `seed ${seed}, end`, frozenForwards);
    // One stays open only when another payment took its number and nobody can say any more what became of it.
    for (const row of w.sends()) assert.ok(["sent", "kept", "not_claimed"].includes(String(row.status)) || row.status === "sending" && !landed(w, row.forward_hash)
      && chain.sequences.get(w.viewer.address)! >= BigInt(String(row.forward_sequence)), `seed ${seed}: fee and tips stay ${row.status}`);
    seen.sentOn += chain.sentOn.length; seen.sentOnAgain += w.sends().filter(row => Number(row.forward_attempts) > 1).length; seen.kept += w.sends().filter(row => row.status === "kept").length;
    if (frozenForwards === null) {
      const open = w.rows().filter(row => !["forwarded", "not_withdrawn"].includes(String(row.status)));
      assert.deepEqual(open, [], `seed ${seed}: once every service answers, all the money that left the cause reached the exchange`);
    }
    seen.payments += chain.exchangePayments.length; seen.claims += chain.incomePayments.length;
    const moved = w.rows().filter(row => (row.earlier_addresses as unknown[]).length > 0);
    seen.moved += moved.length; seen.movedWhole += moved.filter(row => BigInt(String(row.gross_units)) > FIRST).length;
    seen.resent += w.rows().filter(row => Number(row.forward_attempts) > 1).length;
  }
  assert.ok(seen.payments > 60 && seen.claims > 20 && seen.resent > 15 && seen.frozen > 10 && seen.reviewed > 100 && seen.paused > 100 && seen.photosHeld > 10 && seen.photosFree > 10 && seen.moved > 15 && seen.movedWhole > 2
    && seen.sentOn > 15 && seen.sentOnAgain > 3 && seen.kept > 3, `the walks reach every part: ${JSON.stringify(seen)}`);
});

// ── The donors of a stopped cause ────────────────────────────────────────────────────────────────────────────────

test("donors of a stopped cause who tap anything, twice, at any time: each gets their part once, and nothing goes to the exchange", async () => {
  const seen = { paid: 0, again: 0, arrived: 0, lastWaited: 0 }, addresses = DONORS.map(donor => donor.publicKey()), organizer = ORGANIZER.publicKey();
  for (let seed = 1; seed <= 200; seed++) {
    const rng = generator(seed * 6007), w = world({ phase: "default", donated: 0n }), { chain } = w, parts = () => w.tables.cause_v5_returns;
    const as = (address: string) => { w.viewer.address = address; w.viewer.ownerId = address === organizer ? OWNER : GIVER; };
    // Three gifts of any size, the last one sometimes after the withdrawal. What became of the exchange payment is unknown.
    const gave = addresses.map(() => 10 + rng(90)), lateDonor = rng(2) === 0;
    const give = async (donor: number) => {
      as(addresses[donor]);
      const gift = await w.gifts.causeV5PrepareGift({ routeId: "v5-7", amountUsd: String(gave[donor]), tipUsd: "0" });
      assert.ok(gift.ok && (await w.gifts.causeV5ConfirmGift(gift.intentId, false)).ok);
    };
    await give(0); await give(1); if (!lateDonor) await give(2);
    as(organizer);
    chain.forward = pick(rng, ["failed", "refused", "lost", "late"]);
    const review = await w.actions.causeV5PrepareWithdraw({ routeId: "v5-7", ...PLACES[0], grossUnits: FIRST.toString(), note: "" });
    assert.ok(review.ok);
    await w.actions.causeV5ConfirmWithdraw(review.intentId);
    if (lateDonor) await give(2);
    Object.assign(chain, { state: "Frozen", frozenAt: chain.now });
    chain.now += BigInt(rng(60));
    const sent = chain.forwards.length, [taken] = w.rows(), arrive = BigInt(String(taken.arrive_units));
    /** What must hold after every step. */
    const rules = (at: string) => {
      assert.equal(chain.forwards.length, sent, `${at}: a stopped cause's money was sent to the exchange`);
      if (chain.exchangePayments.length) assert.equal(chain.returned.length, 0, `${at}: the money went to the exchange and to donors`);
      const rows = parts(), landedParts = chain.returned.map(payment => payment.id);
      assert.equal(new Set(landedParts).size, landedParts.length, `${at}: a part was paid twice`);
      if (rows.length) assert.equal(rows.reduce((total, row) => total + BigInt(String(row.units)), 0n), arrive, `${at}: the parts are the money`);
      for (const { id, to, amount } of chain.returned) {
        const row = rows.find(part => part.id === id)!;
        assert.deepEqual([to, amount.replace(".", "").replace(/^0+/, "")], [row.wallet_address, row.units], `${at}: another payment than the saved part`);
        assert.notEqual(row.status, "waiting", `${at}: offered again, and it was paid`);
      }
      for (const row of rows) if (row.status === "paid") assert.ok(landedParts.includes(String(row.id)), `${at}: called paid, and it was not`);
      if (lateDonor) assert.ok(!rows.some(row => row.wallet_address === addresses[2]), `${at}: a part for a gift made after the withdrawal`);
    };
    const told = async (answer: Promise<{ ok: boolean; code?: string; back?: unknown }>, address: string, at: string) => {
      const { ok, back } = await answer, state = ok && back && back !== "unavailable" ? (back as { state: string }).state : null;
      if (state === "confirmed") assert.ok(chain.returned.some(payment => payment.to === address), `${at}: told it is back in their wallet, and it is not`);
      if (state === "waiting") assert.ok(!chain.returned.some(payment => payment.to === address), `${at}: offered what was paid`);
    };
    for (let step = 0; step < 40; step++) {
      weather(w, rng);
      chain.giveBack = pick(rng, OUTCOMES);
      if (rng(12) === 0) chain.broken.add(`cause_v5_returns:${pick(rng, ["insert", "update", "read"])}`);
      const at = `seed ${seed}, step ${step}`, doing = rng(10), address = pick(rng, addresses);
      if (doing < 6) {
        // Taps from one or two donors, or from two tabs of one, in the same moment.
        const taps = [address, ...(rng(2) ? [pick(rng, addresses)] : [])];
        await Promise.all(taps.map(who => { as(who); return told(w.refunds.causeV5TakeReturn("v5-7"), who, at); }));
      } else if (doing < 8) { as(address); await told(w.refunds.causeV5RefundStatus("v5-7"), address, at); }
      else {
        // The organizer keeps trying too.
        as(organizer);
        await sendAgain(w, String(taken.id));
        await w.actions.causeV5Reconcile("v5-7");
      }
      rules(at);
    }
    while (w.landLate());
    rules(`seed ${seed}, landed`);
    calm(w, rng); chain.giveBack = "ok"; chain.now += 400n;
    for (const address of [...addresses, ...addresses]) { as(address); await w.refunds.causeV5TakeReturn("v5-7"); }
    rules(`seed ${seed}, end`);
    if (chain.exchangePayments.length) { seen.arrived++; assert.equal(parts().length, 0); continue; }
    // Once every service answers, everybody has theirs and nothing is left in the cause wallet.
    const total = BigInt(gave[0] + gave[1] + (lateDonor ? 0 : gave[2]));
    assert.deepEqual(parts().map(row => row.status), addresses.slice(0, lateDonor ? 2 : 3).map(() => "paid"), `seed ${seed}: everybody is paid in the end`);
    for (const [donor, address] of addresses.slice(0, lateDonor ? 2 : 3).entries()) {
      const got = BigInt(String(parts().find(row => row.wallet_address === address)!.units)) * total - arrive * BigInt(gave[donor]);
      assert.ok(got > -total && got < total, `seed ${seed}: donor ${donor} is a unit or more away from their share`);
    }
    seen.paid++; seen.again += parts().filter(row => Number(row.attempts) > 1).length;
    if (lateDonor) seen.lastWaited++;
  }
  assert.ok(seen.paid > 100 && seen.again > 50 && seen.arrived > 10 && seen.lastWaited > 40, `the walks reach every part: ${JSON.stringify(seen)}`);
});
