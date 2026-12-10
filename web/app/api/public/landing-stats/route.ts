import { readPublishedLandingStatsAt } from "@/lib/server/landingStats";
import { SUPABASE_ANON, SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

/** The landing hero's figures, counted from Stellar Testnet (public causes, their organizers, what they raised and
 *  their donors). Public and read-only; a figure that cannot be counted reliably is null and the landing omits it.
 *  `asOf` is when they were counted, so a landing never steps back to an older count; `live` is the public Supabase
 *  address and anon key the landing follows the figures' row with, over Realtime. */
export async function GET() {
  const read = await readPublishedLandingStatsAt();
  const stats = read?.stats;
  // Nothing could be counted (or this is a local preview): say so, and let no cache keep the failure.
  if (!read || !stats || Object.values(stats).every(value => value === null)) {
    return Response.json({ ok: false, error: "Landing figures are unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const live = supabaseConfigured() ? { url: SUPABASE_URL.replace(/\/+$/, ""), key: SUPABASE_ANON } : undefined;
  return Response.json({ ok: true, stats, asOf: read.asOf, live }, {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60" },
  });
}
