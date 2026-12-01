import { publicCauseV1Catalog } from "@/lib/server/causeCampaignV1";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const before = query.get("before") ?? "0";
  const scope = query.get("scope");
  if ([...query.keys()].some(key => key !== "before" && key !== "scope") || query.getAll("before").length > 1
    || query.getAll("scope").length > 1 || (scope !== null && scope !== "browse")
    || !/^(?:0|[1-9]\d{0,19})$/.test(before) || BigInt(before) > 18_446_744_073_709_551_615n) {
    return Response.json({ ok: false, error: "Invalid cause cursor." }, { status: 400, headers });
  }
  const result = await publicCauseV1Catalog(before, scope === "browse");
  return Response.json(result, { status: result.ok ? 200 : 503, headers });
}
