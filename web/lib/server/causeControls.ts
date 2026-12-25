import "server-only";
import { parseAdminIds } from "@/lib/admin-users";
import { causeControlsNow, CONTROL_ACTIONS, controlKey, type CauseControl, type ControlAction, type ControlRow } from "@/lib/cause-controls";
import { isLocalPreview } from "@/lib/local-preview";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { dropCatalogSnapshotsNow } from "@/lib/server/publicCatalogSnapshot";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

// What an admin did about a cause (supabase/migrations/20261226030000_cause_controls.sql): held, or kept out of the lists.
// Every path that moves money for a cause asks causeHeld() before it prepares and again before it sends, and a failed read is
// never "not held".

const TABLE = "cause_controls", COLUMNS = "id, contract_id, campaign_id, action, reason, actor_id, created_at", WAIT_MS = 4_000;
type Stored = { id: number; contract_id: string; campaign_id: number | string; action: ControlAction; reason: string; actor_id: string; created_at: string };
const rowOf = (row: Stored): ControlRow => ({ id: Number(row.id), contractId: row.contract_id, campaignId: String(row.campaign_id), action: row.action, reason: row.reason, actorId: row.actor_id, at: row.created_at });

/** Every step ever taken, oldest first. Throws when it cannot be read. */
export async function readControlRows(): Promise<ControlRow[]> {
  return (await everyRow((from, to) => createSupabaseAdmin().from(TABLE).select(COLUMNS).order("id").range(from, to).abortSignal(AbortSignal.timeout(WAIT_MS))) as Stored[]).map(rowOf);
}

/** The causes with something on them now, by controlKey(). Throws when it cannot be read. */
export const readCauseControls = async (): Promise<ReadonlyMap<string, CauseControl>> => causeControlsNow(await readControlRows());

/** Is this cause held now? Throws when nobody can say. */
export async function causeHeld(contractId: string, campaignId: string | bigint): Promise<boolean> {
  const { data, error } = await createSupabaseAdmin().from(TABLE).select("action").eq("contract_id", contractId).eq("campaign_id", String(campaignId))
    .in("action", ["hold", "release"]).order("id", { ascending: false }).limit(1).abortSignal(AbortSignal.timeout(WAIT_MS));
  if (error || !Array.isArray(data)) throw new Error("Whether this cause is on hold could not be checked. Nothing was sent. Try again.");
  return data[0]?.action === "hold";
}

/** The form's four fields, each exactly once and nothing else. Null: not a form this panel sent. */
export function parseCauseControl(fields: URLSearchParams): { contractId: string; campaignId: string; action: ControlAction; reason: string } | null {
  const contractId = fields.get("contract") ?? "", campaignId = fields.get("campaign") ?? "", action = CONTROL_ACTIONS.find(item => item === fields.get("action")), reason = (fields.get("reason") ?? "").trim();
  return action && [...fields.keys()].sort().join() === "action,campaign,contract,reason" && /^C[A-Z2-7]{55}$/.test(contractId) && /^[1-9]\d{0,17}$/.test(campaignId) && reason.length <= 300
    ? { contractId, campaignId, action, reason } : null;
}

/** Writes one step. "same": it already stood that way, so nothing is written. The admin route checks its gate before this. */
export async function addCauseControl({ contractId, campaignId, action, reason, actorId }: { contractId: string; campaignId: string; action: ControlAction; reason: string; actorId: string }): Promise<"updated" | "same" | "reason" | "unavailable"> {
  if (!parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS).has(actorId.toLowerCase()) || isLocalPreview || !supabaseAdminConfigured()) return "unavailable";
  if (action === "hold" && reason.length < 5) return "reason";
  try {
    const now = (await readCauseControls()).get(controlKey(contractId, campaignId));
    if (action === "hold" ? now?.held : action === "release" ? !now?.held : action === "hide" ? now?.hidden : !now?.hidden) return "same";
    const { error } = await createSupabaseAdmin().from(TABLE).insert({ contract_id: contractId, campaign_id: campaignId, action, reason, actor_id: actorId });
    if (error) return "unavailable";
    dropCatalogSnapshotsNow();
    return "updated";
  } catch { return "unavailable"; }
}
