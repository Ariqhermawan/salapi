// Sample donors' data for local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1), beside the organizer's (cause-v5-preview.ts):
// the same made-up cause, $120.00 given and two withdrawals, with every sum from lib/cause-v5-money.ts.
import { grossForArrival, tipSplit, withdrawSplit } from "./cause-v5-money.ts";
import { PREVIEW_ADDRESS } from "./cause-v5-preview.ts";
import type { CauseV5Gift, CauseV5GiftActions, CauseV5GiftReview, CauseV5Page, CauseV5PublicView, CauseV5PublicWithdrawal, CauseV5Refund, CauseV5RefundActions,
  CauseV5RefundFailure, CauseV5RefundFigures, CauseV5RefundStatus, CauseV5Return } from "./cause-v5-view.ts";
import { usdTextToUsdcUnits } from "./usdc-money.ts";

const HASH = "7b2e94c1d05f3a68e1c7b94d20f6a853b9e4d17c06a2f58be3d9147a5c0f8e61";
const DAY = 86_400_000;
export const GIVE_NOW = Date.UTC(2026, 11, 22, 5);
const usd = (dollars: number) => BigInt(Math.round(dollars * 100)) * 100_000n;

function taken(index: number, arrive: number, note: string, at: number, forwarded = true): CauseV5PublicWithdrawal {
  const gross = grossForArrival(usd(arrive), 500), parts = withdrawSplit(gross, 500);
  return { index, grossUnits: String(gross), arriveUnits: String(parts.toCause), forwarded, vaultUnits: String(parts.vault), salapiUnits: String(parts.salapi),
    organizerUnits: String(parts.organizer), note, at, hash: HASH };
}

/** `new`, `goal`, `way`, `many`, `paused`, `held`, `ended`, `closed`, `frozen`, `unread`, `own`; anything else is a cause that is open.
 *  `closed` and `frozen` take a refund's own sample after a dash (`closed-guest`, see `refundStatus`). In a `frozen` one with
 *  a `back` sample the last withdrawal never reached the organizer; in every `frozen` one it is newer than the last photos. */
export function giveView(sample: string): CauseV5PublicView {
  const name = sample.replace(/^(closed|frozen)-.*/, "$1");
  const outs = name === "new" ? [] : [taken(1, 50, "20 lamp heads, first batch", GIVE_NOW - 2 * DAY + 18_000_000, name !== "way"), taken(0, 15, "First withdrawal", GIVE_NOW - 2 * DAY)];
  if (name === "frozen") outs[0] = { ...outs[0], at: GIVE_NOW - DAY, feeReturned: true, ...(backOf(sample) ? { forwarded: false, stopped: true as const } : {}) };
  const more = name === "many" ? [taken(3, 12, "Cables", GIVE_NOW - DAY), taken(2, 20, "Poles", GIVE_NOW - DAY - 3_600_000)] : [];
  const withdrawals = [...more, ...outs], donated = name === "new" ? 0n : name === "goal" ? usd(312) : usd(120);
  const withdrawn = withdrawals.reduce((sum, row) => sum + BigInt(row.grossUnits), 0n);
  const page: CauseV5Page = {
    story: "Sitio Malinis has had no power since the storm took the line down in September. Children do their homework by kerosene lamp, and the health worker visits with a phone torch.\n\nWe are buying forty solar lamp heads with poles and cables, and putting them up with the neighbours: one on each house, two at the chapel and two at the water pump. Every lamp charges in the day and lasts the night.\n\nI will post the receipts and photos of every batch here.",
    organizer: "miraluz", helps: "Forty families in Sitio Malinis", location: "Cebu, Philippines",
    photos: ["/circles/generated/cebu-community-water.png", "/circles/generated/barangay-library.png", "/circles/generated/tarlac-school-kits.png"], video: null,
    budget: [{ item: "Solar lamp heads", qty: 40, unitCents: 600 }, { item: "Poles and cables", qty: 40, unitCents: 150 }],
    partner: null, helpsProofs: [{ url: "/circles/generated/barangay-library.png", mimeType: "image/png" }],
  };
  return {
    routeId: "v5-1", title: "Solar lamps for Sitio Malinis", category: "Community", summary: "Solar lamps for forty homes with no power since the storm.",
    photoUrl: "/circles/generated/cebu-community-water.png", page: name === "unread" ? null : page, network: "testnet",
    state: name === "paused" ? "Paused" : name === "ended" ? "Ended" : name === "closed" ? "Refunding" : name === "frozen" ? "Frozen" : "Open",
    ...(name === "held" ? { held: true as const } : {}), unlisted: false, kycWaived: true, creator: PREVIEW_ADDRESS, createdAt: GIVE_NOW - (name === "closed" ? 80 : 9) * DAY,
    deadlineAt: GIVE_NOW + (name === "ended" ? -2 * DAY : name === "closed" ? -62 * DAY : 21 * DAY), goalUnits: String(usd(300)), donatedUnits: String(donated),
    donorCount: name === "new" ? 0 : 9, withdrawnUnits: String(withdrawn), refundedUnits: "0", poolUnits: String(donated - withdrawn), organizerFeeBps: 500,
    proofCount: outs.length ? 1 : 0, lastProofAt: outs.length ? GIVE_NOW - DAY - 7_200_000 : null,
    withdrawals: name === "unread" ? null : withdrawals,
    proofs: name === "unread" ? null : outs.length ? [{ index: 0, at: GIVE_NOW - DAY - 7_200_000, photos: ["/circles/generated/tarlac-school-kits.png", "/circles/generated/barangay-library.png"] }] : [],
    gifts: name === "unread" ? null : name === "new" ? [] : [["@anaruiz", 20, 1], [null, 50, 5], ["@bagussaputra", 50, 8]].map(([donor, amount, days], index) => ({
      hash: HASH.slice(0, -1) + index, donor: donor as string | null, donorPhotoUrl: null, amountUnits: String(usd(Number(amount))), at: GIVE_NOW - Number(days) * DAY })),
  };
}

export const giveSample = (name: string) => ({
  xlm: { nativeStroops: "0", reserveStroops: "0", liabilitiesStroops: "0", availableStroops: "0", checkedAt: new Date(GIVE_NOW).toISOString() },
  usdc: { trustline: name !== "no-usdc", authorized: name !== "no-usdc", availableUnits: String(usd(name === "no-usdc" ? 0 : name === "poor" ? 0.4 : 97)) },
  handle: name === "no-name" ? null : "sampleuser",
});

/** `blocked` cannot read an open gift until the button asks again (React opens a screen twice in development). `checking`, `failed` and `lost` answer Donate with that outcome; `earlier` with a gift from another tab; `refused` with one of the server's refusals. */
export function giveActions(name: string): CauseV5GiftActions {
  let review: CauseV5GiftReview | null = null, reads = 0;
  const later = <T,>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), name === "sending" ? 600_000 : 500));
  const gift = (state: string): CauseV5Gift => {
    const amount = review ? BigInt(review.amountUnits) : usd(5), tip = review ? BigInt(review.tipUnits) : usd(1), split = tipSplit(tip);
    if (state === "checking" || state === "failed") return { state, hash: HASH };
    return { state: "confirmed", receipt: { routeId: "v5-1", title: "Solar lamps for Sitio Malinis", amountUnits: String(amount), tipUnits: String(tip), tipVaultUnits: String(split.vault),
      tipSalapiUnits: String(split.salapi), tipOrganizerUnits: String(split.organizer), totalUnits: String(amount + tip), hash: HASH, at: GIVE_NOW } };
  };
  return {
    prepareGift: ({ routeId, amountUsd, tipUsd }) => {
      if (name === "refused") return Promise.resolve({ ok: false as const, code: "network_fee" as const });
      const amount = usdTextToUsdcUnits(amountUsd) ?? 0n, tip = usdTextToUsdcUnits(tipUsd) ?? 0n, split = tipSplit(tip);
      review = { ok: true, intentId: "preview", expiresAt: Date.now() + 120_000, routeId, title: "Solar lamps for Sitio Malinis", amountUnits: String(amount), tipUnits: String(tip),
        tipVaultUnits: String(split.vault), tipSalapiUnits: String(split.salapi), tipOrganizerUnits: String(split.organizer), totalUnits: String(amount + tip) };
      return Promise.resolve(review);
    },
    confirmGift: () => name === "lost" ? Promise.reject(new Error("lost")) : name === "earlier" ? later({ ok: false as const, code: "gift_checking" as const, gift: gift(name) }) : later({ ok: true as const, gift: gift(name) }),
    checkGift: () => later({ ok: true as const, gift: gift(name) }),
    pendingGift: () => name === "blocked" && reads++ < 2 ? Promise.reject(new Error("unread")) : later({ ok: true as const, gift: null }),
    cancelGift: () => Promise.resolve({ ok: false }),
  };
}

/** One donor's part of the sample cause: $12.3456789 of it, and $1.96 of held tips and fee when Salapi stopped it. */
function refundFigures(frozen: boolean, incomeOnly = false): CauseV5RefundFigures {
  const share = incomeOnly ? 0n : 123_456_789n, cut = frozen ? 0n : share / 100n, income = frozen ? usd(1.96) : 0n;
  return { routeId: "v5-1", title: "Solar lamps for Sitio Malinis", shareUnits: String(share), vaultUnits: String(cut), salapiUnits: String(cut),
    incomeUnits: String(income), payoutUnits: String(share - 2n * cut + income) };
}

/** `frozen-back`: a part of the stopped withdrawal beside the contract's refund, `-backonly` without one, `-backfee` while
 *  Salapi can't pay the contract's, and `-backbusy`, `-backwait`, `-backdone` and `-backunread`, for what became of it. While
 *  one of the two is confirming: `-backsent` is that part, `-backrefund` the contract's refund.
 *  $5.8333334 of the $50.00. */
function backOf(name: string): CauseV5Return | "unavailable" | null {
  const way = name.split("-")[1] ?? "";
  if (!name.startsWith("frozen") || !way.startsWith("back")) return null;
  if (way === "backunread") return "unavailable";
  const state = way === "backwait" || way === "backsent" ? "checking" : way === "backdone" ? "confirmed" : "waiting";
  return { units: "58333334", state, hash: state === "waiting" ? null : HASH, at: state === "confirmed" ? GIVE_NOW : 0 };
}

/** After `closed-` or `frozen-`: `guest`, `none`, `unread`, `checking`, `done`, `more` (paid before the stop, tips and fee now), and `backOf`'s. */
export function refundStatus(name: string): CauseV5RefundStatus | CauseV5RefundFailure {
  const frozen = name.startsWith("frozen"), way = name.split("-")[1] ?? "", closesAt = GIVE_NOW + 363 * DAY;
  if (way === "guest" || way === "unread") return { ok: false, code: way === "guest" ? "signed_out" : "unavailable" };
  const paid = (figures: CauseV5RefundFigures): CauseV5Refund => ({ state: "confirmed", receipt: { ...figures, hash: HASH, at: GIVE_NOW } });
  return { ok: true, closesAt, back: backOf(name), offer: ["none", "checking", "done", "backonly", "backwait", "backdone", "backunread", "backrefund"].includes(way) ? null : refundFigures(frozen, way === "more"),
    last: way === "checking" || way === "backrefund" ? { state: "checking", hash: HASH } : way === "done" || way === "backdone" ? paid(refundFigures(frozen)) : way === "more" ? paid(refundFigures(false)) : null };
}

/** `usdc` and `expired` refuse as the server does, `lost` never answers. Anything else pays. */
export function refundActions(name: string): CauseV5RefundActions {
  const frozen = name.startsWith("frozen"), way = name.split("-")[1] ?? "", figures = refundFigures(frozen, way === "more");
  const later = <T,>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), 500));
  const paid: CauseV5Refund = { state: "confirmed", receipt: { ...figures, hash: HASH, at: GIVE_NOW } };
  const waiting = backOf(name), back: CauseV5Return | null = waiting && waiting !== "unavailable" ? { ...waiting, state: "confirmed", hash: HASH, at: GIVE_NOW } : null;
  let done = false, returned = false;
  const before = refundStatus(name), offer = before.ok ? before.offer : null;
  return {
    refundStatus: () => later(done || returned ? { ok: true as const, offer: done ? null : offer, last: done ? paid : before.ok ? before.last : null, closesAt: GIVE_NOW + 363 * DAY, back: returned ? back : waiting } : refundStatus(name)),
    prepareRefund: () => later(way === "usdc" ? { ok: false as const, code: "no_trustline" as const } : way === "backfee" ? { ok: false as const, code: "network_fee" as const } : { ok: true as const, intentId: "preview", expiresAt: Date.now() + 120_000, ...figures }),
    confirmRefund: async () => {
      if (way === "lost") throw new Error("lost");
      if (way === "expired") return later({ ok: false as const, code: "expired" as const });
      done = true;
      return later({ ok: true as const, refund: paid });
    },
    checkRefund: () => later({ ok: true as const, refund: paid }),
    cancelRefund: () => Promise.resolve({ ok: way === "lost" }),
    takeReturn: () => {
      if (way === "backbusy" || !back) return later({ ok: false as const, code: "return_busy" as const });
      returned = true;
      return later({ ok: true as const, back });
    },
  };
}
