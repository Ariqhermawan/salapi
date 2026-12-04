/**
 * Shares one in-flight promise between concurrent callers and keeps a successful result for `ttlMs` in this server
 * instance. A failure is never kept: the next caller reads again. For immutable deployment facts (a contract's version,
 * token and keys) that every public read re-verifies, so a page or catalog page does not pay one extra Stellar RPC hop
 * for them on every request. Never use it for balances, totals or anything a person can change.
 */
export function memoizeSuccess<T>(read: () => Promise<T>, ttlMs: number, now: () => number = Date.now): (() => Promise<T>) & { reset(): void } {
  let value: { result: T; until: number } | null = null;
  let inFlight: Promise<T> | null = null;
  const memoized = () => {
    if (value && now() < value.until) return Promise.resolve(value.result);
    if (inFlight) return inFlight;
    const task = read().then(result => {
      value = { result, until: now() + ttlMs };
      return result;
    });
    inFlight = task;
    const clear = () => { if (inFlight === task) inFlight = null; };
    task.then(clear, clear);
    return task;
  };
  return Object.assign(memoized, { reset() { value = null; inFlight = null; } });
}

/**
 * memoizeSuccess, one entry per key: concurrent callers of the same key share one read, a success is kept for `ttlMs`
 * per key, and a failure is never kept. For immutable facts of a small fixed set of keys (a pinned contract id's
 * deployment facts), never for anything a person can change. At most `maxKeys` keys are kept; the oldest is dropped.
 */
export function memoizeSuccessByKey<T>(read: (key: string) => Promise<T>, ttlMs: number, now: () => number = Date.now,
  maxKeys = 16): ((key: string) => Promise<T>) & { reset(): void } {
  const entries = new Map<string, () => Promise<T>>();
  const memoized = (key: string) => {
    let entry = entries.get(key);
    if (!entry) {
      if (entries.size >= maxKeys) entries.delete(entries.keys().next().value as string);
      entry = memoizeSuccess(() => read(key), ttlMs, now);
      entries.set(key, entry);
    }
    return entry();
  };
  return Object.assign(memoized, { reset() { entries.clear(); } });
}
