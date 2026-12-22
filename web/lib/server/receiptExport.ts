import "server-only";

// D4 restricted receipt reports: reads the Send and settlement-pilot receipts for one owner, or for every owner when an
// admin asks (the routes check who is asking). Shaping and CSV safety live in lib/receipt-export.ts.
import { parseAdminIds } from "@/lib/admin-users";
import { receiptFee, type ReceiptExportRow } from "@/lib/receipt-export";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SEND_RECEIPTS, SETTLEMENT_RECEIPTS } from "@/lib/server/transactionReceipts";

/** The most rows one report reads per table; a larger history is reported in pages by date. */
export const RECEIPT_EXPORT_LIMIT = 5000;

export function receiptTeam(): ReadonlySet<string> {
  return new Set([...parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS), ...parseAdminIds(process.env.SALAPI_TEAM_USER_IDS)]);
}

export function receiptEnvironment(): string {
  const env = process.env.VERCEL_ENV;
  return env === "production" || env === "preview" ? env : "development";
}

const ledgerOf = (receipt: unknown) => {
  const ledger = receipt && typeof receipt === "object" ? (receipt as { ledger?: unknown }).ledger : null;
  return typeof ledger === "number" && Number.isSafeInteger(ledger) ? String(ledger) : "";
};
const text = (value: unknown) => typeof value === "string" ? value : "";

/** What a pilot action moved, from the expectation fixed at review: what the wallet sent, else what it paid out. */
function pilotUnits(request: unknown): string {
  const expect = request && typeof request === "object" ? (request as { expect?: { credits?: unknown; debits?: unknown } }).expect : undefined;
  const sum = (list: unknown) => Array.isArray(list) ? list.reduce((total: bigint, item) => {
    const units = item && typeof item === "object" ? (item as { amountUnits?: unknown }).amountUnits : null;
    return typeof units === "string" && /^[1-9]\d{0,38}$/.test(units) ? total + BigInt(units) : total;
  }, 0n) : 0n;
  const total = sum(expect?.debits) || sum(expect?.credits);
  return total > 0n ? total.toString() : "";
}

export async function readReceiptRows(scope: { ownerId: string; wallet: string } | "all"): Promise<ReceiptExportRow[] | null> {
  const db = createSupabaseAdmin();
  let sends = db.from(SEND_RECEIPTS).select("intent_id, owner_id, wallet_address, asset, method, recipient, amount_units, fee_stroops, transaction_hash, inner_hash, status, receipt, created_at, updated_at")
    .order("created_at", { ascending: false }).limit(RECEIPT_EXPORT_LIMIT);
  let pilot = db.from(SETTLEMENT_RECEIPTS).select("intent_id, owner_id, wallet_address, action, request, fee_stroops, transaction_hash, status, receipt, created_at, updated_at")
    .not("transaction_hash", "is", null).order("created_at", { ascending: false }).limit(RECEIPT_EXPORT_LIMIT);
  if (scope !== "all") {
    sends = sends.eq("owner_id", scope.ownerId).eq("wallet_address", scope.wallet);
    pilot = pilot.eq("owner_id", scope.ownerId).eq("wallet_address", scope.wallet);
  }
  const [sent, piloted] = await Promise.all([sends, pilot]);
  if (sent.error) return null;
  const rows: ReceiptExportRow[] = (sent.data ?? []).map(row => ({
    source: "send", receiptId: text(row.intent_id), ownerId: text(row.owner_id), status: text(row.status),
    action: row.method === "tip" ? "tip" : "send", asset: text(row.asset), wallet: text(row.wallet_address),
    recipient: text(row.recipient), amountUnits: text(row.amount_units), maxFeeStroops: text(row.fee_stroops),
    ...receiptFee(row.receipt, text(row.wallet_address)),
    transactionHash: text(row.transaction_hash), innerHash: text(row.inner_hash), ledger: ledgerOf(row.receipt),
    createdAt: text(row.created_at), updatedAt: text(row.updated_at),
  }));
  // The pilot table exists only where the settlement preview was set up; elsewhere its read fails and is left out.
  if (!piloted.error) for (const row of piloted.data ?? []) {
    rows.push({
      source: "settlement", receiptId: text(row.intent_id), ownerId: text(row.owner_id), status: text(row.status),
      action: text(row.action), asset: "USDC", wallet: text(row.wallet_address), recipient: "",
      amountUnits: pilotUnits(row.request), maxFeeStroops: text(row.fee_stroops),
      ...receiptFee(row.receipt, text(row.wallet_address)), transactionHash: text(row.transaction_hash),
      innerHash: "", ledger: ledgerOf(row.receipt), createdAt: text(row.created_at), updatedAt: text(row.updated_at),
    });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
