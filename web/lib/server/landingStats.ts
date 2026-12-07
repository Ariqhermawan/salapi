import "server-only";

import { isLocalPreview } from "@/lib/local-preview";
import { countLandingDonors, summarizeLandingCauses, type LandingDonation, type LandingStats, type LandingStatsCause } from "@/lib/landing-stats";
import { publicCauseV1Catalog } from "@/lib/server/causeCampaignV1";
import { publicCauseV2Catalog } from "@/lib/server/causeCampaignV2";
import { causeDeploymentListed, pinnedCauseDeployments } from "@/lib/server/causeDeployments";
import { usdcListedPublicly } from "@/lib/server/usdcRollout";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

const FRESH_MS = 5 * 60_000;
const RETRY_MS = 30_000;
const MAX_PAGES = 50;
const MAX_DONATIONS = 10_000;
const OPERATION_TABLES = ["cause_campaign_v1_operations", "cause_campaign_v2_operations"] as const;
const NONE: LandingStats = { organizers: null, causes: null, raisedStroops: null, donors: null };

let cached: { expires: number; value: Promise<LandingStats> } | null = null;

/** The Cause v2-WASM catalogs the landing counts: pinned and publicly listed (phase only, [C8]). The USDC catalog is
 *  listed only in `default`; its units are counted apart (`asset`), never added to an XLM figure. */
function landingCauseV2Deployments() {
  const deployments = pinnedCauseDeployments().filter(deployment => deployment.wasm === 2 && causeDeploymentListed(deployment));
  if (!deployments.length) throw new Error("Cause v2 catalog unavailable.");
  return deployments;
}

/** Every public cause in the listed catalogs, as "See all" lists them (browse scope; unlisted causes are left out by
 *  the catalogs). Throws when any catalog cannot be read in full, so a partial read never becomes a figure. */
async function readPublicCauses(): Promise<LandingStatsCause[]> {
  const causes: LandingStatsCause[] = [];
  let before = "0";
  for (let page = 0; ; page += 1) {
    if (page >= MAX_PAGES) throw new Error("Cause v1 catalog is too long to count.");
    const result = await publicCauseV1Catalog(before, true);
    if (!result.ok) throw new Error("Cause v1 catalog unavailable.");
    for (const cause of result.page.causes) causes.push({ contractId: result.page.contractId, id: cause.id,
      creatorWallet: cause.creatorWallet, total: cause.total, donorCount: cause.donorCount });
    if (result.page.nextBefore === null) break;
    before = result.page.nextBefore;
  }
  for (const deployment of landingCauseV2Deployments()) {
    let offset = 0;
    for (let page = 0; ; page += 1) {
      if (page >= MAX_PAGES) throw new Error("Cause v2 catalog is too long to count.");
      const result = await publicCauseV2Catalog(offset, true, deployment);
      if (!result.ok) throw new Error("Cause v2 catalog unavailable.");
      for (const cause of result.page.causes) causes.push({ contractId: result.page.contractId, id: cause.id,
        creatorWallet: cause.creatorWallet, total: cause.total, donorCount: cause.donorCount,
        ...(deployment.asset === "USDC" ? { asset: "USDC" as const } : {}) });
      if (result.page.nextOffset === null) break;
      const next = Number(result.page.nextOffset);
      if (!Number.isSafeInteger(next) || next <= offset) throw new Error("Cause v2 catalog cursor did not advance.");
      offset = next;
    }
  }
  return causes;
}

/** Confirmed donations recorded by Salapi's own donate flow (service role). Null when they cannot be read in full. */
async function readConfirmedDonations(): Promise<LandingDonation[] | null> {
  if (!supabaseAdminConfigured()) return null;
  try {
    const admin = createSupabaseAdmin();
    const tables = await Promise.all(OPERATION_TABLES.map(table => admin.from(table)
      .select("wallet_address, contract_id, campaign_id").eq("action", "donate").eq("status", "confirmed").limit(MAX_DONATIONS)));
    const donations: LandingDonation[] = [];
    for (const { data, error } of tables) {
      if (error || !Array.isArray(data) || data.length >= MAX_DONATIONS) return null;
      for (const row of data as Array<Record<string, unknown>>) {
        if (typeof row.wallet_address !== "string" || typeof row.contract_id !== "string" || typeof row.campaign_id !== "string") return null;
        donations.push({ wallet: row.wallet_address, contractId: row.contract_id, campaignId: row.campaign_id });
      }
    }
    return donations;
  } catch { return null; }
}

async function computeLandingStats(): Promise<LandingStats> {
  const [causes, donations] = await Promise.all([readPublicCauses().catch(() => null), readConfirmedDonations()]);
  if (!causes) return NONE;
  const summary = summarizeLandingCauses(causes);
  const donors = donations ? countLandingDonors(causes, donations, summary.causeDonorFloor) : null;
  // Owner decision (7 Dec 2026): once the phase is `default` no figure is in XLM. The raised figure is then the USDC the
  // listed USDC causes raised, exact; the earlier XLM gifts are not converted into it. Phase only [C8].
  if (usdcListedPublicly())
    return { organizers: summary.organizers, causes: summary.causes, raisedStroops: null, raisedUsdcUnits: summary.raisedUsdcUnits ?? "0", donors };
  return {
    organizers: summary.organizers,
    causes: summary.causes,
    raisedStroops: summary.raisedStroops,
    donors,
  };
}

/** The landing's figures, kept for five minutes per server instance (thirty seconds after a failed read). */
export async function readLandingStats(now = Date.now()): Promise<LandingStats | null> {
  if (isLocalPreview) return null;
  if (!cached || cached.expires <= now) {
    const value = computeLandingStats().catch(() => NONE);
    cached = { expires: now + FRESH_MS, value };
    void value.then(stats => {
      if (cached?.value === value && stats.causes === null) cached.expires = now + RETRY_MS;
    });
  }
  return cached.value;
}
