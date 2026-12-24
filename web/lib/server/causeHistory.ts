import "server-only";

import { createHash } from "node:crypto";
import { causeV2RouteId, causeV5RouteId } from "@/lib/cause-deployment";
import { savedSends } from "@/lib/cause-v5-income";
import { causeStageHistory, causeV5History, newestFirst, publicCauseHistory, type CauseHistoryItem } from "@/lib/cause-history";
import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { causeV5Events } from "@/lib/server/causeV5News";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { readOrganizerCause } from "@/lib/server/causeV5Views";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * One cause's history (lib/cause-history.ts). Every reader here throws when any part could not be read: a shorter list
 * would say that money never moved.
 */

const UNREAD = "The cause's history could not be read.";
const saved = (table: "cause_campaign_v2_operations" | "cause_campaign_v2_proofs", columns: string, contractId: string, campaignId: string) =>
  createSupabaseAdmin().from(table).select(columns).eq("contract_id", contractId).eq("campaign_id", campaignId).eq("status", "confirmed");
function rowsOf({ data, error }: { data: unknown; error: unknown }): Array<Record<string, unknown>> {
  if (error || !Array.isArray(data)) throw new Error(UNREAD);
  return data as Array<Record<string, unknown>>;
}

/** What anyone may read of `v2-N` to `v5-N`; null when that contract is not served here. */
export async function readPublicCauseHistory(routeId: string): Promise<CauseHistoryItem[] | null> {
  const v5 = causeV5RouteId(routeId);
  if (v5) {
    if (causeV5Phase() === "off") return null;
    const read = await readCauseV5(v5.id);
    if (!read) throw new Error(UNREAD);
    return publicCauseHistory(causeV5History(await causeV5Events(read)));
  }
  const history = await stageHistory(routeId);
  return history && publicCauseHistory(history);
}

/** Everything a Cause v2 to v4 paid out and proved, the organizer's fee included; null when that contract is not served
 *  here. `owner`: only if it is this wallet's cause. */
async function stageHistory(routeId: unknown, owner?: string): Promise<CauseHistoryItem[] | null> {
  const route = causeV2RouteId(routeId), deployment = route && causeDeployment(route.key);
  if (!route || !deployment) return null;
  const read = await publicCauseV2Detail(route.id, { allowUnlisted: true, deployment });
  if (!read.ok || owner !== undefined && read.campaign.config.creator !== owner) throw new Error(UNREAD);
  const { contractId, campaign } = read;
  const [operations, proofs] = await Promise.all([
    saved("cause_campaign_v2_operations", "contract_id,campaign_id,wallet_address,action,status,transaction_hash,receipt,confirmed_at", contractId, campaign.id)
      .in("action", ["submit_proof", "release", "claim_fee"]).order("confirmed_at", { ascending: false }).limit(50).abortSignal(AbortSignal.timeout(4_000)),
    saved("cause_campaign_v2_proofs", "proof_hash,metadata_json", contractId, campaign.id)
      .in("proof_hash", campaign.stages.flatMap(stage => stage.proofHash ? [stage.proofHash] : [])).abortSignal(AbortSignal.timeout(4_000)),
  ]);
  const notes = new Map(rowsOf(proofs).flatMap(row => {
    const text = row.metadata_json;
    if (typeof text !== "string" || createHash("sha256").update(text).digest("hex") !== row.proof_hash) return [];
    const { note } = JSON.parse(text) as { note?: unknown };
    return typeof note === "string" && note.trim() ? [[row.proof_hash as string, note.trim()]] : [];
  }));
  return causeStageHistory({ key: route.key, contractId, campaign, operations: rowsOf(operations), notes });
}

/** A cause's history for its own organizer: also where their fee went, and for a Cause v5 their tips and the money on its way. */
export async function readOwnCauseHistory(routeId: unknown): Promise<CauseHistoryItem[]> {
  if (causeV2RouteId(routeId)) {
    const history = await stageHistory(routeId, (await getConfirmationWallet()).address);
    if (!history) throw new Error(UNREAD);
    return history;
  }
  const { contractId, campaign, income } = await readOrganizerCause(routeId);
  // Unread, some of what was claimed may be at the exchange: none of it is called moved to Personal.
  if (income === null && campaign.incomeClaimed > 0n) throw new Error(UNREAD);
  const sends = savedSends(income).flatMap((row): CauseHistoryItem[] => row.amount === null ? [] : [{ id: `moved:${row.claimHash}`, kind: "moved", at: row.at, units: row.amount.toString(),
    ...(row.status === "sent" ? { exchange: true, hash: row.forwardHash ?? row.claimHash } : { ...(row.status === "sending" ? { underway: true } : {}), hash: row.claimHash }) }]);
  const [events, claims] = await Promise.all([causeV5Events({ contractId, campaign }), campaign.incomeClaimed === 0n ? { data: [], error: null }
    : saved("cause_campaign_v2_operations", "transaction_hash,amount_stroops,confirmed_at", contractId, campaign.id.toString())
      .eq("action", "claim_fee").order("confirmed_at", { ascending: false }).limit(50).abortSignal(AbortSignal.timeout(4_000))]);
  const claimed = rowsOf(claims).flatMap((row): CauseHistoryItem[] => {
    const { transaction_hash: hash, amount_stroops: units } = row, at = Date.parse(String(row.confirmed_at));
    return typeof hash === "string" && typeof units === "string" && /^[1-9]\d{0,38}$/.test(units) && Number.isFinite(at)
      ? [{ id: `moved:${hash}`, kind: "moved", at, units, hash }] : [];
  });
  const moved = [...sends, ...claimed.filter(item => !sends.some(send => send.id === item.id))];
  // The contract knows the sum of every move; one we have no record of still shows, without its date.
  const rest = campaign.incomeClaimed - moved.reduce((sum, item) => sum + BigInt(item.units!), 0n);
  return newestFirst([...causeV5History(events), ...moved, ...(rest > 0n ? [{ id: "moved", kind: "moved" as const, at: null, units: rest.toString() }] : [])]);
}
