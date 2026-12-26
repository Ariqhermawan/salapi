// Sample Cause v5 data and stand-in actions for local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1): the page loads this
// file in that mode alone. One made-up story keeps every figure consistent: $120.00 donated with $3.00 in tips and a 5%
// fee. The arithmetic is the real one (lib/cause-v5-money.ts), so a screen never shows a sum the contract would not give.
import { grossForArrival, homeMoney, MIN_WITHDRAW, withdrawRule, withdrawSplit } from "./cause-v5-money.ts";
import { FIRST_WITHDRAWAL_NOTE } from "./cause-v5-withdrawal.ts";
import { causeV2GoalCents } from "./cause-v2-edit.ts";
import type { HomeCause, HomeRecentDonations } from "./home-campaigns.ts";
import type { CauseV5Capability, CauseV5HomeRow, CauseV5IncomeSend, CauseV5Network, CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5ViewResult, CauseV5Withdrawal, CauseV5WithdrawRule } from "./cause-v5-view.ts";

export const PREVIEW_STATES = ["f0", "empty", "small", "lost", "checking", "not-sent", "not-sent-more", "failed", "sent", "f1", "f2", "moved", "again", "last", "all-out", "report", "reviewing", "reviewing-held", "held", "held-waits", "frozen", "frozen-held", "closed", "no-records", "no-fee",
  "income-unconfirmed", "income-reviewing", "income-checking", "income-not-sent", "income-old-address", "income-stopped", "income-failed", "income-sent", "income-unread", "income-refused", "income-unknown-amount"] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

/** Valid Stellar addresses nobody holds a key for: the format check needs a real checksum. */
export const PREVIEW_ADDRESS = "GD7QHLAJRABXX52DLMJU4QGQWDSSQL7UKZUTZZ4DAAAIICMZSR4YK4ZP";
export const PREVIEW_MEMO = "48217730";
const HASH = "3f9d1c7a52e84b06a1d7c93e5f2b8a640d1e7f3c9b5a2846e0c7d1f3a9b8e52c";
const STARTED = Date.UTC(2026, 11, 20, 7, 2);
const PREVIEW_STORY = "Sitio Malinis has no power line yet. Each lamp lets a family cook, study and walk home after dark. The lamps are bought in Cebu and carried up by boat.";
const usd = (dollars: number) => BigInt(Math.round(dollars * 100)) * 100_000n;

type Books = {
  donated: bigint; feeBps: number; tips: bigint; network: CauseV5Network; withdrawals: CauseV5Withdrawal[]; provenUntil: number; proofs: number;
  moved: bigint; held: bigint; feeHeld: bigint; claimable: bigint; verified: boolean; flag: PreviewState;
  standing: "Open" | "Paused" | "Ended"; unlisted: boolean;
  title: string; story: string; goal: bigint; photoUrl: string; editUntil: number;
  income: CauseV5IncomeSend | null; sentOn: bigint;
};

const asRule = (books: Books, pool: bigint, verified: boolean): CauseV5WithdrawRule => {
  const rule = withdrawRule({ pool, verified, organizerFeeBps: books.feeBps });
  return rule.kind === "none" ? rule : rule.kind === "test" ? { kind: "first", grossUnits: String(rule.gross), arriveUnits: String(rule.arrive) }
    : { kind: "range", minUnits: String(rule.min), maxUnits: String(rule.max) };
};

function withdraw(books: Books, gross: bigint, note: string, state: CauseV5Withdrawal["state"], at: number, to = { address: PREVIEW_ADDRESS, memo: PREVIEW_MEMO, exchange: "binance" as CauseV5Withdrawal["exchange"] }) {
  const parts = withdrawSplit(gross, books.feeBps);
  const first = !books.verified;
  books.withdrawals = [{ id: `w${books.withdrawals.length + 1}`, state, first, arriveUnits: String(parts.toCause), grossUnits: String(gross), note, at,
    practice: books.network === "testnet", ...to, hash: state === "sent" || state === "arrived" ? HASH : null }, ...books.withdrawals];
  if (state !== "failed") { books.held += parts.organizer; books.feeHeld += parts.organizer; }
  if (state === "arrived") books.verified = true;
}
function prove(books: Books, at: number) { books.claimable += books.held; books.held = 0n; books.feeHeld = 0n; books.proofs += 1; books.provenUntil = at; }

/** The open fee and tips claimed on their way to the exchange, as far as `state` says. */
function sendIncome(books: Books, state: CauseV5IncomeSend["state"], at: number) {
  const amount = books.claimable;
  books.income = { id: "i1", state, again: { allowed: true }, amountUnits: state === "failed" || state === "unknown_amount" ? null : String(amount), at, exchange: "binance", practice: books.network === "testnet",
    address: PREVIEW_ADDRESS, memo: PREVIEW_MEMO, hash: state === "sent" ? HASH : null };
  if (state === "failed") return;
  books.moved += amount; books.claimable = 0n;
  if (state === "sent") books.sentOn += amount;
}

function booksFor(state: PreviewState, network: CauseV5Network): Books {
  const hour = 3_600_000;
  const donated = state === "empty" ? 0n : state === "small" ? usd(12.4) : usd(120);
  const tips = state === "empty" ? 0n : usd(2.94);
  const books: Books = { donated, feeBps: state === "no-fee" ? 0 : 500, tips, network, withdrawals: [], provenUntil: 0, proofs: 0, moved: 0n, held: tips, feeHeld: 0n, claimable: 0n, verified: false, flag: state, standing: "Open", unlisted: false, income: null,
    title: "Solar lamps for Sitio Malinis", story: PREVIEW_STORY, goal: usd(300), photoUrl: "/circles/generated/cebu-community-water.png", editUntil: Date.now() + 15 * 60_000, sentOn: 0n };
  const first = grossForArrival(MIN_WITHDRAW, books.feeBps), second = grossForArrival(usd(50), books.feeBps);
  if (["checking", "not-sent", "reviewing-held", "held-waits", "frozen-held", "failed", "sent", "income-unconfirmed"].includes(state)) withdraw(books, first, FIRST_WITHDRAWAL_NOTE, ["not-sent", "reviewing-held", "held-waits", "frozen-held"].includes(state) ? "not_sent" : state === "income-unconfirmed" ? "sent" : state as "checking", STARTED);
  if (["not-sent-more", "f1", "f2", "moved", "again", "last", "all-out", "report", "reviewing", "held", "frozen"].includes(state) || state.startsWith("income-") && state !== "income-unconfirmed") {
    withdraw(books, first, FIRST_WITHDRAWAL_NOTE, "arrived", STARTED);
    withdraw(books, second, "20 lamp heads, first batch", state === "not-sent-more" ? "not_sent" : "arrived", STARTED + 5 * hour);
  }
  if (["f2", "held", "moved", "again"].includes(state) || state.startsWith("income-")) prove(books, STARTED + 48 * hour);
  if (["moved", "again"].includes(state)) { books.moved = books.claimable; books.claimable = 0n; }
  const on = ({ "income-checking": "checking", "income-not-sent": "not_sent", "income-old-address": "not_sent", "income-stopped": "not_sent", "income-failed": "failed", "income-sent": "sent", "income-unread": "sent", "income-refused": "not_sent", "income-unknown-amount": "unknown_amount" } as const)[state as "income-sent"];
  if (on) sendIncome(books, on, STARTED + 49 * hour);
  if (state === "income-refused" && books.income) books.income = { ...books.income, refused: "network_fee" };
  if (state === "again") withdraw(books, grossForArrival(usd(30), books.feeBps), "Poles and cables", "arrived", STARTED + 72 * hour);
  if (state === "last") withdraw(books, grossForArrival(usd(37), books.feeBps), "Poles and cables", "arrived", STARTED + 72 * hour);
  if (state === "all-out") withdraw(books, donated - first - second, "Poles and cables", "arrived", STARTED + 72 * hour);
  return books;
}

function viewOf(books: Books): CauseV5OrganizerView {
  const taken = books.withdrawals.reduce((sum, row) => row.state === "failed" ? sum : sum + BigInt(row.grossUnits), 0n);
  const pool = books.donated - taken;
  const last = books.withdrawals[0];
  const open = last && (last.state === "checking" || last.state === "not_sent" || last.state === "sent") ? last.state : null;
  const unproven = books.withdrawals.some(row => row.state !== "failed" && row.state !== "checking" && row.at > books.provenUntil);
  const no = (reason: Extract<CauseV5Capability, { allowed: false }>["reason"]): CauseV5Capability => ({ allowed: false, reason });
  const stopped = books.flag === "no-records" ? no("unavailable") : null;
  const frozen = books.flag === "frozen" || books.flag === "frozen-held", closed = frozen || books.flag === "closed";
  const reviewing = books.flag === "reviewing" || books.flag === "reviewing-held" || books.flag === "income-reviewing" || books.flag === "income-stopped";
  const held = books.flag === "held" || books.flag === "held-waits";
  const row = last ?? null;
  const unread = books.flag === "income-unread", again = reviewing ? no("under_review") : books.flag === "income-old-address" ? no("address_not_confirmed") : { allowed: true as const };
  const sending = books.income?.state === "checking" || books.income?.state === "not_sent";
  return {
    routeId: "v5-1", title: books.title, photoUrl: books.photoUrl, network: books.network,
    state: frozen ? "Frozen" : closed ? "Refunding" : books.standing, kycWaived: books.network === "testnet", organizerFeeBps: books.feeBps,
    donatedUnits: String(books.donated), goalUnits: String(books.goal), poolUnits: String(pool), withdrawnUnits: String(taken),
    withdrawClosesAt: Date.UTC(2027, 1, 28, 7), recordsAvailable: books.flag !== "no-records",
    steps: {
      // As the server answers them (lib/cause-v5-view-model.ts stepStates).
      withdraw: pool === 0n && taken > 0n ? "done" : closed ? "locked" : "open", proof: !books.withdrawals.some(row => row.state !== "failed" && row.state !== "checking") || frozen ? "locked" : unproven ? "open" : "done",
      share: books.claimable > 0n ? "open" : books.moved > 0n && books.held === 0n ? "done" : "locked",
    },
    can: {
      withdraw: stopped ?? (frozen ? no("frozen") : books.flag === "closed" ? no("withdrawals_closed") : held ? no("held") : reviewing ? no("under_review") : pool === 0n ? no("nothing_to_withdraw") : open === "sent" ? no("arrival_not_confirmed") : open ? no("withdrawal_in_flight") : { allowed: true }),
      send: stopped ?? (frozen ? no("frozen") : held ? no("held") : reviewing ? no("under_review") : { allowed: true }),
      proof: stopped ?? (books.flag === "report" || reviewing ? no("open_report") : frozen ? no("frozen") : unproven ? { allowed: true } : no("nothing_new_to_prove")),
      claim: stopped ?? (books.claimable > 0n ? held ? no("held") : { allowed: true } : no("proof_needed")),
    },
    settings: { unlisted: books.unlisted, donations: frozen ? no("frozen") : closed || books.standing === "Ended" ? no("ended") : { allowed: true },
      listing: frozen ? no("frozen") : { allowed: true },
      // Only a cause nobody withdrew from yet is still in its first minutes here.
      edit: { can: frozen ? no("frozen") : closed || books.standing === "Ended" ? no("ended") : last ? no("edit_closed") : { allowed: true },
        closesAt: last ? STARTED : books.editUntil, story: books.flag === "no-records" ? null : books.story, photoCount: 3 } },
    rule: asRule(books, pool, books.verified), firstRule: asRule(books, pool, false),
    destination: row ? { exchange: row.exchange, address: row.address, memo: row.memo, verified: books.verified, practice: books.network === "testnet" } : null,
    practiceDestination: books.network === "testnet" ? { address: PREVIEW_ADDRESS, memo: PREVIEW_MEMO } : null,
    withdrawals: books.withdrawals,
    share: { heldUnits: String(books.held), feeHeldUnits: String(books.feeHeld), claimableUnits: String(books.claimable), claimedUnits: String(books.moved) },
    income: {
      can: stopped ?? (books.claimable === 0n ? no("proof_needed") : frozen ? no("frozen") : held ? no("held") : reviewing ? no("under_review") : sending ? no("withdrawal_in_flight")
        : books.verified ? { allowed: true } : no("address_not_confirmed")),
      destination: row && books.verified ? { exchange: row.exchange, address: row.address, memo: row.memo, practice: books.network === "testnet" } : null,
      recordsAvailable: !unread, last: unread || !books.income ? null : { ...books.income, again }, sentUnits: unread ? "0" : String(books.sentOn),
      movedUnits: unread ? "0" : String(books.moved - books.sentOn - (sending ? BigInt(books.income?.amountUnits ?? "0") : 0n)),
    },
    proofCount: books.proofs, lastProofAt: books.proofs ? books.provenUntil : null,
  };
}

export const previewView = (state: PreviewState, network: CauseV5Network) => viewOf(booksFor(state, network));

/** The fields Home does not draw are the same on every row here. */
export const PREVIEW_HOME_ROWS: CauseV5HomeRow[] = [
  { routeId: "v5-1", state: "Open" as const, donatedUnits: String(usd(120)), goalUnits: String(usd(500)), title: "Solar lamps for Sitio Malinis", photoUrl: "/circles/generated/cebu-community-water.png", organizerFeeBps: 500, withdrawableUnits: String(usd(120)), withdrawnUnits: "0" },
  { routeId: "v5-2", state: "Open" as const, donatedUnits: String(usd(203.31)), goalUnits: String(usd(400)), title: "School kits for 40 children in Tarlac", photoUrl: "/circles/generated/tarlac-school-kits.png", organizerFeeBps: 500, withdrawableUnits: String(usd(50.11)), withdrawnUnits: String(usd(153.2)) },
  { routeId: "v5-3", state: "Open" as const, donatedUnits: String(usd(64)), goalUnits: String(usd(64)), title: "Reading corner for the barangay library", photoUrl: "/circles/generated/barangay-library.png", organizerFeeBps: 500, withdrawableUnits: "0", withdrawnUnits: String(usd(64)) },
  { routeId: "v5-4", state: "Open" as const, donatedUnits: String(usd(4584.75)), goalUnits: String(usd(6000)), title: "Rice for ten families after the flood", photoUrl: null, organizerFeeBps: 500, withdrawableUnits: String(usd(1204.55)), withdrawnUnits: String(usd(3380.2)) },
  { routeId: "v5-5", state: "Open" as const, donatedUnits: String(usd(0)), goalUnits: String(usd(250)), title: "Wheelchair for Lolo Ben", photoUrl: null, organizerFeeBps: 500, withdrawableUnits: "0", withdrawnUnits: "0" },
].map(row => ({ category: "Community", createdAt: 1_797_900_000_000, donorCount: 4, unlisted: false, onProfile: true, unsettled: null, poolUnits: row.withdrawableUnits, ...row,
  money: homeMoney({ ...row, pool: BigInt(row.withdrawableUnits), withdrawn: BigInt(row.withdrawnUnits), feeBase: 0n, incomeHeld: 0n, feeHeld: 0n, incomeClaimable: 0n, incomeClaimed: 0n }) }));

const homeCause = (id: number, title: string, category: string, photo: string, goal: number, raised: number, donors: number, handle: string, place: string): HomeCause => ({
  id: `v3-${id}`, title, category, coverSrc: `/circles/generated/${photo}.png`, createdAt: String(HOME_NOW - id * 86_400), fundingDeadline: String(HOME_NOW + (10 + id) * 86_400),
  goal: String(usd(goal)), total: String(usd(raised)), netTotal: String(usd(raised)), recentDonorCount: donors, donorCount: donors, state: "Funding",
  organizer: { wallet: `G${handle.toUpperCase()}`, handle, place },
});
const HOME_NOW = 1_797_900_000;
/** The public half of Home around the organizer's list, as the live catalog answers. */
export const PREVIEW_HOME = { status: "ready" as const, listed: true, now: String(HOME_NOW), causes: [
  homeCause(1, "Clean water for a coastal village in Cebu", "Community", "cebu-community-water", 500, 312, 9, "rico", "Cebu, Philippines"),
  homeCause(2, "School kits for 40 children in Tarlac", "Education", "tarlac-school-kits", 300, 188.5, 6, "mila", "Tarlac, Philippines"),
  homeCause(3, "Reading corner for the barangay library", "Education", "barangay-library", 200, 41, 2, "ana", "Bohol, Philippines"),
] };
const homeGift = (id: string, usdc: number, handle: string) => ({ id, amountStroops: String(usd(usdc)), createdAt: String(HOME_NOW - 600), display: { kind: "public_handle" as const, handle } });
export const PREVIEW_HOME_DONATIONS: HomeRecentDonations = new Map([
  ["v3-1", [homeGift("a", 15, "rico"), homeGift("b", 5, "mila")]], ["v3-2", [homeGift("c", 20, "jo")]], ["v3-3", [homeGift("d", 10, "ana")]],
]);

/** Actions that change only this browser tab's sample. Nothing is sent anywhere. */
export function previewActions(state: PreviewState, network: CauseV5Network): CauseV5OrganizerActions {
  const books = booksFor(state, network);
  let apply = () => {};
  let intent: { gross: bigint; note: string; first: boolean; address: string; memo: string; exchange: CauseV5Withdrawal["exchange"] } | null = null;
  const later = <T,>(value: () => T) => new Promise<T>(resolve => setTimeout(() => resolve(value()), 500));
  const reviewed = (change: () => void) => later(() => { apply = change; return { ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000 }; });
  const answer = (change: () => void) => later((): CauseV5ViewResult => { change(); return { ok: true, view: viewOf(books) }; });
  const again = (id: string, amountUnits: string, { exchange, practice, address, memo }: Pick<CauseV5IncomeSend, "exchange" | "practice" | "address" | "memo">) =>
    later(() => ({ ok: true as const, intentId: id, expiresAt: Date.now() + 120_000, amountUnits, exchange, practice, address, memo }));
  const set = (id: string, next: CauseV5Withdrawal["state"]) => { books.withdrawals = books.withdrawals.map(row => row.id === id ? { ...row, state: next, hash: next === "sent" || next === "arrived" ? HASH : row.hash } : row); };
  return {
    checkDestination: ({ address }) => later(() => address === PREVIEW_ADDRESS ? { ok: true as const } : { ok: false as const, code: network === "testnet" ? "no_account" as const : "no_trustline" as const }),
    prepareWithdraw: input => later(() => {
      const saved = books.withdrawals[0];
      if (!saved || saved.address !== input.address || saved.memo !== input.memo) books.verified = false;
      const gross = BigInt(input.grossUnits), parts = withdrawSplit(gross, books.feeBps);
      intent = { gross, first: !books.verified, note: books.verified ? input.note : FIRST_WITHDRAWAL_NOTE, address: input.address, memo: input.memo, exchange: input.exchange };
      return { ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000, first: intent.first, note: intent.note, grossUnits: String(gross),
        arriveUnits: String(parts.toCause), vaultUnits: String(parts.vault), salapiUnits: String(parts.salapi), organizerUnits: String(parts.organizer) };
    }),
    confirmWithdraw: () => {
      const asked = intent;
      intent = null;
      const land = () => { if (asked) withdraw(books, asked.gross, asked.note, asked.first ? "sent" : "arrived", Date.now(), asked); };
      if (state !== "lost") return answer(land);
      setTimeout(land, 12_000); // The answer is lost at once, and the payment lands only after a few reads.
      return Promise.reject(new Error("lost"));
    },
    prepareSendAgain: id => { const row = books.withdrawals.find(one => one.id === id)!; return again(id, row.arriveUnits, row); },
    confirmSendAgain: id => answer(() => set(id, books.verified ? "arrived" : "sent")),
    prepareAddress: input => later(() => {
      const row = books.withdrawals.find(({ id }) => id === input.withdrawalId)!, parts = withdrawSplit(BigInt(row.grossUnits), books.feeBps);
      intent = { gross: BigInt(row.grossUnits), note: row.note, first: true, address: input.address, memo: input.memo, exchange: input.exchange };
      return { ok: true as const, intentId: row.id, expiresAt: Date.now() + 120_000, first: true, note: row.note, grossUnits: row.grossUnits,
        arriveUnits: row.arriveUnits, vaultUnits: String(parts.vault), salapiUnits: String(parts.salapi), organizerUnits: String(parts.organizer) };
    }),
    confirmAddress: id => answer(() => {
      books.withdrawals = books.withdrawals.map(row => row.id === id && intent ? { ...row, first: true, address: intent.address, memo: intent.memo, exchange: intent.exchange } : row);
      books.verified = false; set(id, "sent");
    }),
    reconcile: () => answer(() => { const last = books.withdrawals[0]; if (books.flag !== "checking" && last?.state === "checking") set(last.id, "sent"); }),
    markSeen: id => answer(() => { set(id, "arrived"); books.verified = true; }),
    prepareProof: () => later(() => ({ ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000 })),
    confirmProof: () => answer(() => prove(books, Date.now())),
    prepareShare: () => later(() => ({ ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000, amountUnits: String(books.claimable) })),
    confirmShare: () => answer(() => { books.moved += books.claimable; books.claimable = 0n; }),
    prepareSetting: (_, change) => reviewed(() => {
      if (change === "hide" || change === "show") books.unlisted = change === "hide";
      else books.standing = change === "end" ? "Ended" : change === "pause" ? "Paused" : "Open";
    }),
    prepareEdit: (_, edit) => reviewed(() => {
      if ("goalUsd" in edit) books.goal = BigInt(causeV2GoalCents(edit.goalUsd)) * 100_000n; else Object.assign(books, edit);
    }),
    prepareCover: () => reviewed(() => { books.photoUrl = "/circles/generated/barangay-library.png"; }),
    confirmSetting: () => {
      if (state !== "lost") return answer(apply);
      setTimeout(apply, 12_000); // As a lost withdrawal above.
      return Promise.reject(new Error("lost"));
    },
    checkSetting: () => answer(() => {}),
    prepareIncomeSend: () => later(() => ({ ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000, amountUnits: String(books.claimable),
      exchange: books.withdrawals[0].exchange, address: books.withdrawals[0].address, memo: books.withdrawals[0].memo })),
    confirmIncomeSend: () => answer(() => sendIncome(books, "sent", Date.now())),
    prepareIncomeAgain: id => again(id, books.income?.amountUnits ?? "0", books.income!),
    confirmIncomeAgain: () => answer(() => { if (books.income) { books.sentOn += BigInt(books.income.amountUnits ?? "0"); books.income = { ...books.income, state: "sent", hash: HASH }; } }),
    keepIncome: () => answer(() => { books.income = null; }),
  };
}
