// D4 Send receipts (lib/server/transactionReceipts.ts): reconcile the oldest unresolved receipts every 10 minutes, so a
// receipt whose response was lost, whose tab closed or whose server restarted is settled without anyone clicking. Vercel
// Cron (web/vercel.json) sends the CRON_SECRET bearer itself. Open orders of Add money and Withdraw
// (lib/server/rampOrders.ts) are settled beside them, and settled cause payments are compared with Stellar once each
// (lib/server/causeReceipts.ts). The text of a cause edit that Stellar has and the app could not save is saved here too
// (serveLandedEdits in lib/server/causeV5Operations.ts). Read-only toward Stellar: it never signs a payment or resubmits one.
import { timingSafeEqual } from "node:crypto";
import { checkCauseReceipts } from "@/lib/server/causeReceipts";
import { serveLandedEdits } from "@/lib/server/causeV5Operations";
import { settleOpenRampOrders } from "@/lib/server/rampOrders";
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
  const [sends, orders, causes, edits] = await Promise.all([reconcileUnresolvedSendReceipts(25), settleOpenRampOrders(25), checkCauseReceipts(), serveLandedEdits()]);
  const ok = sends.ok && orders.ok && causes.ok && edits.ok;
  return Response.json({ ok, sends: { checked: sends.checked, changed: sends.changed }, orders: { checked: orders.checked, changed: orders.changed },
    causes: { checked: causes.checked, differ: causes.differ }, edits: { checked: edits.checked, served: edits.served } },
    { status: ok ? 200 : 503, headers });
}
