// D4: receipt counts for admins: by status and source, wallets and accounts (never presented as distinct people), and the
// campaign fees of confirmed cause payments.
import { receiptSummary } from "@/lib/receipt-export";
import { readReceiptRows, receiptEnvironment, receiptTeam } from "@/lib/server/receiptExport";
import { isModerator, moderatorFor, moderatorResponse } from "../../cause-reports/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const admin = await moderatorFor(request);
  if (!isModerator(admin)) return admin;
  if (new URL(request.url).search !== "") return moderatorResponse({ ok: false, error: "Invalid summary request." }, 400);
  const rows = await readReceiptRows("all");
  if (!rows) return moderatorResponse({ ok: false, error: "Receipts are unavailable." }, 503);
  return moderatorResponse({ ok: true, summary: receiptSummary(rows, { environment: receiptEnvironment(), team: receiptTeam() }) });
}
