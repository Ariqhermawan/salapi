import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { activityTotals, monthTotalsJson } from "@/lib/web-activity";
import { foldGiftTipRows, giftsBeforeTips, type WalletActivityItem } from "@/lib/wallet-activity";
import { readWalletActivityPage } from "./walletActivity";
import { attachConfirmedWalletWithdrawals } from "./walletActivityWithdrawal";
import { attachOrganizerTips } from "./organizerTips";
import { resolveActivityContextTitles } from "./walletActivityContext";
import { verifiedOwnerOrNull } from "./userWallet";
import { cachedRead, READ_TTL } from "./shortReadCache";

/** A month read takes at most 10 history pages (300 movements); a busier month answers its latest 300 and says so. */
// ponytail: page-by-page from Horizon, the same labels as the Activity page; a stored month ledger if months grow past this.
export const MAX_MONTH_PAGES = 10;

export type WalletActivityMonthAnswer =
  /** `giftTips`: the part of `out.tip` that was given with a gift, as the phone's list writes it (foldGiftTipRows): units, or
   *  null when it is not known. The totals keep those tips apart. */
  | ({ ok: true; ownerId: string; complete: boolean; giftTips: string | null } & ReturnType<typeof monthTotalsJson>)
  | { ok: false; code: "unauthenticated" | "unavailable" };

/**
 * The signed-in wallet's movements in [from, to), totalled as the web Activity card shows them (owner, 16 Dec 2026: the
 * whole calendar month, not only the loaded rows). Pages are read newest first and labelled as the Activity page labels
 * them, page by page (withdrawals, then the tip fold), until a page reaches past `from`. Fees are not read. `ownerId` is
 * the account the server verified, so the browser keeps the answer for that account only. The answer
 * is kept a few seconds per account and month (lib/server/shortReadCache.ts, shared by concurrent reads); `fresh`, sent
 * when a new movement heads the list, reads again. A failure is never kept.
 */
export async function currentWalletActivityMonth(from: number, to: number, options: { fresh?: boolean } = {}): Promise<WalletActivityMonthAnswer> {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false, code: "unavailable" };
  const owner = await verifiedOwnerOrNull();
  if (!owner) return { ok: false, code: "unauthenticated" };
  const { data, error } = await createSupabaseAdmin().from("wallets").select("public_key").eq("user_id", owner).maybeSingle();
  if (error) return { ok: false, code: "unavailable" };
  const address = data?.public_key;
  if (data === null) return { ok: true, ownerId: owner, complete: true, giftTips: "0", ...monthTotalsJson(activityTotals([], from, to)) };
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) return { ok: false, code: "unavailable" };
  return cachedRead(`activity-month:${owner}:${from}:${to}`, READ_TTL.activity, () => readMonth(owner, address, from, to), options)
    .catch((): WalletActivityMonthAnswer => ({ ok: false, code: "unavailable" }));
}

/** Reads the organizers of the few gifts a tip follows, and nothing in a month without one. */
async function giftTips(address: string, items: WalletActivityItem[], from: number, to: number): Promise<string | null> {
  const gifts = giftsBeforeTips(items);
  if (!gifts.length) return "0";
  const named = await resolveActivityContextTitles(gifts, address).catch(() => null);
  if (!named || named(gifts).some(gift => !gift.context?.organizer)) return null;
  const donated = (rows: WalletActivityItem[]) => activityTotals(rows, from, to).out.donated;
  return (donated(foldGiftTipRows(named(items), false)) - donated(items)).toString();
}

async function readMonth(owner: string, address: string, from: number, to: number): Promise<WalletActivityMonthAnswer> {
  const items: WalletActivityItem[] = [];
  let cursor: string | null = null, tipsUnread = false;
  for (let page = 0; page < MAX_MONTH_PAGES; page += 1) {
    const read = await readWalletActivityPage(address, cursor, { fees: false });
    if (!read.ok) throw new Error("History unavailable");
    const labelled = await attachConfirmedWalletWithdrawals(owner, address, read.items);
    const tipped = await attachOrganizerTips(address, labelled, owner).catch(() => ({ items: labelled, unread: true }));
    items.push(...tipped.items);
    // A tip that could not be told from a send may stand inside a gift on the list: that part is then not known, never zero.
    tipsUnread ||= tipped.unread;
    // A page can hold no rows (failed or self payments only): read on until a page reaches past the month or none is left.
    const oldest = read.items.at(-1);
    if (!read.nextCursor || (oldest && Date.parse(oldest.createdAt) < from))
      return { ok: true, ownerId: owner, complete: true, giftTips: tipsUnread ? null : await giftTips(address, items, from, to), ...monthTotalsJson(activityTotals(items, from, to)) };
    cursor = read.nextCursor;
  }
  return { ok: true, ownerId: owner, complete: false, giftTips: null, ...monthTotalsJson(activityTotals(items, from, to)) };
}
