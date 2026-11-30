import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { causeCampaignV1Id } from "@/lib/server/stellar";
import { projectCauseV1RatingReviews } from "@/lib/cause-v1-rating-reviews";

export async function readCauseV1RatingReviews(campaignId: unknown) {
  if (typeof campaignId !== "string" || !/^[1-9]\d{0,19}$/.test(campaignId) || BigInt(campaignId) > (1n << 64n) - 1n)
    return { ok: false as const, error: "Invalid cause ID." };
  const contractId = causeCampaignV1Id();
  if (!contractId) return { ok: false as const, error: "Cause ratings are unavailable." };
  try {
    const { data, error } = await createSupabaseAdmin().from("cause_campaign_v1_operations")
      .select("operation_id,status,payload,created_at")
      .eq("contract_id", contractId).eq("campaign_id", campaignId).eq("action", "rate").eq("status", "confirmed")
      .order("created_at", { ascending: false }).limit(200);
    if (error || !Array.isArray(data)) return { ok: false as const, error: "Cause ratings are temporarily unavailable." };
    return { ok: true as const, reviews: projectCauseV1RatingReviews(data) };
  } catch {
    return { ok: false as const, error: "Cause ratings are temporarily unavailable." };
  }
}
