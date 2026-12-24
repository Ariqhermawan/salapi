import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { homeMoney } from "../lib/cause-v5-money.ts";
import type { CauseV5HomeRow } from "../lib/cause-v5-view.ts";
import { YOU_COPY } from "../lib/i18n/you-profile.ts";
import { causeV5PhotosOver, causeV5Step, earlierCauseStep, type OwnedCauseStep } from "../lib/owned-cause-step.ts";
import { appRequire } from "./app-require.ts";

// The one next step of a cause on Your causes, for every contract and every state (canvas option A, 24 Dec 2026).
// USDC and XLM amounts are 7-decimal digit strings: "1000000000" is 100.00.

const every: OwnedCauseStep[] = [];
/** A step as the card tells it: the button and where it leads, then the sentence, then whether it waits for the organizer. */
const told = (step: OwnedCauseStep) => {
  every.push(step);
  return [step.action && `${step.action.label} > ${step.action.href ?? "share"}`, step.why, step.need ? "need" : step.done ? "done" : "wait"];
};

// ── Cause v5 ────────────────────────────────────────────────────────────────────────────────────────────────────────
const ZERO = { toWithdrawUnits: "0", firstUnits: "0", reachedUnits: "0", unprovenUnits: "0", lockedUnits: "0", lockedFeeUnits: "0", openUnits: "0", movedUnits: "0" };
type V5 = Partial<Omit<CauseV5HomeRow, "money">> & { money?: Partial<typeof ZERO> };
const v5 = ({ money, ...change }: V5, first = false) => causeV5Step({ routeId: "v5-3", state: "Open", donorCount: 4, donatedUnits: "2000000000", withdrawnUnits: "0", poolUnits: "0", unsettled: null, ...change,
  money: { ...ZERO, ...money } }, first);

test("Cause v5: photos of what was withdrawn come first, and say what they open", () => {
  const out = { withdrawnUnits: "1000000000", poolUnits: "1000000000", money: { toWithdrawUnits: "950000000", reachedUnits: "950000000", unprovenUnits: "950000000", lockedUnits: "60000000" } };
  const step = v5(out);
  assert.deepEqual(told(step), ["Add photos > /manage/v5-3", "Show donors what their {amount} bought. This opens your {fee}.", "need"]);
  assert.deepEqual([step.amount, step.fee], ["950000000", "60000000"]);
  assert.equal(v5({ ...out, money: { ...out.money, lockedUnits: "0" } }).why, "Show donors what their {amount} bought.", "nothing is locked: nothing is promised");
  // Everything withdrawn was shown, and tips came in since: they wait for photos only once there is nothing left to withdraw.
  const tips = { ...out.money, unprovenUnits: "0" };
  assert.equal(v5({ ...out, money: tips }).action?.kind, "withdraw");
  assert.equal(v5({ ...out, poolUnits: "0", money: { ...tips, toWithdrawUnits: "0" } }).why, "Show donors what their money bought. This opens your {fee}.");
  for (const state of ["Paused", "Ended", "Refunding"] as const) assert.equal(v5({ ...out, state }).action?.kind, "photos", state);
});

test("Cause v5: what is ready to withdraw is named after fees, and only a first withdrawal says that it checks the address", () => {
  const money = { toWithdrawUnits: "950000000", firstUnits: "150000000" }, row = { poolUnits: "1000000000", money };
  assert.deepEqual(told(v5(row)), ["Withdraw > /manage/v5-3/withdraw", "{amount} is ready to withdraw.", "need"]);
  assert.deepEqual([v5(row).amount, v5(row, true).amount, v5(row, true).why], ["950000000", "150000000", "Ready to withdraw. The first {amount} checks your address."]);
  // $15.00 or less goes out whole the first time too: there is no second withdrawal to speak of.
  assert.equal(v5({ ...row, money: { toWithdrawUnits: "90000000", firstUnits: "90000000" } }, true).why, "{amount} is ready to withdraw.");
  for (const state of ["Paused", "Ended"] as const) assert.equal(v5({ ...row, state }).action?.kind, "withdraw", state);
});

test("Cause v5: a report under review holds the withdrawals, an open one only the photos, and an unread one promises nothing", () => {
  const money = { toWithdrawUnits: "950000000", firstUnits: "150000000" }, ready = { poolUnits: "1000000000", money };
  const out = { ...ready, withdrawnUnits: "1000000000", money: { ...money, reachedUnits: "950000000", unprovenUnits: "950000000", lockedUnits: "60000000" } };
  const REVIEW = [null, "Salapi is checking a report. Withdrawals wait until this is done.", "wait"];
  const PHOTOS = [null, "Someone reported this cause. You can add photos once Salapi has checked it, or after 23 days at the latest.", "wait"];
  assert.deepEqual(told(v5({ ...ready, held: { withdraw: true, proof: false } })), REVIEW);
  assert.deepEqual(told(v5({ ...out, held: { withdraw: true, proof: true } })), REVIEW);
  assert.equal(v5({ ...out, held: { withdraw: true, proof: false } }).action?.kind, "photos", "after 23 days the photos open again, whatever the review");
  assert.deepEqual(told(v5({ ...out, held: { withdraw: false, proof: true } })), ["Withdraw > /manage/v5-3/withdraw", "{amount} is ready to withdraw.", "need"]);
  assert.deepEqual(told(v5({ ...out, poolUnits: "0", money: { ...out.money, toWithdrawUnits: "0" }, held: { withdraw: false, proof: true } })), PHOTOS);
  const opened = { ...out, money: { ...out.money, unprovenUnits: "0", lockedUnits: "0", openUnits: "60000000" } };
  assert.equal(v5({ ...opened, held: { withdraw: true, proof: true } }).action?.kind, "move", "what the photos opened can still be moved");
  assert.equal(v5({ ...opened, held: { withdraw: false, proof: false } }).action?.kind, "withdraw");
  for (const first of [true, false]) assert.deepEqual(told(v5({ ...ready, held: "unread" }, first)), ["Withdraw > /manage/v5-3/withdraw", "{amount} is still in this cause.", "need"]);
});

test("Your causes and Home offer no withdrawal the server refuses while a report is under review", () => {
  const row = (held?: CauseV5HomeRow["held"]): CauseV5HomeRow => ({ routeId: "v5-3", title: "Rain barrels", photoUrl: null, state: "Open", organizerFeeBps: 300, category: "Community", createdAt: 1_800_000_000_000,
    donorCount: 4, unlisted: false, donatedUnits: "2000000000", goalUnits: "5000000000", withdrawableUnits: "1000000000", withdrawnUnits: "1000000000", poolUnits: "1000000000", onProfile: true, unsettled: null, held,
    money: { ...ZERO, toWithdrawUnits: "950000000", firstUnits: "150000000", reachedUnits: "930000000" } });
  const none = { ok: true as const, causes: [], nextBefore: null };
  // Every null state is this cause, so its "Money and history" sheet is open from the start.
  const load = appRequire({ stubs: { react: { useState: (first: unknown) => useState(first === null ? "v5-3" : first) }, "@/lib/local-preview": { isLocalPreview: false }, "@/components/WebView": { useWebLayoutShown: () => false },
    "@/components/I18nProvider": { useT: () => ({ locale: "en" }) }, "@/components/screens/AccountKit": { BottomSheet: ({ children }: { children: ReactNode }) => children }, "@/app/owned-causes-actions": {} } });
  const { YourCauses } = load<typeof import("../components/YourCauses.tsx")>("@/components/YourCauses"), { default: HomeCauses } = load<typeof import("../components/cause-v5/HomeCauses.tsx")>("@/components/cause-v5/HomeCauses");
  const { addOwnedCauses } = load<typeof import("../lib/owned-causes.ts")>("@/lib/owned-causes"), { youCopy } = load<typeof import("../lib/i18n/you-profile.ts")>("@/lib/i18n/you-profile");
  const list = (held?: CauseV5HomeRow["held"]) => {
    const owned = addOwnedCauses(null, { v1: none, v2: none, v3: none, v4: none, v5: { ok: true, rows: [row(held)] }, photos: {}, reported: [] });
    return renderToStaticMarkup(createElement(YourCauses, { owned, rows: owned.causes, half: "ongoing", count: 1, launched: 1, head: null, none: null, onOwned() {}, toast() {}, locale: "en", c: (phrase, vars) => youCopy("en", phrase, vars) }));
  };
  const home = (total: number | null, held?: CauseV5HomeRow["held"]) => renderToStaticMarkup(createElement(HomeCauses, { rows: [row(held)], total })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const withdraws = (html: string) => html.split("/manage/v5-3/withdraw").length - 1, SENTENCE = "Salapi is checking a report. Withdrawals wait until this is done.";
  assert.deepEqual([withdraws(list()), list().includes(SENTENCE)], [2, false], "on the card, and in its sheet");
  const reviewed = list({ withdraw: true, proof: false });
  assert.deepEqual([withdraws(reviewed), reviewed.split(SENTENCE).length - 1], [0, 2]);
  assert.ok(reviewed.includes('href="/manage/v5-3"'), "its page is still one tap away");
  assert.match(home(1), /1 cause .*To withdraw \$95\.00/);
  // $100.00 left the donations and $93.00 reached the organizer: both screens say what reached them.
  assert.match(home(1), /Withdrawn \$93\.00/); assert.match(list(), /\$93\.00/);
  for (const html of [home(1), list()]) assert.doesNotMatch(html, /\$100\.00/);
  assert.match(home(1, { withdraw: true, proof: false }), /\$95\.00 is on hold/);
  assert.doesNotMatch(home(1, { withdraw: true, proof: false }), /To withdraw/);
  // Their earlier causes count too; a count nobody could read is "See all" with no number.
  for (const total of [4, null]) { assert.match(home(total), /See all/); assert.doesNotMatch(home(total), /\d causes?\b/); }
});

test("Cause v5: an open fee can be moved, and it waits for nobody", () => {
  const step = v5({ state: "Ended", withdrawnUnits: "2000000000", money: { reachedUnits: "1900000000", openUnits: "54500000" } });
  assert.deepEqual(told(step), ["Move {amount} > /manage/v5-3", "Donors can see the photos. Your fee and tips are open.", "wait"]);
  assert.equal(step.amount, "54500000");
  assert.equal(v5({ state: "Closed", withdrawnUnits: "2000000000", money: { openUnits: "54500000" } }).action?.kind, "move", "closed: what is open is still the organizer's");
});

test("Cause v5: every other state has one sentence", () => {
  const all = "2000000000";
  assert.deepEqual(told(v5({ donorCount: 0 })), ["Share your cause > share", "No donors yet. Send the link to people you know.", "wait"]);
  assert.deepEqual(told(v5({})), ["Share your cause > share", "Send the link to more people.", "wait"]);
  assert.deepEqual(told(v5({ state: "Paused" })), [null, "Donations are off.", "wait"]);
  assert.deepEqual(told(v5({ state: "Refunding", poolUnits: "1000000000" })), [null, "Refunds are open. Donors can take back what is left.", "wait"]);
  assert.deepEqual(told(v5({ state: "Refunding", withdrawnUnits: all })), [null, "All money is out and donors saw the photos.", "done"]);
  assert.deepEqual(told(v5({ state: "Ended", withdrawnUnits: all })), [null, "All money is out and donors saw the photos.", "done"]);
  assert.deepEqual(told(v5({ state: "Closed", withdrawnUnits: "1999999950" })), [null, "All money is out and donors saw the photos.", "done"], "dust under 100 units is all of it");
  assert.deepEqual(told(v5({ state: "Closed", withdrawnUnits: "1000000000" })), [null, "This cause has ended.", "done"], "donors took the rest back");
  assert.deepEqual(told(v5({ state: "Closed", withdrawnUnits: all, money: { unprovenUnits: "1900000000" } })), [null, "This cause has ended.", "done"], "the contract takes no photos now, and donors saw none");
  assert.deepEqual(told(v5({ state: "Ended", donorCount: 0 })), [null, "This cause has ended.", "done"]);
  // Stopped by Salapi: nothing the organizer could still press.
  assert.deepEqual(told(v5({ state: "Frozen", withdrawnUnits: "1000000000", poolUnits: "1000000000", money: { unprovenUnits: "950000000" } })), [null, "Salapi stopped this cause and is checking it.", "wait"]);
});

test("Cause v5: a withdrawal that has not settled comes before photos and before the next one", () => {
  const row = { withdrawnUnits: "157900000", poolUnits: "1000000000", money: { toWithdrawUnits: "950000000", reachedUnits: "150000000", unprovenUnits: "150000000", lockedUnits: "4700000" } };
  const after = (state: "not_sent" | "sent" | "checking" | "unread", change: V5 = {}) => v5({ ...row, ...change, unsettled: { state, units: state === "unread" ? "0" : "150000000" } });
  assert.equal(v5(row).action?.kind, "photos", "it arrived: its photos are next");
  assert.deepEqual(told(after("not_sent")), ["Check it > /manage/v5-3", "{amount} has not reached your exchange yet. It is safe in this cause's wallet.", "need"]);
  assert.deepEqual(told(after("sent")), ["Check it > /manage/v5-3", "{amount} was sent to your exchange. Check that it arrived.", "need"]);
  assert.deepEqual(told(after("checking")), ["Check it > /manage/v5-3", "Your last withdrawal is still being checked with Stellar.", "need"]);
  assert.equal(after("not_sent").amount, "150000000");
  for (const state of ["Ended", "Refunding", "Closed"] as const) assert.equal(after("not_sent", { state }).action?.kind, "check", `${state}: the money still waits in the cause's wallet`);
  assert.equal(after("not_sent", { state: "Frozen", money: { reachedUnits: "150000000" } }).why, "Salapi stopped this cause and is checking it.");
  // What was withdrawn may not have arrived, so nothing says that it bought something. Before a first withdrawal there is nothing to doubt.
  assert.deepEqual(told(after("unread")), [null, "Your withdrawals can't be loaded right now.", "wait"]);
  assert.equal(after("unread", { withdrawnUnits: "0", money: { toWithdrawUnits: "950000000", firstUnits: "150000000" } }).action?.kind, "withdraw");
});

test("Cause v5: a locked fee waits for photos only while the contract still takes them", () => {
  const over = (state: CauseV5HomeRow["state"], withdrawnUnits = "1000000000") => causeV5PhotosOver({ state, withdrawnUnits });
  assert.deepEqual((["Open", "Paused", "Ended", "Refunding", "Frozen", "Closed"] as const).map(state => over(state)), [false, false, false, false, true, true]);
  assert.deepEqual([over("Refunding", "0"), over("Ended", "0")], [true, false], "with refunds open nothing can be withdrawn any more, so there is nothing to show photos of");
});

test("the two balances are what arrives after fees, and nothing is offered on a cause that cannot pay it", () => {
  const campaign = { state: "Open", pool: 1_000_000_000n, withdrawn: 500_000_000n, feeBase: 500_000_000n, organizerFeeBps: 300, incomeHeld: 60_000_000n, feeHeld: 15_000_000n, incomeClaimable: 10n, incomeClaimed: 20n };
  assert.deepEqual(homeMoney(campaign), { toWithdrawUnits: "950000000", firstUnits: "150000000", reachedUnits: "475000000", unprovenUnits: "475000000",
    lockedUnits: "60000000", lockedFeeUnits: "15000000", openUnits: "10", movedUnits: "20" });
  assert.deepEqual([homeMoney({ ...campaign, state: "Refunding" })].map(money => [money.toWithdrawUnits, money.lockedUnits]), [["0", "60000000"]], "the pool is donors' to take back");
  for (const state of ["Frozen", "Closed"]) assert.deepEqual([homeMoney({ ...campaign, state })].map(money => [money.toWithdrawUnits, money.lockedUnits, money.lockedFeeUnits, money.openUnits]), [["0", "0", "0", "10"]], state);
});

// ── Cause v1 to v4 ──────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = 1_800_000_000n, DAY = 86_400n;
const stage = (change = {}) => ({ dueDate: String(NOW + 5n * DAY), proofHash: null, approved: false, approvedAt: null, released: false, grossFunded: "1000000000", organizerFee: "30000000", ...change });
type Earlier = Record<string, unknown> & { stages?: Array<Record<string, unknown>> };
const earlier = (key: "v1" | "v2" | "v3" | "v4", { stages = [stage()], ...change }: Earlier = {}, reported: boolean | null = false) => earlierCauseStep(key, { id: "7", state: "Funding", paused: false, donorCount: 3, escrow: "1000000000",
  currentStage: 0, stages, fundingClosedAt: String(NOW), lastReleaseAt: null, config: { recurring: false, fundingDeadline: String(NOW) }, ...(key === "v4" ? { feeClaims: stages.map(() => null) } : {}), ...change } as never, NOW, reported);

test("Cause v2 to v4: proof, then the donors' check, then the claim a day after the third rating", () => {
  const proof = earlier("v3", { state: "AwaitingProof" });
  assert.deepEqual(told(proof), ["Upload proof > /manage/v3-7/proof", "Show donors what their money bought by {date}. After that, refunds open.", "need"]);
  assert.equal(proof.date, String(NOW + 7n * DAY));
  assert.deepEqual(told(earlier("v3", { state: "InReview" })), [null, "Donors are checking your proof.", "wait"]);
  for (const key of ["v2", "v3", "v4"] as const) for (const state of ["Approved", "TestnetWaived"])
    assert.deepEqual(told(earlier(key, { state, stages: [stage({ proofHash: "a", approved: true, approvedAt: String(NOW - DAY) })] })),
      [`Claim > /manage/${key === "v2" ? "v2-7" : `${key}-7`}/claim`, "Donors checked your proof. The money is ready to claim.", "need"], `${key} ${state}`);
  const held = earlier("v4", { state: "Approved", stages: [stage({ proofHash: "a", approved: true, approvedAt: String(NOW - DAY + 60n) })] });
  assert.deepEqual(told(held), [null, "Donors checked your proof. The payout opens {date}.", "wait"]);
  assert.deepEqual([held.date, held.clock], [String(NOW + 60n), true]);
});

test("Cause v4: the organizer's own fee waits after the payout, and is claimed on its own", () => {
  const paid = { state: "Released", escrow: "30000000", stages: [stage({ proofHash: "a", approved: true, approvedAt: "1", released: true })] };
  const step = earlier("v4", paid);
  assert.deepEqual(told(step), ["Claim {amount} > /manage/v4-7/payout", "Your fee is still in escrow.", "wait"]);
  assert.equal(step.amount, "30000000");
  assert.deepEqual(told(earlier("v4", { ...paid, escrow: "0", feeClaims: [{ amount: "30000000" }] })), [null, "All money is released. Nothing left to do.", "done"]);
  assert.deepEqual(told(earlier("v3", { ...paid, escrow: "0" })), [null, "All money is released. Nothing left to do.", "done"], "v3 paid the fee with the stage");
});

test("Cause v2 to v4: an open report holds the payout and the fee, and an unread one never promises the money", () => {
  const claimable = { state: "Approved", stages: [stage({ proofHash: "a", approved: true, approvedAt: String(NOW - 2n * DAY) })] };
  const fee = { state: "Released", escrow: "30000000", stages: [stage({ proofHash: "a", approved: true, approvedAt: String(NOW - 2n * DAY), released: true })] };
  for (const held of [earlier("v3", claimable, true), earlier("v4", fee, true)]) {
    assert.deepEqual(told(held), [null, "Salapi is checking a report about this cause. The payout opens by {date}.", "wait"]);
    // The same limit as the claim itself: 23 days after the third rating (REPORT_HOLD_SECONDS).
    assert.equal(held.date, String(NOW + 21n * DAY));
  }
  const old = { ...claimable, stages: [stage({ proofHash: "a", approved: true, approvedAt: String(NOW - 24n * DAY) })] };
  assert.equal(earlier("v3", old, true).action?.kind, "claim", "a report holds a payout only so long");
  assert.deepEqual(told(earlier("v3", claimable, null)), ["Claim > /manage/v3-7/claim", "Donors checked your proof.", "need"]);
});

test("Cause v2 to v4: every other state has one sentence", () => {
  assert.deepEqual(told(earlier("v4")), ["Post an update > /manage/v4-7/updates/new", "Tell your donors how it is going.", "wait"]);
  assert.equal(earlier("v3", { donorCount: 1 }).why, "Tell your donor how it is going.");
  assert.deepEqual(told(earlier("v3", { donorCount: 0 })), ["Share your cause > share", "No donors yet. Send the link to people you know.", "wait"]);
  assert.deepEqual(told(earlier("v4", { paused: true })), [null, "Donations are off. Turn them on in Manage.", "wait"]);
  assert.deepEqual(told(earlier("v4", { state: "Refundable" })), [null, "Refunds are open. Donors can take back what is left.", "wait"]);
  assert.deepEqual(told(earlier("v4", { state: "Refundable", escrow: "0" })), [null, "This cause has ended.", "done"]);
  const scheduled = earlier("v3", { state: "Scheduled" });
  assert.deepEqual([...told(scheduled), scheduled.date], [null, "The next stage opens {date}.", "wait", String(NOW + 5n * DAY)]);
  assert.deepEqual(told(earlier("v4", { state: "Closed", escrow: "0" })), [null, "This cause has ended.", "done"]);
  assert.deepEqual(told(earlier("v4", { state: "AwaitingProof", escrow: "0" })), [null, "This cause has ended.", "done"], "nobody gave: there is nothing to prove");
});

test("causes in Testnet XLM: they take no new donation, so none is asked for", () => {
  assert.deepEqual(told(earlier("v2")), ["Post an update > /manage/v2-7/updates/new", "Tell your donors how it is going.", "wait"]);
  for (const key of ["v1", "v2"] as const) assert.deepEqual(told(earlier(key, { donorCount: 0 })), [null, "This older cause takes no new donations.", "wait"], key);
  // Cause v1 has no proof or claim screen.
  for (const state of ["AwaitingProof", "Approved"]) assert.deepEqual(told(earlier("v1", { state })), [null, "Proof and payouts for this older cause aren't in the app.", "wait"], state);
  assert.equal(earlier("v1", { state: "Released", escrow: "0" }).done, true);
});

test("no step waits and is over at once, a button is never without its sentence, and every word is in four languages", () => {
  assert.ok(every.length > 30);
  for (const step of every) {
    assert.ok(!(step.need && step.done) && !(step.done && step.action), step.why);
    if (step.need) assert.ok(step.action?.href?.startsWith("/manage/"), step.why);
    for (const phrase of [step.why, step.short, ...(step.action ? [step.action.label] : [])]) {
      for (const [hole, value] of [["{amount}", step.amount], ["{fee}", step.fee], ["{date}", step.date]] as const) if (phrase.includes(hole)) assert.ok(value, `${phrase} needs ${hole}`);
      assert.ok(YOU_COPY[phrase].length === 3 && YOU_COPY[phrase].every(Boolean), phrase);
    }
  }
});
