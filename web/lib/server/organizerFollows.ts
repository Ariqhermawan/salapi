import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { readPublicAccountPhotosByHandle } from "@/lib/server/publicAccountPhoto";
import { readRegistryHandles } from "@/lib/server/walletActivityIdentity";
import { PUBLIC_ACCOUNT_PHOTO_BATCH } from "@/lib/public-account-photo";
import { FOLLOW_LIST_ROWS, organizerFollowFailure, organizerFollowResult, type FollowListKind, type FollowListRead, type OrganizerFollowRead, type OrganizerFollowWrite } from "@/lib/organizer-follows";

/*
 * Organizer follows (20261204170000_organizer_follows.sql). Reads use the service role. Anyone gets a count and their
 * own follow state; names go only to the signed-in account whose own list it is (readOwnFollowList). Every change goes
 * through set_organizer_follow, called for the server-verified, non-anonymous account only; the function refuses a
 * follow of your own wallet and rate-limits changes.
 */

const TABLE = "organizer_follows";
const timeout = () => AbortSignal.timeout(4_000);
/** All the names of one list together, whatever is slow: somebody is looking at a skeleton. Then its photos. */
const NAMES_MS = 6_000, PHOTOS_MS = 1_500;
/** The day in one zone for everyone: a zone the caller could choose would give the minute of a follow away. */
const followDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" });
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

/** `read`, or `late` once `ms` have passed. */
async function within<T>(read: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([read, new Promise<T>(resolve => { timer = setTimeout(resolve, ms, late); })]); }
  finally { clearTimeout(timer); }
}

/** One list's rows with each account's @username (null: it has none) and the usernames' wallets; null when any of it
 *  could not be read. */
async function readFollowNames(kind: FollowListKind, expectedOwner: unknown) {
  const nobody = { total: 0, rows: [] as Array<{ username: string | null; day: string }>, handles: new Map<string, string>() };
  const who = await viewer();
  if (who.status !== "account" || who.ownerId !== expectedOwner) return null;
  // Nobody can follow an account that has no wallet yet; its count on Profile says 0 too (lib/server/youProfile.ts).
  if (kind === "followers" && !who.address) return nobody;
  const admin = createSupabaseAdmin();
  const [column, own] = kind === "followers" ? ["organizer_wallet", who.address] : ["follower_id", who.ownerId];
  const { data: rows, count: total, error } = await admin.from(TABLE).select("follower_id,organizer_wallet,created_at", { count: "exact" })
    .eq(column, own).order("created_at", { ascending: false }).limit(FOLLOW_LIST_ROWS).abortSignal(timeout());
  if (error || !Array.isArray(rows) || typeof total !== "number" || rows.length !== Math.min(total, FOLLOW_LIST_ROWS)) return null;
  if (!rows.length) return nobody;
  let walletOf = (row: (typeof rows)[number]): string | undefined => row.organizer_wallet;
  if (kind === "followers") {
    const owners = await admin.from("wallets").select("user_id,public_key").in("user_id", rows.map(row => row.follower_id)).abortSignal(timeout());
    if (owners.error || !Array.isArray(owners.data)) return null;
    const wallets = new Map(owners.data.map(owner => [owner.user_id, owner.public_key as string]));
    walletOf = row => wallets.get(row.follower_id);
  }
  const wallets = [...new Set(rows.map(walletOf).filter(wallet => organizerWallet(wallet) !== null))] as string[];
  // One two-way registry batch; it throws when the registry cannot be read.
  const handles = wallets.length ? await readRegistryHandles(wallets, Date.now() + 4_000) : new Map<string, string>();
  return { total, handles, rows: rows.map(row => ({ username: handles.get(walletOf(row) ?? "") ?? null, day: followDay.format(new Date(row.created_at)) })) };
}

/**
 * Who follows the signed-in account, or whom it follows, newest first: its own list only, for the session the server
 * verified. `expectedOwner` is the account the page shows; it is only compared, so a page left open while another tab
 * signed in to another account gets nothing. Every follower is named, one from before 24 Dec 2026 too (owner decision
 * that day; the Privacy page says so). A row is a @username with its photo, or neither when the account has no username,
 * and the day. A name that could not be read fails the whole answer: a row is never dropped or called nameless by
 * mistake. A photo that could not be read is only a missing photo.
 */
export async function readOwnFollowList(kind: unknown, expectedOwner: unknown): Promise<FollowListRead> {
  if ((kind !== "followers" && kind !== "following") || isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const list = await within(readFollowNames(kind, expectedOwner), NAMES_MS, null);
    if (!list) return { ok: false };
    // Photos are addressed by @username: a photo address by wallet would give the wallet away.
    const named = [...list.handles].map(([wallet, handle]) => [handle, wallet] as const);
    const batches = Array.from({ length: Math.ceil(named.length / PUBLIC_ACCOUNT_PHOTO_BATCH) }, (_, at) =>
      named.slice(at * PUBLIC_ACCOUNT_PHOTO_BATCH, (at + 1) * PUBLIC_ACCOUNT_PHOTO_BATCH));
    const none = new Map<string, string>();
    const photos = new Map((await Promise.all(batches.map(batch => within(readPublicAccountPhotosByHandle(new Map(batch)).catch(() => none), PHOTOS_MS, none))))
      .flatMap(batch => [...batch]));
    return { ok: true, total: list.total, people: list.rows.map(({ username, day }) => ({ username, photoUrl: username ? photos.get(username) ?? null : null, day })) };
  } catch { return { ok: false }; }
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
