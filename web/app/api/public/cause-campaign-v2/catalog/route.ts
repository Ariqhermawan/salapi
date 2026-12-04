import { publicCauseV2Catalog } from "@/lib/server/causeCampaignV2";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes),
// so a burst of visitors does not each wait on the same Testnet reads. Only verified (ok) pages are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const offsetText = query.get("offset") ?? "0";
  const offset = Number(offsetText);
  const scope = query.get("scope");
  if ([...query.keys()].some(key => key !== "offset" && key !== "scope") || query.getAll("offset").length > 1
    || query.getAll("scope").length > 1 || (scope !== null && scope !== "browse")
    || !/^(?:0|[1-9]\d{0,5})$/.test(offsetText) || !Number.isSafeInteger(offset)) {
    return Response.json({ ok: false, error: "Invalid Cause v2 catalog cursor." }, { status: 400, headers });
  }
  const result = await publicCauseV2Catalog(offset, scope === "browse");
  return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok ? edge : headers });
}
