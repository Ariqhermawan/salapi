// D4: every account's transaction receipts, Sends and money of the causes, as a safe CSV, for admins only (the admin host
// and SALAPI_ADMIN_USER_IDS).
import { receiptsCsv } from "@/lib/receipt-export";
import { readReceiptRows, receiptEnvironment, receiptTeam } from "@/lib/server/receiptExport";
import { isModerator, moderatorFor, moderatorResponse } from "../../cause-reports/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const admin = await moderatorFor(request);
  if (!isModerator(admin)) return admin;
  if (new URL(request.url).search !== "") return moderatorResponse({ ok: false, error: "Invalid export request." }, 400);
  const rows = await readReceiptRows("all");
  if (!rows) return moderatorResponse({ ok: false, error: "Receipts are unavailable." }, 503);
  return new Response(receiptsCsv(rows, { environment: receiptEnvironment(), team: receiptTeam(), admin: true }), { status: 200, headers: {
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow",
    "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="salapi-testnet-receipts-all.csv"',
  } });
}
