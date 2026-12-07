import { timingSafeEqual } from "node:crypto";
import { backfillCauseTranslations } from "@/lib/server/causeTranslations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };

/**
 * Translate published Cause v2 / v3 causes that have no translation of their current text yet, four per call
 * (lib/server/causeTranslations.ts). Call again while `remaining` is true. Guarded by CRON_SECRET; nothing runs
 * unless CAUSE_TRANSLATIONS=on.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32)
    return Response.json({ ok: false, error: "Cause translations are not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    const result = await backfillCauseTranslations();
    return Response.json(result, { status: result.ok ? 200 : 503, headers });
  } catch (error) {
    console.error("[cause-translations] backfill failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "Cause translation backfill failed." }, { status: 503, headers });
  }
}
