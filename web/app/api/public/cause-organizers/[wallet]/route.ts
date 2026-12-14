import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseOrganizer } from "@/lib/server/causeOrganizer";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes),
// so a burst of visitors does not each wait on the same Testnet reads. Only verified answers are kept: an
// "unavailable" one (a failed or timed-out read, or one refused because the bounded reads were full) never is.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/** No query: the summary a cause page's organizer row reads. `scope=peek`: the same summary for Home's peek, from a
 *  smaller share of the bounded reads. `scope=profile`: the full profile with written reviews. `at=<ms>`: a read after a
 *  confirmed gift (lib/ui/useLiveGiftAt.ts), its own edge entry, so the figures it brings are never the edge's older copy. */
export async function GET(request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (isLocalPreview || !StrKey.isValidEd25519PublicKey(wallet)) return new Response(null, { status: 404, headers });
  const query = new URL(request.url).searchParams;
  const scope = query.get("scope");
  const at = query.get("at");
  if (query.size !== (scope === null ? 0 : 1) + (at === null ? 0 : 1) || (scope !== null && scope !== "profile" && scope !== "peek")
    || (at !== null && !/^\d{1,13}$/.test(at))) return new Response(null, { status: 400, headers });
  const { handle, rating, profile, photoUrl = null, socials = null, giving = null, supports = null, following = null, joined = null }
    = await publicCauseOrganizer(wallet, scope === "profile" || scope === "peek" ? scope : "summary");
  // giving and supports: only what the account switched on in You (boards Y1v2 and Y6v2), read by the profile scope.
  return Response.json(scope === "profile" ? { handle, rating, profile, photoUrl, socials, giving, supports, following, joined } : { handle, rating, photoUrl },
    // A degraded profile (one deployment unread) is never edge-cached, so Retry reaches the server [C11]; nor is a
    // profile whose Activity · Organizer read failed (activity null), so its Retry reads again too.
    { headers: profile && !profile.degraded && (scope !== "profile" || profile.activity !== null) ? edge : headers });
}
