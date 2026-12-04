// Daily fill of hourly XLM/USD prices for historic Activity rows (USDC migration PR-13, lib/server/marketPriceHistory.ts),
// triggered by .github/workflows/market-price-history.yml with the same CRON_SECRET bearer as the other crons. It reads
// public CoinGecko prices and writes only market_price_history; it never touches a wallet, a balance or a user row.
import { timingSafeEqual } from "node:crypto";
import { runMarketPriceHistoryCron } from "@/lib/server/marketPriceHistory";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32)
    return Response.json({ ok: false, reason: "not-configured", error: "Market price history is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    const result = await runMarketPriceHistoryCron();
    if (!result.ok && "reason" in result)
      return Response.json({ ok: false, reason: result.reason, error: "Market price history is not configured." }, { status: 503, headers });
    return Response.json(result, { status: result.ok ? 200 : 503, headers });
  } catch (error) {
    console.error("[market-price-history] failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "Market price history fill failed." }, { status: 503, headers });
  }
}
