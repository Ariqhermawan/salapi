// The 100 USDC grant sweep (lib/server/usdcGrants.ts, DESIGN.md §1.6), triggered every 10 minutes by Vercel Cron
// (web/vercel.json), which sends the CRON_SECRET bearer itself; .github/workflows/usdc-grants.yml is the manual fallback.
// At most 5 wallets a run.
//
// Dark by default: with USDC_GRANT_MODE unset (`off`) it builds nothing. It still reconciles rows already
// `submitted` [C5], and answers 204 when there are none, which is every run until grants are turned on.
import { timingSafeEqual } from "node:crypto";
import { sweepUsdcGrants } from "@/lib/server/usdcGrants";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "USDC grant sweep is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    const result = await sweepUsdcGrants();
    if (!result) return new Response(null, { status: 204, headers });
    return Response.json(result, { headers });
  } catch (error) {
    console.error("[usdc-grants] failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "USDC grant sweep failed." }, { status: 503, headers });
  }
}
