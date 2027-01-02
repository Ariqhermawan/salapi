import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";

/*
 * Public catalog pages (guest data only: no cookie, session or viewer is read to build them) kept warm on two layers,
 * so a visit almost never waits on the Testnet reads behind a page:
 *
 * 1. Vercel's edge: `CATALOG_EDGE_CACHE` answers from its copy for 60 s, then serves the stale copy at once for up to a
 *    day while it asks the function again in the background.
 * 2. Next's data cache (`unstable_cache`; Cache Components is not enabled in this app, so `use cache` is not available):
 *    one snapshot per page, shared by every function instance and kept across deployments. After 60 s the stale
 *    snapshot is returned at once and refreshed after the response. A failed refresh keeps the last good snapshot.
 *
 * Only whole `ok` answers are kept on either layer; a failure, or a list that is short because a cause could not be read
 * (`partial`), is answered to whoever asked and never stored there. A short list is held in this server instance's memory
 * for SHORT_MS, so while a cause stays unreadable the visits share one read instead of each asking Stellar for every cause.
 */

export const CATALOG_SNAPSHOT_SECONDS = 60;
export const CATALOG_EDGE_CACHE = "max-age=60, stale-while-revalidate=86400";
const TAG = "public-cause-catalog";
/** Snapshots of who has which @username: dropped by a claim or a rename, not by a cause's settings. */
export const NAMES_TAG = "public-usernames";
const SHORT_MS = 15_000;
/** The short lists held now, by snapshot and arguments. */
const short = new Map<string, { until: number; answer: unknown }>();

/** The settings and edits an organizer has on every kind of cause, by the contract's own names. */
const SETTINGS: readonly unknown[] = ["set_paused", "set_unlisted", "end", "edit_metadata", "update_goal"];

/** `action` landed on Stellar. If it is a setting, the lists now say something else of that cause (hidden, ended, another title), so every
 *  snapshot is read again; a gift shows by itself (lib/catalog-fresh.ts). Two copies stay out of reach. The edge's: for up
 *  to 60 s, and then for the one visit that makes it ask again. And the public organizer profile's own (30 s in
 *  lib/server/causeOrganizer.ts, then at most 30 s at the edge). Never throws: the change itself is already made. */
export function dropCatalogSnapshots(action: unknown): void {
  if (SETTINGS.includes(action)) dropCatalogSnapshotsNow();
}

/** The same, for a change that is not on Stellar: an admin held, hid or opened a cause (lib/server/causeControls.ts). */
export function dropCatalogSnapshotsNow(): void {
  short.clear();
  dropTag(TAG);
}

/** An @username was claimed or renamed: "this wallet has no name" is no longer true anywhere it was kept. Never throws. */
export function dropNameSnapshots(): void { dropTag(NAMES_TAG); }

/** What carries `tag` is read again. Never throws. */
export function dropTag(tag: string): void {
  // Not 0: that would also draw the page of whoever made the change once more, from a node that may be a ledger behind.
  try { revalidateTag(tag, { expire: 1 }); }
  catch (error) { console.error("[public-catalog]", error instanceof Error ? error.message : "unknown error"); }
}

/** Thrown inside a snapshot's read: `answer` is for whoever asked, and nothing is kept. */
export class UnsavedAnswer<R> extends Error {
  constructor(readonly answer: R) { super("This answer is not kept."); }
}

type Arg = string | number | boolean;

/**
 * `read` wrapped in a shared snapshot keyed by `keyParts` and its arguments. `read` must depend only on those (public,
 * viewer-independent inputs); never pass anything derived from a request's cookies or session. `.fresh` reads past the
 * snapshot, except that a short list held now answers it too: a stale copy sends every visitor there during an outage.
 */
export function publicCatalogSnapshot<A extends Arg[], R extends { ok: boolean; partial?: boolean }>(keyParts: string[],
  read: (...args: A) => Promise<R>, tag = TAG): ((...args: A) => Promise<R>) & { fresh: (...args: A) => Promise<R> } {
  const fresh = async (...args: A) => {
    const key = JSON.stringify([keyParts, args]), held = short.get(key);
    if (held && Date.now() < held.until) return held.answer as R;
    const answer = await read(...args);
    if (answer.partial) short.set(key, { until: Date.now() + SHORT_MS, answer });
    return answer;
  };
  const cached = unstable_cache(async (...args: A) => {
    const answer = await fresh(...args);
    if (!answer.ok || answer.partial) throw new UnsavedAnswer(answer);
    return answer;
  }, ["public-catalog-snapshot", ...keyParts], { revalidate: CATALOG_SNAPSHOT_SECONDS, tags: [tag] });
  return Object.assign(async (...args: A) => {
    try { return await cached(...args); }
    catch (error) {
      if (error instanceof UnsavedAnswer) return error.answer as R;
      throw error;
    }
  }, { fresh });
}
