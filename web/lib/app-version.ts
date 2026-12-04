import "server-only";

/** The version You shows: the v4.2 release plus the deployed build's commit, read on the server
 *  from the platform's build stamp. A build without one (local) shows the release alone. */
export function appVersion(): string {
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim().slice(0, 7).toLowerCase();
  return /^[0-9a-f]{7}$/.test(sha) ? `4.2.0 · ${sha}` : "4.2.0";
}

/** The deployment's build stamp, compared by the running app against `/version.json` to know a newer build is out
 *  (source `state/update.ts`). Each Vercel deployment has its own ID; a local build has none and never offers one. */
export function appBuild(): string {
  const id = (process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim();
  return /^[\w-]{6,64}$/.test(id) ? id : "local";
}
