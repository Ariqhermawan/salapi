/**
 * A few seconds of memory for public chain reads that every tap repeats (one server instance at a time): the same
 * wallet's Horizon account, the latest ledger's fee parameters, a wallet's @username. Concurrent callers share one
 * read; a failed read is never kept; `fresh` (the browser's `x-salapi-fresh: 1`, sent once after the user's own write)
 * reads again and replaces the kept answer. Display reads only: Prepare, Confirm and Reconcile never read through it.
 * Nothing secret is kept: every value is public chain data, keyed by a public address.
 */

type Entry = { value: unknown; until: number };
const MAX_ENTRIES = 2_000;
const entries = new Map<string, Entry>();
const running = new Map<string, Promise<unknown>>();

export function cachedRead<T>(key: string, ttlMs: number, read: () => Promise<T>,
  options: { fresh?: boolean; now?: () => number } = {}): Promise<T> {
  const now = options.now ?? Date.now;
  if (!options.fresh) {
    const kept = entries.get(key);
    if (kept && kept.until > now()) return Promise.resolve(kept.value as T);
    const shared = running.get(key);
    if (shared) return shared as Promise<T>;
  }
  const promise = read().then(value => {
    if (running.get(key) === promise) {
      if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
      entries.set(key, { value, until: now() + ttlMs });
    }
    return value;
  });
  running.set(key, promise);
  const done = () => { if (running.get(key) === promise) running.delete(key); };
  promise.then(done, done);
  return promise;
}

/** Drop every kept answer whose key starts with `prefix` (the user's own write in this instance). */
export function forgetReads(prefix: string) {
  for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key);
  for (const key of [...running.keys()]) if (key.startsWith(prefix)) running.delete(key);
}

/** Whether this request asked to skip the kept answers (lib/ui/private-cache.ts FRESH_READ_HEADER). */
export function freshRequested(request: Request): boolean {
  return request.headers.get("x-salapi-fresh") === "1";
}

/** How long each kind of read is kept. */
export const READ_TTL = {
  /** A wallet's Horizon account (balances): a few seconds, and skipped after the user's own write. */
  account: 4_000,
  /** The latest ledger's base fee and base reserve: network parameters. */
  ledger: 15_000,
  /** The fixed Horizon host's network passphrase. */
  network: 10 * 60_000,
  /** A wallet's registered @username: changes only by the owner's own register or rename. */
  username: 60_000,
  /** One account's first Activity page. */
  activity: 5_000,
} as const;
