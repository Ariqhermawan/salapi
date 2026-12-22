import "server-only";

/** The deployed commit, for the team: `/version.json` and the feedback people send. Never drawn on a screen; people
 *  see `APP_VERSION` (lib/whats-new.ts). */
export function appCommit(): string {
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim().slice(0, 7).toLowerCase();
  return /^[0-9a-f]{7}$/.test(sha) ? sha : "local";
}

/** The deployment's build stamp, compared by the running app against `/version.json` to know a newer build is out
 *  (source `state/update.ts`). Each Vercel deployment has its own ID; a local build has none and never offers one. */
export function appBuild(): string {
  const id = (process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim();
  return /^[\w-]{6,64}$/.test(id) ? id : "local";
}
