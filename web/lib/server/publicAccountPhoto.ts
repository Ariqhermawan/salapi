import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { ACCOUNT_AVATAR_BUCKET } from "@/lib/account-photo";
import { isLocalPreview } from "@/lib/local-preview";
import { PUBLIC_ACCOUNT_PHOTO_BATCH, publicAccountPhotoPath, publicAccountPhotoVersion } from "@/lib/public-account-photo";
import { publicAccountPhotoCopy } from "@/lib/server/accountPhotoImage";
import { accountPhotoVersion, type ShownAccountPhoto } from "@/lib/server/accountPhotoVersion";
import { readAuthAccount, sharedAccountPhotoVersion, shownAccountPhoto } from "@/lib/server/sharedAccountPhoto";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { readRegistryHandles } from "@/lib/server/walletActivityIdentity";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * The server side of public account photos (rules: lib/public-account-photo.ts). Given a wallet (or a registered
 * @username), it finds the Salapi account that owns the wallet (public.wallets → auth user), takes that account's
 * photo by the one rule of lib/account-photo.ts (custom, else Google), and serves a re-encoded copy. Nothing about the
 * account but the pixels leaves: no email, user id, storage path or signed URL.
 *
 * A photo URL carries `v` (lib/server/accountPhotoVersion.ts), and the image is served only for the account's current
 * `v`: a wallet or @username alone gets nothing. URLs are handed out only where the person is shown: organizer rows,
 * donors shown by @username, receipts, Send and Arisan (lib/server/walletActivityIdentity.ts), and the batch lookup,
 * which answers only for wallets the username registry names.
 *
 * Lookups are kept 10 s per instance (handle → wallet 60 s); behind that every server shares one answer per account, its
 * `v` (lib/server/sharedAccountPhoto.ts). An image is made only from the account as Auth has it now, and so is a `v` that
 * is not the cached one checked (at most every 2 s per account, past the shared answer too), so a photo changed moments
 * ago on another instance still shows. Encoded images are kept per wallet and `v` (a cold burst for one photo costs one
 * Auth read, one download and one encode).
 */

const CACHE_MS = 10_000;
const HANDLE_CACHE_MS = 60_000;
const RECHECK_MS = 2_000;
const IMAGE_CACHE_MS = 3_600_000;
const MAX_CACHED = 512;
const MAX_IMAGES = 64;
const DEADLINE_MS = 4_000;
const WORKERS = 8;
const MAX_STORED_BYTES = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[a-z0-9_]{3,32}$/;

/** `source` only when this instance read the account itself: the shared answer is a photo's `v`, not where the photo is. */
type Found = { version: string; source: ShownAccountPhoto | null } | null;
const sources = new Map<string, { at: number; live: boolean; value: Found }>();
const handles = new Map<string, { at: number; wallet: string | null }>();
const named = new Map<string, { at: number; named: boolean }>();
const images = new Map<string, { at: number; bytes: Promise<Buffer | null> }>();
const inflight = new Map<string, Promise<PublicAccountPhotoImage>>();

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
  /** Which of these wallets the registry names, two-way checked (resolve(username_of(wallet)) is the wallet). Throws
   *  when the registry cannot be read. */
  named(wallets: string[]): Promise<ReadonlySet<string>>;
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
    user: readAuthAccount,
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
    async named(wallets) {
      // One reverse and one forward ledger batch for the whole request (the donor list's own registry read).
      return new Set((await readRegistryHandles(wallets, Date.now() + DEADLINE_MS)).keys());
    },
  };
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

function validWallets(wallets: readonly string[]) {
  return [...new Set(wallets)].filter(wallet => StrKey.isValidEd25519PublicKey(wallet)).slice(0, PUBLIC_ACCOUNT_PHOTO_BATCH);
}

/**
 * The photo of each wallet's account (null: no account, an anonymous account, or no photo). A wallet whose owner could
 * not be read is left out of the result and not remembered; `complete` is false when the wallet table itself failed.
 * `live` asks Auth itself: only an answer this instance had from Auth in the last 2 s stands in for it.
 */
export async function readPublicAccountPhotoSources(wallets: readonly string[], reads: PublicAccountPhotoReads | null = null,
  live = false) {
  const found = new Map<string, Found>();
  const wanted = validWallets(wallets);
  if (isLocalPreview || (!reads && !supabaseAdminConfigured())) return { complete: false, found };
  const now = Date.now();
  const missing: string[] = [];
  for (const wallet of wanted) {
    const cached = sources.get(wallet);
    if (cached && (live ? cached.live && now - cached.at < RECHECK_MS : now - cached.at < CACHE_MS)) found.set(wallet, cached.value);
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
  const settle = (wallet: string, value: Found) => { found.set(wallet, value); remember(sources, wallet, { at: Date.now(), live, value }); };
  for (const wallet of missing) if (!owners.has(wallet)) settle(wallet, null);
  const queue = missing.filter(wallet => owners.has(wallet));
  await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    for (let wallet = queue.shift(); wallet; wallet = queue.shift()) {
      const owner = owners.get(wallet)!;
      try {
        const shown = live ? shownAccountPhoto(owner, await beforeDeadline(source.user(owner), deadline)) : null;
        const version = live ? shown && accountPhotoVersion(shown) : await beforeDeadline(sharedAccountPhotoVersion(owner, source.user), deadline);
        settle(wallet, version === null ? null : { version, source: shown });
      } catch { /* Unknown for now: no photo this time, and asked again next time. */ }
    }
  }));
  return { complete: true, found };
}

/** wallet → its public photo URL, for the wallets that have a photo. Only for wallets whose person is shown. */
export async function readPublicAccountPhotos(wallets: readonly string[], reads: PublicAccountPhotoReads | null = null) {
  const { complete, found } = await readPublicAccountPhotoSources(wallets, reads);
  const photos = new Map<string, string>();
  for (const [wallet, value] of found) if (value) photos.set(wallet, publicAccountPhotoPath(wallet, value.version));
  return { complete, photos };
}

/**
 * The batch lookup's answer (`/api/public/account-photos`): photo URLs only for wallets the username registry names,
 * two-way checked. Such a person is already public by name on Stellar and is shown by @username in Send, organizer
 * rows and cause cards. A wallet without a @username (for example an Anonymous donor's, read off the chain) gets no
 * face from its wallet alone. `complete` is false when the registry or the wallet table could not be read.
 */
export async function readNamedAccountPhotos(wallets: readonly string[], reads: PublicAccountPhotoReads | null = null) {
  const wanted = validWallets(wallets);
  if (isLocalPreview || (!reads && !supabaseAdminConfigured())) return { complete: false, photos: new Map<string, string>() };
  const source = reads ?? liveReads();
  const now = Date.now();
  const status = new Map<string, boolean>();
  for (const wallet of wanted) {
    const cached = named.get(wallet);
    if (cached && now - cached.at < HANDLE_CACHE_MS) status.set(wallet, cached.named);
  }
  const unknown = wanted.filter(wallet => !status.has(wallet));
  if (unknown.length) {
    let names: ReadonlySet<string>;
    try { names = await beforeDeadline(source.named(unknown), now + DEADLINE_MS); }
    catch { return { complete: false, photos: new Map<string, string>() }; }
    for (const wallet of unknown) {
      status.set(wallet, names.has(wallet));
      remember(named, wallet, { at: Date.now(), named: names.has(wallet) });
    }
  }
  const shown = wanted.filter(wallet => status.get(wallet) === true);
  return shown.length ? readPublicAccountPhotos(shown, source) : { complete: true, photos: new Map<string, string>() };
}

/** wallet → the `v` of its photo, for the wallets that have one (best effort: none when the lookup fails). */
export async function readPublicAccountPhotoVersions(wallets: readonly string[], reads: PublicAccountPhotoReads | null = null) {
  const versions = new Map<string, string>();
  try {
    const { found } = await readPublicAccountPhotoSources(wallets, reads);
    for (const [wallet, value] of found) if (value) versions.set(wallet, value.version);
  } catch { /* Initials. */ }
  return versions;
}

/** @username → its public photo URL, for donors shown by @username (the wallet stays on the server). */
export async function readPublicAccountPhotosByHandle(byHandle: ReadonlyMap<string, string>, reads: PublicAccountPhotoReads | null = null) {
  const photos = new Map<string, string>();
  const versions = await readPublicAccountPhotoVersions([...byHandle.values()], reads);
  for (const [handle, wallet] of byHandle) {
    const version = versions.get(wallet);
    if (version && HANDLE.test(handle)) photos.set(handle, publicAccountPhotoPath(handle, version));
  }
  return photos;
}

async function walletForKey(key: string, reads: PublicAccountPhotoReads, maxAgeMs: number): Promise<string | null> {
  if (StrKey.isValidEd25519PublicKey(key)) return key;
  if (!HANDLE.test(key)) return null;
  const cached = handles.get(key);
  if (cached && Date.now() - cached.at < maxAgeMs) return cached.wallet;
  // The same deadline as every other read: a slow registry answers "unavailable", never holds the request.
  const wallet = await beforeDeadline(reads.walletOf(key), Date.now() + DEADLINE_MS);
  remember(handles, key, { at: Date.now(), wallet });
  return wallet;
}

/** The wallet's account's current photo; null for no wallet, no account or no photo. Throws when it cannot be told. */
async function currentPhoto(wallet: string | null, reads: PublicAccountPhotoReads, live: boolean): Promise<Found> {
  if (!wallet) return null;
  const { complete, found } = await readPublicAccountPhotoSources([wallet], reads, live);
  if (!complete || !found.has(wallet)) throw new Error("The account photo is unknown for now.");
  return found.get(wallet) ?? null;
}

function keptCopy(key: string): Promise<Buffer | null> | null {
  const cached = images.get(key);
  return cached && Date.now() - cached.at < IMAGE_CACHE_MS ? cached.bytes : null;
}

/** One encoded copy per wallet and `v`, shared by concurrent requests; a failed copy is not kept. */
function encoded(key: string, make: () => Promise<Buffer | null>): Promise<Buffer | null> {
  const cached = keptCopy(key);
  if (cached) return cached;
  const entry = { at: Date.now(), bytes: make().catch(() => null) };
  entry.bytes.then(bytes => { if (!bytes && images.get(key) === entry) images.delete(key); });
  images.delete(key);
  if (images.size >= MAX_IMAGES) images.delete(images.keys().next().value as string);
  images.set(key, entry);
  return entry.bytes;
}

async function copyOf(read: (signal: AbortSignal) => Promise<Uint8Array>) {
  try { return await publicAccountPhotoCopy(await read(AbortSignal.timeout(DEADLINE_MS))); } catch { return null; }
}

/** `fallback`: a Google photo standing in for a custom photo Storage could not serve (never kept by a shared cache). */
export type PublicAccountPhotoImage = { status: "ok"; bytes: Buffer; fallback: boolean } | { status: "none" } | { status: "unavailable" };

/**
 * The image `/api/public/account-photo/<key>?v=<version>` serves: the account's current photo, re-encoded, only when
 * `version` is its current `v`. Any other `v` (an old photo, or a made-up one) is none.
 */
export function readPublicAccountPhotoImage(key: string, version: string, reads: PublicAccountPhotoReads | null = null): Promise<PublicAccountPhotoImage> {
  if (isLocalPreview || (!reads && !supabaseAdminConfigured()) || !publicAccountPhotoVersion(version)) return Promise.resolve({ status: "none" });
  // Concurrent requests for one URL (a cold edge, a page of cards) share one lookup.
  const id = `${key}?v=${version}`;
  const running = inflight.get(id);
  if (running) return running;
  const read = imageFor(key, version, reads).finally(() => inflight.delete(id));
  inflight.set(id, read);
  return read;
}

async function imageFor(key: string, version: string, reads: PublicAccountPhotoReads | null): Promise<PublicAccountPhotoImage> {
  try {
    const source = reads ?? liveReads();
    let wallet = await walletForKey(key, source, HANDLE_CACHE_MS);
    // A copy made here before needs only the account's current `v`, which every server shares.
    const kept = keptCopy(`${wallet}:${version}`);
    if (kept && (await currentPhoto(wallet, source, false))?.version === version) {
      const bytes = await kept;
      if (bytes) return { status: "ok", bytes, fallback: false };
    }
    // Everything else from the account as Auth has it now: where the photo is, and whether it changed moments ago
    // (another instance handed out the new `v`).
    let current = await currentPhoto(wallet, source, true);
    if (current?.version !== version) {
      wallet = await walletForKey(key, source, RECHECK_MS);
      current = await currentPhoto(wallet, source, true);
    }
    const photo = current?.source;
    if (!photo || current?.version !== version) return { status: "none" };
    const bytes = await encoded(`${wallet}:${version}`,
      () => copyOf(signal => photo.kind === "custom" ? source.stored(photo.path, signal) : source.google(photo.url, signal)));
    if (bytes) return { status: "ok", bytes, fallback: false };
    if (photo.kind !== "custom") return { status: "unavailable" };
    // The stored file may be gone because the photo was just replaced or removed: never answer that with the Google
    // photo from a cached source. Only an account that still has this exact photo (a Storage outage) falls back.
    const fresh = await currentPhoto(wallet, source, true);
    if (fresh?.version !== version) return { status: "none" };
    if (!photo.google) return { status: "unavailable" };
    const google = await copyOf(signal => source.google(photo.google!, signal));
    return google ? { status: "ok", bytes: google, fallback: true } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}
