import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import type { WalletActivityItem } from "../wallet-activity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicAddress = (value: unknown): value is string => typeof value === "string" && /^G[A-Z2-7]{55}$/.test(value);
const transactionHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);

/** This owner's Salapi USDC grants for this wallet: transaction hash (lowercase) → the treasury that sent it. */
export type SalapiGrantTransactions = ReadonlyMap<string, string>;

/** A received USDC payment with no other purpose: the only shape a grant's 100 USDC can take in Activity. */
const grantCandidate = (item: WalletActivityItem) => item.direction === "received" && item.kind === "payment"
  && item.asset.code === "USDC" && !item.context && !item.tip && publicAddress(item.counterparty) && transactionHash(item.hash);

/**
 * The grant transactions of this verified owner's saved wallet (`usdc_grants`, web/lib/server/usdcGrants.ts): every
 * epoch's row that is `submitted` or `paid`, with the treasury that signed it. A `submitted` row counts too: Activity
 * only lists movements Horizon confirmed, so a confirmed movement with that exact hash is the grant even before the
 * row is reconciled to `paid`. Read only when the page has a candidate row; an unreadable table answers no grants, and
 * the rows then read as before ("Received", the sender's wallet). Never a secret: the treasury's public key is a column.
 */
export async function readSalapiGrantTransactions(ownerId: string, walletAddress: string, items: readonly WalletActivityItem[]): Promise<SalapiGrantTransactions> {
  const none: SalapiGrantTransactions = new Map();
  if (!UUID.test(ownerId) || !publicAddress(walletAddress) || !items.some(grantCandidate)) return none;
  try {
    const { data, error } = await createSupabaseAdmin().from("usdc_grants")
      .select("transaction_hash,treasury_public_key")
      .eq("user_id", ownerId)
      .eq("wallet_public_key", walletAddress)
      .in("status", ["submitted", "paid"]);
    if (error || !Array.isArray(data)) return none;
    const grants = new Map<string, string>();
    for (const row of data as unknown[]) {
      const { transaction_hash: hash, treasury_public_key: treasury } = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
      if (transactionHash(hash) && publicAddress(treasury)) grants.set(hash.toLowerCase(), treasury);
    }
    return grants;
  } catch { return none; }
}

/** Mark the grant's received USDC: the same transaction hash, sent by that grant's own treasury. Anything else is
 *  returned as it is, so a later payment from the same treasury (a referral reward) is never called a grant. */
export function markSalapiGrants<T extends WalletActivityItem>(items: T[], grants: SalapiGrantTransactions): T[] {
  if (!grants.size) return items;
  return items.map(item => grantCandidate(item) && grants.get(item.hash.toLowerCase()) === item.counterparty
    ? { ...item, grant: true as const } : item);
}
