import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { pinnedCauseDeployments } from "@/lib/server/causeDeployments";

/** Far more launches than one account makes; a full page reads as "unknown", never as a count. */
const MAX_ROWS = 500;

/**
 * How many causes `creatorWallet` launched on the pinned Cause deployments (v1, v2 XLM, v3 USDC), the causes /manage
 * lists: You's "Your causes" count. Read from the launch rows the app keeps, not from Stellar (a Soroban page per
 * deployment took 0.6 to 0.9 s, and one page of v2 no longer holds every cause): a launch is saved `submitted` before
 * it is sent and marked `published` only once Stellar confirmed it (submitPublish, app/cause-v1-actions.ts). Public
 * organizer pages count the same rows (readPublishedOrganizerCauses). null while any launch is still unconfirmed or
 * the rows cannot be read in full: never a wrong number.
 */
export async function readOwnedCauseCount(ownerId: string, creatorWallet: string): Promise<number | null> {
  if (!supabaseAdminConfigured()) return null;
  try {
    const tables = new Map<string, string[]>();
    for (const { draftsTable, contractId } of pinnedCauseDeployments())
      if (contractId) tables.set(draftsTable, [...(tables.get(draftsTable) ?? []), contractId]);
    if (!tables.size) return null;
    const admin = createSupabaseAdmin();
    const reads = await Promise.all([...tables].map(([table, contracts]) => admin.from(table).select("status")
      .eq("owner_id", ownerId).eq("creator_wallet", creatorWallet).in("contract_id", contracts)
      .in("status", ["submitted", "published"]).limit(MAX_ROWS).abortSignal(AbortSignal.timeout(3_000))));
    let count = 0;
    for (const { data, error } of reads) {
      if (error || !Array.isArray(data) || data.length >= MAX_ROWS
        || data.some(row => (row as { status?: unknown } | null)?.status !== "published")) return null;
      count += data.length;
    }
    return count;
  } catch { return null; }
}
