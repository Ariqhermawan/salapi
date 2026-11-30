import { readCauseV1RatingReviews } from "@/lib/server/causeV1RatingReviews";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** Public Reviews view; expose only the confirmed rating, public handle, and comment. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause request." }, { status: 400, headers });
  const { id } = await params;
  const result = await readCauseV1RatingReviews(id);
  return Response.json(result, { status: result.ok ? 200 : result.error === "Invalid cause ID." ? 400 : 503, headers });
}
