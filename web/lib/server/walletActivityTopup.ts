import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import type { WalletActivityItem } from "../wallet-activity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicAddress = (value: unknown): value is string => typeof value === "string" && /^[GC][A-Z2-7]{55}$/.test(value);
const transactionHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** This owner's orders for this wallet that moved USDC: direction and transaction hash → the partner's account. */
export type RampOrders = ReadonlyMap<string, string>;

/** A USDC movement with no other purpose. The partner pays with a contract transfer; Salapi pays it with a classic payment. */
const candidate = (item: WalletActivityItem) => (item.kind === "payment" || (item.kind === "soroban-transfer" && item.direction === "received"))
  && item.asset.code === "USDC" && (!item.context || (item.direction === "sent" && item.context.type === "wallet-withdrawal"))
  && !item.tip && !item.grant && publicAddress(item.counterparty) && transactionHash(item.hash);

/** Read only when the page has a candidate row, and only its hashes; an unreadable or missing table answers none, and the
 *  rows then read as any other movement. A withdrawal counts once its payment is on the network, whatever the partner says. */
export async function readRampOrders(ownerId: string, walletAddress: string, items: readonly WalletActivityItem[]): Promise<RampOrders> {
  const none: RampOrders = new Map();
  const hashes = [...new Set(items.filter(candidate).map(item => item.hash))];
  if (!UUID.test(ownerId) || !publicAddress(walletAddress) || !hashes.length) return none;
  try {
    const { data, error } = await createSupabaseAdmin().from("ramp_orders").select("kind,status,transaction_hash,partner_account")
      .eq("owner_id", ownerId).eq("wallet_address", walletAddress).in("transaction_hash", hashes);
    if (error || !Array.isArray(data)) return none;
    return new Map((data as Array<Record<string, unknown>>).flatMap(({ kind, status, transaction_hash: hash, partner_account: partner }) =>
      transactionHash(hash) && publicAddress(partner) && (kind === "withdraw" || (kind === "deposit" && status === "done"))
        ? [[`${kind === "withdraw" ? "sent" : "received"} ${hash}`, partner] as const] : []));
  } catch { return none; }
}

/** Marks the same transaction with the same account. Anything else to or from that account stays a plain movement. */
export function markRampOrders<T extends WalletActivityItem>(items: T[], orders: RampOrders): T[] {
  if (!orders.size) return items;
  return items.map(item => !candidate(item) || orders.get(`${item.direction} ${item.hash}`) !== item.counterparty ? item
    : item.direction === "received" ? { ...item, topup: true as const }
      : { ...item, cashout: true as const, context: item.context ?? { type: "wallet-withdrawal", referenceId: null, title: null } });
}
