// D4 Send receipts (lib/server/transactionReceipts.ts): reconcile the oldest unresolved receipts every 10 minutes, so a
// receipt whose response was lost, whose tab closed or whose server restarted is settled without anyone clicking. Vercel
// Cron (web/vercel.json) sends the CRON_SECRET bearer itself. Read-only toward Stellar: it never signs or resubmits.
import { timingSafeEqual } from "node:crypto";
import { reconcileUnresolvedSendReceipts } from "@/lib/server/transactionReceipts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "Receipt reconcile is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  const sends = await reconcileUnresolvedSendReceipts(25);
  return Response.json({ ok: sends.ok, sends: { checked: sends.checked, changed: sends.changed } }, { status: sends.ok ? 200 : 503, headers });
}
