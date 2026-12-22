// Sample Cause v5 data and stand-in actions for local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1): the page loads this
// file in that mode alone. One made-up story keeps every figure consistent: $120.00 donated with $3.00 in tips and a 5%
// fee. The arithmetic is the real one (lib/cause-v5-money.ts), so a screen never shows a sum the contract would not give.
import { grossForArrival, MIN_WITHDRAW, withdrawRule, withdrawSplit } from "./cause-v5-money.ts";
import type { CauseV5Capability, CauseV5HomeRow, CauseV5Network, CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5ViewResult, CauseV5Withdrawal, CauseV5WithdrawRule } from "./cause-v5-view.ts";

export const PREVIEW_STATES = ["f0", "empty", "small", "checking", "not-sent", "failed", "sent", "f1", "f2", "moved", "again", "last", "all-out", "report", "frozen", "closed", "no-records", "no-fee"] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

/** Valid Stellar addresses nobody holds a key for: the format check needs a real checksum. */
export const PREVIEW_ADDRESS = "GD7QHLAJRABXX52DLMJU4QGQWDSSQL7UKZUTZZ4DAAAIICMZSR4YK4ZP";
export const PREVIEW_MEMO = "48217730";
const HASH = "3f9d1c7a52e84b06a1d7c93e5f2b8a640d1e7f3c9b5a2846e0c7d1f3a9b8e52c";
const STARTED = Date.UTC(2026, 11, 20, 7, 2);
const usd = (dollars: number) => BigInt(Math.round(dollars * 100)) * 100_000n;

type Books = {
  donated: bigint; feeBps: number; tips: bigint; network: CauseV5Network; withdrawals: CauseV5Withdrawal[]; provenUntil: number; proofs: number;
  moved: bigint; held: bigint; feeHeld: bigint; claimable: bigint; verified: boolean; flag: PreviewState;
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

function booksFor(state: PreviewState, network: CauseV5Network): Books {
  const hour = 3_600_000;
  const donated = state === "empty" ? 0n : state === "small" ? usd(12.4) : usd(120);
  const tips = state === "empty" ? 0n : usd(2.94);
  const books: Books = { donated, feeBps: state === "no-fee" ? 0 : 500, tips, network, withdrawals: [], provenUntil: 0, proofs: 0, moved: 0n, held: tips, feeHeld: 0n, claimable: 0n, verified: false, flag: state };
  const first = grossForArrival(MIN_WITHDRAW, books.feeBps), second = grossForArrival(usd(50), books.feeBps);
  if (["checking", "not-sent", "failed", "sent"].includes(state)) withdraw(books, first, "First withdrawal", state === "not-sent" ? "not_sent" : state as "checking", STARTED);
  if (["f1", "f2", "moved", "again", "last", "all-out", "report", "frozen"].includes(state)) {
    withdraw(books, first, "First withdrawal", "arrived", STARTED);
    withdraw(books, second, "20 lamp heads, first batch", "arrived", STARTED + 5 * hour);
  }
  if (["f2", "moved", "again"].includes(state)) prove(books, STARTED + 48 * hour);
  if (["moved", "again"].includes(state)) { books.moved = books.claimable; books.claimable = 0n; }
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
  const unproven = books.withdrawals.some(row => row.state !== "failed" && row.state !== "checking" && row.state !== "not_sent" && row.at > books.provenUntil);
  const no = (reason: Extract<CauseV5Capability, { allowed: false }>["reason"]): CauseV5Capability => ({ allowed: false, reason });
  const stopped = books.flag === "no-records" ? no("unavailable") : null;
  const row = last ?? null;
  return {
    routeId: "v5-1", title: "Solar lamps for Sitio Malinis", photoUrl: "/circles/generated/cebu-community-water.png", network: books.network,
    state: books.flag === "frozen" ? "Frozen" : "Open", kycWaived: books.network === "testnet", organizerFeeBps: books.feeBps,
    donatedUnits: String(books.donated), goalUnits: String(usd(300)), poolUnits: String(pool), withdrawnUnits: String(taken),
    withdrawClosesAt: Date.UTC(2027, 1, 28, 7), recordsAvailable: books.flag !== "no-records",
    steps: {
      withdraw: taken > 0n && !open ? "done" : "open", proof: taken === 0n || open === "checking" || open === "not_sent" ? "locked" : unproven ? "open" : "done",
      share: books.claimable > 0n ? "open" : books.moved > 0n && books.held === 0n ? "done" : "locked",
    },
    can: {
      withdraw: stopped ?? (books.flag === "frozen" ? no("frozen") : books.flag === "closed" ? no("withdrawals_closed") : pool === 0n ? no("nothing_to_withdraw") : open === "sent" ? no("arrival_not_confirmed") : open ? no("withdrawal_in_flight") : { allowed: true }),
      proof: stopped ?? (books.flag === "report" ? no("open_report") : books.flag === "frozen" ? no("frozen") : unproven ? { allowed: true } : no("nothing_new_to_prove")),
      claim: stopped ?? (books.claimable > 0n ? { allowed: true } : no("proof_needed")),
    },
    rule: asRule(books, pool, books.verified), firstRule: asRule(books, pool, false),
    destination: row ? { exchange: row.exchange, address: row.address, memo: row.memo, verified: books.verified, practice: books.network === "testnet" } : null,
    practiceDestination: books.network === "testnet" ? { address: PREVIEW_ADDRESS, memo: PREVIEW_MEMO } : null,
    withdrawals: books.withdrawals,
    share: { heldUnits: String(books.held), feeHeldUnits: String(books.feeHeld), claimableUnits: String(books.claimable), claimedUnits: String(books.moved) },
    proofCount: books.proofs, lastProofAt: books.proofs ? books.provenUntil : null,
  };
}

export const previewView = (state: PreviewState, network: CauseV5Network) => viewOf(booksFor(state, network));

export const PREVIEW_HOME_ROWS: CauseV5HomeRow[] = [
  { routeId: "v5-1", title: "Solar lamps for Sitio Malinis", photoUrl: "/circles/generated/cebu-community-water.png", poolUnits: String(usd(120)), withdrawnUnits: "0" },
  { routeId: "v5-2", title: "School kits for 40 children in Tarlac", photoUrl: "/circles/generated/tarlac-school-kits.png", poolUnits: String(usd(50.11)), withdrawnUnits: String(usd(153.2)) },
  { routeId: "v5-3", title: "Reading corner for the barangay library", photoUrl: "/circles/generated/barangay-library.png", poolUnits: "0", withdrawnUnits: String(usd(64)) },
];

/** Actions that change only this browser tab's sample. Nothing is sent anywhere. */
export function previewActions(state: PreviewState, network: CauseV5Network): CauseV5OrganizerActions {
  const books = booksFor(state, network);
  let intent: { gross: bigint; note: string; first: boolean; address: string; memo: string; exchange: CauseV5Withdrawal["exchange"] } | null = null;
  const later = <T,>(value: () => T) => new Promise<T>(resolve => setTimeout(() => resolve(value()), 500));
  const answer = (change: () => void) => later((): CauseV5ViewResult => { change(); return { ok: true, view: viewOf(books) }; });
  const set = (id: string, next: CauseV5Withdrawal["state"]) => { books.withdrawals = books.withdrawals.map(row => row.id === id ? { ...row, state: next, hash: next === "sent" || next === "arrived" ? HASH : row.hash } : row); };
  return {
    checkDestination: ({ address }) => later(() => address === PREVIEW_ADDRESS ? { ok: true as const } : { ok: false as const, code: "no_trustline" as const }),
    prepareWithdraw: input => later(() => {
      const saved = books.withdrawals[0];
      if (!saved || saved.address !== input.address || saved.memo !== input.memo) books.verified = false;
      const gross = BigInt(input.grossUnits), parts = withdrawSplit(gross, books.feeBps);
      intent = { gross, first: !books.verified, note: books.verified ? input.note : "First withdrawal", address: input.address, memo: input.memo, exchange: input.exchange };
      return { ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000, first: intent.first, note: intent.note, grossUnits: String(gross),
        arriveUnits: String(parts.toCause), vaultUnits: String(parts.vault), salapiUnits: String(parts.salapi), organizerUnits: String(parts.organizer) };
    }),
    confirmWithdraw: () => answer(() => { if (intent) withdraw(books, intent.gross, intent.note, intent.first ? "sent" : "arrived", Date.now(), intent); intent = null; }),
    sendAgain: id => answer(() => set(id, books.verified ? "arrived" : "sent")),
    reconcile: () => answer(() => { const last = books.withdrawals[0]; if (books.flag !== "checking" && last?.state === "checking") set(last.id, "sent"); }),
    markSeen: id => answer(() => { set(id, "arrived"); books.verified = true; }),
    prepareProof: () => later(() => ({ ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000 })),
    confirmProof: () => answer(() => prove(books, Date.now())),
    prepareShare: () => later(() => ({ ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000, amountUnits: String(books.claimable) })),
    confirmShare: () => answer(() => { books.moved += books.claimable; books.claimable = 0n; }),
  };
}
