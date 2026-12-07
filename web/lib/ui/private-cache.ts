/**
 * Stale-while-revalidate for the signed-in account's own display reads (wallet card, balances, activity, Receive, You).
 *
 * A screen shows the last real answer it had for this account at once, then reads again in the background and replaces
 * it. Entries live in memory and, unless a key opts out, in this tab's sessionStorage, always keyed by the account id
 * the server verified, so another account never sees them. Nothing here is ever a made-up or sample value: an entry is
 * only ever a response the server returned for that account.
 *
 * - A different account (or a sign-out) clears everything (`rememberOwner`, `clearPrivateCache`).
 * - A money write calls `invalidateMoneyReads()`: every balance-bearing entry is dropped (a screen then waits for a
 *   fresh read rather than showing a pre-write balance), the next read of each asks the server to skip its own short
 *   cache, and a read already in flight from before the write is never stored.
 *
 * No React and no Supabase here, so tests run it directly; lib/ui/private-read.ts binds it to the browser session.
 */

const STORE_PREFIX = "salapi:private-read:v1:";
/** The oldest answer a screen shows while it reads again. */
export const PRIVATE_CACHE_MAX_AGE_MS = 30 * 60_000;
/** Fired on window with `detail: string[]` (the keys dropped) when entries are invalidated. */
export const PRIVATE_CACHE_INVALIDATED = "salapi:private-read-invalidated";
/** Request header that asks a private read to skip the server's few-second cache (sent once after a write). */
export const FRESH_READ_HEADER = "x-salapi-fresh";

export const PRIVATE_KEYS = {
  homeWallet: "home-wallet",
  activity: "/api/account/activity",
  spending: "/api/account/spending",
  receive: "/api/account/receive",
  you: "you-overview",
  photo: "account-photo",
  causeNotices: "inbox-cause-notices",
} as const;

/** Keys whose value includes a balance or a movement: dropped after any money write. */
export function isMoneyKey(key: string): boolean {
  return key === PRIVATE_KEYS.homeWallet || key === PRIVATE_KEYS.you || key === PRIVATE_KEYS.causeNotices
    || key.startsWith("/api/account/") || key.startsWith("/api/arisan/") || key.startsWith("/api/cause-reports");
}

type Entry = { value: unknown; at: number };
const memory = new Map<string, Entry>();
const inflight = new Map<string, { promise: Promise<unknown>; generation: string }>();
/** Bumped per key on invalidation, and for every key on a clear: a read started before it is never stored. */
const generations = new Map<string, number>();
let clears = 0;
/** Keys whose next read must bypass the server's short cache (set by an invalidation). */
const freshKeys = new Set<string>();
let rememberedOwner: string | null = null;

const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const entryId = (owner: string, key: string) => `${owner}|${key}`;

function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage ?? null; } catch { return null; }
}

function storedKeys(store: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key?.startsWith(STORE_PREFIX)) keys.push(key);
  }
  return keys;
}

function generationOf(key: string) { return `${clears}:${generations.get(key) ?? 0}`; }

/** The account this tab's cache belongs to. A different one (or none) drops everything first. */
export function rememberOwner(owner: string | null) {
  const next = owner && OWNER_ID.test(owner) ? owner : null;
  if (next === rememberedOwner) return;
  if (rememberedOwner !== null || next === null) clearPrivateCache();
  else {
    // First account of this page load: whatever this tab kept for another account goes.
    const store = storage();
    try { if (store) for (const key of storedKeys(store)) if (!key.startsWith(`${STORE_PREFIX}${next}|`)) store.removeItem(key); }
    catch { /* Nothing kept. */ }
  }
  rememberedOwner = next;
}

export function knownOwner(): string | null { return rememberedOwner; }

/** The last answer kept for this account and key, or null (none, too old, or another account's). */
export function readCached<T>(owner: string | null, key: string, maxAgeMs = PRIVATE_CACHE_MAX_AGE_MS, now = Date.now()): { value: T; at: number } | null {
  if (!owner || owner !== rememberedOwner) return null;
  const id = entryId(owner, key);
  let entry = memory.get(id);
  if (!entry) {
    try {
      const raw = storage()?.getItem(STORE_PREFIX + id);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object" && "at" in parsed && "value" in parsed
        && typeof (parsed as Entry).at === "number" && (parsed as Entry).value !== undefined) {
        entry = { value: (parsed as Entry).value, at: (parsed as Entry).at };
        memory.set(id, entry);
      }
    } catch { /* An unreadable entry is no entry. */ }
  }
  if (!entry || now - entry.at > maxAgeMs || entry.at > now + 60_000) return null;
  return entry as { value: T; at: number };
}

/** Keep a verified answer for this account. `persist: false` keeps it in memory only (never in sessionStorage). */
export function writeCached(owner: string | null, key: string, value: unknown, options: { persist?: boolean; now?: number } = {}) {
  if (!owner || owner !== rememberedOwner || value === undefined) return;
  const entry = { value, at: options.now ?? Date.now() };
  const id = entryId(owner, key);
  memory.set(id, entry);
  if (options.persist === false) return;
  try { storage()?.setItem(STORE_PREFIX + id, JSON.stringify(entry)); } catch { /* Memory still has it. */ }
}

/**
 * Read once for this account and key, sharing a read already in flight (a Home prefetch and the tap that follows wait
 * for the same request). `read(fresh)` gets true once after an invalidation, to skip the server's short cache. The
 * answer is stored only when `keep` accepts it and nothing invalidated the key meanwhile.
 */
export function revalidateCached<T>(owner: string, key: string, read: (fresh: boolean) => Promise<T>,
  keep: (value: T) => boolean, options: { persist?: boolean } = {}): Promise<T> {
  const id = entryId(owner, key);
  const generation = generationOf(key);
  const running = inflight.get(id);
  if (running && running.generation === generation) return running.promise as Promise<T>;
  const fresh = freshKeys.delete(key);
  const promise = read(fresh).then(value => {
    if (generationOf(key) === generation && keep(value)) writeCached(owner, key, value, options);
    return value;
  });
  const record = { promise, generation };
  inflight.set(id, record);
  const done = () => { if (inflight.get(id) === record) inflight.delete(id); };
  promise.then(done, done);
  return promise;
}

/** Whether a read started at `generation` (from `cacheGeneration`) was overtaken by an invalidation of its key. */
export function cacheGeneration(key: string) { return generationOf(key); }

/** Drop the matching entries for every account, and make their next read fresh. Mounted screens hear the event. */
export function invalidateCached(match: (key: string) => boolean) {
  const dropped = new Set<string>();
  for (const id of [...memory.keys()]) {
    const key = id.slice(id.indexOf("|") + 1);
    if (match(key)) { memory.delete(id); dropped.add(key); }
  }
  for (const id of [...inflight.keys()]) {
    const key = id.slice(id.indexOf("|") + 1);
    if (match(key)) { inflight.delete(id); dropped.add(key); }
  }
  const store = storage();
  if (store) {
    try {
      for (const stored of storedKeys(store)) {
        const id = stored.slice(STORE_PREFIX.length);
        const key = id.slice(id.indexOf("|") + 1);
        if (match(key)) { store.removeItem(stored); dropped.add(key); }
      }
    } catch { /* Storage can be unavailable. */ }
  }
  for (const key of Object.values(PRIVATE_KEYS)) if (match(key)) dropped.add(key);
  for (const key of dropped) {
    generations.set(key, (generations.get(key) ?? 0) + 1);
    freshKeys.add(key);
  }
  if (dropped.size && typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(PRIVATE_CACHE_INVALIDATED, { detail: [...dropped] }));
}

/** After any money write (send, donate, withdraw, top-up, tip, contribute): balances and movements read again. */
export function invalidateMoneyReads() { invalidateCached(isMoneyKey); }

/** Everything, in memory and in this tab's storage: sign-out and an account change. */
export function clearPrivateCache() {
  clears += 1;
  memory.clear();
  inflight.clear();
  freshKeys.clear();
  rememberedOwner = null;
  const store = storage();
  if (!store) return;
  try { for (const key of storedKeys(store)) store.removeItem(key); } catch { /* Nothing kept. */ }
}

/** Fetch headers for a private read: the fresh marker only when asked. */
export function freshHeaders(fresh: boolean): Record<string, string> {
  return fresh ? { [FRESH_READ_HEADER]: "1" } : {};
}
