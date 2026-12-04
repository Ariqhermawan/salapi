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
