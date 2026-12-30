/**
 * Stale-while-revalidate for the signed-in account's own display reads (wallet card, balances, activity, Receive, You).
 *
 * A screen shows the last real answer it had for this account at once, then reads again in the background and replaces
 * it. Entries live in memory and, unless a key opts out, in this device's localStorage, so they outlast closing the app
 * (shown for at most an hour, Activity's for a week: `maxAgeOf`). Always keyed by the account id the server verified, so another
 * account never sees them. Nothing here is ever a made-up or sample value: an entry is only ever a response the server
 * returned for that account.
 *
 * - A different account (or a sign-out) clears everything (`rememberOwner`, `clearPrivateCache`). The first account
 *   of a page load also drops what is too old to show.
 * - Every tab and app window shares the storage: what one of them drops (a money write, a sign-out) is dropped in the
 *   others too. An answer whose read started before it is never kept or shown, whichever tab read it and whenever it
 *   arrives; answers read after it stay.
 * - A page load with no account (a session that ended elsewhere) drops what the device kept.
 * - A money write calls `invalidateMoneyReads()`: every balance-bearing entry is dropped (a screen then waits for a
 *   fresh read rather than showing a pre-write balance), the next read of each asks the server to skip its own short
 *   cache, and a read already in flight from before the write is never stored.
 *
 * No React and no Supabase here, so tests run it directly; lib/ui/private-read.ts binds it to the browser session.
 */

const STORE_PREFIX = "salapi:private-read:v2:";
/** The oldest answer a screen shows while it reads again, also after the app was closed and opened again (owner decision
 *  9 Dec 2026). Activity's is `maxAgeOf`. */
export const PRIVATE_CACHE_MAX_AGE_MS = 60 * 60_000;
/** A kept answer timed further ahead than this (a clock that was wrong when it was kept) is no answer. */
const CLOCK_SKEW_MS = 60_000;
/** Fired on window with `detail: string[]` (the keys dropped) when entries are invalidated. */
export const PRIVATE_CACHE_INVALIDATED = "salapi:private-read-invalidated";
/** Request header that asks a private read to skip the server's few-second cache (sent once after a write). */
export const FRESH_READ_HEADER = "x-salapi-fresh";

export const PRIVATE_KEYS = {
  homeWallet: "home-wallet",
  /** Home's @username on its own: a money write drops the balance beside it, never the name (only a username claim does). */
  homeHandle: "home-handle",
  activity: "/api/account/activity",
  spending: "/api/account/spending",
  receive: "/api/account/receive",
  /** You's @username, wallet address, email, cause counts, and the totals it gave: never a balance, so it stays after a money
   *  write while the read behind replaces it (lib/ui/private-read.ts keepActivityAfterWrite). */
  you: "you-overview",
  /** You's Your causes tab (lib/owned-causes.ts): what each raised, and what can still be withdrawn. */
  yourCauses: "your-causes",
  /** The donor's own gifts and follows, for the For you tab on Donate: which causes, never an amount, so it stays after a
   *  money write (the picks are not left waiting) while the read behind replaces it. */
  forYou: "for-you",
  photo: "account-photo",
  causeNotices: "inbox-cause-notices",
  /** An organizer's own causes on Home (app/api/account/causes), with what each still holds to withdraw. */
  ownCauses: "/api/account/causes",
  /** The account's wallet address (app/api/account/wallet), which lib/ui/LiveBalance.tsx follows: never a balance. */
  wallet: "wallet-address",
} as const;

/** The Disaster Vault pool last read for this account (its balance, and the viewer's guardian role), per vault. */
export const vaultPoolKey = (vaultKey: string) => `vault-pool:${vaultKey}`;

/** Keys whose value includes a balance or a movement: dropped after any money write. */
export function isMoneyKey(key: string): boolean {
  return key === PRIVATE_KEYS.homeWallet || key === PRIVATE_KEYS.causeNotices || key === PRIVATE_KEYS.yourCauses || key.startsWith("vault-pool:")
    || key.startsWith("/api/account/") || key.startsWith("/api/arisan/") || key.startsWith("/api/cause-reports");
}

/** `at`: when kept. `from`: when its read started (an entry without one counts from `at`). */
type Entry = { value: unknown; at: number; from: number };
const memory = new Map<string, Entry>();
const inflight = new Map<string, { promise: Promise<unknown>; generation: string; dropped: string }>();
/** Bumped per key on invalidation, and for every key on a clear: a read started before it is never stored. */
const generations = new Map<string, number>();
/** Bumped per key only when what was kept is dropped (a write), not when it is just read again (refreshMoneyReads). */
const drops = new Map<string, number>();
let clears = 0;
/** Keys whose next read must bypass the server's short cache (set by an invalidation). */
const freshKeys = new Set<string>();
let rememberedOwner: string | null = null;

const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const entryId = (owner: string, key: string) => `${owner}|${key}`;

function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage ?? null; } catch { return null; }
}

/** Activity's list and its month totals show for seven days (owner decision 30 Dec 2026): a confirmed movement stays true,
 *  and the newer ones join it a moment later. A balance does not, so everything else keeps the hour. A list may so have been
 *  kept by a week-old version of the app: scripts/wallet-activity-ui.test.mts opens one. Privacy names the days
 *  (lib/i18n/legal.ts). */
const maxAgeOf = (key: string) => key.startsWith(PRIVATE_KEYS.activity) ? 7 * 24 * 60 * 60_000 : PRIVATE_CACHE_MAX_AGE_MS;
const tooOld = (key: string, at: number, now: number) => now - at > maxAgeOf(key) || at > now + CLOCK_SKEW_MS;

/** Not an entry: how a page tells every other tab and app window it dropped the money reads or everything, and when
 *  the device last did each (a clear drops the money reads too). It names no account. */
const SIGNAL_KEY = "salapi:private-read:signal";
type Signal = "money" | "all";
function lastDrops(): { money: number; all: number } {
  // A drop timed further ahead than the clock allows was recorded by a clock since corrected; what was kept then is
  // timed ahead as well, so it is too old to show anyway.
  const time = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value <= Date.now() + CLOCK_SKEW_MS
    ? value : Number.NEGATIVE_INFINITY;
  try {
    const { money, all } = (JSON.parse(storage()?.getItem(SIGNAL_KEY) ?? "null") ?? {}) as { money?: unknown; all?: unknown };
    return { money: time(money), all: time(all) };
  } catch { return { money: Number.NEGATIVE_INFINITY, all: Number.NEGATIVE_INFINITY }; }
}
function tell(kind: Signal) {
  const at = Date.now();
  const all = kind === "all" ? at : lastDrops().all;
  try { storage()?.setItem(SIGNAL_KEY, JSON.stringify({ kind, money: at, all })); } catch { /* Storage can be unavailable. */ }
}
/** When this device (any tab) last dropped `key`. */
function droppedAt(key: string) {
  const drops = lastDrops();
  return isMoneyKey(key) ? drops.money : drops.all;
}
/** An answer whose read started before this device last dropped its key: never kept or shown. */
const stale = (key: string, from: number) => droppedAt(key) > from;
const readFrom = (entry: unknown) => {
  const { at, from } = (entry && typeof entry === "object" ? entry : {}) as { at?: unknown; from?: unknown };
  return typeof from === "number" ? from : typeof at === "number" ? at : Number.NEGATIVE_INFINITY;
};

// ponytail: the 8 Dec 2026 build kept answers in each tab's sessionStorage; delete this once no tab from it is open.
function dropV1() {
  try {
    const store = window.sessionStorage;
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index);
      if (key?.startsWith("salapi:private-read:v1:")) store.removeItem(key);
    }
  } catch { /* No session storage. */ }
}

let listening = false;
/** Once per page: what another tab or app window drops or keeps reaches this page's memory. */
function listen() {
  if (listening || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  listening = true;
  dropV1();
  window.addEventListener("storage", event => {
    const { key, newValue, storageArea } = event as StorageEvent;
    if (storageArea && storageArea !== storage()) return;
    if (key === SIGNAL_KEY || key === null) {
      // Dropped elsewhere: here too, and a read this page started before it is never stored. Unreadable means all.
      // What any page kept from a read that started before it (that answer arrived first) leaves the device; answers
      // read after it stay.
      let kind: unknown = null;
      try { kind = (JSON.parse(newValue ?? "null") as { kind?: unknown } | null)?.kind; } catch { /* All. */ }
      // Screens mounted here hear a money drop as they hear one of their own, so they read again: Home under the web
      // version's Quick donate frame (a page of its own), or a tab left open while another one sends.
      if (kind === "money") {
        prune(isMoneyKey);
        window.dispatchEvent(new CustomEvent(PRIVATE_CACHE_INVALIDATED, { detail: [...dropHere(isMoneyKey)] }));
      } else { prune(() => true); forget(); }
      return;
    }
    // Another page kept a newer answer (or dropped one): read it from storage next time.
    if (key.startsWith(STORE_PREFIX)) memory.delete(key.slice(STORE_PREFIX.length));
  });
}

function storedKeys(store: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key?.startsWith(STORE_PREFIX)) keys.push(key);
  }
  return keys;
}

/** Remove the matching entries (any account) from the device; the keys removed are added to `dropped`. */
function unstore(match: (key: string) => boolean, dropped = new Set<string>()) {
  const store = storage();
  if (!store) return dropped;
  try {
    for (const stored of storedKeys(store)) {
      const id = stored.slice(STORE_PREFIX.length);
      const key = id.slice(id.indexOf("|") + 1);
      if (match(key)) { store.removeItem(stored); dropped.add(key); }
    }
  } catch { /* Storage can be unavailable. */ }
  return dropped;
}

/** Remove from the device the matching entries whose read started before this device last dropped them. */
function prune(match: (key: string) => boolean) {
  const store = storage();
  if (!store) return;
  try {
    for (const stored of storedKeys(store)) {
      const key = stored.slice(stored.indexOf("|") + 1);
      if (!match(key)) continue;
      let entry: unknown = null;
      try { entry = JSON.parse(store.getItem(stored) ?? "null"); } catch { /* Unreadable: dropped. */ }
      if (stale(key, readFrom(entry))) store.removeItem(stored);
    }
  } catch { /* Storage can be unavailable. */ }
}

function generationOf(key: string) { return `${clears}:${generations.get(key) ?? 0}`; }
const dropsOf = (key: string) => `${clears}:${drops.get(key) ?? 0}`;

let named = false;

/** The account this tab's cache belongs to. A different one (or none) drops everything first. */
export function rememberOwner(owner: string | null) {
  listen();
  const next = owner && OWNER_ID.test(owner) ? owner : null;
  const first = !named;
  named = true;
  if (next === rememberedOwner) {
    // The first page load with no account: a session that ended elsewhere left its answers here; they go.
    if (first && next === null) unstore(() => true);
    return;
  }
  if (rememberedOwner !== null || next === null) clearPrivateCache();
  else {
    // First account of this page load: whatever this device kept for another account, or too long ago, goes.
    const store = storage();
    const now = Date.now();
    try {
      if (store) for (const key of storedKeys(store)) {
        let at = Number.NaN;
        try { at = (JSON.parse(store.getItem(key) ?? "null") as Partial<Entry> | null)?.at ?? Number.NaN; } catch { /* Unreadable: dropped. */ }
        if (!key.startsWith(`${STORE_PREFIX}${next}|`) || typeof at !== "number" || !Number.isFinite(at)
          || tooOld(key.slice(key.indexOf("|") + 1), at, now)) store.removeItem(key);
      }
    } catch { /* Nothing kept. */ }
  }
  rememberedOwner = next;
}

export function knownOwner(): string | null { return rememberedOwner; }

/** This account's own @username as Home last read it, without the @; null when this tab does not know it. */
export function ownHandle(): string | null {
  return rememberedOwner && (readCached<{ handle: string | null }>(rememberedOwner, PRIVATE_KEYS.homeHandle)?.value.handle ?? null);
}

/** The last answer kept for this account and key, or null (none, too old, or another account's). */
export function readCached<T>(owner: string | null, key: string, maxAgeMs = maxAgeOf(key), now = Date.now()): { value: T; at: number } | null {
  if (!owner || owner !== rememberedOwner) return null;
  const id = entryId(owner, key);
  let entry = memory.get(id);
  // A copy from before a drop this page has not heard of yet: the device may hold a newer answer another window read.
  if (entry && stale(key, entry.from)) { memory.delete(id); entry = undefined; }
  if (!entry) {
    try {
      const raw = storage()?.getItem(STORE_PREFIX + id);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object" && "at" in parsed && "value" in parsed
        && typeof (parsed as Entry).at === "number" && (parsed as Entry).value !== undefined) {
        entry = { value: (parsed as Entry).value, at: (parsed as Entry).at, from: readFrom(parsed) };
        memory.set(id, entry);
      }
    } catch { /* An unreadable entry is no entry. */ }
  }
  if (!entry) return null;
  if (tooOld(key, entry.at, now) || stale(key, entry.from)) {
    // Never shown again: gone from memory and from the device.
    memory.delete(id);
    try { storage()?.removeItem(STORE_PREFIX + id); } catch { /* Storage can be unavailable. */ }
    return null;
  }
  if (now - entry.at > maxAgeMs) return null;
  return entry as { value: T; at: number };
}

/** How much older than the page load its own answer is counted: a write this device made just before may not be in it yet,
 *  and the installed app asks for the page while its start page still shows (public/sw.js), a moment before this load. */
const PAGE_READ_MARGIN_MS = 10_000;
/** Whether an answer that came with the page load itself (its server part read it) may be shown now: it is this page's
 *  account's and not past the hour a kept one lives (Back shows the same page however old it is), no newer answer is kept,
 *  and neither this device nor this page has dropped the key since: a device that keeps nothing still says so by its own
 *  count. The answer is never kept here. */
export function pageReadStands(owner: string | null, key: string): boolean {
  if (!owner || owner !== rememberedOwner) return false;
  const since = (globalThis.performance?.timeOrigin ?? 0) - PAGE_READ_MARGIN_MS;
  const kept = readCached(owner, key) as Entry | null;
  return !tooOld(key, since, Date.now()) && !stale(key, since) && generationOf(key) === "0:0" && !(kept && kept.from > since);
}

/** Keep a verified answer for this account. `persist: false` keeps it in memory only (never in localStorage). `since`
 *  is when its read started (Date.now() time, now when absent): an answer read before this device (any tab) last dropped
 *  the key is never kept, and one kept anyway is never shown. */
export function writeCached(owner: string | null, key: string, value: unknown,
  options: { persist?: boolean; now?: number; since?: number } = {}) {
  if (!owner || owner !== rememberedOwner || value === undefined) return;
  const from = options.since ?? Date.now();
  if (stale(key, from)) return;
  const entry = { value, at: options.now ?? Date.now(), from };
  const id = entryId(owner, key);
  memory.set(id, entry);
  if (options.persist === false) return;
  try { storage()?.setItem(STORE_PREFIX + id, JSON.stringify(entry)); } catch { /* Memory still has it. */ }
}

/**
 * Read once for this account and key, sharing a read already in flight (a Home prefetch and the tap that follows wait
 * for the same request). `read(fresh)` gets true once after an invalidation, to skip the server's short cache. The
 * answer is stored only when `keep` accepts it and nothing invalidated the key meanwhile.
 *
 * Activity's list, while there is none from the last hour, is shared and kept although refreshMoneyReads overtook it: its rows stay
 * true, and once it is kept the screens showing it read again, fresh, with those rows on screen. The live balance's
 * first look threw the list on its way to Activity away, so a tap waited for all of it again (30 Dec 2026).
 */
export function revalidateCached<T>(owner: string, key: string, read: (fresh: boolean) => Promise<T>,
  keep: (value: T) => boolean, options: { persist?: boolean } = {}): Promise<T> {
  const id = entryId(owner, key);
  const generation = generationOf(key), dropped = dropsOf(key);
  const overtaken = (at: string) => key === PRIVATE_KEYS.activity && dropsOf(key) === at && !readCached(owner, key, PRIVATE_CACHE_MAX_AGE_MS);
  const running = inflight.get(id);
  if (running && (running.generation === generation || overtaken(running.dropped))) return running.promise as Promise<T>;
  const fresh = freshKeys.delete(key);
  const since = Date.now();
  const promise = read(fresh).then(value => {
    const current = generationOf(key) === generation;
    if ((current || overtaken(dropped)) && keep(value)) {
      writeCached(owner, key, value, { ...options, since });
      if (!current) tellScreens([key]);
    }
    return value;
  });
  const record = { promise, generation, dropped };
  inflight.set(id, record);
  const done = () => { if (inflight.get(id) === record) inflight.delete(id); };
  promise.then(done, done);
  return promise;
}

/** Whether a read started at `generation` (from `cacheGeneration`) was overtaken by an invalidation of its key. */
export function cacheGeneration(key: string) { return generationOf(key); }

/** This page's memory and reads in flight for the matching keys: dropped, never stored, and read fresh next. */
function dropHere(match: (key: string) => boolean, dropped = new Set<string>()) {
  for (const map of [memory, inflight] as Map<string, unknown>[]) for (const id of [...map.keys()]) {
    const key = id.slice(id.indexOf("|") + 1);
    if (match(key)) { map.delete(id); dropped.add(key); }
  }
  for (const key of Object.values(PRIVATE_KEYS)) if (match(key)) dropped.add(key);
  for (const key of dropped) {
    drops.set(key, (drops.get(key) ?? 0) + 1);
    generations.set(key, (generations.get(key) ?? 0) + 1);
    freshKeys.add(key);
  }
  return dropped;
}

/** The screens of this page that show one of these keys read it again. */
function tellScreens(keys: Iterable<string>) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PRIVATE_CACHE_INVALIDATED, { detail: [...keys] }));
}

/** Drop the matching entries for every account, and make their next read fresh. Mounted screens hear the event. */
export function invalidateCached(match: (key: string) => boolean) {
  const dropped = dropHere(match, unstore(match));
  if (dropped.size) tellScreens(dropped);
}

/** After any money write (send, donate, withdraw, top-up, tip, contribute): balances and movements read again, here
 *  and in every other tab and app window. */
export function invalidateMoneyReads() {
  // Told first: a screen that hears the drop reads again at once, so that read starts after it and is kept.
  tell("money");
  invalidateCached(isMoneyKey);
}

/**
 * A screen's Server Actions, each dropping what `invalidateMoneyReads` drops as it ends, whatever its answer: a lost one
 * may have moved money too. Only the names in `quiet`, which move none, leave it be, so an action added later drops it.
 */
export function droppingMoneyReads<T extends object>(actions: T, quiet: RegExp): T {
  return Object.fromEntries(Object.entries(actions).map(([name, run]: [string, (...input: unknown[]) => Promise<unknown>]) =>
    [name, quiet.test(name) ? run : (...input: unknown[]) => run(...input).finally(invalidateMoneyReads)])) as T;
}

/**
 * Money moved without a write from this device (a payment in, seen by lib/ui/LiveBalance.tsx): every balance and
 * movement on screen reads again, past the server's few-second copy. Unlike a write, nothing is dropped: the kept
 * answers stay on screen until the new reads replace them, so a payment arriving never blanks a form. A balance already
 * on its way is never kept (it may predate the payment). This page only: each tab and frame follows the wallet itself.
 * `also`: keys that are no balance, but gained something too.
 */
export function refreshMoneyReads(also: readonly string[] = []) {
  const keys = new Set<string>([...Object.values(PRIVATE_KEYS).filter(isMoneyKey), ...also]);
  for (const map of [memory, inflight] as Map<string, unknown>[]) for (const id of map.keys()) {
    const key = id.slice(id.indexOf("|") + 1);
    if (isMoneyKey(key)) keys.add(key);
  }
  for (const key of keys) {
    generations.set(key, (generations.get(key) ?? 0) + 1);
    freshKeys.add(key);
  }
  tellScreens(keys);
}

/** This page's memory, reads in flight and account. */
function forget() {
  clears += 1;
  memory.clear();
  inflight.clear();
  freshKeys.clear();
  rememberedOwner = null;
}

/** Everything, in memory and in this device's storage, here and in every other tab: sign-out and an account change. */
export function clearPrivateCache() {
  forget();
  unstore(() => true);
  dropV1();
  tell("all");
}

/** Fetch headers for a private read: the fresh marker only when asked. */
export function freshHeaders(fresh: boolean): Record<string, string> {
  return fresh ? { [FRESH_READ_HEADER]: "1" } : {};
}
