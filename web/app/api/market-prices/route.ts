import { getMarketPrices } from "@/lib/server/marketPrices";

// GET Route Handlers are uncached by default. Only the upstream public quote
// uses Next's shared 60-second fetch cache; browsers must recheck timestamps.
// Vercel's edge may share a quote for 15 s (45 s while it refreshes): every quote carries its own provider timestamp,
// and the client ages it against the clock, so an edge copy is never shown as fresher than it is. A manual refresh
// (?refresh=1) and a stale or unavailable quote always reach this function.
export async function GET(request: Request) {
  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const prices = await getMarketPrices({ forceRefresh });
  return Response.json(prices, {
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      ...(!forceRefresh && prices.status === "fresh" ? { "Vercel-CDN-Cache-Control": "max-age=15, stale-while-revalidate=45" } : {}) },
  });
}
