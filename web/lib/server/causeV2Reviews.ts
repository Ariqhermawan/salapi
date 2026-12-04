import "server-only";

import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { OrganizerReview } from "@/lib/cause-organizer";
import {
  CAUSE_V2_REVIEW_ERRORS, CAUSE_V2_REVIEW_WINDOW_MS, CAUSE_V2_REVIEWS_LIMIT, causeV2ReviewProblem, causeV2ReviewRows,
  causeV2ReviewText, type CauseV2ReviewsRead,
} from "@/lib/cause-v2-reviews";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { pinnedCauseV2ContractIds } from "@/lib/server/causeDeployments";

/*
 * Cause v2 written reviews (20261204170100_cause_v2_reviews.sql), read and write.
 *
 * cause_v2_reviews review_id uuid PK
 *   contract_id, campaign_id, stage_index 0-5, rater_wallet G…, owner_id uuid, transaction_hash (unique, → the
 *   confirmed `rate` row in cause_campaign_v2_operations), body 1-280 plain text, hidden_at, hidden_by, created_at
 *
 * Service role only. A comment is stored once per rating, by its rater, after the rating is confirmed, and never
 * edited; an admin may hide it (hidden_at), and a hidden review is never rendered.
 */

const OPERATIONS = "cause_campaign_v2_operations";
const REVIEWS = "cause_v2_reviews";
const DISPLAY = "cause_v2_donor_display";
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const timeout = () => AbortSignal.timeout(4_000);

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const strings = (values: unknown[]) => [...new Set(values.filter((value): value is string => typeof value === "string"))];

/**
 * Every app-confirmed rating of these causes, newest first, each with its comment when it has one that is not hidden,
 * and the rater by @username or Anonymous (lib/cause-v2-reviews.ts). Reading the comments must succeed (they carry
 * the hidden flags), or the read reports unavailable and the page keeps the on-chain totals; names are best effort,
 * so a failed name read leaves every rater Anonymous.
 */
export async function readCauseV2Reviews(contractId: string, campaignIds: readonly string[], limit = CAUSE_V2_REVIEWS_LIMIT): Promise<CauseV2ReviewsRead> {
  if (!campaignIds.length) return { ok: true, reviews: [] };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const admin = createSupabaseAdmin();
    const ratings = await admin.from(OPERATIONS)
      .select("owner_id,wallet_address,campaign_id,action,status,transaction_hash,payload,confirmed_at")
      .eq("contract_id", contractId).in("campaign_id", [...campaignIds]).eq("action", "rate").eq("status", "confirmed")
      .order("confirmed_at", { ascending: false }).limit(limit).abortSignal(timeout());
    if (ratings.error || !Array.isArray(ratings.data)) return { ok: false };
    const rows: unknown[] = ratings.data;
    const hashes = strings(rows.map(row => record(row) ? row.transaction_hash : null));
    if (!hashes.length) return { ok: true, reviews: [] };
    const owners = strings(rows.map(row => record(row) ? row.owner_id : null));
    const [reviews, donations] = await Promise.all([
      admin.from(REVIEWS).select("transaction_hash,owner_id,rater_wallet,campaign_id,stage_index,body,hidden_at")
        .eq("contract_id", contractId).in("transaction_hash", hashes).abortSignal(timeout()),
      admin.from(OPERATIONS).select("owner_id,wallet_address,campaign_id,action,status,transaction_hash")
        .eq("contract_id", contractId).in("campaign_id", [...campaignIds]).in("owner_id", owners)
        .eq("action", "donate").eq("status", "confirmed").limit(500).abortSignal(timeout()),
    ]);
    if (reviews.error || !Array.isArray(reviews.data)) return { ok: false };
    let displays: unknown[] = [];
    let wallets: unknown[] = [];
    const given: unknown[] = !donations.error && Array.isArray(donations.data) ? donations.data : [];
    const donationHashes = strings(given.map(row => record(row) ? row.transaction_hash : null));
    if (donationHashes.length) {
      const shown = await admin.from(DISPLAY).select("transaction_hash,owner_id,show_username")
        .eq("contract_id", contractId).eq("show_username", true).in("transaction_hash", donationHashes).abortSignal(timeout());
      displays = !shown.error && Array.isArray(shown.data) ? shown.data : [];
      const namedOwners = strings(displays.map(row => record(row) ? row.owner_id : null));
      if (namedOwners.length) {
        const named = await admin.from("wallets").select("user_id,public_key,username").in("user_id", namedOwners).abortSignal(timeout());
        wallets = !named.error && Array.isArray(named.data) ? named.data : [];
      }
    }
    return { ok: true, reviews: causeV2ReviewRows({ campaignIds, ratings: rows, reviews: reviews.data, donations: given, displays, wallets }) };
  } catch { return { ok: false }; }
}

/** The cause page's Reviews: read only for a cause that has on-chain ratings. Never throws. */
export async function publicCauseV2Reviews(contractId: string, campaign: Pick<CauseV2Campaign, "id" | "stages">): Promise<CauseV2ReviewsRead> {
  if (!campaign.stages.some(stage => stage.ratingsCount > 0)) return { ok: true, reviews: [] };
  return readCauseV2Reviews(contractId, [campaign.id]);
}

/** The organizer profile's Cause v2 review rows (null when they cannot be read; the profile then keeps the totals). */
export async function readOrganizerV2Reviews(contractId: string | null, causeIds: string[]): Promise<OrganizerReview[] | null> {
  if (!causeIds.length) return [];
  if (!contractId) return null;
  const read = await readCauseV2Reviews(contractId, causeIds, 40);
  if (!read.ok) return null;
  return read.reviews.map(review => ({ id: review.id, causeId: review.campaignId, by: review.by ?? "Anonymous",
    stars: review.stars, text: review.text, stage: review.stage, createdAt: review.createdAt }));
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
};

/** Newest written reviews for the admin panel (hidden ones included, marked). Call only behind readAdminAccess(). */
export async function listCauseV2ReviewsForModerators(limit = 50): Promise<{ ok: true; reviews: AdminCauseReview[] } | { ok: false }> {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const { data, error } = await createSupabaseAdmin().from(REVIEWS)
      .select("review_id,contract_id,campaign_id,stage_index,rater_wallet,body,hidden_at,created_at")
      .order("created_at", { ascending: false }).limit(limit).abortSignal(timeout());
    if (error || !Array.isArray(data)) return { ok: false };
    return { ok: true, reviews: data.flatMap((row: unknown): AdminCauseReview[] => record(row) && typeof row.review_id === "string"
      && typeof row.contract_id === "string" && typeof row.campaign_id === "string" && Number.isInteger(row.stage_index)
      && typeof row.rater_wallet === "string" && typeof row.body === "string" && typeof row.created_at === "string"
      ? [{ id: row.review_id, contractId: row.contract_id, campaignId: row.campaign_id, stage: Number(row.stage_index) + 1,
        raterWallet: row.rater_wallet, text: row.body, hiddenAt: typeof row.hidden_at === "string" ? row.hidden_at : null,
        createdAt: row.created_at }] : []) };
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
