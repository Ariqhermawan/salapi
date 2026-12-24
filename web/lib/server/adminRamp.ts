import "server-only";

import type { AdminRampData } from "@/lib/admin-ramp";
import { RAMP_STUCK_MS } from "@/lib/admin-ramp";
import type { DigestStats } from "@/lib/ops-messages";
import { RAMP_OPEN_STAGES } from "@/lib/ramp";
import { accountSegment } from "@/lib/admin-users";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { readAccounts } from "@/lib/server/accountSegments";
import { rampOrderOf, RampTableMissing, readEveryRampOrder } from "@/lib/server/rampOrders";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

// The orders of Add money and Withdraw for the admin panel and the daily digest. Nothing here writes. The admin route checks
// the admin gate before it calls anything here.

/** Without the accounts nobody can tell a real person's order from a test one, so then there is no page either. */
export async function loadAdminRamp(): Promise<AdminRampData> {
  try {
    const [rows, { users }] = await Promise.all([readEveryRampOrder(), readAccounts()]), owners = new Map(users.map(user => [user.id, user]));
    return { rows: rows.map(row => {
      const owner = owners.get(row.ownerId);
      return { ...rampOrderOf(row), stage: row.status, ownerId: row.ownerId, username: owner?.wallet?.username ?? null, segment: owner ? accountSegment(owner) : null, wallet: row.walletAddress, sentAt: row.sentAt };
    }) };
  } catch (error) { return { error: error instanceof RampTableMissing ? "missing" : "unavailable" }; }
}

/** What the digest names: orders open for too long at its end, and those that failed in its window. Undefined while the
 *  database has no such table; throws when it cannot be read. */
export async function rampAttention({ since, until }: { since: string; until: string }): Promise<DigestStats["ramp"]> {
  const orders = () => createSupabaseAdmin().from("ramp_orders").select("sent_at");
  // Rows, not a count: a `head` answer has no body, so it would not say that the table is missing.
  const [stuck, failed] = await Promise.all([
    orders().in("status", [...RAMP_OPEN_STAGES]).lt("created_at", new Date(Date.parse(until) - RAMP_STUCK_MS).toISOString()),
    // A failed order never changes again, so `updated_at` is when it failed.
    orders().eq("status", "failed").gte("updated_at", since).lt("updated_at", until),
  ]);
  if (stuck.error && NO_TABLE.has(stuck.error.code)) return undefined;
  if (stuck.error || failed.error || !stuck.data || !failed.data) throw new Error("Orders unreadable.");
  return { stuck: stuck.data.length, failed: failed.data.length, paidOut: failed.data.filter(row => row.sent_at !== null).length };
}
