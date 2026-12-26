import { publicCampaignState } from "@/app/campaign-actions";
import { readCircleDiscoveryMappings, circleDiscoveryLinks } from "@/lib/server/circlesTestnet";
import { publicD4CreatorCampaigns } from "@/lib/server/d4CreatorCampaigns";
import { CATALOG_EDGE_CACHE } from "@/lib/server/publicCatalogSnapshot";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes),
// so a burst of visitors does not each wait on the same Testnet reads. Only verified (ok) pages with their links read are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };
const STELLAR_ACCOUNT = /^G[A-Z2-7]{55}$/;

/** Public discovery only. Never exposes viewer contributions or provisions wallets.
 *  `?creator=G…` answers one organizer's D4 causes from a shared snapshot instead (their public profile). */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const creator = query.get("creator");
  if (creator !== null) {
    if ([...query.keys()].some(key => key !== "creator") || query.getAll("creator").length > 1 || !STELLAR_ACCOUNT.test(creator))
      return Response.json({ ok: false, error: "Invalid campaign creator" }, { status: 400, headers });
    try {
      const result = await publicD4CreatorCampaigns(creator);
      return result.ok ? Response.json(result, { headers: { ...headers, "Vercel-CDN-Cache-Control": CATALOG_EDGE_CACHE } })
        : Response.json(result, { status: 503, headers });
    } catch { return Response.json({ ok: false, error: "Campaigns unavailable" }, { status: 503, headers }); }
  }
  const before = query.get("before") ?? "0";
  if ([...query.keys()].some(key => key !== "before") || query.getAll("before").length > 1
    || !/^(0|[1-9]\d{0,19})$/.test(before) || BigInt(before) > 18_446_744_073_709_551_615n) {
    return Response.json({ ok: false, error: "Invalid campaign cursor" }, { status: 400, headers });
  }
  try {
    const [state, mappings] = await Promise.all([publicCampaignState(before), readCircleDiscoveryMappings()]);
    if (!state.ok) return Response.json(state, { headers });
    return mappings ? Response.json({ ...state, circleLinks: circleDiscoveryLinks(state.campaigns, mappings) }, { headers: edge })
      : Response.json({ ...state, circleLinks: {}, linksUnread: true }, { headers });
  }
  catch { return Response.json({ ok: false, error: "Campaigns unavailable" }, { status: 503, headers }); }
}
