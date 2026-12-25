import { parseEarlierCauseIdsQuery } from "@/lib/saved-causes";
import { publicEarlierCauseRows } from "@/lib/server/earlierCauseRows";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// Public rows only (no viewer is read), so Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes).
const edge = { ...noStore, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/** Saved's earlier causes by id: `?ids=12,v2-5` (a bare id is Cause v1), 1 to 20 per deployment, as catalog rows
 *  (lib/server/earlierCauseRows.ts). Addressable in every phase, like a cause page. An answer that lacks a cause only because
 *  it could not be read is no answer: Saved would call that cause no longer listed, so it reads the full catalogs instead. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const ids = [...query.keys()].every(name => name === "ids") && query.getAll("ids").length === 1
    ? parseEarlierCauseIdsQuery(query.get("ids")) : null;
  if (!ids) return Response.json({ ok: false, error: "Invalid earlier causes request." }, { status: 400, headers: noStore });
  const result = await publicEarlierCauseRows(ids);
  return result.ok && !result.sets.some(set => set.partial) ? Response.json(result, { status: 200, headers: edge })
    : Response.json({ ok: false, error: "Earlier causes are unavailable. Refresh and try again." }, { status: 503, headers: noStore });
}
