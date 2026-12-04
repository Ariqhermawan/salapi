import { readDisasterV4PublicBalance } from "@/lib/server/disasterV4Pool";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes).
// Home shows this figure as "≈ value" on the Vault tile; the Vault screen itself reads the pool fresh.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/** The Disaster Vault pool's public balance, for Home's tile: a GET beside Home's account reads, not queued behind them. */
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.size > 0)
    return Response.json({ ok: false }, { status: 400, headers });
  const result = await readDisasterV4PublicBalance();
  return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok ? edge : headers });
}
