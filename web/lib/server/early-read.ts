import "server-only";

/** How long a page waits, once its own data is here, for a read its first paint can use. */
const EARLY_READ_MS = 250;

/** What a started read answered in time for the first paint; undefined when it was not back yet or never started. The
 *  screen then waits for the same read in the place kept for it, so a slow answer costs a moment and never a page. */
export function inTime<T>(read: Promise<T> | null | undefined): Promise<T | undefined> {
  if (!read) return Promise.resolve(undefined);
  return Promise.race([read, new Promise<undefined>(resolve => { setTimeout(resolve, EARLY_READ_MS, undefined); })]);
}
