import "server-only";

import { storedTrendDonations, TRENDING_WINDOW_SECONDS, type TrendDonations } from "@/lib/cause-trending";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

const OPERATIONS = "cause_campaign_v2_operations";
// ponytail: one page of a week's gifts (109 on 13 Dec 2026); past it the oldest drop out of the count. Group in SQL
// when a week passes it, and chunk the wallets read when its owner list nears PostgREST's URL limit.
const MAX_GIFTS = 1_000;
const timeout = () => AbortSignal.timeout(4_000);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Trending's 7-day window for one Cause v2/v3 contract, from the confirmed donations the app stored, with each donor's
 * account age from wallets (owner decision 13 Dec 2026: replaying a week of contract events from the RPC stopped at
 * 100 receipts, so Trending vanished). Gifts made outside the app are not stored and do not count, and a gift whose
 * confirmation is still submitting counts once its donor reopens it. Null when a read fails: no Trending then.
 */
export async function readCauseV2Trending(contractId: string)
  : Promise<{ asOf: string; donations: ReadonlyMap<string, TrendDonations> } | null> {
  try {
    const asOf = Math.floor(Date.now() / 1_000);
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.from(OPERATIONS)
      .select("owner_id,wallet_address,campaign_id,amount_stroops,receipt,confirmed_at")
      .eq("contract_id", contractId).eq("action", "donate").eq("status", "confirmed")
      .gt("confirmed_at", new Date((asOf - TRENDING_WINDOW_SECONDS) * 1_000).toISOString())
      .order("confirmed_at", { ascending: false }).limit(MAX_GIFTS).abortSignal(timeout());
    if (error || !Array.isArray(data)) return null;
    const rows: Record<string, unknown>[] = data.filter(record);
    const owners = [...new Set(rows.map(row => row.owner_id).filter((id): id is string => typeof id === "string"))];
    const births = new Map<string, number>();
    if (owners.length) {
      const wallets = await admin.from("wallets").select("user_id,created_at").in("user_id", owners).abortSignal(timeout());
      if (wallets.error || !Array.isArray(wallets.data)) return null;
      for (const wallet of wallets.data.filter(record)) {
        const born = Date.parse(String(wallet.created_at)) / 1_000;
        if (typeof wallet.user_id === "string" && Number.isFinite(born)) births.set(wallet.user_id, born);
      }
    }
    const gifts = rows.map(row => {
      const receipt = record(row.receipt) ? row.receipt : {};
      return { ownerId: String(row.owner_id), wallet: String(row.wallet_address), campaignId: String(row.campaign_id),
        gross: typeof receipt.grossStroops === "string" ? receipt.grossStroops
          : typeof row.amount_stroops === "string" ? row.amount_stroops : null,
        net: typeof receipt.netStroops === "string" ? receipt.netStroops : null, confirmedAt: String(row.confirmed_at) };
    });
    return { asOf: String(asOf), donations: storedTrendDonations(gifts, births, asOf) };
  } catch {
    return null;
  }
}
