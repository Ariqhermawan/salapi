"use server";

/*
 * Cause v2 organizer Updates (v4.2 source Manage32 Updates32e / PostUpdate32f), written to cause_v2_updates
 * (20261203110000_cause_v2_activity.sql). Every write first checks that the signed-in owner's wallet is the cause's
 * on-chain `config.creator`, read from Stellar at the moment of the write; the public reader drops any row whose
 * author is not the creator, so a stale or forged row can never show. No money moves and nothing is signed.
 */

import { checkedCauseV2UpdateText } from "@/lib/cause-v2-updates";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readCauseV2Campaign } from "@/lib/server/causeCampaignV2";
import { causeActionDeployment } from "@/lib/server/causeDeployments";

const UPDATES = "cause_v2_updates";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(error: unknown) {
  return { ok: false as const, error: error instanceof Error ? error.message : "The update could not be saved." };
}

/** The signed-in organizer of this cause, verified against the chain; anyone else is refused. */
async function organizerOf(routeIdValue: unknown) {
  if (!supabaseAdminConfigured()) throw new Error("Updates are not available right now.");
  const wallet = await getConfirmationWallet("Sign in to post an update.");
  // [C2] The full route id names the deployment (a bare id means Cause v2 for one grace release), never "current";
  // updates stay open on an archive [C24].
  const { deployment, id } = causeActionDeployment(routeIdValue);
  const { contractId, campaign } = await readCauseV2Campaign(deployment, id);
  if (campaign.config.creator !== wallet.address) throw new Error("Only this cause's organizer can post updates.");
  return { wallet, contractId, campaign };
}

/** Post a new update, or save an edit to one this organizer posted (`updateId`). */
export async function causeV2SaveUpdate(routeIdValue: unknown, titleValue: unknown, bodyValue: unknown, updateIdValue?: unknown) {
  try {
    const { title, body } = checkedCauseV2UpdateText(titleValue, bodyValue);
    if (updateIdValue !== undefined && (typeof updateIdValue !== "string" || !UUID.test(updateIdValue)))
      throw new Error("This update could not be found.");
    const { wallet, contractId, campaign } = await organizerOf(routeIdValue);
    const admin = createSupabaseAdmin();
    if (typeof updateIdValue === "string") {
      const { data, error } = await admin.from(UPDATES).update({ title, body, updated_at: new Date().toISOString() })
        .eq("update_id", updateIdValue).eq("contract_id", contractId).eq("campaign_id", campaign.id)
        .eq("owner_id", wallet.ownerId).eq("author_wallet", wallet.address).eq("status", "published")
        .select("update_id").maybeSingle();
      if (error || !data) throw new Error("This update could not be found.");
      return { ok: true as const, updateId: updateIdValue, edited: true };
    }
    const { data, error } = await admin.from(UPDATES).insert({
      contract_id: contractId, campaign_id: campaign.id, owner_id: wallet.ownerId, author_wallet: wallet.address,
      title, body, media: [], status: "published",
    }).select("update_id").single();
    if (error || typeof data?.update_id !== "string") throw new Error("The update could not be posted. Try again.");
    return { ok: true as const, updateId: data.update_id, edited: false };
  } catch (error) { return fail(error); }
}

/** Take an update off the cause page. The row stays, marked removed, so nothing is deleted. */
export async function causeV2RemoveUpdate(routeIdValue: unknown, updateIdValue: unknown) {
  try {
    if (typeof updateIdValue !== "string" || !UUID.test(updateIdValue)) throw new Error("This update could not be found.");
    const { wallet, contractId, campaign } = await organizerOf(routeIdValue);
    const { data, error } = await createSupabaseAdmin().from(UPDATES).update({ status: "removed", updated_at: new Date().toISOString() })
      .eq("update_id", updateIdValue).eq("contract_id", contractId).eq("campaign_id", campaign.id)
      .eq("owner_id", wallet.ownerId).eq("author_wallet", wallet.address).eq("status", "published")
      .select("update_id").maybeSingle();
    if (error || !data) throw new Error("This update could not be found.");
    return { ok: true as const };
  } catch (error) { return fail(error); }
}
