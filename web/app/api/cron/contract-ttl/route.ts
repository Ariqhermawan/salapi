// Contract TTL keeper (lib/server/contractTtl.ts, docs/operations/contract-ttl.md), triggered daily by
// .github/workflows/contract-ttl.yml with the same CRON_SECRET bearer as the other crons.
import { timingSafeEqual } from "node:crypto";
import { contractTtlKeeperMode } from "@/lib/contract-ttl-plan";
import { runContractTtlKeeper } from "@/lib/server/contractTtl";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "Contract TTL scheduler is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  const run = await runContractTtlKeeper({ mode: contractTtlKeeperMode(process.env), notify: true });
  // Counts only: the alerts went to Telegram, and TTLs are public on-chain anyway.
  const { ok, mode, tracked, due, restored, extended, telegram } = run;
  return Response.json({ ok, mode, tracked, due, restored, extended, alerts: run.alerts.length, telegram }, { status: ok ? 200 : 503, headers });
}
