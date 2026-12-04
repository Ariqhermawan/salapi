import { getMarketPrices } from "@/lib/server/marketPrices";

// GET Route Handlers are uncached by default. Only the upstream public quote
// uses Next's shared 60-second fetch cache; browsers must recheck timestamps.
// Vercel's edge may share a quote for 5 s (5 s more while it refreshes). The client ages every quote against its
// provider timestamp and calls it stale past QUOTE_FRESH_AGE_MS (2 min); the provider timestamp plus Next's 60 s fetch
// cache already use most of that, so a longer edge copy made Send and Donate say "The CoinGecko quote is stale" on
// almost every load. A manual refresh (?refresh=1) and a stale or unavailable quote always reach this function.
export async function GET(request: Request) {
  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const prices = await getMarketPrices({ forceRefresh });
  return Response.json(prices, {
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      ...(!forceRefresh && prices.status === "fresh" ? { "Vercel-CDN-Cache-Control": "max-age=5, stale-while-revalidate=5" } : {}) },
  });
}
