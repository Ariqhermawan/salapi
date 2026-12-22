import "server-only";

import { causeV5RouteId } from "@/lib/cause-deployment";
import {
  CAUSE_DONOR_COMMENT_ERRORS, CAUSE_DONOR_COMMENTS_PAGE, causeDonorCommentCheck,
  causeDonorCommentRows, type CauseDonorCommentSave, type CauseDonorCommentSaveCode, type CauseDonorCommentsRead,
  type CauseDonorCommentState, type CauseDonorCommentStatus,
} from "@/lib/cause-donor-comments";
import { TRENDING_MIN_DONOR_GROSS } from "@/lib/cause-trending";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { publicCauseV2Detail } from "@/lib/server/causeCampaignV2";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeDeployment, causeDeploymentByContract, causeV2Route } from "@/lib/server/causeDeployments";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { readPublicAccountPhotosByHandle } from "@/lib/server/publicAccountPhoto";

/*
 * Donor comments (20261217100000_cause_donor_comments.sql), read and write.
 *
 * cause_donor_comments comment_id uuid PK
 *   contract_id, campaign_id, donor_wallet G…, owner_id uuid, transaction_hash (unique, → the confirmed `donate` row in
 *   cause_campaign_v2_operations), body 1-280 plain text, removed_at, hidden_at, hidden_by, created_at
 *
 * Service role only. "Donated" is proven by the stored, confirmed donate operation of the signed-in account's own
 * wallet, never by anything the client says: the client names only the cause, and the server picks the donation. One
 * comment per donation, never edited (the table grants no update of body); the author may remove theirs (removed_at),
 * an admin may hide one (hidden_at). Commenting never moves funds and never touches a donation.
 */

const OPERATIONS = "cause_campaign_v2_operations";
const COMMENTS = "cause_donor_comments";
const DISPLAY = "cause_v2_donor_display";
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const timeout = () => AbortSignal.timeout(4_000);
/** The most donations of one page's commenters read at once; a read that fills it leaves every commenter Anonymous. */
const DONATIONS_READ = 1000;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const strings = (values: unknown[]) => [...new Set(values.filter((value): value is string => typeof value === "string"))];

type Cause = { contractId: string; campaignId: string; deployment: NonNullable<ReturnType<typeof causeV2Route>>["deployment"] };
type Account = { ownerId: string; address: string };
type Admin = ReturnType<typeof createSupabaseAdmin>;

/** A pinned cause by its full route id (`v2-5`, `v3-5`, and `v5-5` unless SALAPI_CAUSE_V5 is `off`), or null. Cause v5
 *  gifts are rows of the same operations table, so everything below reads them alike. */
function causeOf(routeIdValue: unknown): Cause | null {
  const v5 = causeV5RouteId(routeIdValue);
  if (v5 && causeV5Phase() === "off") return null;
  const route = v5 ? { id: v5.id.toString(), deployment: causeDeployment("v5") } : causeV2Route(routeIdValue);
  const contractId = route?.deployment?.contractId;
  return route?.deployment && contractId ? { contractId, campaignId: route.id, deployment: route.deployment } : null;
}

/** The cause's organizer as Stellar has it, or null when that could not be read. */
async function creatorOf({ contractId, campaignId, deployment }: Cause): Promise<string | null> {
  if (deployment.key === "v5") {
    const read = await readCauseV5(BigInt(campaignId));
    return read?.contractId === contractId ? read.campaign.creator : null;
  }
  const detail = await publicCauseV2Detail(campaignId, { allowUnlisted: true, deployment });
  return detail.ok && detail.contractId === contractId ? detail.campaign.config.creator : null;
}

/**
 * One page of a cause's comments, newest first, without removed or hidden ones. `before` is the createdAt of the last
 * comment already shown. The comments and their donations must be read, or the read reports unavailable; names and
 * photos are best effort, so a failed name read leaves every commenter Anonymous.
 */
export async function readCauseDonorComments(routeIdValue: unknown, beforeValue: unknown = null): Promise<CauseDonorCommentsRead> {
  const cause = causeOf(routeIdValue);
  if (!cause) return { ok: true, comments: [], more: false };
  const before = typeof beforeValue === "string" && Number.isFinite(Date.parse(beforeValue)) ? new Date(beforeValue).toISOString() : null;
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const admin = createSupabaseAdmin();
    let query = admin.from(COMMENTS).select("comment_id,transaction_hash,owner_id,donor_wallet,campaign_id,body,removed_at,hidden_at,created_at")
      .eq("contract_id", cause.contractId).eq("campaign_id", cause.campaignId).is("removed_at", null).is("hidden_at", null);
    // ponytail: a millisecond cursor; two comments in the same millisecond at a page edge can skip one. Add a
    // (created_at, comment_id) cursor if that ever matters.
    if (before) query = query.lt("created_at", before);
    const read = await query.order("created_at", { ascending: false }).limit(CAUSE_DONOR_COMMENTS_PAGE + 1).abortSignal(timeout());
    if (read.error || !Array.isArray(read.data)) return { ok: false };
    const page: unknown[] = read.data.slice(0, CAUSE_DONOR_COMMENTS_PAGE);
    const more = read.data.length > CAUSE_DONOR_COMMENTS_PAGE;
    if (!page.length) return { ok: true, comments: [], more: false };
    const owners = strings(page.map(row => record(row) ? row.owner_id : null));
    const donations = await admin.from(OPERATIONS).select("owner_id,wallet_address,campaign_id,action,status,transaction_hash")
      .eq("contract_id", cause.contractId).eq("campaign_id", cause.campaignId).in("owner_id", owners)
      .eq("action", "donate").eq("status", "confirmed").limit(DONATIONS_READ).abortSignal(timeout());
    if (donations.error || !Array.isArray(donations.data)) return { ok: false };
    const given: unknown[] = donations.data;
    let displays: unknown[] = [];
    let wallets: unknown[] = [];
    // A full read may have missed an Anonymous gift, so names are only looked up when every donation was read; a
    // missing display row reads Anonymous too, so neither cut can show a name the donor did not choose.
    if (given.length && given.length < DONATIONS_READ) {
      const shown = await admin.from(DISPLAY).select("transaction_hash,owner_id,show_username")
        .eq("contract_id", cause.contractId).in("owner_id", owners).limit(DONATIONS_READ).abortSignal(timeout());
      displays = !shown.error && Array.isArray(shown.data) ? shown.data : [];
      const namedOwners = strings(displays.map(row => record(row) && row.show_username === true ? row.owner_id : null));
      if (namedOwners.length) {
        const named = await admin.from("wallets").select("user_id,public_key,username").in("user_id", namedOwners).abortSignal(timeout());
        wallets = !named.error && Array.isArray(named.data) ? named.data : [];
      }
    }
    const input = { campaignId: cause.campaignId, comments: page, donations: given, displays, wallets };
    const rows = causeDonorCommentRows(input);
    // Photos only for commenters the projection shows by @username (it checked the username belongs to their wallet).
    const byHandle = new Map((wallets as unknown[]).flatMap((row): [string, string][] => record(row) && typeof row.username === "string"
      && typeof row.public_key === "string" && rows.some(comment => comment.by === `@${row.username}`) ? [[row.username, row.public_key]] : []));
    // A page whose rows were all dropped says there is no more, so "Show more" never asks for the same page again.
    if (!rows.length) return { ok: true, comments: [], more: false };
    if (!byHandle.size) return { ok: true, comments: rows, more };
    const photos = await readPublicAccountPhotosByHandle(byHandle).catch(() => new Map<string, string>());
    return { ok: true, comments: causeDonorCommentRows({ ...input, photos }), more };
  } catch { return { ok: false }; }
}

/**
 * Ariq, 17 Dec 2026 ("Minimal 1 USDC"): only a donation of at least 1 USDC gives a comment, Trending's threshold
 * (lib/cause-trending.ts), compared in stroops on the gross the donor sent. An archived XLM (v2) gift counts by the USD
 * it was worth when given (its receipt's amountUsd, in cents); one stored without that value keeps counting.
 */
function largeEnough(row: Record<string, unknown>, asset: "XLM" | "USDC"): boolean {
  const receipt = record(row.receipt) ? row.receipt : {};
  if (asset === "USDC") {
    const gross = typeof receipt.grossStroops === "string" ? receipt.grossStroops : row.amount_stroops;
    return typeof gross === "string" && /^\d{1,39}$/.test(gross) && BigInt(gross) >= TRENDING_MIN_DONOR_GROSS;
  }
  const usd = typeof receipt.amountUsd === "string" ? /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(receipt.amountUsd) : null;
  return !usd || Number(usd[1]) * 100 + Number((usd[2] ?? "").padEnd(2, "0")) >= 100;
}

/**
 * The viewer's standing on one cause: their confirmed donations from their current wallet (`given` those of at least
 * 1 USDC, `small` the rest), the large enough ones still without a comment (newest first), their own shown comments,
 * and whether they run the cause. Null when it could not be read.
 */
async function standing(admin: Admin, cause: Cause, account: Account)
  : Promise<{ status: CauseDonorCommentStatus; given: string[]; free: string[]; small: string[]; own: string[] } | null> {
  const [donations, comments] = await Promise.all([
    admin.from(OPERATIONS).select("transaction_hash,wallet_address,campaign_id,action,status,payload,amount_stroops,receipt,confirmed_at")
      .eq("contract_id", cause.contractId).eq("campaign_id", cause.campaignId).eq("owner_id", account.ownerId)
      .eq("action", "donate").eq("status", "confirmed").order("confirmed_at", { ascending: false }).limit(200).abortSignal(timeout()),
    admin.from(COMMENTS).select("comment_id,transaction_hash,removed_at,hidden_at")
      .eq("contract_id", cause.contractId).eq("campaign_id", cause.campaignId).eq("owner_id", account.ownerId).limit(500).abortSignal(timeout()),
  ]);
  if (donations.error || !Array.isArray(donations.data) || comments.error || !Array.isArray(comments.data)) return null;
  const written = comments.data as unknown[];
  const used = new Set(strings(written.map(row => record(row) ? row.transaction_hash : null)));
  const own = strings(written.map(row => record(row) && row.removed_at == null && row.hidden_at == null ? row.comment_id : null));
  const rows = (donations.data as unknown[]).filter((row): row is Record<string, unknown> => record(row) && row.action === "donate"
    && row.status === "confirmed" && row.wallet_address === account.address && row.campaign_id === cause.campaignId
    && typeof row.transaction_hash === "string" && HASH.test(row.transaction_hash) && record(row.payload)
    // A Cause v5 payload names no donor: the wallet that signed it is the row's own wallet_address.
    && (row.payload.donor === account.address || cause.deployment.key === "v5" && row.payload.kind === "cause_v5_donate"));
  const mine = strings(rows.map(row => row.transaction_hash));
  if (!mine.length) return { status: "not_donor", given: [], free: [], small: [], own };
  // The cause's organizer never comments as a donor on it (read on Stellar only for someone who gave).
  const creator = await creatorOf(cause);
  if (!creator) return null;
  if (creator === account.address) return { status: "organizer", given: mine, free: [], small: [], own };
  const given = strings(rows.filter(row => largeEnough(row, cause.deployment.asset)).map(row => row.transaction_hash));
  const small = mine.filter(hash => !given.includes(hash));
  const free = given.filter(hash => !used.has(hash));
  return { status: free.length ? "open" : given.length ? "used" : "small", given, free, small, own };
}

/** Whether the signed-in viewer may comment on this cause, and which shown comments are theirs (to remove). */
export async function readCauseDonorCommentState(routeIdValue: unknown, transactionHashValue: unknown = null): Promise<CauseDonorCommentState> {
  const cause = causeOf(routeIdValue);
  const wanted = typeof transactionHashValue === "string" && HASH.test(transactionHashValue) ? transactionHashValue : null;
  if (!cause || transactionHashValue !== null && transactionHashValue !== undefined && !wanted) return { ok: true, status: "not_donor", own: [] };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const account = await readAccountWallet();
    if (!account.ok) return account.code === "guest" ? { ok: true, status: "guest", own: [] }
      : account.code === "no_wallet" ? { ok: true, status: "not_donor", own: [] } : { ok: false };
    const found = await standing(createSupabaseAdmin(), cause, account);
    if (!found) return { ok: false };
    // Done names the donation it just confirmed: open unless it already has a comment (or this is the organizer). One
    // not in the app's records yet stays open, and saving it answers "try again" until it is.
    if (wanted && found.status !== "organizer") return { ok: true, own: found.own,
      status: found.small.includes(wanted) ? "small" : found.given.includes(wanted) && !found.free.includes(wanted) ? "used" : "open" };
    return { ok: true, status: found.status, own: found.own, free: found.free };
  } catch { return { ok: false }; }
}

const failure = (code: Exclude<CauseDonorCommentSaveCode, "invalid">): CauseDonorCommentSave => ({ ok: false, code, error: CAUSE_DONOR_COMMENT_ERRORS[code] });

/**
 * Store the signed-in donor's comment on this cause. From the donation's Done step it names that donation
 * (`transactionHashValue`), which must be the donor's own confirmed donation to this cause without a comment; one not
 * confirmed in the app's records yet answers "try again", so the donor retries from Done and the donation itself is
 * never touched. From the cause page it names none and takes the newest confirmed donation without a comment. Refused
 * for a guest, a non-donor, the organizer, and a donation that already has a comment.
 */
export async function saveCauseDonorComment(routeIdValue: unknown, textValue: unknown, transactionHashValue: unknown = null):
  Promise<CauseDonorCommentSave> {
  const checked = causeDonorCommentCheck(textValue);
  if ("problem" in checked) return { ok: false, code: "invalid", error: CAUSE_DONOR_COMMENT_ERRORS[checked.problem] };
  const cause = causeOf(routeIdValue);
  const wanted = transactionHashValue === null || transactionHashValue === undefined ? null : transactionHashValue;
  if (!cause || wanted !== null && (typeof wanted !== "string" || !HASH.test(wanted))) return failure("not_donor");
  if (isLocalPreview || !supabaseAdminConfigured()) return failure("unavailable");
  try {
    const account = await readAccountWallet();
    if (!account.ok) return failure(account.code === "guest" ? "guest" : account.code === "no_wallet" ? "not_donor" : "unavailable");
    const admin = createSupabaseAdmin();
    const found = await standing(admin, cause, account);
    if (!found) return failure("unavailable");
    if (found.status === "organizer") return failure("organizer");
    const donation = wanted === null ? found.free[0] : found.free.find(hash => hash === wanted);
    if (!donation) return failure(wanted === null ? found.status === "used" || found.status === "small" ? found.status : "not_donor"
      : found.small.includes(wanted) ? "small" : found.given.includes(wanted) ? "used" : "unavailable");
    const saved = await admin.from(COMMENTS).insert({
      contract_id: cause.contractId, campaign_id: cause.campaignId, donor_wallet: account.address, owner_id: account.ownerId,
      transaction_hash: donation, body: checked.text,
    }).select("comment_id").abortSignal(timeout()).maybeSingle();
    // 23505: that donation took a comment a moment ago (another tab); it never takes a second one.
    if (saved.error) return failure(saved.error.code === "23505" ? "used" : "unavailable");
    return record(saved.data) && typeof saved.data.comment_id === "string" ? { ok: true, id: saved.data.comment_id } : failure("unavailable");
  } catch { return failure("unavailable"); }
}

/** The author removes their own comment: it is never shown again, and its donation takes no other. */
export async function removeCauseDonorComment(commentIdValue: unknown, now = Date.now()): Promise<{ ok: boolean }> {
  if (typeof commentIdValue !== "string" || !UUID.test(commentIdValue)) return { ok: false };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const account = await readAccountWallet();
    if (!account.ok) return { ok: false };
    const { data, error } = await createSupabaseAdmin().from(COMMENTS).update({ removed_at: new Date(now).toISOString() })
      .eq("comment_id", commentIdValue).eq("owner_id", account.ownerId).is("removed_at", null)
      .select("comment_id").abortSignal(timeout()).maybeSingle();
    return { ok: !error && record(data) && data.comment_id === commentIdValue };
  } catch { return { ok: false }; }
}

export type AdminCauseComment = {
  id: string; contractId: string; campaignId: string; donorWallet: string; text: string; hiddenAt: string | null; createdAt: string;
  /** The cause's route id ("v3-12"), from its deployment's route prefix; null for a deployment no longer pinned. */
  routeId: string | null;
};
export const ADMIN_COMMENTS_PAGE = 50;

/**
 * Donor comments for the admin panel, newest first, a page at a time, optionally for one cause and one state (hidden
 * ones included, marked; ones their author removed are left out). Asks for one row more than a page. Admins only.
 */
export async function listCauseDonorCommentsForModerators(input: { offset?: number; cause?: { contractId: string; campaignId: string } | null;
  state?: "shown" | "hidden" | null } = {}): Promise<{ ok: true; comments: AdminCauseComment[]; more: boolean } | { ok: false }> {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  const offset = Number.isSafeInteger(input.offset) && (input.offset ?? 0) >= 0 ? input.offset ?? 0 : 0;
  try {
    let query = createSupabaseAdmin().from(COMMENTS)
      .select("comment_id,contract_id,campaign_id,donor_wallet,body,hidden_at,created_at").is("removed_at", null);
    if (input.cause) query = query.eq("contract_id", input.cause.contractId).eq("campaign_id", input.cause.campaignId);
    if (input.state === "hidden") query = query.not("hidden_at", "is", null);
    else if (input.state === "shown") query = query.is("hidden_at", null);
    const { data, error } = await query.order("created_at", { ascending: false }).order("comment_id", { ascending: true })
      .range(offset, offset + ADMIN_COMMENTS_PAGE).abortSignal(timeout());
    if (error || !Array.isArray(data)) return { ok: false };
    const comments = (data as unknown[]).flatMap((row): AdminCauseComment[] => {
      if (!record(row) || typeof row.comment_id !== "string" || typeof row.contract_id !== "string" || typeof row.campaign_id !== "string"
        || typeof row.donor_wallet !== "string" || typeof row.body !== "string" || typeof row.created_at !== "string") return [];
      const deployment = causeDeploymentByContract(row.contract_id);
      return [{ id: row.comment_id, contractId: row.contract_id, campaignId: row.campaign_id, donorWallet: row.donor_wallet, text: row.body,
        hiddenAt: typeof row.hidden_at === "string" ? row.hidden_at : null, createdAt: row.created_at,
        routeId: deployment ? `${deployment.key}-${row.campaign_id}` : null }];
    });
    return { ok: true, comments: comments.slice(0, ADMIN_COMMENTS_PAGE), more: comments.length > ADMIN_COMMENTS_PAGE };
  } catch { return { ok: false }; }
}

/** Hide (or show again) one comment. Only the moderation flag changes; the text is never edited. Admins only. */
export async function setCauseDonorCommentHidden(input: { commentId: string; hidden: boolean; actorId: string }): Promise<{ ok: boolean }> {
  if (!UUID.test(input.commentId) || !UUID.test(input.actorId) || typeof input.hidden !== "boolean") return { ok: false };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const { data, error } = await createSupabaseAdmin().from(COMMENTS).update(input.hidden
      ? { hidden_at: new Date().toISOString(), hidden_by: input.actorId } : { hidden_at: null, hidden_by: null })
      .eq("comment_id", input.commentId).select("comment_id").abortSignal(timeout()).maybeSingle();
    return { ok: !error && record(data) && data.comment_id === input.commentId };
  } catch { return { ok: false }; }
}
