import { readLandingStats } from "@/lib/server/landingStats";

export const dynamic = "force-dynamic";

/** The landing hero's figures, counted from Stellar Testnet (public causes, their organizers, what they raised and
 *  their donors). Public and read-only; a figure that cannot be counted reliably is null and the landing omits it. */
export async function GET() {
  const stats = await readLandingStats();
  // Nothing could be counted (or this is a local preview): say so, and let no cache keep the failure.
  if (!stats || Object.values(stats).every(value => value === null)) {
    return Response.json({ ok: false, error: "Landing figures are unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ ok: true, stats }, {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" },
  });
}
