import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { causeDeployment } from "./causeDeployments";
import { causeV5Phase } from "./causeV5Rollout";
import type { WalletActivityContext, WalletActivityItem } from "../wallet-activity";

/** Transaction hash (lowercase) → the cause whose refund it is. */
export type CauseReturns = ReadonlyMap<string, WalletActivityContext>;

/** A received USDC payment with no purpose yet: what a refund from a stopped cause's own wallet looks like on Stellar. */
const candidate = (item: WalletActivityItem) => item.direction === "received" && item.kind === "payment" && item.asset.code === "USDC" && !item.context && !item.tip;
const record = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;

/**
 * The refunds among these rows that a stopped Cause v5's own wallet paid (causeV5Returns.ts). Stellar holds them as plain
 * payments that name no cause, unlike the contract's own refund, whose call does (walletActivityContext.ts), so the saved
 * payment says which cause it is. Its status does not matter: Activity only lists what Stellar confirmed. Read only when
 * the page has a candidate; a table that can't be read leaves the rows as they are ("Received").
 */
export async function readCauseReturns(walletAddress: string, items: readonly WalletActivityItem[]): Promise<CauseReturns> {
  const returns = new Map<string, WalletActivityContext>();
  const hashes = new Set(items.filter(candidate).map(item => item.hash.toLowerCase()));
  const contractId = causeV5Phase() === "off" ? null : causeDeployment("v5")?.contractId;
  if (!hashes.size || !contractId) return returns;
  try {
    const db = createSupabaseAdmin();
    const paid = await db.from("cause_v5_returns").select("withdrawal_id,payment_hash,payment_inner_hash")
      .eq("wallet_address", walletAddress).not("payment_hash", "is", null).abortSignal(AbortSignal.timeout(2_000));
    if (paid.error || !Array.isArray(paid.data)) return returns;
    // Horizon may list a sponsored payment by either of its two hashes.
    const parts = (paid.data as unknown[]).map(record).flatMap(row => [row.payment_hash, row.payment_inner_hash]
      .flatMap(hash => typeof hash === "string" && hashes.has(hash) ? [{ hash, withdrawal: row.withdrawal_id }] : []));
    if (!parts.length) return returns;
    const out = await db.from("cause_v5_withdrawals").select("id,campaign_id::text").eq("contract_id", contractId)
      .in("id", parts.map(part => part.withdrawal)).abortSignal(AbortSignal.timeout(2_000));
    if (out.error || !Array.isArray(out.data)) return returns;
    const causes = new Map((out.data as unknown[]).map(record).map(row => [row.id, row.campaign_id]));
    for (const { hash, withdrawal } of parts) {
      const id = causes.get(withdrawal);
      if (typeof id === "string" && /^[1-9]\d{0,19}$/.test(id)) returns.set(hash, { type: "campaign-refund", contractId, referenceId: id, title: null, causeVersion: 5 });
    }
  } catch { /* The rows keep what Stellar says of them. */ }
  return returns;
}

export function markCauseReturns<T extends WalletActivityItem>(items: T[], returns: CauseReturns): T[] {
  if (!returns.size) return items;
  return items.map(item => {
    const context = candidate(item) ? returns.get(item.hash.toLowerCase()) : undefined;
    return context ? { ...item, context } : item;
  });
}
