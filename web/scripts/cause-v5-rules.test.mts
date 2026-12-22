// The money rules of Cause v5 that the server must keep (docs/operations/cause-v5-money-rules.md), tried by random walks over
// the fake Stellar and database of scripts/cause-v5-world.mts. The seeds are fixed, so a failing walk replays exactly. Stellar
// lands payments late or unseen, the RPC, Horizon and the database go down, and people tap twice and in two tabs.
import test from "node:test";
import assert from "node:assert/strict";
import { grossForArrival, MIN_WITHDRAW, withdrawSplit } from "../lib/cause-v5-money.ts";
import { DONOR, GIVER, key, sha256, USD, world, type Outcome, type World } from "./cause-v5-world.mts";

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
  chain.step = pick(rng, OUTCOMES); chain.withdraw = pick(rng, OUTCOMES); chain.forward = pick(rng, OUTCOMES);
  // Most troubles are short.
  if (rng(5) < 2) { Object.assign(chain, { rpcDown: false, horizonDown: false, sponsorRefuses: false, forgets: "none" }); chain.broken.clear(); }
  switch (rng(12)) {
    case 0: chain.rpcDown = !chain.rpcDown; break;
    case 1: chain.horizonDown = !chain.horizonDown; break;
    case 2: chain.sponsorRefuses = !chain.sponsorRefuses; break;
    // Days later: what was on its way landed or not, the RPC no longer knows it, and Horizon may be away at that moment.
    case 3: if (rng(2)) while (w.landLate()); chain.forgets = pick(rng, ["payments", "all"]); chain.now += 700_000n; chain.horizonDown = rng(2) === 0; break;
    case 4: chain.broken.clear(); if (rng(2)) chain.broken.add(`${pick(rng, ["cause_campaign_v2_operations", "cause_v5_withdrawals"])}:${pick(rng, ["insert", "update", "read"])}`); break;
    case 5: case 6: chain.now += BigInt(1 + rng(60)); break;
    case 7: chain.now += BigInt(100 + rng(200)); break;
    default: w.landLate();
  }
}
/** Every service answers again, and nothing sent before can land any more. */
function calm(w: World): void {
  Object.assign(w.chain, { rpcDown: false, horizonDown: false, sponsorRefuses: false, forgets: "none", step: "ok", withdraw: "ok", forward: "ok", late: [] });
  w.chain.broken.clear();
  w.chain.now += 600n;
}

/** The app's records never say more, or less, than Stellar: `confirmed` landed, and `failed` never did and never will. */
function recordsAreTrue(w: World, at: string): void {
  for (const row of w.tables.cause_campaign_v2_operations) {
    if (row.status === "confirmed") assert.ok(landed(w, row.transaction_hash), `${at}: ${row.action} recorded, not on Stellar`);
    if (row.status === "failed") assert.ok(!landed(w, row.transaction_hash), `${at}: ${row.action} recorded as failed, and Stellar took it`);
  }
}

// ── A donor ──────────────────────────────────────────────────────────────────────────────────────────────────────

type Answer = { ok: true; paid: { state: string; hash: string | null } | null } | { ok: false; code: string };
type Shown = { state: string; hash?: string | null; receipt?: { hash: string } };
type Donor = { w: World; count: () => number; review: (tab: number) => Promise<{ ok: boolean; code?: string; intentId?: string; gift?: Shown }>;
  confirm: (intentId: string) => Promise<Answer>; open: () => Promise<Answer> };

const read = (value: Shown | null) =>
  value && { state: value.state, hash: value.receipt?.hash ?? value.hash ?? null };

function givingDonor(): Donor {
  const w = world({ owner: GIVER, address: DONOR.publicKey(), phase: "default" });
  const paid = (result: Awaited<ReturnType<typeof w.gifts.causeV5ConfirmGift>> | Awaited<ReturnType<typeof w.gifts.causeV5PendingGift>>): Answer =>
    result.ok ? { ok: true, paid: read(result.gift) } : { ok: false, code: "code" in result ? result.code : "balance" };
  return { w, count: () => w.chain.gifts.length,
    // Every tab has its own amount, so two gifts are never mistaken for one.
    review: tab => w.gifts.causeV5PrepareGift({ routeId: "v5-7", amountUsd: String(25 + (tab === 2 ? 0 : tab)), tipUsd: "2.50" }),
    confirm: async intentId => paid(await w.gifts.causeV5ConfirmGift(intentId, false)), open: async () => paid(await w.gifts.causeV5PendingGift("v5-7")) };
}

function refundingDonor(): Donor {
  const w = world({ owner: GIVER, address: DONOR.publicKey(), phase: "default" });
  Object.assign(w.chain, { state: "Refunding", now: 1_900_000_000n + 61n * 86_400n, owed: { share: 40n * USD, income: 0n } });
  return { w, count: () => w.chain.refunds.length, review: () => w.refunds.causeV5PrepareRefund("v5-7"),
    confirm: async intentId => { const result = await w.refunds.causeV5ConfirmRefund(intentId); return result.ok ? { ok: true, paid: read(result.refund) } : { ok: false, code: result.code }; },
    open: async () => { const result = await w.refunds.causeV5RefundStatus("v5-7"); return result.ok ? { ok: true, paid: read(result.last) } : { ok: false, code: result.code }; } };
}

/**
 * Someone who wants one payment, in three tabs, and does what the app says: tap again after "nothing was sent", look again
 * after "checking", stop once it is confirmed. Whatever Stellar does meanwhile, one payment lands at most.
 */
async function onePaymentWanted(donor: Donor, seed: number): Promise<"paid" | "not paid"> {
  const { w } = donor, { chain } = w, rng = generator(seed);
  let reviews: string[] = [];
  /** What "nothing was sent" was said of, and what had landed before the taps of this step. */
  const refused = new Set<string>(), before = new Set<string>();
  const hashOf = (intentId: string) => sha256(String(w.intents.get(intentId)!.transactionXdr)).toString("hex");
  let done = false;
  const told = (answer: Answer, intentId: string | null, at: string) => {
    if (answer.ok && answer.paid?.state === "confirmed") { assert.ok(landed(w, answer.paid.hash), `${at}: called confirmed, not on Stellar`); done = true; }
    // Any other answer to Confirm than these reads "nothing was sent".
    const open = answer.ok ? answer.paid?.state !== "failed" : /_checking$/.test(answer.code);
    if (!intentId || open) return;
    if (!before.has(hashOf(intentId))) refused.add(hashOf(intentId));
    // Told "nothing was sent", the next tap starts with a new review.
    reviews = reviews.filter(other => other !== intentId);
  };
  for (let step = 0; step < 45 && !done; step++) {
    const at = `seed ${seed}, step ${step}`, doing = rng(10);
    weather(w, rng);
    if (doing < 4) {
      const review = await donor.review(rng(3));
      if (review.ok) reviews.push(review.intentId!);
      else if (review.gift) told({ ok: true, paid: read(review.gift) }, null, at);
      else if (/_checking$|^nothing_to_refund$/.test(review.code ?? "")) told(await donor.open(), null, at);
    } else if (doing < 8 && reviews.length) {
      // One tap, the same tap twice, or two tabs at once.
      const taps = [pick(rng, reviews.slice(-3)), ...(rng(2) ? [pick(rng, reviews.slice(-3))] : [])];
      // Reviewed in the same second, two tabs hold the very same transaction: a later tap may still send it.
      for (const hash of taps.map(hashOf)) { refused.delete(hash); if (landed(w, hash)) before.add(hash); }
      const answers = await Promise.all(taps.map(intentId => donor.confirm(intentId)));
      answers.forEach((answer, tap) => { told(answer, taps[tap], at); });
      // An expired review says so at once: the next Review shows the payment that landed.
      const again = answers.some(answer => answer.ok ? answer.paid?.state === "failed" : !/_checking$|^expired$/.test(answer.code));
      const reachable = !chain.rpcDown && !chain.horizonDown && !chain.broken.size && chain.forgets === "none";
      assert.ok(done || !again || !reachable || donor.count() === 0, `${at}: "nothing was sent, try again" to someone whose payment landed`);
    } else told(await donor.open(), null, at);
    assert.ok(donor.count() <= 1, `${at}: paid ${donor.count()} times`);
    for (const hash of refused) assert.ok(!landed(w, hash), `${at}: "nothing was sent", and Stellar took it`);
    recordsAreTrue(w, at);
  }
  while (w.landLate());
  assert.ok(donor.count() <= 1, `seed ${seed}: paid ${donor.count()} times in the end`);
  for (const hash of refused) assert.ok(!landed(w, hash), `seed ${seed}: "nothing was sent", and Stellar took it later`);
  calm(w);
  const last = await donor.open();
  assert.ok(last.ok && last.paid?.state !== "checking", `seed ${seed}: every outcome is known in the end`);
  recordsAreTrue(w, `seed ${seed}, end`);
  const rows = w.tables.cause_campaign_v2_operations.filter(row => row.status === "confirmed");
  assert.equal(rows.length, donor.count(), `seed ${seed}: what Stellar took is recorded once`);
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
const FEE_BPS = 300, FIRST = grossForArrival(MIN_WITHDRAW, FEE_BPS);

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
  const received = sum(out.map(row => BigInt(String(row.arrive_units))));
  const paid = sum(chain.exchangePayments.map(payment => BigInt(payment.amount.replace(".", ""))));
  assert.ok(paid <= received, `${at}: the cause wallet paid more than it got`);
  // The fee and the tips: out of what was held, once, and only what a proof unlocked.
  assert.equal(sum(chain.incomePayments), chain.claimed, `${at}: a claim paid twice`);
  assert.ok(rows.filter(row => ["withdrawing", "held", "forwarding"].includes(String(row.status))).length <= 1, `${at}: two withdrawals open`);
  for (const place of PLACES) {
    const theirs = out.filter(row => row.destination === place.address), seen = theirs.some(row => row.seen_at);
    if (!seen && theirs.length) assert.ok(theirs.length === 1 && theirs[0].gross_units === FIRST.toString()
      || BigInt(String(theirs[0].gross_units)) === chain.donated, `${at}: more than the first small payment to an address nobody confirmed`);
  }
  if (frozenForwards !== null) assert.equal(chain.forwards.length, frozenForwards, `${at}: a frozen cause's money was sent on`);
  recordsAreTrue(w, at);
}

test("an organizer who taps anything, twice, at any time: no withdrawal, fee or exchange payment goes out twice or past what is there", async () => {
  const seen = { payments: 0, claims: 0, resent: 0, frozen: 0 };
  for (let seed = 1; seed <= 120; seed++) {
    const rng = generator(seed * 7919), w = world({ donated: BigInt(20 + rng(200)) * USD + BigInt(rng(10_000_000)) }), { chain, actions } = w;
    const reviews: string[] = [], shares: string[] = [];
    let frozenForwards: number | null = null;
    const twice = async (run: () => Promise<unknown>) => { await Promise.all(rng(3) ? [run()] : [run(), run()]); };
    const newest = () => String(w.rows().at(-1)?.id ?? "none");
    for (let step = 0; step < 80; step++) {
      weather(w, rng);
      const doing = rng(23);
      if (doing < 5) {
        const gross = pick(rng, [FIRST, FIRST, chain.donated - chain.withdrawn, chain.donated, BigInt(16 + rng(60)) * USD]);
        const review = await actions.causeV5PrepareWithdraw({ routeId: "v5-7", ...pick(rng, PLACES), grossUnits: gross.toString(), note: "Books" });
        if (review.ok) reviews.push(review.intentId);
      } else if (doing < 10 && reviews.length) {
        const tabs = [pick(rng, reviews.slice(-3)), pick(rng, reviews.slice(-3))];
        await Promise.all((rng(2) ? tabs : tabs.slice(1)).map(intentId => actions.causeV5ConfirmWithdraw(intentId)));
      } else if (doing < 13) await twice(() => actions.causeV5SendAgain(newest()));
      else if (doing < 15) await twice(() => actions.causeV5Reconcile("v5-7"));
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
      } else if (step > 40 && frozenForwards === null && rng(3) === 0) {
        Object.assign(chain, { state: "Frozen", frozenAt: chain.now });
        frozenForwards = chain.forwards.length; seen.frozen++;
      }
      organizerRules(w, `seed ${seed}, step ${step}`, frozenForwards);
    }
    while (w.landLate());
    organizerRules(w, `seed ${seed}, landed`, frozenForwards);
    calm(w);
    await actions.causeV5Reconcile("v5-7");
    if (frozenForwards === null && w.rows().at(-1)?.status === "held") await actions.causeV5SendAgain(newest());
    organizerRules(w, `seed ${seed}, end`, frozenForwards);
    if (frozenForwards === null) {
      const open = w.rows().filter(row => !["forwarded", "not_withdrawn"].includes(String(row.status)));
      assert.deepEqual(open, [], `seed ${seed}: once every service answers, all the money that left the cause reached the exchange`);
    }
    seen.payments += chain.exchangePayments.length; seen.claims += chain.incomePayments.length;
    seen.resent += w.rows().filter(row => Number(row.forward_attempts) > 1).length;
  }
  assert.ok(seen.payments > 60 && seen.claims > 20 && seen.resent > 15 && seen.frozen > 10, `the walks reach every part: ${JSON.stringify(seen)}`);
});
