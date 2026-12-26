import "server-only";

import { parseCauseV2Campaign } from "@/lib/cause-campaign-v2";
import { parseCauseV5Campaign } from "@/lib/cause-campaign-v5";
import { readCauseV2TickerPage, type CauseV2TickerCampaign, type CauseV2TickerPage } from "@/lib/cause-v2-recent-donations";
import { controlKey } from "@/lib/cause-controls";
import { isLocalPreview } from "@/lib/local-preview";
import { verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { readCauseControls } from "@/lib/server/causeControls";
import { causeDeployment, type CauseDeployment } from "@/lib/server/causeDeployments";
import { readPublicAccountPhotoVersions } from "@/lib/server/publicAccountPhoto";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

const OPERATIONS = "cause_campaign_v2_operations";
const DISPLAY = "cause_v2_donor_display";
const timeout = () => AbortSignal.timeout(4_000);

export type CauseV2TickerResult = { ok: true; page: CauseV2TickerPage } | { ok: false; error: string };

/** A Cause v5 record as the open check reads every cause. */
function tickerCampaignV5(raw: unknown): CauseV2TickerCampaign & { config: { token: string } } {
  const { id, state, unlisted, createdAt, goal, donated, token, deadline } = parseCauseV5Campaign(raw);
  return { id: id.toString(), state: state === "Open" ? "Funding" : state, paused: state === "Paused", unlisted, createdAt: createdAt.toString(),
    goal: goal.toString(), netTotal: donated.toString(), config: { token, fundingDeadline: deadline.toString() } };
}

/**
 * Home's LIVE strip for the requested open causes (rules: lib/cause-v2-recent-donations.ts). The causes are checked
 * open on Stellar here, the same way the Home catalog checks them, so a request cannot read the donations of an
 * unlisted, paused or closed cause, nor of one an admin hid. Never throws. `deployment` is the namespace's deployment (Cause v2 for the
 * cause-campaign-v2 route, Cause v5 for its own, whose gifts are in the same table); each campaign must carry that
 * deployment's token. `perCause`: more rows than the strip's two, for one cause's popup.
 */
export async function publicCauseV2TickerPage(ids: readonly string[],
  deployment: CauseDeployment | null = causeDeployment("v2"), perCause?: number): Promise<CauseV2TickerResult> {
  const unavailable = { ok: false as const, error: "Recent donations are unavailable." };
  if (isLocalPreview || !supabaseAdminConfigured()) return unavailable;
  try {
    const v5 = deployment?.key === "v5";
    const contractId = v5 ? (await verifiedCauseV5()).contractId : await verifiedCauseDeployment(deployment);
    const admin = createSupabaseAdmin();
    const page = await readCauseV2TickerPage(ids, {
      async campaigns(wanted) {
        const [now, controls, campaigns] = await Promise.all([
          readContract(contractId, "clock"), readCauseControls(),
          Promise.all(wanted.map(async id => {
            try {
              const campaign = (v5 ? tickerCampaignV5 : parseCauseV2Campaign)(await readContract(contractId, "campaign", [sc.u64(BigInt(id))]));
              return campaign.config.token === deployment?.tokenSac ? campaign : null;
            } catch { return null; }
          })),
        ]);
        return { now: typeof now === "bigint" ? now : 0n, campaigns: campaigns.map(campaign => campaign && controls.get(controlKey(contractId, campaign.id))?.hidden ? null : campaign) };
      },
      async operations(campaignId, limit) {
        const { data, error } = await admin.from(OPERATIONS)
          .select("owner_id,wallet_address,campaign_id,action,status,transaction_hash,receipt,confirmed_at")
          .eq("contract_id", contractId).eq("campaign_id", campaignId).eq("action", "donate").eq("status", "confirmed")
          .order("confirmed_at", { ascending: false }).limit(limit).abortSignal(timeout());
        if (error || !Array.isArray(data)) throw new Error("Cause v2 donations are unavailable.");
        return data;
      },
      async displays(hashes) {
        const { data, error } = await admin.from(DISPLAY).select("transaction_hash,owner_id,show_username")
          .eq("contract_id", contractId).eq("show_username", true).in("transaction_hash", hashes).abortSignal(timeout());
        return !error && Array.isArray(data) ? data : [];
      },
      async wallets(ownerIds) {
        const { data, error } = await admin.from("wallets").select("user_id,public_key,username")
          .in("user_id", ownerIds).abortSignal(timeout());
        return !error && Array.isArray(data) ? data : [];
      },
      usernameOf: wallet => readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]),
      photos: candidates => readPublicAccountPhotoVersions(candidates),
    }, deployment?.key, perCause);
    return { ok: true, page };
  } catch {
    return unavailable;
  }
}
