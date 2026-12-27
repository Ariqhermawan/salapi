import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { wibMonth } from "@/lib/admin-users";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured, supabaseConfigured } from "@/lib/supabase/env";
import { causeDeploymentByContract } from "@/lib/server/causeDeployments";
import { parseOrganizerSocials } from "@/lib/organizer-socials";
import { givingSummary, storedGift, storedGiftTip, storedTip, type GivingSummary, type YouGift, type YouProfile, type YouTip } from "@/lib/you-profile";
import { nextShownCauses, publicSupports, shownCauseRoutes } from "@/lib/you-causes";

/*
 * You as a profile (board Y1v2): socials, follow counts and the account's own confirmed gifts and tips, all for the
 * account this request is signed in as. The service role reads only rows keyed to that verified account.
 */

const MAX_ROWS = 500;
const timeout = () => AbortSignal.timeout(4_000);
const routeOf = (contractId: string) => {
  const deployment = causeDeploymentByContract(contractId);
  return deployment ? { asset: deployment.asset, key: deployment.key } : null;
};

/** Every row read, or null: more than MAX_ROWS (ponytail: one page; page by confirmed_at if anyone gives 500 times). */
async function ownerDonations(admin: SupabaseClient, ownerId: string): Promise<{ gifts: YouGift[]; tips: YouTip[] } | null> {
  const { data, error } = await admin.from("cause_campaign_v2_operations").select("contract_id,campaign_id,amount_stroops,receipt,confirmed_at")
    .eq("owner_id", ownerId).eq("action", "donate").eq("status", "confirmed")
    .order("confirmed_at", { ascending: false }).limit(MAX_ROWS + 1).abortSignal(timeout());
  if (error || !Array.isArray(data) || data.length > MAX_ROWS) return null;
  return { gifts: data.map(row => storedGift(row, routeOf)).filter((gift): gift is YouGift => gift !== null),
    tips: data.map(row => storedGiftTip(row, routeOf)).filter((tip): tip is YouTip => tip !== null) };
}

const ownerGifts = async (admin: SupabaseClient, ownerId: string) => (await ownerDonations(admin, ownerId))?.gifts ?? null;

/** Every gift and every tip, the tips inside a Cause v5 donation too. Each is null when it could not be read in full. */
async function ownerGiving(admin: SupabaseClient, ownerId: string): Promise<{ gifts: YouGift[] | null; tips: YouTip[] | null }> {
  const [donations, tips] = await Promise.all([ownerDonations(admin, ownerId).catch(() => null), directTips(admin, ownerId).catch(() => null)]);
  return { gifts: donations?.gifts ?? null, tips: donations && tips ? [...tips, ...donations.tips] : null };
}

async function directTips(admin: SupabaseClient, ownerId: string): Promise<YouTip[] | null> {
  const { data, error } = await admin.from("organizer_tips").select("asset,amount_units,confirmed_at")
    .eq("tipper_owner_id", ownerId).limit(MAX_ROWS + 1).abortSignal(timeout());
  if (error || !Array.isArray(data) || data.length > MAX_ROWS) return null;
  return data.map(storedTip).filter((tip): tip is YouTip => tip !== null);
}

async function count(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  const { count: value, error } = await query;
  return error || typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 ? null : value;
}

export async function signedInUser(): Promise<User | null> {
  if (isLocalPreview || !supabaseConfigured()) return null;
  const { data } = await (await createSupabaseServer()).auth.getUser();
  return data.user?.id ? data.user : null;
}

/** The signed-in account's profile parts; null for a guest or when Auth cannot be read. */
export async function readYouProfile(): Promise<YouProfile | null> {
  const user = await signedInUser();
  if (!user || !supabaseAdminConfigured()) return null;
  const admin = createSupabaseAdmin();
  // Only the follower count needs the wallet row; the gifts, tips and following do not wait for it (one round trip less
  // before You's Your giving and Supported tab).
  const followers = Promise.resolve(admin.from("wallets").select("public_key").eq("user_id", user.id).abortSignal(timeout()).maybeSingle())
    .then(wallet => {
      const address = !wallet.error && typeof wallet.data?.public_key === "string" ? wallet.data.public_key : null;
      return address ? count(admin.from("organizer_follows").select("follower_id", { count: "exact", head: true }).eq("organizer_wallet", address).abortSignal(timeout()))
        : wallet.error ? null : 0;
    });
  const [followerCount, following, { gifts, tips }] = await Promise.all([
    followers.catch(() => null),
    count(admin.from("organizer_follows").select("organizer_wallet", { count: "exact", head: true }).eq("follower_id", user.id).abortSignal(timeout())),
    ownerGiving(admin, user.id),
  ]);
  return { ownerId: user.id, socials: parseOrganizerSocials(user.app_metadata?.salapi_socials),
    showGiving: user.app_metadata?.salapi_show_giving === true, shownCauses: shownCauseRoutes(user.app_metadata?.salapi_shown_causes),
    followers: followerCount, following, gifts, tips };
}

/** What a public profile shows of an account's giving: only when its owner turned it on, and only the totals. */
export async function readPublicGiving(admin: SupabaseClient, user: User, now = new Date()): Promise<GivingSummary | null> {
  if (user.app_metadata?.salapi_show_giving !== true) return null;
  const { gifts, tips } = await ownerGiving(admin, user.id);
  // ponytail: "This month" is the WIB month here, whoever looks (one edge copy serves everyone); the owner's own You uses
  // their phone's month. Save the owner's time zone with the switch if owners outside UTC+7 and +8 need theirs.
  return gifts && tips ? givingSummary(gifts, tips, now, wibMonth) : null;
}

/** Turn the public giving totals on or off for the signed-in account (Auth app_metadata, which only the server writes). */
export async function saveShowGiving(expectedOwner: unknown, on: unknown): Promise<{ ok: true; showGiving: boolean } | { ok: false }> {
  if (typeof on !== "boolean") return { ok: false };
  try {
    const user = await signedInUser();
    if (!user || user.id !== expectedOwner || !supabaseAdminConfigured()) return { ok: false };
    // GoTrue merges app_metadata by key: socials and the provider stay.
    const { error } = await createSupabaseAdmin().auth.admin.updateUserById(user.id, { app_metadata: { salapi_show_giving: on } });
    return error ? { ok: false } : { ok: true, showGiving: on };
  } catch { return { ok: false }; }
}

/** The causes a public profile names (board Y6v2): the ones its owner switched on that it really gave to, with the
 *  month of the first gift. [] when none are on; null when the gifts could not be read. */
export async function readPublicSupports(admin: SupabaseClient, user: User): Promise<Array<{ route: string; month: string }> | null> {
  const shown = shownCauseRoutes(user.app_metadata?.salapi_shown_causes);
  if (!shown.length) return [];
  const gifts = await ownerGifts(admin, user.id).catch(() => null);
  return gifts ? publicSupports(gifts, shown) : null;
}

export type ShownCauseResult = { ok: true; shown: string[] } | { ok: false };

/** Name supported causes on the signed-in account's public profile, or stop naming them (board Y2): one switch sends
 *  one route, "Show all" every row the tab lists. Only causes the account gave to (a confirmed gift), at most
 *  YOU_TAB_CAUSES of them (lib/you-causes.ts nextShownCauses). */
export async function saveShownCauses(expectedOwner: unknown, routes: unknown, on: unknown): Promise<ShownCauseResult> {
  const checked = Array.isArray(routes) ? shownCauseRoutes(routes) : [];
  if (typeof on !== "boolean" || !Array.isArray(routes) || !checked.length || checked.length !== routes.length) return { ok: false };
  try {
    const user = await signedInUser();
    if (!user || user.id !== expectedOwner || !supabaseAdminConfigured()) return { ok: false };
    const admin = createSupabaseAdmin();
    const current = shownCauseRoutes(user.app_metadata?.salapi_shown_causes);
    const next = nextShownCauses(current, checked, on, on ? await ownerGifts(admin, user.id) : null);
    if (!next) return { ok: false };
    // GoTrue merges app_metadata by key: socials, the giving switch and the provider stay.
    const { error } = await admin.auth.admin.updateUserById(user.id, { app_metadata: { salapi_shown_causes: next } });
    return error ? { ok: false } : { ok: true, shown: next };
  } catch { return { ok: false }; }
}
