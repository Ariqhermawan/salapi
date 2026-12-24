// What a Cause v5's donors and its organizer hear in the Inbox and the feeds, over the fake Stellar and database of
// scripts/cause-v5-world.mts, with the real withdrawals and proofs.
import test from "node:test";
import assert from "node:assert/strict";
import { FIRST_WITHDRAWAL_NOTE } from "../lib/cause-v5-withdrawal.ts";
import { DONOR, GIVER, ORGANIZER, OWNER, STRANGER, TO, review, withdraw, world, type Row, type Setup, type World } from "./cause-v5-world.mts";
import { IDS } from "./usdc-registry-fixture.mts";

const donor = { ownerId: GIVER, address: DONOR.publicKey() }, organizer = { ownerId: OWNER, address: ORGANIZER.publicKey() };
const iso = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString();
const readers = (w: World) => {
  const gifts = w.load<typeof import("../lib/server/causeV5Gifts.ts")>("lib/server/causeV5Gifts.ts");
  const news = w.load<typeof import("../lib/server/causeV5News.ts")>("lib/server/causeV5News.ts");
  return { given: (who = donor) => news.givenCauseNotices(who.address, gifts.givenCauses(who)), own: (who = organizer) => news.ownCauseNotices(who), feed: news.causeV5Activity };
};
/** A gift this donor made in Salapi, at the chain's time now, which the contract holds unless it never landed. */
function gave(w: World, extra: Row = {}) {
  w.tables.cause_campaign_v2_operations.push({ operation_id: `gift-${w.tables.cause_campaign_v2_operations.length}`, owner_id: GIVER, wallet_address: DONOR.publicKey(),
    contract_id: IDS.v5, campaign_id: "7", action: "donate", status: "confirmed", created_at: iso(w.chain.now), ...extra });
  if (extra.status !== "submitting") w.chain.gifts.push({ donor: DONOR.publicKey(), amount: 25_0000000n, tip: 0n });
}
const proved = (w: World) => { w.chain.proofs.push({ hash: "ab".repeat(32), at: w.chain.now }); w.chain.proven = w.chain.withdrawn; };
/** Its organizer launched cause 7 from this account. */
const launchedHere = (w: World) => { w.tables.cause_campaign_v2_drafts[0].transaction_hash = "c".repeat(64); return w; };
/** A cause this donor gave to, then a first withdrawal, then a proof, a hundred seconds apart. */
async function told(setup: Setup = {}): Promise<World> {
  const w = world(setup);
  gave(w); w.chain.now += 100n; await withdraw(w);
  w.chain.now += 100n; proved(w);
  return w;
}

test("a donor hears of every withdrawal and proof since their gift, with the amount and the note, and never where it went", async () => {
  const w = await told();
  const about = { deployment: "v5", campaignId: "7", title: "Books for Barangay Malaya" };
  const { notices, complete } = await readers(w).given();
  assert.deepEqual([notices, complete], [[
    { kind: "proved", ...about, at: iso(1_800_000_200n), index: 0 },
    { kind: "withdrawal", ...about, at: iso(1_800_000_100n), index: 0, amountUnits: "150000000", note: FIRST_WITHDRAWAL_NOTE, underway: false },
  ], true]);
  const { feed } = readers(w);
  const read = await w.load<typeof import("../lib/server/causeCampaignV5.ts")>("lib/server/causeCampaignV5.ts").readCauseV5(7n);
  const said = JSON.stringify([notices, await feed(read)]);
  for (const secret of [TO.address, TO.memo, "exchange", "binance", "destination"]) assert.ok(!said.toLowerCase().includes(secret.toLowerCase()), secret);
  // Someone who gave to nothing here hears nothing.
  assert.deepEqual(await readers(w).given({ ownerId: STRANGER, address: ORGANIZER.publicKey() }), { notices: [], complete: true });
});

test("a gift that never reached the cause makes nobody its donor", async () => {
  const w = world();
  gave(w, { status: "submitting" });
  w.chain.now += 100n; await withdraw(w);
  assert.deepEqual(await readers(w).given(), { notices: [], complete: true });
});

test("what happened before a donor's first gift is not news to them, and a second gift hides nothing", async () => {
  const w = world();
  await withdraw(w);
  w.chain.now += 100n; gave(w);
  assert.deepEqual((await readers(w).given()).notices, []);
  w.chain.now += 100n; proved(w);
  w.chain.now += 100n; gave(w);
  assert.deepEqual((await readers(w).given()).notices.map(notice => notice.kind), ["proved"]);
});

test("money that left the cause and is not with the organizer yet is said to be on its way", async () => {
  const w = world();
  gave(w); w.chain.now += 100n; w.chain.forward = "failed";
  await w.actions.causeV5ConfirmWithdraw((await review(w)).intentId);
  const [notice, ...more] = (await readers(w).given()).notices;
  assert.deepEqual([notice.kind === "withdrawal" && notice.underway, more], [true, []]);
  // Once Salapi stops the cause that money is the donors' again, in the Inbox and in the feeds.
  Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now });
  const [stopped] = (await readers(w).given()).notices;
  assert.deepEqual(stopped.kind === "withdrawal" && [stopped.underway, stopped.returned], [false, true]);
  const [item] = await readers(w).feed(await w.load<typeof import("../lib/server/causeCampaignV5.ts")>("lib/server/causeCampaignV5.ts").readCauseV5(7n));
  assert.deepEqual([item.underway, item.returned], [undefined, true]);
});

test("the organizer hears that each cause is live, and to post photos only while a withdrawal has none", async () => {
  const w = launchedHere(world());
  const mine = async () => { const { notices, complete } = await readers(w).own(); assert.equal(complete, true); return notices.map(notice => [notice.kind, "campaignId" in notice && notice.campaignId, notice.at]); };
  const live = ["live", "7", iso(1_797_900_000n)];
  assert.deepEqual(await mine(), [live]);
  w.chain.now += 100n; await withdraw(w);
  assert.deepEqual(await mine(), [live, ["proof", "7", iso(1_800_000_100n)]], "dated by the withdrawal it is about");
  // A stopped or closed cause takes no more photos, so nobody is asked for them.
  w.chain.state = "Closed"; assert.deepEqual(await mine(), [live]);
  w.chain.state = "Frozen"; assert.deepEqual(await mine(), [], "a stopped cause is not said to be live either");
  w.chain.state = "Open"; w.chain.now += 100n; proved(w);
  assert.deepEqual(await mine(), [live]);
  assert.deepEqual(await readers(w).own({ ownerId: STRANGER, address: ORGANIZER.publicKey() }), { notices: [], complete: true }, "someone who launched nothing");
});

test("news that could not be read is never no news, and nothing is read while the switch is off", async () => {
  const w = launchedHere(await told());
  for (const broken of ["cause_v5_withdrawals:read", "cause_campaign_v2_proofs:read", "cause_campaign_v2_operations:read"]) {
    w.chain.broken.add(broken);
    assert.deepEqual(await readers(w).given(), { notices: [], complete: false }, broken);
    w.chain.broken.clear();
  }
  w.chain.rpcDown = true;
  assert.deepEqual([await readers(w).given(), await readers(w).own()], [{ notices: [], complete: false }, { notices: [], complete: false }]);
  await assert.rejects(readers(w).feed(null));
  const off = world({ phase: "off" }), { given, own } = readers(off);
  gave(off); off.calls.length = 0;
  assert.deepEqual([await given(), await own(), off.calls], [{ notices: [], complete: true }, { notices: [], complete: true }, []]);
});
