import { timingSafeEqual } from "node:crypto";
import { purgeCauseReportEvidence } from "@/lib/server/causeReports";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32)
    return Response.json({ ok: false, error: "Cause report retention is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    const result = await purgeCauseReportEvidence();
    return Response.json(result, { status: result.failed === 0 ? 200 : 503, headers });
  } catch (error) {
    console.error("[cause-report-retention] failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "Cause report retention failed." }, { status: 503, headers });
  }
}
