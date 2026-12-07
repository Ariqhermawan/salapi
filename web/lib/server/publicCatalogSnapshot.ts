import "server-only";

import { unstable_cache } from "next/cache";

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
 * Only `ok` answers are kept on either layer; a failure is answered as before and never stored.
 */

export const CATALOG_SNAPSHOT_SECONDS = 60;
export const CATALOG_EDGE_CACHE = "max-age=60, stale-while-revalidate=86400";

class UnsavedAnswer<R> extends Error {
  constructor(readonly answer: R) { super("A failed public catalog read is not kept."); }
}

type Arg = string | number | boolean;

/**
 * `read` wrapped in a shared snapshot keyed by `keyParts` and its arguments. `read` must depend only on those (public,
 * viewer-independent inputs); never pass anything derived from a request's cookies or session.
 */
export function publicCatalogSnapshot<A extends Arg[], R extends { ok: boolean }>(keyParts: string[],
  read: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  const cached = unstable_cache(async (...args: A) => {
    const answer = await read(...args);
    if (!answer.ok) throw new UnsavedAnswer(answer);
    return answer;
  }, ["public-catalog-snapshot", ...keyParts], { revalidate: CATALOG_SNAPSHOT_SECONDS, tags: ["public-cause-catalog"] });
  return async (...args: A) => {
    try { return await cached(...args); }
    catch (error) {
      if (error instanceof UnsavedAnswer) return error.answer as R;
      throw error;
    }
  };
}
