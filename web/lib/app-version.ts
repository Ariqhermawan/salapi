import "server-only";

/** The version You shows: the v4.2 release plus the deployed build's commit, read on the server
 *  from the platform's build stamp. A build without one (local) shows the release alone. */
export function appVersion(): string {
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim().slice(0, 7).toLowerCase();
  return /^[0-9a-f]{7}$/.test(sha) ? `4.2.0 · ${sha}` : "4.2.0";
}
