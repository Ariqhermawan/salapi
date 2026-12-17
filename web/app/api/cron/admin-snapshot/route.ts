// Daily admin snapshot (see lib/server/adminSnapshot.ts), triggered by
// .github/workflows/admin-snapshot.yml with the same CRON_SECRET bearer as
// the arisan reminder cron. The response also carries the shared treasury's
// availability and the 100 USDC grant counts [C30] (R8), read-only and best
// effort: a failed read is reported as such and never fails the snapshot. It also copies browser agents from live
// Auth sessions into user_devices (lib/server/userDevices.ts), with the same best-effort rule.
import { timingSafeEqual } from "node:crypto";
import { writeAccountSnapshot } from "@/lib/server/adminSnapshot";
import { readUsdcGrantHealth } from "@/lib/server/usdcGrants";
import { captureSessionDevices } from "@/lib/server/userDevices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "Snapshot scheduler is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    // Browser agents from live Auth sessions into user_devices (the admin device report), best effort: null = unavailable.
    const [snapshot, usdcGrants, devicesCaptured] = await Promise.all([writeAccountSnapshot(), readUsdcGrantHealth().catch(() => ({ ok: false as const })),
      captureSessionDevices().catch(() => null)]);
    return Response.json({ ...snapshot, usdcGrants, devicesCaptured }, { headers });
  } catch (error) {
    console.error("[admin-snapshot] failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "Snapshot failed." }, { status: 503, headers });
  }
}
