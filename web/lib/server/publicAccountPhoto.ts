import "server-only";

import { createHash } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { ACCOUNT_AVATAR_BUCKET, accountPhotoSource, type AccountPhotoSource } from "@/lib/account-photo";
import { isLocalPreview } from "@/lib/local-preview";
import { PUBLIC_ACCOUNT_PHOTO_BATCH, publicAccountPhotoPath } from "@/lib/public-account-photo";
import { publicAccountPhotoCopy } from "@/lib/server/accountPhotoImage";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * The server side of public account photos (rules: lib/public-account-photo.ts). Given a wallet (or a registered
 * @username), it finds the Salapi account that owns the wallet (public.wallets → auth user), takes that account's
 * photo by the one rule of lib/account-photo.ts (custom, else Google, never after "Remove photo"), and serves a
 * re-encoded copy. Nothing about the account but the pixels leaves: no email, user id, storage path or signed URL.
 * Lookups are kept 10 s per instance (the routes' edge copy is 10 s too), so a burst of cards costs one Auth read per
 * person, and a changed or removed photo shows within seconds.
 */

const CACHE_MS = 10_000;
const MAX_CACHED = 512;
const DEADLINE_MS = 4_000;
const WORKERS = 4;
const MAX_STORED_BYTES = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[a-z0-9_]{3,32}$/;

type Shown = Exclude<AccountPhotoSource, { kind: "initials" }>;
type Found = { version: string; source: Shown } | null;
const sources = new Map<string, { expiresAt: number; value: Found }>();
const handles = new Map<string, { expiresAt: number; wallet: string | null }>();

/** Every read the lookup makes; replaced in unit tests. */
export type PublicAccountPhotoReads = {
  /** `public.wallets` rows (public_key, user_id) for these wallets. Throws when the table cannot be read. */
  owners(wallets: string[], signal: AbortSignal): Promise<unknown[]>;
  /** The auth user for an id (null when there is none). Throws when Auth cannot be read. */
  user(id: string): Promise<unknown>;
  /** A stored custom photo's bytes. */
  stored(path: string, signal: AbortSignal): Promise<Uint8Array>;
  /** A Google profile photo's bytes (the URL is already checked by googleAccountPhoto). */
  google(url: string, signal: AbortSignal): Promise<Uint8Array>;
  /** The registry's two-way check of a @username: its wallet, or null. */
  walletOf(handle: string): Promise<string | null>;
};

function liveReads(): PublicAccountPhotoReads {
  const admin = createSupabaseAdmin();
  return {
    async owners(wallets, signal) {
      const { data, error } = await admin.from("wallets").select("public_key,user_id").in("public_key", wallets)
        .limit(wallets.length * 2 + 1).abortSignal(signal);
      if (error || !Array.isArray(data)) throw new Error("Wallet owners are unavailable.");
      return data;
    },
    async user(id) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error) {
        if ((error as { status?: number }).status === 404) return null;
        throw new Error("The account is unavailable.");
      }
      return data.user ?? null;
    },
    async stored(path, signal) {
      const { data, error } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).download(path, {}, { signal });
      if (error || !data) throw new Error("The stored photo is unavailable.");
      if (data.size > MAX_STORED_BYTES) throw new Error("The stored photo is too large.");
      return new Uint8Array(await data.arrayBuffer());
    },
    async google(url, signal) {
      const response = await fetch(url, { redirect: "error", signal, headers: { Accept: "image/jpeg,image/png,image/webp" } });
      const length = Number(response.headers.get("content-length") ?? "0");
      if (!response.ok || length > MAX_STORED_BYTES) throw new Error("The Google photo is unavailable.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > MAX_STORED_BYTES) throw new Error("The Google photo is too large.");
      return bytes;
    },
    async walletOf(handle) {
      const wallet = await readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(handle)]).catch(() => null);
      if (typeof wallet !== "string" || !StrKey.isValidEd25519PublicKey(wallet)) return null;
      // Never trust a stale forward entry alone: the wallet must still name this @username.
      return await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]) === handle ? wallet : null;
    },
  };
}

function versionOf(source: Shown) {
  return createHash("sha256").update(source.kind === "custom" ? `custom:${source.path}` : `google:${source.url}`).digest("base64url").slice(0, 16);
}

function remember<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  if (map.size >= MAX_CACHED) map.delete(map.keys().next().value as string);
  map.set(key, value);
}

async function beforeDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("Photo deadline");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Photo deadline")), remaining); })]);
  } finally { if (timer) clearTimeout(timer); }
}

/**
 * The photo of each wallet's account (null: no account, no photo, or removed). A wallet whose owner could not be read
 * is left out of the result and not remembered; `complete` is false when the wallet table itself failed.
 */
export async function readPublicAccountPhotoSources(wallets: readonly string[], reads: PublicAccountPhotoReads | null = null) {
  const found = new Map<string, Found>();
  const wanted = [...new Set(wallets)].filter(wallet => StrKey.isValidEd25519PublicKey(wallet)).slice(0, PUBLIC_ACCOUNT_PHOTO_BATCH);
  if (isLocalPreview || (!reads && !supabaseAdminConfigured())) return { complete: false, found };
  const now = Date.now();
  const missing: string[] = [];
  for (const wallet of wanted) {
    const cached = sources.get(wallet);
    if (cached && cached.expiresAt > now) found.set(wallet, cached.value);
    else missing.push(wallet);
  }
  if (!missing.length) return { complete: true, found };
  const deadline = now + DEADLINE_MS;
  const source = reads ?? liveReads();
  let rows: unknown[];
  try { rows = await beforeDeadline(source.owners(missing, AbortSignal.timeout(DEADLINE_MS)), deadline); }
  catch { return { complete: false, found }; }
  const owners = new Map<string, string>();
  const shared = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const { public_key: wallet, user_id: owner } = row as { public_key?: unknown; user_id?: unknown };
    if (typeof wallet !== "string" || !missing.includes(wallet) || typeof owner !== "string" || !UUID.test(owner)) continue;
    // A wallet saved by two accounts belongs to neither of them here.
    if (owners.has(wallet) && owners.get(wallet) !== owner) shared.add(wallet);
    owners.set(wallet, owner);
  }
  for (const wallet of shared) owners.delete(wallet);
  const settle = (wallet: string, value: Found) => { found.set(wallet, value); remember(sources, wallet, { expiresAt: Date.now() + CACHE_MS, value }); };
  for (const wallet of missing) if (!owners.has(wallet)) settle(wallet, null);
  const queue = missing.filter(wallet => owners.has(wallet));
  await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    for (let wallet = queue.shift(); wallet; wallet = queue.shift()) {
      const owner = owners.get(wallet)!;
      try {
        const user = await beforeDeadline(source.user(owner), deadline) as Parameters<typeof accountPhotoSource>[0] & { is_anonymous?: unknown } | null;
        if (!user || user.id !== owner || user.is_anonymous !== false) { settle(wallet, null); continue; }
        const shown = accountPhotoSource(user);
        settle(wallet, shown.kind === "initials" ? null : { version: versionOf(shown), source: shown });
      } catch { /* Unknown for now: no photo this time, and asked again next time. */ }
    }
  }));
  return { complete: true, found };
}

/** wallet → its public photo URL, for the wallets that have a photo. */
export async function readPublicAccountPhotos(wallets: readonly string[], reads: PublicAccountPhotoReads | null = null) {
  const { complete, found } = await readPublicAccountPhotoSources(wallets, reads);
  const photos = new Map<string, string>();
  for (const [wallet, value] of found) if (value) photos.set(wallet, publicAccountPhotoPath(wallet, value.version));
  return { complete, photos };
}

/** @username → its public photo URL, for donors shown by @username (the wallet stays on the server). */
export async function readPublicAccountPhotosByHandle(named: ReadonlyMap<string, string>, reads: PublicAccountPhotoReads | null = null) {
  const photos = new Map<string, string>();
  try {
    const { found } = await readPublicAccountPhotoSources([...named.values()], reads);
    for (const [handle, wallet] of named) {
      const value = found.get(wallet);
      if (value && HANDLE.test(handle)) photos.set(handle, publicAccountPhotoPath(handle, value.version));
    }
  } catch { /* Initials. */ }
  return photos;
}

async function walletForKey(key: string, reads: PublicAccountPhotoReads): Promise<string | null> {
  if (StrKey.isValidEd25519PublicKey(key)) return key;
  if (!HANDLE.test(key)) return null;
  const cached = handles.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.wallet;
  const wallet = await reads.walletOf(key);
  remember(handles, key, { expiresAt: Date.now() + CACHE_MS, wallet });
  return wallet;
}

export type PublicAccountPhotoImage = { status: "ok"; bytes: Buffer } | { status: "none" } | { status: "unavailable" };

/** The image `/api/public/account-photo/<key>` serves: the account's current photo, re-encoded, or none. */
export async function readPublicAccountPhotoImage(key: string, reads: PublicAccountPhotoReads | null = null): Promise<PublicAccountPhotoImage> {
  if (isLocalPreview || (!reads && !supabaseAdminConfigured())) return { status: "none" };
  try {
    const source = reads ?? liveReads();
    const wallet = await walletForKey(key, source);
    if (!wallet) return { status: "none" };
    const { complete, found } = await readPublicAccountPhotoSources([wallet], source);
    if (!complete || !found.has(wallet)) return { status: "unavailable" };
    const value = found.get(wallet);
    if (!value) return { status: "none" };
    const signal = AbortSignal.timeout(DEADLINE_MS);
    const attempts = value.source.kind === "custom"
      ? [() => source.stored((value.source as Extract<Shown, { kind: "custom" }>).path, signal),
        ...(value.source.google ? [() => source.google((value.source as Extract<Shown, { kind: "custom" }>).google!, signal)] : [])]
      : [() => source.google((value.source as Extract<Shown, { kind: "google" }>).url, signal)];
    for (const attempt of attempts) {
      try {
        const bytes = await publicAccountPhotoCopy(await attempt());
        if (bytes) return { status: "ok", bytes };
      } catch { /* Try the Google photo, then give up. */ }
    }
    return { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}
