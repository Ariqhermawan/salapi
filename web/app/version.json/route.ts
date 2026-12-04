import { appBuild, appVersion } from "@/lib/app-version";

export const dynamic = "force-dynamic";

/** The stamp of the deployment that answers (source `scripts/stamp-version.mjs` serves the same `/version.json`).
 *  Public build metadata only; never cached, so a running app sees a new deployment as soon as it is live. */
export function GET() {
  return Response.json({ version: appVersion(), build: appBuild() }, {
    headers: { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
  });
}
