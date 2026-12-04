import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { organizerFollowFailure, organizerFollowResult, type OrganizerFollowRead, type OrganizerFollowWrite } from "@/lib/organizer-follows";

/*
 * Organizer follows (20261204170000_organizer_follows.sql). Reads use the service role and only ever return a count
 * and the signed-in viewer's own state, never who follows whom. Every change goes through set_organizer_follow,
 * called for the server-verified, non-anonymous account only; the function refuses a follow of your own wallet and
 * rate-limits changes.
 */

const TABLE = "organizer_follows";
const timeout = () => AbortSignal.timeout(4_000);
const unavailable = { ok: false as const, code: "unavailable" as const, error: "Followers are unavailable right now." };

function organizerWallet(value: unknown): string | null {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value) ? value : null;
}

/** The signed-in, non-anonymous account (with its wallet when it has one), a guest, or unknown. */
async function viewer() {
  const account = await readAccountWallet();
  if (account.ok) return { status: "account" as const, ownerId: account.ownerId, address: account.address as string | null };
  if (account.code === "no_wallet" && typeof account.ownerId === "string")
    return { status: "account" as const, ownerId: account.ownerId, address: null };
  return { status: account.code === "guest" ? "guest" as const : "unavailable" as const };
}

/** How many accounts follow this organizer, and whether the signed-in viewer does (or is the organizer). */
export async function readOrganizerFollowState(walletValue: unknown): Promise<OrganizerFollowRead> {
  const organizer = organizerWallet(walletValue);
  if (!organizer) return { ok: false, code: "invalid", error: "This organizer could not be verified." };
  if (isLocalPreview || !supabaseAdminConfigured()) return unavailable;
  try {
    const admin = createSupabaseAdmin();
    const [who, total] = await Promise.all([
      viewer(),
      admin.from(TABLE).select("follower_id", { count: "exact", head: true }).eq("organizer_wallet", organizer).abortSignal(timeout()),
    ]);
    if (total.error || typeof total.count !== "number" || !Number.isSafeInteger(total.count) || total.count < 0) return unavailable;
    const followers = total.count;
    if (who.status !== "account") return { ok: true, followers, viewer: "guest", following: false };
    if (who.address === organizer) return { ok: true, followers, viewer: "self", following: false };
    const own = await admin.from(TABLE).select("organizer_wallet").eq("follower_id", who.ownerId)
      .eq("organizer_wallet", organizer).abortSignal(timeout()).maybeSingle();
    if (own.error) return unavailable;
    return { ok: true, followers, viewer: "account", following: own.data !== null };
  } catch { return unavailable; }
}

/** Follow (true) or unfollow (false) for the signed-in account. Idempotent; a guest is told to sign in. */
export async function setOrganizerFollow(walletValue: unknown, followValue: unknown): Promise<OrganizerFollowWrite> {
  const organizer = organizerWallet(walletValue);
  if (!organizer || typeof followValue !== "boolean") return organizerFollowFailure("invalid");
  if (isLocalPreview || !supabaseAdminConfigured()) return organizerFollowFailure("unavailable");
  try {
    const who = await viewer();
    if (who.status === "guest") return organizerFollowFailure("guest");
    if (who.status !== "account") return organizerFollowFailure("unavailable");
    if (who.address === organizer) return organizerFollowFailure("self");
    const { data, error } = await createSupabaseAdmin().rpc("set_organizer_follow", {
      p_follower: who.ownerId, p_organizer: organizer, p_follow: followValue,
    }).abortSignal(timeout());
    if (error) return organizerFollowFailure("unavailable");
    return organizerFollowResult(data);
  } catch { return organizerFollowFailure("unavailable"); }
}
