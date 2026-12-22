import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { publicCauseV5Catalog } from "@/lib/server/causeV5Lists";
import { CATALOG_EDGE_CACHE, publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { CONTRACTS } from "@/lib/server/stellar";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const snapshot = publicCatalogSnapshot(["cause-catalog", "v5", String(CONTRACTS.causeCampaignV5Usdc)], publicCauseV5Catalog);

/**
 * `?offset=N[&scope=browse][&fresh=<8 hex>]`, as the v3 and v4 catalogs (lib/server/causePublicRoutes.ts). By the phase only,
 * never the viewer [C8]: 404 while SALAPI_CAUSE_V5 is `off`, an empty page with `listed: false` in `preview`.
 */
export async function GET(request: Request): Promise<Response> {
  const phase = causeV5Phase();
  if (phase === "off") return Response.json({ ok: false, error: "This cause namespace is not available." }, { status: 404, headers });
  const query = new URL(request.url).searchParams, names = [...query.keys()];
  const offset = query.get("offset") ?? "0", scope = query.get("scope"), fresh = query.get("fresh");
  if (names.some((name, index) => !["offset", "scope", "fresh"].includes(name) || names.indexOf(name) !== index)
    || !/^(?:0|[1-9]\d{0,5})$/.test(offset) || scope !== null && scope !== "browse" || fresh !== null && !/^[a-f0-9]{8}$/.test(fresh))
    return Response.json({ ok: false, error: "Invalid Cause v5 catalog cursor." }, { status: 400, headers });
  const listing = { role: "current" as const, listed: phase === "default" };
  if (!listing.listed) return Response.json({ ok: true, page: { contractId: CONTRACTS.causeCampaignV5Usdc, now: "0", nextOffset: null, causes: [] }, ...listing }, { headers });
  // `fresh` is the tab that just gave: it reads past both warm copies and is kept on neither.
  const result = await (fresh === null ? snapshot : publicCauseV5Catalog)(parseInt(offset, 10), scope === "browse");
  return result.ok ? Response.json({ ...result, ...listing }, { headers: fresh === null ? { ...headers, "Vercel-CDN-Cache-Control": CATALOG_EDGE_CACHE } : headers })
    : Response.json(result, { status: 503, headers });
}
