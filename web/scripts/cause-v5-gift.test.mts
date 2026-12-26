// Giving to a Cause v5 cause, over the fake Stellar and database of scripts/cause-v5-world.mts.
import test from "node:test";
import assert from "node:assert/strict";
import type { CauseV5Gift, CauseV5GiftReceipt, CauseV5GiftResult } from "../lib/cause-v5-view.ts";
import { CAUSE_WALLET, DAYS_LATER, DONOR, FEE_WALLETS, GIVER, lostTwin, ORGANIZER, STRANGER, USD, key, world, type Setup, type World } from "./cause-v5-world.mts";
import { IDS } from "./usdc-registry-fixture.mts";

const giver = (setup: Setup = {}) => world({ owner: GIVER, address: DONOR.publicKey(), phase: "default", ...setup });
const GIFT = { routeId: "v5-7", amountUsd: "25", tipUsd: "2.50" };
async function review(w: World, input: Partial<typeof GIFT> = {}) {
  const result = await w.gifts.causeV5PrepareGift({ ...GIFT, ...input });
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}
const codeOf = async (result: Promise<{ ok: boolean; code?: string }>) => { const answer = await result; return answer.ok ? "ok" : answer.code; };
async function giftOf(result: Promise<CauseV5GiftResult>): Promise<CauseV5Gift> {
  const answer = await result;
  assert.ok(answer.ok, JSON.stringify(answer));
  return answer.gift;
}
async function receiptOf(result: Promise<CauseV5GiftResult>): Promise<CauseV5GiftReceipt> {
  const gift = await giftOf(result);
  assert.equal(gift.state, "confirmed");
  return (gift as Extract<CauseV5Gift, { state: "confirmed" }>).receipt;
}
const saved = (w: World) => w.tables.cause_campaign_v2_operations.map(row => row.status);

test("one gift and its tip: one payment, every figure exact, and a receipt that reads the same after a reload", async () => {
  const w = giver();
  const ready = await review(w);
  assert.deepEqual([ready.amountUnits, ready.tipUnits, ready.tipVaultUnits, ready.tipSalapiUnits, ready.tipOrganizerUnits, ready.totalUnits, ready.title],
    ["250000000", "25000000", "250000", "250000", "24500000", "275000000", "Books for Barangay Malaya"]);
  assert.equal(w.chain.stepSubmits, 0, "a review sends nothing");
  const receipt = await receiptOf(w.gifts.causeV5ConfirmGift(ready.intentId, true));
  assert.deepEqual(w.chain.gifts, [{ donor: DONOR.publicKey(), amount: 25n * USD, tip: 25_000_000n }]);
  assert.deepEqual([w.chain.vaultTips, w.chain.salapiTips, w.chain.income], [250_000n, 250_000n, 24_500_000n]);
  assert.equal(receipt.totalUnits, "275000000");
  const [row] = w.tables.cause_campaign_v2_operations;
  assert.deepEqual([row.action, row.status, row.contract_id, row.campaign_id, row.owner_id, row.amount_stroops], ["donate", "confirmed", IDS.v5, "7", GIVER, "250000000"]);
  const stored = row.receipt as Record<string, unknown>;
  assert.deepEqual([stored.amountUsd, stored.grossStroops, stored.netStroops, stored.vaultFeeStroops, stored.organizerFeeStroops, stored.tipStroops],
    ["25.00", "250000000", "250000000", "0", "0", "25000000"], "no fee is taken from the gift itself");
  assert.deepEqual(w.tables.cause_v2_donor_display.map(shown => [shown.transaction_hash, shown.show_username]), [[receipt.hash, true]]);
  assert.deepEqual(await receiptOf(w.gifts.causeV5CheckGift(receipt.hash)), receipt);
  assert.deepEqual(await w.gifts.causeV5PendingGift("v5-7"), { ok: true, gift: null });
});

test("the cause's page lists its gifts, tips apart, and names only a donor who asked for it", async () => {
  const w = giver();
  Object.assign(w.tables.wallets.find(row => row.user_id === GIVER)!, { public_key: DONOR.publicKey(), username: "mira" });
  assert.deepEqual((await w.views.publicCauseV5(7n))?.gifts, [], "a gift made outside Salapi is not listed, and is no error");
  const named = await receiptOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, true));
  w.chain.now += 60n;
  const quiet = await receiptOf(w.gifts.causeV5ConfirmGift((await review(w, { amountUsd: "3", tipUsd: "" })).intentId, false));
  const gifts = (await w.views.publicCauseV5(7n))?.gifts;
  assert.deepEqual(gifts, [
    { hash: quiet.hash, donor: null, donorPhotoUrl: null, amountUnits: "30000000", at: quiet.at },
    { hash: named.hash, donor: "@mira", donorPhotoUrl: "https://salapi.app/photo/mira", amountUnits: "250000000", at: named.at },
  ]);
  assert.ok(![DONOR.publicKey(), GIVER].some(secret => JSON.stringify(gifts).includes(secret)), "neither the wallet nor the account of an Anonymous donor leaves the server");
  w.chain.broken.add("cause_v2_donor_display:read");
  assert.deepEqual((await w.views.publicCauseV5(7n))?.gifts?.map(gift => gift.donor), [null, null], "a choice that cannot be read is Anonymous");
  w.chain.broken.add("cause_campaign_v2_operations:read");
  assert.equal((await w.views.publicCauseV5(7n))?.gifts, null, "unread, never empty");
});

test("a gift without a tip, and a donor who did not ask to be named stays Anonymous", async () => {
  for (const tipUsd of ["", "0", "0.00"]) {
    const w = giver();
    const receipt = await receiptOf(w.gifts.causeV5ConfirmGift((await review(w, { tipUsd, amountUsd: "1" })).intentId, "yes" as unknown as boolean));
    assert.deepEqual([receipt.amountUnits, receipt.tipUnits, receipt.totalUnits], ["10000000", "0", "10000000"]);
    assert.equal(w.tables.cause_v2_donor_display.length, 0);
  }
});

test("an amount is dollars and whole cents, at least $1, and the wallet must hold the gift and the tip", async () => {
  const w = giver();
  for (const amountUsd of ["", "0", "0.99", "-5", "1e3", "1,000", "5.001", " ", "abc", "100000000.01", null, 5] as string[])
    assert.equal(await codeOf(w.gifts.causeV5PrepareGift({ ...GIFT, amountUsd })), "invalid_amount", String(amountUsd));
  for (const tipUsd of ["-1", "0.001", "x", "100000000.01", undefined] as string[])
    assert.equal(await codeOf(w.gifts.causeV5PrepareGift({ ...GIFT, tipUsd })), "invalid_tip", String(tipUsd));
  w.chain.usdc = 27n * USD;
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "usdc_shortfall");
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift({ ...GIFT, tipUsd: "2" })), "ok", "exactly the balance is enough");
  w.chain.horizonDown = true;
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "usdc_balance_unavailable");
  assert.equal(w.chain.stepSubmits, 0);
});

test("a gift is told to the landing and the live screens once: its amount when Confirm saw it land, a new count when it was found later", async () => {
  const w = giver(), told = { add: { kind: "gift", contractId: IDS.v5, campaignId: "7", unlisted: false, units: 25n * USD, tip: 24_500_000n } };
  const ready = await review(w);
  assert.deepEqual(w.landing, [], "a review gave nothing");
  const { hash } = await receiptOf(w.gifts.causeV5ConfirmGift(ready.intentId, false));
  assert.deepEqual(w.landing, [told], "what the cause got, and the organizer's 98% of the tip apart");
  // Thank you, a reload of it, the same Confirm again, and Donate opened once more.
  await w.gifts.causeV5CheckGift(hash); await w.gifts.causeV5CheckGift(hash); await w.gifts.causeV5ConfirmGift(ready.intentId, false); await w.gifts.causeV5PendingGift("v5-7");
  assert.deepEqual(w.landing, [told]);

  // The answer was lost. An amount would be added to a count that may hold it by now, so the figures are counted again.
  w.landing.length = 0; w.chain.step = "landed-unseen"; w.chain.forgets = "all";
  const found = await giftOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false)) as { hash: string };
  w.chain.forgets = "none";
  await w.gifts.causeV5PendingGift("v5-7");
  assert.deepEqual(w.landing, [], "nothing is told while the donor has not heard");
  await receiptOf(w.gifts.causeV5CheckGift(found.hash)); await receiptOf(w.gifts.causeV5CheckGift(found.hash));
  assert.deepEqual(w.landing, [{}]);

  // It landed, and that could not be saved: the count must not run ahead of what the database can confirm.
  w.landing.length = 0; w.chain.step = "ok";
  const unsaved = await review(w);
  w.chain.broken.add("cause_campaign_v2_operations:update");
  const open = await giftOf(w.gifts.causeV5ConfirmGift(unsaved.intentId, false)) as { hash: string };
  assert.deepEqual([open.hash.length, w.landing], [64, []]);
  w.chain.broken.clear();
  await receiptOf(w.gifts.causeV5CheckGift(open.hash));
  assert.deepEqual(w.landing, [{}]);

  // One that never gave says nothing.
  w.landing.length = 0; w.chain.step = "failed"; w.chain.now += 1n;
  await w.gifts.causeV5ConfirmGift((await review(w)).intentId, false);
  assert.deepEqual(w.landing, []);
});

test("a gift nobody saw land is looked up, never sent again, and blocks another until it is known", async () => {
  const w = giver();
  const { intentId } = await review(w);
  w.chain.step = "landed-unseen"; w.chain.rpcDown = false; w.chain.forgets = "all";
  const first = await giftOf(w.gifts.causeV5ConfirmGift(intentId, false));
  assert.equal(first.state, "checking");
  assert.deepEqual(await giftOf(w.gifts.causeV5ConfirmGift(intentId, false)), first, "Confirm again says the same");
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "gift_checking");
  const pending = await w.gifts.causeV5PendingGift("v5-7");
  assert.deepEqual(pending, { ok: true, gift: first });
  w.chain.forgets = "none";
  const receipt = await receiptOf(w.gifts.causeV5CheckGift((first as { hash: string }).hash));
  assert.equal(receipt.at, Number(w.chain.now) * 1000);
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "ok");
  assert.deepEqual([w.chain.stepSubmits, w.chain.gifts.length], [1, 1]);
});

test("a gift that never landed says so after it expired, and one the RPC forgot is settled by the contract", async () => {
  const lost = giver();
  lost.chain.step = "lost";
  const { hash } = await giftOf(lost.gifts.causeV5ConfirmGift((await review(lost)).intentId, false)) as { hash: string };
  lost.chain.now += 149n;
  assert.equal((await giftOf(lost.gifts.causeV5CheckGift(hash))).state, "checking", "it may still land");
  lost.chain.now += 2n;
  assert.deepEqual(await giftOf(lost.gifts.causeV5CheckGift(hash)), { state: "failed", hash });

  for (const landed of [true, false]) {
    const w = giver();
    await receiptOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false));
    w.chain.step = landed ? "landed-unseen" : "lost"; w.chain.forgets = "all";
    const open = await giftOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false)) as { hash: string };
    w.chain.now += 10_000n; w.chain.horizonDown = landed;
    if (landed) {
      assert.equal((await giftOf(w.gifts.causeV5CheckGift(open.hash))).state, "checking", "the donor's total moved, and nobody can say by which gift");
      w.chain.horizonDown = false;
    }
    assert.equal((await giftOf(w.gifts.causeV5CheckGift(open.hash))).state, landed ? "confirmed" : "failed");
  }
});

test("a gift Stellar refused moved nothing and can be reviewed again at once", async () => {
  const w = giver();
  w.chain.broken.add("reviews:limit");
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "too_many_reviews");
  w.chain.broken.clear();
  w.chain.sponsorRefuses = true;
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false)), "network_fee");
  w.chain.sponsorRefuses = false; w.chain.step = "failed"; w.chain.now += 1n;
  const again = await review(w);
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(again.intentId, false)), "unavailable");
  assert.equal((await giftOf(w.gifts.causeV5ConfirmGift(again.intentId, false))).state, "failed");
  assert.deepEqual(saved(w), ["failed", "failed"]);
  w.chain.step = "ok"; w.chain.now += 1n;
  await receiptOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false));
  assert.equal(w.chain.gifts.length, 1);
});

test("a tip that a Salapi wallet cannot take is what is refused, at Review and at Confirm, and the gift without it goes through", async () => {
  for (const wallet of FEE_WALLETS) for (const line of ["no_account", "no_trustline", "unauthorized"] as const) {
    const w = giver(), before = await review(w);
    w.chain.lines.set(wallet, line);
    assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(before.intentId, false)), "invalid_tip", `${wallet} ${line}`);
    assert.deepEqual([saved(w), w.chain.stepSubmits], [[], 0], "asked before it is saved and sent, so nothing fails on Stellar");
    // Stellar would refuse the whole payment, with a code the contract also uses for something else.
    w.chain.giftRefusal = "HostError: Error(Contract, #13)"; w.chain.now += 1n;
    assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "invalid_tip", `${wallet} ${line}`);
    assert.equal(await codeOf(w.gifts.causeV5PrepareGift({ ...GIFT, tipUsd: "" })), "unavailable", "without a tip it was something else");
    w.chain.giftRefusal = ""; w.chain.step = "ok";
    await receiptOf(w.gifts.causeV5ConfirmGift((await review(w, { tipUsd: "" })).intentId, false));
    assert.deepEqual(w.chain.gifts.map(gift => [gift.amount, gift.tip]), [[25n * USD, 0n]]);
  }
  const w = giver();
  w.chain.giftRefusal = "HostError: Error(Contract, #13)";
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "unavailable", "both wallets are fine, so the tip is not to blame");
  w.chain.giftRefusal = "";
  const ready = await review(w);
  w.chain.horizonDown = true; w.chain.step = "failed";
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(ready.intentId, false)), "unavailable");
  assert.equal(w.chain.stepSubmits, 1, "a fee wallet that cannot be read stops no gift");
});

test("two tabs that reviewed the same gift in the same second hold one transaction: it is sent once and both show it", async () => {
  const w = world({ owner: GIVER, address: DONOR.publicKey() });
  const [one, two] = [await review(w), await review(w)];
  const said = await Promise.all([w.gifts.causeV5ConfirmGift(one.intentId, false), w.gifts.causeV5ConfirmGift(two.intentId, false)]);
  assert.deepEqual([w.chain.gifts.length, w.chain.stepSubmits, w.tables.cause_campaign_v2_operations.length], [1, 1, 1]);
  for (const answer of said) assert.ok(answer.ok ? answer.gift.state !== "failed" : answer.code === "gift_checking", JSON.stringify(answer));
});

test("two devices confirming at once give once, and a Confirm sent twice gives once", async () => {
  const w = giver();
  const [one, two] = [await review(w), await review(w, { amountUsd: "40" })];
  const said = await Promise.all([w.gifts.causeV5ConfirmGift(one.intentId, false), w.gifts.causeV5ConfirmGift(two.intentId, false)]);
  assert.equal(w.chain.gifts.length, 1, "both reviews hold the same sequence number");
  // Neither tab may say "nothing was sent, try again": the donor gave, and would give twice.
  const [given] = w.tables.cause_campaign_v2_operations.filter(row => row.status === "confirmed");
  for (const answer of said) assert.ok(answer.ok ? answer.gift.state === "confirmed" ? answer.gift.receipt.hash === given.transaction_hash : answer.gift.state === "checking" : answer.code === "gift_checking", JSON.stringify(answer));
  assert.deepEqual(saved(w).toSorted(), saved(w).length === 2 ? ["confirmed", "failed"] : ["confirmed"]);
  const same = await review(w);
  const answers = await Promise.all([w.gifts.causeV5ConfirmGift(same.intentId, false), w.gifts.causeV5ConfirmGift(same.intentId, false)]);
  assert.ok(answers.some(answer => answer.ok && answer.gift.state === "confirmed"));
  assert.equal(w.chain.gifts.length, 2);
});

test("two tabs gave and one was dropped on the way: once the other is known to have landed it holds nothing up, however late", async () => {
  for (const known of [true, false]) {
    const w = giver(), [one, two] = [await review(w), await review(w, { amountUsd: "40" })];
    w.chain.step = known ? "ok" : "landed-unseen";
    await w.gifts.causeV5ConfirmGift(one.intentId, false);
    const given = String(w.tables.cause_campaign_v2_operations[0].transaction_hash);
    lostTwin(w, two.intentId);
    w.chain.now += DAYS_LATER; w.chain.step = "ok";
    // Told again and again until the screen has it and asks for it by its hash: an answer can be lost on the way.
    for (let time = 0; !known && time < 2; time++) {
      const pending = await w.gifts.causeV5PendingGift("v5-7");
      assert.ok(pending.ok && pending.gift?.state === "confirmed" && pending.gift.receipt.hash === given, JSON.stringify(pending));
      assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "gift_checking");
    }
    await receiptOf(w.gifts.causeV5CheckGift(given));
    await receiptOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false));
    assert.deepEqual([saved(w).toSorted(), w.chain.gifts.length], [["confirmed", "confirmed", "failed"], 2]);
  }
});

test("a gift from another tab is the answer to this one's Confirm, also while Stellar can't be read", async () => {
  const w = giver(), [one, two, three] = [await review(w), await review(w, { amountUsd: "40" }), await review(w, { amountUsd: "50" })];
  w.chain.step = "landed-unseen";
  const sent = await giftOf(w.gifts.causeV5ConfirmGift(one.intentId, false));
  w.chain.step = "ok"; w.chain.broken.add("cause_campaign_v2_operations:update");
  assert.deepEqual(await w.gifts.causeV5ConfirmGift(three.intentId, false), { ok: false, code: "gift_checking", gift: sent }, "it landed, and that could not be recorded");
  w.chain.broken.clear();
  const given = await receiptOf(w.gifts.causeV5CheckGift(String(sent.state === "checking" && sent.hash)));
  // Longer than the contract's own facts are remembered.
  w.chain.now += 70n; w.chain.rpcDown = true;
  assert.deepEqual(await w.gifts.causeV5ConfirmGift(two.intentId, false), { ok: false, code: "gift_checking", gift: { state: "confirmed", receipt: given } });
  w.chain.rpcDown = false;
  await receiptOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false));
  assert.equal(w.chain.gifts.length, 2, "a second gift, reviewed after the first was known, is a second gift");
});

test("a Confirm that finds the first one still running says so, and says expired only when that one can no longer pay", async () => {
  const w = giver();
  const { intentId } = await review(w);
  // The first Confirm took the review and has not saved its gift yet.
  w.intents.get(intentId)!.consumed = true;
  assert.deepEqual(await w.gifts.causeV5ConfirmGift(intentId, false), { ok: false, code: "gift_checking" });
  w.chain.now += 149n;
  assert.deepEqual(await w.gifts.causeV5ConfirmGift(intentId, false), { ok: false, code: "gift_checking" }, "the two clocks may differ a little");
  w.chain.now += 1n;
  assert.deepEqual(await w.gifts.causeV5ConfirmGift(intentId, false), { ok: false, code: "expired" });
  assert.equal(w.chain.gifts.length, 0);
});

test("what the database cannot save is never sent, and what it cannot record is never offered again", async () => {
  const w = giver();
  w.chain.broken.add("cause_campaign_v2_operations:insert");
  const unsaved = await review(w);
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(unsaved.intentId, false)), "unavailable");
  assert.equal(w.chain.stepSubmits, 0);
  w.chain.broken.clear();
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(unsaved.intentId, false)), "gift_checking", "for as long as the first Confirm could still be sending");
  const ready = await review(w);
  w.chain.broken.add("cause_campaign_v2_operations:update");
  assert.equal((await giftOf(w.gifts.causeV5ConfirmGift(ready.intentId, false))).state, "checking");
  w.chain.broken.add("cause_campaign_v2_operations:read");
  assert.deepEqual(await giftOf(w.gifts.causeV5ConfirmGift(ready.intentId, false)), { state: "checking", hash: null });
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "unavailable");
  w.chain.broken.clear();
  await receiptOf(w.gifts.causeV5ConfirmGift(ready.intentId, false));
  assert.equal(w.chain.gifts.length, 1);
});

test("a cause that takes no gifts, and the cause's own wallet, are refused at Review and at Confirm", async () => {
  const w = giver();
  const open = await review(w), paused = await review(w);
  w.chain.state = "Frozen";
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "closed");
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(open.intentId, false)), "closed");
  w.chain.state = "Paused";
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "paused");
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(paused.intentId, false)), "paused");
  w.chain.state = "Open"; w.chain.now = 1_900_000_000n - 5n;
  const late = await review(w);
  w.chain.now += 5n;
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "closed", "the deadline itself is too late");
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(late.intentId, false)), "closed");
  assert.equal(await codeOf(giver({ address: CAUSE_WALLET.publicKey() }).gifts.causeV5PrepareGift(GIFT)), "own_wallet");
  assert.equal(w.chain.stepSubmits, 0);
});

test("an organizer may give to their own cause, but never tip themselves, at Review or at Confirm", async () => {
  const w = giver();
  // Reviewed while the cause was someone else's: Confirm asks again, like it does for everything else.
  const early = await review(w);
  w.chain.creator = DONOR.publicKey();
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "invalid_tip");
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(early.intentId, false)), "invalid_tip");
  assert.deepEqual([saved(w), w.chain.stepSubmits], [[], 0], "refused before it is saved or sent");
  const receipt = await receiptOf(w.gifts.causeV5ConfirmGift((await review(w, { tipUsd: "" })).intentId, false));
  assert.deepEqual([receipt.amountUnits, receipt.tipUnits], ["250000000", "0"]);
});

test("a gift belongs to its donor alone, and nothing answers while the switch is off", async () => {
  const w = giver();
  const { hash } = await receiptOf(w.gifts.causeV5ConfirmGift((await review(w)).intentId, false)), next = await review(w);
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await codeOf(w.gifts.causeV5CheckGift(hash)), "not_found");
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(next.intentId, false)), "expired");
  assert.deepEqual(await w.gifts.causeV5CancelGift(next.intentId), { ok: false });
  w.viewer.signedIn = false;
  assert.equal(await codeOf(w.gifts.causeV5PrepareGift(GIFT)), "signed_out");
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(next.intentId, false)), "signed_out");
  Object.assign(w.viewer, { signedIn: true, ownerId: GIVER, address: DONOR.publicKey() });
  assert.deepEqual(await w.gifts.causeV5CancelGift(next.intentId), { ok: true });
  assert.equal(await codeOf(w.gifts.causeV5ConfirmGift(next.intentId, false)), "gift_checking", "a review that was used, by Cancel or by Confirm, never says try again at once");
  for (const routeId of ["v4-7", "v5-0", "7", "", null] as string[]) assert.equal(await codeOf(w.gifts.causeV5PrepareGift({ ...GIFT, routeId })), "not_found");
  const off = giver({ phase: "off" });
  assert.equal(await codeOf(off.gifts.causeV5PrepareGift(GIFT)), "not_found");
  assert.equal(await codeOf(off.gifts.causeV5CheckGift(hash)), "not_found");
  assert.equal(await codeOf(off.gifts.causeV5PendingGift("v5-7")), "not_found");
  assert.deepEqual(off.calls, []);
});

test("/cause/v5-7 shows donors the cause, tells its own organizer apart, and does not exist while the switch is off", async () => {
  const w = giver();
  const own = async (id = "v5-7") => { const page = await w.donorPage(id); return typeof page === "string" ? page : [page.screen, page.props.isOwner, (page.props.view as { routeId: string }).routeId]; };
  assert.deepEqual(await own(), ["DonorScreen", false, "v5-7"]);
  w.viewer.address = ORGANIZER.publicKey();
  assert.deepEqual(await own(), ["DonorScreen", true, "v5-7"]);
  w.chain.broken.add("wallets:read");
  assert.deepEqual(await own(), ["DonorScreen", false, "v5-7"], "a viewer who cannot be read is a donor");
  w.viewer.signedIn = false;
  assert.deepEqual(await own(), ["DonorScreen", false, "v5-7"]);
  w.calls.length = 0;
  assert.equal(await w.donorPage("v5-7", true), "/donate/v5-7");
  assert.deepEqual(w.calls, [], "the old link to Donate reads nothing on the way");
  assert.deepEqual(await w.card("v5-7"), { title: "Books for Barangay Malaya", description: "New school books for sixty children in Barangay Malaya.", cover: null });
  for (const id of ["v5-0", "v5-x", "v5-99"]) assert.equal(await own(id), "not found", id);
  w.chain.rpcDown = true;
  const down = await w.donorPage("v5-7");
  assert.deepEqual([typeof down !== "string" && down.screen, await w.card("v5-7")], ["Unread", null], "Stellar did not answer: it may well exist");
  const off = giver({ phase: "off" });
  assert.deepEqual([await off.donorPage("v5-7"), await off.donorPage("v5-7", true), await off.card("v5-7"), off.calls], ["not found", "not found", null, []], "nothing is read");
});

test("/donate/v5-7 sends a guest to sign in without waiting for Stellar, and reads only what Donate shows", { timeout: 20_000 }, async () => {
  const w = giver();
  w.chain.proofs.push({ hash: "ab".repeat(32), at: w.chain.now });
  const page = await w.donatePage("v5-7");
  assert.ok(typeof page !== "string");
  assert.deepEqual([page.screen, page.props.cause], ["DonateScreen", { routeId: "v5-7", title: "Books for Barangay Malaya", photoUrl: null, creator: ORGANIZER.publicKey(),
    organizer: null, organizerFeeBps: 300, taking: "open" }]);
  assert.deepEqual(w.calls.filter(call => /proofs|withdrawals|returns/.test(call)), [], "no withdrawals, proofs or gifts list");
  assert.equal(await w.donatePage("v5-99"), "not found");
  w.chain.rpcDown = true;
  const down = await w.donatePage("v5-7");
  assert.equal(typeof down !== "string" && down.screen, "Unread");

  const guest = giver();
  guest.viewer.signedIn = false;
  guest.chain.broken.add("rpc:silent"); // Stellar never answers
  assert.equal(await guest.donatePage("v5-7"), "/signin?next=%2Fdonate%2Fv5-7");
  assert.equal(await guest.donatePage("v5-7", { amount: "25", anon: "1" }), `/signin?next=${encodeURIComponent("/donate/v5-7?amount=25&anon=1")}`, "anonymous stays anonymous through Sign in");
  assert.ok(guest.calls.includes("read:campaign"), "the cause is read beside the contract's own check, not after it");
  const off = giver({ phase: "off" });
  off.viewer.signedIn = false;
  assert.deepEqual([await off.donatePage("v5-7"), off.calls], ["not found", []], "no such page while the switch is off");
});
