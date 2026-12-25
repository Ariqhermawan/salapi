// D4: the signed-in owner's own transaction receipts (Send, money of the causes and the Sprint 2 settlement pilot) as a safe
// CSV. Only this account's rows for its own wallet; no other account, label or identity is readable here.
import { receiptsCsv } from "@/lib/receipt-export";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readReceiptRows, receiptEnvironment, receiptTeam } from "@/lib/server/receiptExport";
import { privateHeaders } from "../../cause-reports/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  if (new URL(request.url).search !== "") return Response.json({ ok: false, error: "Invalid export request." }, { status: 400, headers: privateHeaders });
  let wallet: Awaited<ReturnType<typeof getConfirmationWallet>>;
  try { wallet = await getConfirmationWallet(); }
  catch { return Response.json({ ok: false, error: "Sign in to export your receipts." }, { status: 401, headers: privateHeaders }); }
  const rows = await readReceiptRows({ ownerId: wallet.ownerId, wallet: wallet.address });
  if (!rows) return Response.json({ ok: false, error: "Receipts are unavailable." }, { status: 503, headers: privateHeaders });
  return new Response(receiptsCsv(rows, { environment: receiptEnvironment(), team: receiptTeam(), admin: false }), { status: 200, headers: {
    ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="salapi-testnet-receipts.csv"',
  } });
}
