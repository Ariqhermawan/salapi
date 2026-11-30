import { publicCauseV2Catalog } from "@/lib/server/causeCampaignV2";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const offsetText = query.get("offset") ?? "0";
  const offset = Number(offsetText);
  if ([...query.keys()].some(key => key !== "offset") || query.getAll("offset").length > 1
    || !/^(?:0|[1-9]\d{0,5})$/.test(offsetText) || !Number.isSafeInteger(offset)) {
    return Response.json({ ok: false, error: "Invalid Cause v2 catalog cursor." }, { status: 400, headers });
  }
  const result = await publicCauseV2Catalog(offset);
  return Response.json(result, { status: result.ok ? 200 : 503, headers });
}
