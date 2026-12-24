import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import type { WalletActivityItem } from "../wallet-activity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicAddress = (value: unknown): value is string => typeof value === "string" && /^[GC][A-Z2-7]{55}$/.test(value);
const transactionHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** This owner's finished Add money orders for this wallet: transaction hash → the partner's account that sent it. */
export type RampDeposits = ReadonlyMap<string, string>;

/** A received USDC movement with no other purpose. The partner pays with a contract transfer, not a classic payment. */
const candidate = (item: WalletActivityItem) => item.direction === "received" && (item.kind === "soroban-transfer" || item.kind === "payment")
  && item.asset.code === "USDC" && !item.context && !item.tip && !item.grant && publicAddress(item.counterparty) && transactionHash(item.hash);

/** Read only when the page has a candidate row, and only its hashes; an unreadable or missing table answers none, and the
 *  rows then read "Received" as before. */
export async function readRampDeposits(ownerId: string, walletAddress: string, items: readonly WalletActivityItem[]): Promise<RampDeposits> {
  const none: RampDeposits = new Map();
  const hashes = [...new Set(items.filter(candidate).map(item => item.hash))];
  if (!UUID.test(ownerId) || !publicAddress(walletAddress) || !hashes.length) return none;
  try {
    const { data, error } = await createSupabaseAdmin().from("ramp_orders").select("transaction_hash,partner_account")
      .eq("owner_id", ownerId).eq("wallet_address", walletAddress).eq("kind", "deposit").eq("status", "done").in("transaction_hash", hashes);
    if (error || !Array.isArray(data)) return none;
    return new Map((data as Array<Record<string, unknown>>).flatMap(({ transaction_hash: hash, partner_account: from }) =>
      transactionHash(hash) && publicAddress(from) ? [[hash, from] as const] : []));
  } catch { return none; }
}

/** Marks the same transaction sent by the same account. Anything else that account sends stays a plain "Received". */
export function markRampDeposits<T extends WalletActivityItem>(items: T[], deposits: RampDeposits): T[] {
  if (!deposits.size) return items;
  return items.map(item => candidate(item) && deposits.get(item.hash) === item.counterparty ? { ...item, topup: true as const } : item);
}
