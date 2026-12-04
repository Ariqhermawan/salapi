import { parseTickerCauseIds } from "@/lib/cause-v2-recent-donations";
import { publicCauseV2TickerPage } from "@/lib/server/causeV2Ticker";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// The catalog's edge rule: browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old
// (30 s while it refreshes). The page holds no viewer data (Anonymous unless opted in, no address, owner or hash), so
// one copy serves everyone. Only ok pages are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/** Home's LIVE strip: `?ids=29,26` (one to eight open Cause v2 ids, in Home's order). */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const ids = [...query.keys()].every(key => key === "ids") && query.getAll("ids").length === 1
    ? parseTickerCauseIds(query.get("ids")) : null;
  if (!ids) return Response.json({ ok: false, error: "Invalid recent donations request." }, { status: 400, headers });
  const result = await publicCauseV2TickerPage(ids);
  return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok ? edge : headers });
}
