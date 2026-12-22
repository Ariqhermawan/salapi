import { appBuild, appCommit } from "@/lib/app-version";
import { APP_VERSION, unreadNotes } from "@/lib/whats-new";

export const dynamic = "force-dynamic";

/** The stamp of the deployment that answers (source `scripts/stamp-version.mjs` serves the same `/version.json`).
 *  Public build metadata only; never cached, so a running app sees a new deployment as soon as it is live. `commit` is
 *  how the team checks which merge is live; the app compares `build` and shows `version`.
 *  `?since=<id>` (the newest release note the asking build has) also returns this deployment's notes above it, so the
 *  update card shows what the update brings before Update is tapped (owner, 17 Dec 2026, after Catatu): an old bundle
 *  cannot know a new build's notes. Without it, or with nothing newer, `notes` is empty. */
export function GET(request: Request) {
  const since = new URL(request.url).searchParams.get("since");
  const notes = since && /^\d{1,6}$/.test(since) ? unreadNotes(Number(since)) : [];
  return Response.json({ version: APP_VERSION, commit: appCommit(), build: appBuild(), notes }, {
    headers: { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
  });
}
