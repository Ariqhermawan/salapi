import { publicCauseV1Catalog } from "@/lib/server/causeCampaignV1";
import { listedPage } from "@/lib/server/causeControls";
import { causeDeploymentListed, causeDeploymentListingRole } from "@/lib/server/causeDeployments";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";
import { CATALOG_EDGE_CACHE, publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
// Browsers always ask again (no-store); Vercel's edge answers from its copy for 60 s and then serves the stale copy at
// once while it refreshes, and the function answers from a shared snapshot (lib/server/publicCatalogSnapshot.ts), so a
// visit almost never waits on the Testnet reads. Guest data only; only verified (ok) pages are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": CATALOG_EDGE_CACHE };
const catalogPage = publicCatalogSnapshot(["cause-catalog", "v1"], (before: string, browse: boolean) => listedPage(publicCauseV1Catalog(before, browse), browse));

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const before = query.get("before") ?? "0";
  const scope = query.get("scope");
  if ([...query.keys()].some(key => key !== "before" && key !== "scope") || query.getAll("before").length > 1
    || query.getAll("scope").length > 1 || (scope !== null && scope !== "browse")
    || !/^(?:0|[1-9]\d{0,19})$/.test(before) || BigInt(before) > 18_446_744_073_709_551_615n) {
    return Response.json({ ok: false, error: "Invalid cause cursor." }, { status: 400, headers });
  }
  // [C8] The page's section from the phase only (a harness spec may pick it on dev and CI servers, [C21]).
  const harness = await harnessRolloutPhase();
  const phase = harness ?? usdcRolloutPhase();
  const listing = { role: causeDeploymentListingRole({ key: "v1" }, phase), listed: causeDeploymentListed({ key: "v1" }, phase) };
  // A harness spec's answer stays out of every cache [C21].
  const result = await (harness ? catalogPage.fresh : catalogPage)(before, scope === "browse");
  return result.ok ? Response.json({ ...result, ...listing }, { status: 200, headers: harness || result.partial ? headers : edge })
    : Response.json(result, { status: 503, headers });
}
