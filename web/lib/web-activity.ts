import { receiptKind } from "./activity-receipt.ts";
import { formatUsdcList } from "./usdc-money.ts";
import type { WalletActivityItem } from "./wallet-activity";

// Activity in the web version on a computer (owner pick, 16 Dec 2026: board "Activity web · Opsi 2 + History"): the
// month on a rail with kind filters and their counts, the movements as a table by day, and a History of the picked
// row's other side. Pure, so tests run it directly.

export type WebActivityFilter = "all" | "donated" | "vault" | "sent" | "tip" | "received" | "topup" | "withdraw";

/** One kind per filter; a tip, sent or received, is under Tips only. A room or savings movement is under All only. */
export const WEB_ACTIVITY_FILTERS: Record<WebActivityFilter, (item: WalletActivityItem) => boolean> = {
  all: () => true,
  donated: item => receiptKind(item) === "donation",
  vault: item => receiptKind(item) === "vault",
  sent: item => receiptKind(item) === "transfer" && item.direction === "sent" && !item.tip,
  tip: item => Boolean(item.tip),
  received: item => item.direction === "received" && receiptKind(item) !== "topup" && !item.tip,
  topup: item => receiptKind(item) === "topup",
  withdraw: item => receiptKind(item) === "withdrawal",
};

/** The other side a History gathers: one cause (its gifts, refunds and payouts), the Disaster Vault, Salapi for the
 *  sign-up grant, or one wallet. A movement with none of these is its own. */
export function activityParty(item: WalletActivityItem): string {
  const context = item.context;
  if (item.grant && !context) return "salapi";
  if (context && context.type !== "wallet-withdrawal") {
    if (context.type.startsWith("disaster-")) return "vault";
    if (context.referenceId) return `${context.type.split("-")[0]}:${context.contractId}:${context.referenceId}`;
  }
  return item.counterparty ? `wallet:${item.counterparty}` : `item:${item.id}`;
}

/** Where money out went, in the rail's bar and legend order. */
export type WebActivityOutGroup = "donated" | "vault" | "sent" | "tip" | "withdraw" | "other";

export type WebActivityMonth = {
  /** The newest movement's month in this viewer's time zone, as its first day ("2026-12-01T00:00:00"). */
  start: Date;
  /** USDC units in and out that month. XLM movements are left out (their dollars are a value at the time, not money). */
  inUnits: bigint;
  outUnits: bigint;
  out: Record<WebActivityOutGroup, bigint>;
  /** XLM movements that month, which the totals leave out. */
  xlm: number;
  /** The read stops inside this month (an earlier page exists and its oldest movement is still this month). */
  partial: boolean;
};

/** One month's movements in USDC by group (owner, 16 Dec 2026: the card counts the whole calendar month). */
export type WebActivityTotals = {
  inUnits: bigint; out: Record<WebActivityOutGroup, bigint>; xlm: number; transfers: number;
  /** The causes given to that month, and the gifts among the XLM movements (so `out.donated` leaves them out). Null when
   *  the answer does not say (a server from before these two). */
  causes: number | null; xlmGifts: number | null;
};
const OUT_GROUPS = ["donated", "vault", "sent", "tip", "withdraw", "other"] as const;

const monthOf = (iso: string) => { const at = new Date(iso); return new Date(at.getFullYear(), at.getMonth(), 1); };

/** The newest movement's month in USDC, from `items` (newest first, as the read returns them). */
/** The viewer's calendar month (their time zone, as the table's days) an instant falls in, as ms bounds [from, to). */
export function monthRange(iso: string): { from: number; to: number } {
  const start = monthOf(iso);
  return { from: start.getTime(), to: new Date(start.getFullYear(), start.getMonth() + 1, 1).getTime() };
}

/** The movements inside [from, to) in USDC: in, and out by where it went. XLM is counted, never summed. The rail and the
 *  server's month read (lib/server/walletActivityMonth.ts) share it, so a movement lands in the same group as its row. */
export function activityTotals(items: WalletActivityItem[], from: number, to: number): WebActivityTotals {
  const out: Record<WebActivityOutGroup, bigint> = { donated: 0n, vault: 0n, sent: 0n, tip: 0n, withdraw: 0n, other: 0n };
  let inUnits = 0n;
  let xlm = 0;
  let transfers = 0;
  let xlmGifts = 0;
  const causes = new Set<string>();
  for (const item of items) {
    const at = Date.parse(item.createdAt);
    if (!(at >= from && at < to)) continue;
    transfers += 1;
    if (item.asset.code === "XLM") xlm += 1;
    if (WEB_ACTIVITY_FILTERS.donated(item)) { causes.add(activityParty(item)); if (item.asset.code === "XLM") xlmGifts += 1; }
    if (item.asset.code !== "USDC") continue;
    const units = BigInt(item.amountStroops);
    if (item.direction === "received") { inUnits += units; continue; }
    const group = (["donated", "vault", "tip", "sent", "withdraw"] as const).find(key => WEB_ACTIVITY_FILTERS[key](item)) ?? "other";
    out[group] += units;
  }
  return { inUnits, out, xlm, transfers, causes: causes.size, xlmGifts };
}

export const outTotal = (out: Record<WebActivityOutGroup, bigint>) => Object.values(out).reduce((sum, units) => sum + units, 0n);

/** The month of the loaded rows (the card until the whole month is read, or when that read fails). */
export function activityMonth(items: WalletActivityItem[], morePages: boolean): WebActivityMonth | null {
  if (!items.length) return null;
  const { from, to } = monthRange(items[0].createdAt);
  const { inUnits, out, xlm, transfers } = activityTotals(items, from, to);
  return { start: new Date(from), inUnits, outUnits: outTotal(out), out, xlm, partial: morePages && transfers === items.length };
}

/** The month read as JSON (units as digit strings), and back; anything malformed reads as null. */
export function monthTotalsJson(totals: WebActivityTotals) {
  return { inUnits: String(totals.inUnits), out: Object.fromEntries(OUT_GROUPS.map(id => [id, String(totals.out[id])])),
    xlm: totals.xlm, transfers: totals.transfers, causes: totals.causes, xlmGifts: totals.xlmGifts };
}
export function monthTotalsFromJson(value: unknown): WebActivityTotals | null {
  const v = value as { inUnits?: unknown; out?: Record<string, unknown> | null; xlm?: unknown; transfers?: unknown; causes?: unknown; xlmGifts?: unknown } | null;
  const units = (raw: unknown) => typeof raw === "string" && /^\d{1,30}$/.test(raw) ? BigInt(raw) : null;
  const count = (raw: unknown) => Number.isSafeInteger(raw) && (raw as number) >= 0;
  const inUnits = units(v?.inUnits);
  const out = OUT_GROUPS.map(id => units(v?.out?.[id]));
  if (inUnits === null || out.some(part => part === null) || !count(v?.xlm) || !count(v?.transfers)) return null;
  return { inUnits, out: Object.fromEntries(OUT_GROUPS.map((id, index) => [id, out[index]])) as Record<WebActivityOutGroup, bigint>,
    xlm: v!.xlm as number, transfers: v!.transfers as number,
    causes: count(v?.causes) ? v!.causes as number : null, xlmGifts: count(v?.xlmGifts) ? v!.xlmGifts as number : null };
}

/** A total as the History and a day row write it: "+$4.00", "−$12.50", or "$0.00" for none. */
export function signedUsdcTotal(total: bigint): string {
  return `${total < 0n ? "−" : total > 0n ? "+" : ""}${formatUsdcList(total < 0n ? -total : total)}`;
}

/** A History's (or a day's) USDC total, received minus sent (null when every movement is XLM). */
export function partyTotal(items: WalletActivityItem[]): bigint | null {
  const usdc = items.filter(item => item.asset.code === "USDC");
  if (!usdc.length) return null;
  return usdc.reduce((sum, item) => sum + (item.direction === "received" ? 1n : -1n) * BigInt(item.amountStroops), 0n);
}
