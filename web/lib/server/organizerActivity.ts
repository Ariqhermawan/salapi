import "server-only";

import type { OrganizerCause } from "@/lib/cause-organizer";
import { newestActivity, ORGANIZER_ACTIVITY_LIMIT, organizerActivityItems, type OrganizerActivityItem } from "@/lib/organizer-activity";
import { isLocalPreview } from "@/lib/local-preview";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { pinnedCauseDeployments } from "@/lib/server/causeDeployments";
import { causeV5Activity } from "@/lib/server/causeV5News";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";

const timeout = () => AbortSignal.timeout(4_000);
// ponytail: rows on causes that do not verify are dropped after the read, so each read takes 3x the feed's length;
// an organizer with more unverified rows than that sees a shorter feed. Filter by campaign id if that ever shows up.
const READ_LIMIT = ORGANIZER_ACTIVITY_LIMIT * 3;

/**
 * The organizer profile's Activity · Organizer feed: their published updates and confirmed proofs and payouts on Cause
 * v2/v3 (cause_v2_updates, cause_campaign_v2_operations; both service-role only), checked against the verified causes
 * by organizerActivityItems, and each Cause v5's withdrawals and proofs, from the same lists as its page
 * (lib/server/causeV5News.ts). Null when any read fails, so the screen says so instead of a short list.
 * ponytail: Cause v1 proofs and payouts (cause_campaign_v1_operations) are not read; v1 causes add only "Started".
 */
export async function readOrganizerActivity(wallet: string, causes: OrganizerCause[]): Promise<OrganizerActivityItem[] | null> {
  if (isLocalPreview || !supabaseAdminConfigured()) return null;
  const contracts = new Map(pinnedCauseDeployments().flatMap(deployment => deployment.wasm === 2 && deployment.key !== "v5" && deployment.contractId
    && deployment.opsTable === "cause_campaign_v2_operations" ? [[deployment.contractId, deployment.key] as const] : []));
  const ids = [...contracts.keys()];
  try {
    const admin = createSupabaseAdmin();
    // Started before the earlier causes' reads, which do not need it.
    const v5 = Promise.all(causes.filter(cause => cause.version === "v5").map(async cause => causeV5Activity(await readCauseV5(BigInt(cause.id)))));
    v5.catch(() => undefined); // awaited below, after the other reads
    const [updates, operations] = ids.length && causes.some(cause => cause.version !== "v1" && cause.version !== "v5") ? await Promise.all([
      admin.from("cause_v2_updates").select("update_id,contract_id,campaign_id,author_wallet,title,body,media,status,created_at")
        .eq("author_wallet", wallet).eq("status", "published").in("contract_id", ids)
        .order("created_at", { ascending: false }).limit(READ_LIMIT).abortSignal(timeout()),
      admin.from("cause_campaign_v2_operations").select("contract_id,campaign_id,wallet_address,action,status,transaction_hash,receipt,confirmed_at")
        .eq("wallet_address", wallet).eq("status", "confirmed").in("action", ["submit_proof", "release"]).in("contract_id", ids)
        .order("confirmed_at", { ascending: false }).limit(READ_LIMIT).abortSignal(timeout()),
    ]) : [{ data: [], error: null }, { data: [], error: null }];
    if (updates.error || operations.error) return null;
    let storageOrigin = "";
    try { storageOrigin = new URL(SUPABASE_URL).origin; } catch { /* No media without a known store. */ }
    return newestActivity([...organizerActivityItems({ wallet, causes, contracts, updates: updates.data, operations: operations.data, storageOrigin }), ...(await v5).flat()]);
  } catch { return null; }
}
