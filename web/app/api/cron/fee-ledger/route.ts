// The fee ledger (see lib/server/feeLedger.ts), triggered every hour by Vercel Cron (web/vercel.json), which sends the
// CRON_SECRET bearer itself. An answer that is not 200 means something is missing: `gap` says how much, in base units.
import { timingSafeEqual } from "node:crypto";
import { loadFeeLedger } from "@/lib/server/feeLedger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "Fee ledger scheduler is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  try {
    const { rows, accounts, caughtUp } = await loadFeeLedger({ cron: true });
    const ok = caughtUp && accounts.every(account => account.gap === 0n);
    return Response.json({ ok, caughtUp, rows: rows.length, accounts: accounts.map(({ address, held, gap }) => ({ address, held: held?.toString() ?? null, gap: gap?.toString() ?? null })) },
      { status: ok ? 200 : 503, headers });
  } catch (error) {
    console.error("[fee-ledger] failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, error: "The fee ledger could not be read." }, { status: 503, headers });
  }
}
