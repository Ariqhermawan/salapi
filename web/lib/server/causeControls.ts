import "server-only";
import { parseAdminIds } from "@/lib/admin-users";
import { CAUSE_HELD, CAUSE_HOLD_UNREAD, causeControlsNow, CONTROL_ACTIONS, controlKey, type CauseControl, type ControlAction, type ControlRow } from "@/lib/cause-controls";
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
  const { data, error } = await (async () => createSupabaseAdmin().from(TABLE).select("action").eq("contract_id", contractId).eq("campaign_id", String(campaignId))
    .in("action", ["hold", "release"]).order("id", { ascending: false }).limit(1).abortSignal(AbortSignal.timeout(WAIT_MS)))().catch(cause => ({ data: null, error: cause as unknown }));
  if (error || !Array.isArray(data)) throw new Error(CAUSE_HOLD_UNREAD, { cause: error });
  return data[0]?.action === "hold";
}

/** The last question before a saved payment is sent: an admin may have held the cause since Confirm asked. null: it may go. */
export const stoppedNow = (contractId: string, campaignId: string | bigint): Promise<"held" | "hold_unread" | null> =>
  causeHeld(contractId, campaignId).then(held => held ? "held" : null, () => "hold_unread");

/** Throws what people read when this cause is held, or when nobody can say. */
export async function refuseHeldCause(contractId: string, campaignId: string | bigint): Promise<void> {
  if (await causeHeld(contractId, campaignId)) throw new Error(CAUSE_HELD);
}

type Page<P> = { ok: true; page: P; partial?: true } | { ok: false; error: string };
/** One page of a public list as visitors get it: without the causes an admin hid, and with one that is held as paused, for it
 *  takes no gift. The controls are read once, beside the page. Unread, the page says it is short, so nobody keeps it
 *  (lib/server/publicCatalogSnapshot.ts). The landing page's totals read the lists themselves: hiding a cause changes none. */
export async function listedPage<C extends { id: string; paused: boolean }, P extends { contractId: string; causes: C[] }>(read: Promise<Page<P>>, browse: boolean): Promise<Page<P>> {
  const [answer, controls] = await Promise.all([read, readCauseControls().catch(() => null)]);
  if (!answer.ok) return answer;
  if (!controls) return { ...answer, partial: true };
  return { ...answer, page: { ...answer.page, causes: answer.page.causes.flatMap(cause => {
    const now = controls.get(controlKey(answer.page.contractId, cause.id));
    return now?.hidden || now?.held && !browse ? [] : [now?.held ? { ...cause, paused: true } : cause];
  }) } };
}

/** Characters as the database counts them (`char_length`): an emoji is one. */
const letters = (text: string) => [...text].length;
type Asked = { contractId: string; campaignId: string; action: ControlAction; reason: string;
  /** The hold (or hide) that stood when the form was drawn, as its row's id; 0 for none. */
  step: number };
/** The form's five fields, each exactly once and nothing else. Null: not a form this panel sent. */
export function parseCauseControl(fields: URLSearchParams): Asked | null {
  const contractId = fields.get("contract") ?? "", campaignId = fields.get("campaign") ?? "", action = CONTROL_ACTIONS.find(item => item === fields.get("action")), reason = (fields.get("reason") ?? "").trim(), step = fields.get("step") ?? "";
  return action && [...fields.keys()].sort().join() === "action,campaign,contract,reason,step" && /^C[A-Z2-7]{55}$/.test(contractId) && /^[1-9]\d{0,17}$/.test(campaignId) && /^\d{1,15}$/.test(step) && letters(reason) <= 300
    ? { contractId, campaignId, action, reason, step: Number(step) } : null;
}

/** Writes one step. "same": it already stood that way, so nothing is written; "changed": another hold or hide stands there now
 *  than the one on the admin's page, so nothing is written either. The admin route checks its gate before this.
 *  ponytail: read, then written, so two admins in the same moment can still pass each other; one database function closes that. */
export async function addCauseControl({ contractId, campaignId, action, reason, step, actorId }: Asked & { actorId: string }): Promise<"updated" | "same" | "changed" | "reason" | "unavailable"> {
  if (!parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS).has(actorId.toLowerCase()) || isLocalPreview || !supabaseAdminConfigured()) return "unavailable";
  if (action === "hold" && letters(reason) < 5) return "reason";
  /** The reason is never logged: it is about a person. */
  const failed = (error: unknown) => { console.error("[admin] a cause step was not saved:", action, String((error as { code?: unknown } | null)?.code ?? (error instanceof Error ? error.name : "unknown"))); return "unavailable" as const; };
  try {
    const now = (await readCauseControls()).get(controlKey(contractId, campaignId)), stands = action === "hold" || action === "release" ? now?.held : now?.hidden;
    if (action === "hold" || action === "hide" ? stands : !stands) return "same";
    if (stands && stands.id !== step) return "changed";
    const { error } = await createSupabaseAdmin().from(TABLE).insert({ contract_id: contractId, campaign_id: campaignId, action, reason, actor_id: actorId });
    if (error) return failed(error);
    dropCatalogSnapshotsNow();
    return "updated";
  } catch (error) { return failed(error); }
}
