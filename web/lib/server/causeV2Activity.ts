import "server-only";

import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import {
  CAUSE_V2_ACTIVITY_DONATIONS, CAUSE_V2_ACTIVITY_EMPTY, CAUSE_V2_ACTIVITY_UPDATES, causeV2DonationRows, causeV2PayoutRows, causeV2UpdateRows,
  type CauseV2Activity, type CauseV2ActivityDonation, type CauseV2Payout,
} from "@/lib/cause-v2-activity";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";
import { readPublicAccountPhotosByHandle } from "@/lib/server/publicAccountPhoto";
import { harnessCauseV2Activity } from "@/lib/server/e2eHarness";

/*
 * Cause v2 Activity, read and opt-in write (tables from 20261203110000_cause_v2_activity.sql).
 *
 * cause_v2_donor_display (contract_id, transaction_hash) PK → cause_campaign_v2_operations
 *   campaign_id text, owner_id uuid, show_username boolean default false, created_at, updated_at
 * cause_v2_updates update_id uuid PK
 *   contract_id, campaign_id, owner_id uuid, author_wallet G…, title 1–120, body 1–2000,
 *   media jsonb [{ url: "<supabase>/storage/v1/object/public/…", type: "image" | "video" }] (≤ 4),
 *   status 'published' | 'removed', created_at, updated_at
 *
 * Both tables are service-role only. A writer of updates must verify that the signed-in owner's wallet is the
 * cause's on-chain `config.creator`; this reader drops any row whose author_wallet is not the creator.
 */

const OPERATIONS = "cause_campaign_v2_operations";
const DISPLAY = "cause_v2_donor_display";
const UPDATES = "cause_v2_updates";
const timeout = () => AbortSignal.timeout(4_000);

function storageOrigin() {
  try { return new URL(SUPABASE_URL).origin; } catch { return ""; }
}

/** Confirmed Salapi donations to one cause (Anonymous unless opted in). A read that fails reports unavailable. */
export async function publicCauseV2Donations(contractId: string, campaignId: string) {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false as const, donations: [] };
  try {
    const admin = createSupabaseAdmin();
    const operations = await admin.from(OPERATIONS)
      .select("owner_id,wallet_address,campaign_id,action,status,transaction_hash,receipt,confirmed_at")
      .eq("contract_id", contractId).eq("campaign_id", campaignId).eq("action", "donate").eq("status", "confirmed")
      .order("confirmed_at", { ascending: false }).limit(CAUSE_V2_ACTIVITY_DONATIONS).abortSignal(timeout());
    if (operations.error || !Array.isArray(operations.data)) return { ok: false as const, donations: [] };
    const hashes = operations.data.flatMap(row => typeof row.transaction_hash === "string" ? [row.transaction_hash] : []);
    // A display row that cannot be read leaves every donor Anonymous, the safe default.
    let displays: unknown[] = [];
    let wallets: unknown[] = [];
    if (hashes.length) {
      const shown = await admin.from(DISPLAY).select("transaction_hash,owner_id,show_username")
        .eq("contract_id", contractId).eq("show_username", true).in("transaction_hash", hashes).abortSignal(timeout());
      displays = !shown.error && Array.isArray(shown.data) ? shown.data : [];
      const owners = [...new Set(displays.flatMap(row => row && typeof (row as { owner_id?: unknown }).owner_id === "string"
        ? [(row as { owner_id: string }).owner_id] : []))];
      if (owners.length) {
        const named = await admin.from("wallets").select("user_id,public_key,username").in("user_id", owners).abortSignal(timeout());
        wallets = !named.error && Array.isArray(named.data) ? named.data : [];
      }
    }
    const donations = causeV2DonationRows(campaignId, operations.data, displays, wallets);
    return { ok: true as const, donations: await withDonorPhotos(donations, wallets) };
  } catch { return { ok: false as const, donations: [] }; }
}

/** A donor shown by @username gets their public profile photo; Anonymous rows are never looked up. Best effort. */
async function withDonorPhotos(donations: CauseV2ActivityDonation[], wallets: unknown[]): Promise<CauseV2ActivityDonation[]> {
  const shown = new Set(donations.flatMap(row => row.donor ? [row.donor.slice(1)] : []));
  if (!shown.size) return donations;
  const named = new Map<string, string>();
  for (const row of wallets) {
    const { username, public_key: wallet } = (row ?? {}) as { username?: unknown; public_key?: unknown };
    if (typeof username === "string" && shown.has(username) && typeof wallet === "string") named.set(username, wallet);
  }
  const photos = await readPublicAccountPhotosByHandle(named);
  return donations.map(row => {
    const photo = row.donor ? photos.get(row.donor.slice(1)) : undefined;
    return photo ? { ...row, donorPhotoUrl: photo } : row;
  });
}

/** The organizer's published updates for one cause, newest first. */
export async function publicCauseV2Updates(contractId: string, campaign: Pick<CauseV2Campaign, "id" | "config">) {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false as const, updates: [] };
  try {
    const { data, error } = await createSupabaseAdmin().from(UPDATES)
      .select("update_id,campaign_id,author_wallet,title,body,media,status,created_at")
      .eq("contract_id", contractId).eq("campaign_id", campaign.id).eq("status", "published")
      .order("created_at", { ascending: false }).limit(CAUSE_V2_ACTIVITY_UPDATES).abortSignal(timeout());
    if (error || !Array.isArray(data)) return { ok: false as const, updates: [] };
    return { ok: true as const, updates: causeV2UpdateRows(campaign.id, campaign.config.creator, data, storageOrigin()) };
  } catch { return { ok: false as const, updates: [] }; }
}

/** The Stellar transactions of this cause's payouts. A failed read only leaves out their links. */
async function publicCauseV2Payouts(contractId: string, campaignId: string): Promise<CauseV2Payout[]> {
  try {
    const { data } = await createSupabaseAdmin().from(OPERATIONS).select("campaign_id,action,status,transaction_hash,receipt")
      .eq("contract_id", contractId).eq("campaign_id", campaignId).eq("status", "confirmed").in("action", ["release", "claim_fee"])
      .limit(50).abortSignal(timeout());
    return causeV2PayoutRows(campaignId, data);
  } catch { return []; }
}

/** Everything the Activity tab shows, read beside the verified campaign. Never throws. */
export async function publicCauseV2Activity(contractId: string, campaign: Pick<CauseV2Campaign, "id" | "config">): Promise<CauseV2Activity> {
  // The dev/CI harness cause's fixture donations, when a spec asks for them (null in production).
  const fixture = await harnessCauseV2Activity(contractId);
  if (fixture) return fixture;
  if (isLocalPreview || !supabaseAdminConfigured()) return CAUSE_V2_ACTIVITY_EMPTY;
  const [donations, updates, payouts] = await Promise.all([publicCauseV2Donations(contractId, campaign.id), publicCauseV2Updates(contractId, campaign),
    publicCauseV2Payouts(contractId, campaign.id)]);
  return { donations: donations.donations, donationsAvailable: donations.ok, updates: updates.updates, updatesAvailable: updates.ok,
    ...(payouts.length ? { payouts } : {}) };
}

/**
 * Records how the donor of one confirmed-or-submitting donation appears in Activity. Called by the donate Confirm
 * action, after the operation row exists, for the intent's own owner only. Best effort: a failure leaves the donor
 * Anonymous and never blocks or repeats the transfer.
 */
export async function recordCauseV2DonorDisplay(input: { ownerId: string; contractId: string; campaignId: string;
  transactionHash: string; showUsername: boolean }) {
  try {
    const { error } = await createSupabaseAdmin().from(DISPLAY).upsert({
      contract_id: input.contractId, transaction_hash: input.transactionHash, campaign_id: input.campaignId,
      owner_id: input.ownerId, show_username: input.showUsername, updated_at: new Date().toISOString(),
    }, { onConflict: "contract_id,transaction_hash" }).abortSignal(timeout());
    return !error;
  } catch { return false; }
}

/**
 * Whether the owner's own donation shows their @username (K15: Thank you opened by a reload draws the gift card and
 * poster as Anonymous when it does not). No row is Anonymous, as above; null only when the read itself failed.
 */
export async function causeV2DonorShown(input: { ownerId: string; contractId: string; transactionHash: string }): Promise<boolean | null> {
  try {
    const { data, error } = await createSupabaseAdmin().from(DISPLAY).select("show_username")
      .eq("contract_id", input.contractId).eq("transaction_hash", input.transactionHash).eq("owner_id", input.ownerId)
      .limit(1).abortSignal(timeout());
    return error ? null : data?.[0]?.show_username === true;
  } catch { return null; }
}
