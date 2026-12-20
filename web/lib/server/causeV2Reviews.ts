import "server-only";

import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { OrganizerReview } from "@/lib/cause-organizer";
import {
  CAUSE_V2_REVIEW_ERRORS, CAUSE_V2_REVIEW_WINDOW_MS, CAUSE_V2_REVIEWS_LIMIT, causeV2RatingRows, causeV2ReviewProblem, causeV2ReviewRows,
  causeV2ReviewText, type CauseV2ReviewOpening, type CauseV2ReviewsRead,
} from "@/lib/cause-v2-reviews";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { causeDeployment, causeDeploymentByContract, pinnedCauseV2ContractIds } from "@/lib/server/causeDeployments";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";

/*
 * Cause v2 written reviews (20261204170100_cause_v2_reviews.sql), read and write.
 *
 * cause_v2_reviews review_id uuid PK
 *   contract_id, campaign_id, stage_index 0-5, rater_wallet G…, owner_id uuid, transaction_hash (unique, → the
 *   confirmed `rate` row in cause_campaign_v2_operations), body 1-280 plain text, hidden_at, hidden_by, created_at
 *
 * Service role only. A comment is stored once per rating, by its rater, after the rating is confirmed, and never
 * edited; an admin may hide it (hidden_at), and a hidden review is never rendered. The cause page's rows exist only for
 * comments (lib/cause-v2-reviews.ts), a rating without one stays in its on-chain totals; the organizer profile lists
 * every app-confirmed rating (readOrganizerV2Reviews).
 */

const OPERATIONS = "cause_campaign_v2_operations";
const REVIEWS = "cause_v2_reviews";
const DISPLAY = "cause_v2_donor_display";
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMPAIGN = /^[1-9]\d{0,19}$/;
const timeout = () => AbortSignal.timeout(4_000);

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const strings = (values: unknown[]) => [...new Set(values.filter((value): value is string => typeof value === "string"))];

/**
 * The written reviews of these causes, newest first: each stored, not hidden comment with its confirmed rating's
 * stars, and the reviewer by @username or Anonymous (lib/cause-v2-reviews.ts). Reading the comments and their ratings
 * must succeed, or the read reports unavailable and the page keeps the on-chain totals; names are best effort, so a
 * failed name read leaves every reviewer Anonymous.
 */
export async function readCauseV2Reviews(contractId: string, campaignIds: readonly string[], limit = CAUSE_V2_REVIEWS_LIMIT): Promise<CauseV2ReviewsRead> {
  if (!campaignIds.length) return { ok: true, reviews: [] };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const admin = createSupabaseAdmin();
    const reviews = await admin.from(REVIEWS)
      .select("review_id,transaction_hash,owner_id,rater_wallet,campaign_id,stage_index,body,hidden_at,created_at")
      .eq("contract_id", contractId).in("campaign_id", [...campaignIds]).is("hidden_at", null)
      .order("created_at", { ascending: false }).limit(limit).abortSignal(timeout());
    if (reviews.error || !Array.isArray(reviews.data)) return { ok: false };
    const rows: unknown[] = reviews.data;
    const hashes = strings(rows.map(row => record(row) ? row.transaction_hash : null));
    if (!hashes.length) return { ok: true, reviews: [] };
    const owners = strings(rows.map(row => record(row) ? row.owner_id : null));
    const [ratings, names] = await Promise.all([
      admin.from(OPERATIONS).select("owner_id,wallet_address,campaign_id,action,status,transaction_hash,payload,confirmed_at")
        .eq("contract_id", contractId).in("transaction_hash", hashes).eq("action", "rate").eq("status", "confirmed").abortSignal(timeout()),
      raterNames(admin, contractId, campaignIds, owners),
    ]);
    if (ratings.error || !Array.isArray(ratings.data)) return { ok: false };
    return { ok: true, reviews: causeV2ReviewRows({ campaignIds, ratings: ratings.data, reviews: rows, ...names }) };
  } catch { return { ok: false }; }
}

/** ponytail: the raters' gifts read in one request. Past it every rater reads Anonymous; page the read (or join in SQL)
 *  if an organizer's raters ever pass it. It also keeps the display read's hash list well inside a URL. */
export const RATER_DONATIONS_LIMIT = 200;

/**
 * What names a rater (lib/cause-v2-reviews.ts): these accounts' confirmed gifts to these causes, the display choice of
 * each, and the cached username of the accounts that show it. Best effort: a failed read leaves the raters Anonymous.
 * A cut read does too: one missing Anonymous gift would otherwise name its donor.
 */
async function raterNames(admin: ReturnType<typeof createSupabaseAdmin>, contractId: string, campaignIds: readonly string[], owners: string[]) {
  const donations = await admin.from(OPERATIONS).select("owner_id,wallet_address,campaign_id,action,status,transaction_hash")
    .eq("contract_id", contractId).in("campaign_id", [...campaignIds]).in("owner_id", owners)
    .eq("action", "donate").eq("status", "confirmed").limit(RATER_DONATIONS_LIMIT + 1).abortSignal(timeout());
  let displays: unknown[] = [];
  let wallets: unknown[] = [];
  const given: unknown[] = !donations.error && Array.isArray(donations.data) && donations.data.length <= RATER_DONATIONS_LIMIT
    ? donations.data : [];
  const donationHashes = strings(given.map(row => record(row) ? row.transaction_hash : null));
  if (donationHashes.length) {
    const shown = await admin.from(DISPLAY).select("transaction_hash,owner_id,show_username")
      .eq("contract_id", contractId).in("transaction_hash", donationHashes).abortSignal(timeout());
    displays = !shown.error && Array.isArray(shown.data) ? shown.data : [];
    const namedOwners = strings(displays.map(row => record(row) && row.show_username === true ? row.owner_id : null));
    if (namedOwners.length) {
      const named = await admin.from("wallets").select("user_id,public_key,username").in("user_id", namedOwners).abortSignal(timeout());
      wallets = !named.error && Array.isArray(named.data) ? named.data : [];
    }
  }
  return { donations: given, displays, wallets };
}

/** The cause page's Reviews: read only for a cause that has on-chain ratings. Never throws. */
export async function publicCauseV2Reviews(contractId: string, campaign: Pick<CauseV2Campaign, "id" | "stages">): Promise<CauseV2ReviewsRead> {
  if (!campaign.stages.some(stage => stage.ratingsCount > 0)) return { ok: true, reviews: [] };
  return readCauseV2Reviews(contractId, [campaign.id]);
}

/** The newest ratings the organizer profile lists per deployment; older ones keep its "N more" line.
 *  ponytail: one page, newest first; page it if an organizer's causes ever collect more ratings than this. */
export const ORGANIZER_RATINGS_LIMIT = 100;

/**
 * The organizer profile's rows for one Cause v2-WASM deployment (v2 XLM or v3 USDC): every rating the app confirmed on
 * these causes, newest first, with the comment written on it (hidden ones left out) and the rater by @username and
 * public photo, or Anonymous (lib/cause-v2-reviews.ts causeV2RatingRows). null when the ratings or comments cannot be
 * read; the profile then keeps the on-chain totals. Names and photos are best effort.
 */
export async function readOrganizerV2Reviews(contractId: string | null, causeIds: string[], version: "v2" | "v3" | "v4" = "v2"): Promise<OrganizerReview[] | null> {
  if (!causeIds.length) return [];
  if (!contractId || isLocalPreview || !supabaseAdminConfigured()) return null;
  try {
    const admin = createSupabaseAdmin();
    const ratings = await admin.from(OPERATIONS)
      .select("operation_id,owner_id,wallet_address,campaign_id,action,status,transaction_hash,payload,confirmed_at")
      .eq("contract_id", contractId).in("campaign_id", causeIds).eq("action", "rate").eq("status", "confirmed")
      .order("confirmed_at", { ascending: false }).limit(ORGANIZER_RATINGS_LIMIT).abortSignal(timeout());
    if (ratings.error || !Array.isArray(ratings.data)) return null;
    const rows: unknown[] = ratings.data;
    const hashes = strings(rows.map(row => record(row) ? row.transaction_hash : null));
    if (!hashes.length) return [];
    const [comments, names] = await Promise.all([
      admin.from(REVIEWS).select("review_id,transaction_hash,owner_id,rater_wallet,campaign_id,stage_index,body,hidden_at,created_at")
        .eq("contract_id", contractId).in("transaction_hash", hashes).is("hidden_at", null).abortSignal(timeout()),
      raterNames(admin, contractId, causeIds, strings(rows.map(row => record(row) ? row.owner_id : null))),
    ]);
    if (comments.error || !Array.isArray(comments.data)) return null;
    const list = causeV2RatingRows({ campaignIds: causeIds, ratings: rows, reviews: comments.data, ...names });
    const named = strings(list.map(row => row.wallet));
    const photos = named.length ? await readPublicAccountPhotos(named).then(read => read.photos, () => new Map<string, string>()) : new Map<string, string>();
    return list.map(row => ({ id: row.id, causeId: row.campaignId, version, by: row.by ?? "Anonymous", stars: row.stars, text: row.text,
      stage: row.stage, createdAt: row.createdAt, photoUrl: row.wallet ? photos.get(row.wallet) ?? null : null }));
  } catch { return null; }
}

/**
 * The signed-in rater's newest confirmed rating of this cause that can still take a comment: confirmed by the app
 * less than 24 hours ago, from the account's current wallet, with no comment yet. Lets the cause page offer "Add a
 * comment" after a reload. `opening: null` when there is none; `ok: false` only when it could not be checked.
 */
export async function readCauseV2ReviewOpening(contractIdValue: unknown, campaignIdValue: unknown, now = Date.now()): Promise<CauseV2ReviewOpening> {
  if (typeof contractIdValue !== "string" || !pinnedCauseV2ContractIds().includes(contractIdValue)
    || typeof campaignIdValue !== "string" || !CAMPAIGN.test(campaignIdValue)) return { ok: true, opening: null };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const account = await readAccountWallet();
    if (!account.ok) return account.code === "guest" || account.code === "no_wallet" ? { ok: true, opening: null } : { ok: false };
    const admin = createSupabaseAdmin();
    const since = new Date(now - CAUSE_V2_REVIEW_WINDOW_MS).toISOString();
    const ratings = await admin.from(OPERATIONS).select("transaction_hash,wallet_address,campaign_id,status,payload,confirmed_at")
      .eq("contract_id", contractIdValue).eq("campaign_id", campaignIdValue).eq("owner_id", account.ownerId)
      .eq("action", "rate").eq("status", "confirmed").gte("confirmed_at", since)
      .order("confirmed_at", { ascending: false }).limit(6).abortSignal(timeout());
    if (ratings.error || !Array.isArray(ratings.data)) return { ok: false };
    const own = (ratings.data as unknown[]).filter((row): row is Record<string, unknown> => record(row) && row.wallet_address === account.address
      && typeof row.transaction_hash === "string" && HASH.test(row.transaction_hash) && record(row.payload)
      && row.payload.donor === account.address && Number.isInteger(row.payload.stageIndex) && typeof row.confirmed_at === "string"
      && now - Date.parse(row.confirmed_at) < CAUSE_V2_REVIEW_WINDOW_MS);
    if (!own.length) return { ok: true, opening: null };
    const written = await admin.from(REVIEWS).select("transaction_hash").eq("contract_id", contractIdValue)
      .in("transaction_hash", own.map(row => row.transaction_hash as string)).abortSignal(timeout());
    if (written.error || !Array.isArray(written.data)) return { ok: false };
    const done = new Set(strings((written.data as unknown[]).map(row => record(row) ? row.transaction_hash : null)));
    const open = own.find(row => !done.has(row.transaction_hash as string));
    return { ok: true, opening: open ? { transactionHash: open.transaction_hash as string, stage: Number((open.payload as Record<string, unknown>).stageIndex) + 1,
      expiresAt: new Date(Date.parse(open.confirmed_at as string) + CAUSE_V2_REVIEW_WINDOW_MS).toISOString() } : null };
  } catch { return { ok: false }; }
}

export type CauseV2ReviewSaveCode = "invalid" | "guest" | "not_rater" | "pending" | "expired" | "exists" | "unavailable";
export type CauseV2ReviewSave = { ok: true; text: string } | { ok: false; code: CauseV2ReviewSaveCode; error: string };
const SAVE_ERRORS: Record<Exclude<CauseV2ReviewSaveCode, "invalid">, string> = {
  guest: "Sign in with the account that rated to add a comment.",
  not_rater: "Only the donor who sent this rating can add a comment to it.",
  pending: "Your rating is still confirming on Stellar. Add your comment once it is confirmed.",
  expired: "Comments can be added within 24 hours of a rating.",
  exists: "This rating already has a comment. Comments can't be changed.",
  unavailable: "Your comment could not be saved right now. Try again.",
};
const failure = (code: Exclude<CauseV2ReviewSaveCode, "invalid">): CauseV2ReviewSave => ({ ok: false, code, error: SAVE_ERRORS[code] });

/**
 * Store the signed-in rater's comment on one confirmed rating. The rating is the `rate` operation the app confirmed on
 * Stellar for this account and wallet, on a pinned Cause v2-WASM deployment; one comment per rating, never edited.
 * `not_rater`, `expired`, `exists` and `guest` are final (lib/cause-v2-reviews.ts `causeV2ReviewFinal`); `pending`
 * and `unavailable` may be tried again.
 */
export async function saveCauseV2Review(transactionHashValue: unknown, textValue: unknown, now = Date.now()): Promise<CauseV2ReviewSave> {
  const text = causeV2ReviewText(textValue);
  const problem = causeV2ReviewProblem(text);
  if (problem) return { ok: false, code: "invalid", error: CAUSE_V2_REVIEW_ERRORS[problem] };
  if (typeof transactionHashValue !== "string" || !HASH.test(transactionHashValue)) return failure("not_rater");
  if (isLocalPreview || !supabaseAdminConfigured()) return failure("unavailable");
  try {
    const account = await readAccountWallet();
    if (!account.ok) return failure(account.code === "guest" ? "guest" : account.code === "no_wallet" ? "not_rater" : "unavailable");
    const contractIds = pinnedCauseV2ContractIds();
    if (!contractIds.length) return failure("unavailable");
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.from(OPERATIONS)
      .select("owner_id,wallet_address,contract_id,campaign_id,action,status,transaction_hash,payload,confirmed_at")
      .in("contract_id", contractIds).eq("transaction_hash", transactionHashValue).eq("owner_id", account.ownerId)
      .eq("action", "rate").limit(2).abortSignal(timeout());
    if (error || !Array.isArray(data)) return failure("unavailable");
    const row: unknown = data.length === 1 ? data[0] : null;
    if (!record(row) || row.owner_id !== account.ownerId || row.wallet_address !== account.address
      || typeof row.contract_id !== "string" || !contractIds.includes(row.contract_id) || row.transaction_hash !== transactionHashValue)
      return failure("not_rater");
    if (row.status === "submitting" || row.status === "pending") return failure("pending");
    const payload = row.payload;
    const confirmedAt = typeof row.confirmed_at === "string" ? Date.parse(row.confirmed_at) : NaN;
    if (row.status !== "confirmed" || !record(payload) || payload.kind !== "cause_v2_rate" || payload.donor !== account.address
      || payload.campaignId !== row.campaign_id || typeof row.campaign_id !== "string"
      || !Number.isInteger(payload.stageIndex) || Number(payload.stageIndex) < 0 || Number(payload.stageIndex) > 5
      || !Number.isFinite(confirmedAt)) return failure("not_rater");
    if (now - confirmedAt > CAUSE_V2_REVIEW_WINDOW_MS) return failure("expired");
    const saved = await admin.from(REVIEWS).insert({
      contract_id: row.contract_id, campaign_id: row.campaign_id, stage_index: Number(payload.stageIndex),
      rater_wallet: account.address, owner_id: account.ownerId, transaction_hash: transactionHashValue, body: text,
    }).abortSignal(timeout());
    if (saved.error) return failure(saved.error.code === "23505" ? "exists" : "unavailable");
    return { ok: true, text };
  } catch { return failure("unavailable"); }
}

export type AdminCauseReview = {
  id: string; contractId: string; campaignId: string; stage: number; raterWallet: string; text: string;
  hiddenAt: string | null; createdAt: string;
  /** The cause's route id ("v2-12"), from its deployment's route prefix; null for a deployment no longer pinned. */
  routeId: string | null;
};
export const ADMIN_REVIEWS_PAGE = 50;

/** "v2-12" (or a bare "12", read as Cause v2) to the deployment's contract and campaign, or null. */
export function adminReviewCause(value: unknown): { contractId: string; campaignId: string; routeId: string } | null {
  if (typeof value !== "string") return null;
  const match = /^(?:(v[1-9])-)?([1-9]\d{0,19})$/.exec(value.trim().toLowerCase());
  const deployment = match ? causeDeployment(match[1] ?? "v2") : null;
  if (!match || !deployment?.contractId || deployment.wasm !== 2 || BigInt(match[2]) > (1n << 64n) - 1n) return null;
  return { contractId: deployment.contractId, campaignId: match[2], routeId: `${deployment.key}-${match[2]}` };
}

/**
 * Written reviews for the admin panel, newest first, a page at a time, optionally for one cause and one state (hidden
 * ones included, marked). Asks for one row more than a page to tell whether there is a next page. Admins only.
 */
export async function listCauseV2ReviewsForModerators(input: { offset?: number; cause?: { contractId: string; campaignId: string } | null;
  state?: "shown" | "hidden" | null } = {}): Promise<{ ok: true; reviews: AdminCauseReview[]; more: boolean } | { ok: false }> {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  const offset = Number.isSafeInteger(input.offset) && (input.offset ?? 0) >= 0 ? input.offset ?? 0 : 0;
  try {
    let query = createSupabaseAdmin().from(REVIEWS)
      .select("review_id,contract_id,campaign_id,stage_index,rater_wallet,body,hidden_at,created_at");
    if (input.cause) query = query.eq("contract_id", input.cause.contractId).eq("campaign_id", input.cause.campaignId);
    if (input.state === "hidden") query = query.not("hidden_at", "is", null);
    else if (input.state === "shown") query = query.is("hidden_at", null);
    const { data, error } = await query.order("created_at", { ascending: false }).order("review_id", { ascending: true })
      .range(offset, offset + ADMIN_REVIEWS_PAGE).abortSignal(timeout());
    if (error || !Array.isArray(data)) return { ok: false };
    const reviews = (data as unknown[]).flatMap((row): AdminCauseReview[] => {
      if (!record(row) || typeof row.review_id !== "string" || typeof row.contract_id !== "string" || typeof row.campaign_id !== "string"
        || !Number.isInteger(row.stage_index) || typeof row.rater_wallet !== "string" || typeof row.body !== "string"
        || typeof row.created_at !== "string") return [];
      const deployment = causeDeploymentByContract(row.contract_id);
      return [{ id: row.review_id, contractId: row.contract_id, campaignId: row.campaign_id, stage: Number(row.stage_index) + 1,
        raterWallet: row.rater_wallet, text: row.body, hiddenAt: typeof row.hidden_at === "string" ? row.hidden_at : null,
        createdAt: row.created_at, routeId: deployment ? `${deployment.key}-${row.campaign_id}` : null }];
    });
    return { ok: true, reviews: reviews.slice(0, ADMIN_REVIEWS_PAGE), more: reviews.length > ADMIN_REVIEWS_PAGE };
  } catch { return { ok: false }; }
}

/** Hide (or show again) one review. Only the moderation flag changes; the text is never edited. Admins only. */
export async function setCauseV2ReviewHidden(input: { reviewId: string; hidden: boolean; actorId: string }): Promise<{ ok: boolean }> {
  if (!UUID.test(input.reviewId) || !UUID.test(input.actorId) || typeof input.hidden !== "boolean") return { ok: false };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const { data, error } = await createSupabaseAdmin().from(REVIEWS).update(input.hidden
      ? { hidden_at: new Date().toISOString(), hidden_by: input.actorId } : { hidden_at: null, hidden_by: null })
      .eq("review_id", input.reviewId).select("review_id").abortSignal(timeout()).maybeSingle();
    return { ok: !error && record(data) && data.review_id === input.reviewId };
  } catch { return { ok: false }; }
}
