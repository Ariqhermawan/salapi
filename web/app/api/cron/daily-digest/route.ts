// Daily digest to the team's Telegram (lib/server/dailyDigest.ts), triggered at 08.00 WIB by Vercel Cron (web/vercel.json),
// which sends the CRON_SECRET bearer itself; .github/workflows/daily-digest.yml is the manual fallback. The answer
// carries counts only, and the workflow prints pass/fail lines alone (the repository is public).
import { timingSafeEqual } from "node:crypto";
import { runDailyDigest } from "@/lib/server/dailyDigest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "Digest scheduler is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    return Response.json(await runDailyDigest(), { headers });
  } catch (error) {
    console.error("[daily-digest] failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "Digest failed." }, { status: 503, headers });
  }
}
