import { causeV2RouteId, causeV5RouteId } from "@/lib/cause-deployment";
import { readPublicCauseHistory } from "@/lib/server/causeHistory";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const refuse = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers });

/** The withdrawals and photos of one cause (`v2-N` to `v5-N`), as its organizer's public profile lists them. One edge copy
 *  serves everyone for 10 s; a failed read is never kept, so Try again reads again. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(causeV2RouteId(id) ?? causeV5RouteId(id)) || new URL(request.url).search) return refuse(400, "Invalid cause history request.");
  try {
    const history = await readPublicCauseHistory(id);
    return history ? Response.json({ ok: true, history }, { headers: { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" } })
      : refuse(404, "This cause namespace is not available.");
  } catch { return refuse(503, "The cause's history could not be read."); }
}
