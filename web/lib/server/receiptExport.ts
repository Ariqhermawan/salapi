import "server-only";

// D4 restricted receipt reports: reads the Send, settlement-pilot and cause receipts for one owner, or for every owner when
// an admin asks (the routes check who is asking). Shaping and CSV safety live in lib/receipt-export.ts.
import { accountSegment, markTeam } from "@/lib/admin-users";
import { receiptFee, type ReceiptExportRow } from "@/lib/receipt-export";
import { teamIds } from "@/lib/server/accountSegments";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { readCausePayments } from "@/lib/server/causeReceipts";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SEND_RECEIPTS, SETTLEMENT_RECEIPTS } from "@/lib/server/transactionReceipts";

export { teamIds as receiptTeam };

export function receiptEnvironment(): string {
  const env = process.env.VERCEL_ENV;
  return env === "production" || env === "preview" ? env : "development";
}

const ledgerOf = (receipt: unknown) => {
  const ledger = receipt && typeof receipt === "object" ? (receipt as { ledger?: unknown }).ledger : null;
  return typeof ledger === "number" && Number.isSafeInteger(ledger) ? String(ledger) : "";
};
const text = (value: unknown) => typeof value === "string" ? value : "";
/** A Send or a pilot action states no campaign fee, and is confirmed only once its own checker matched it with Stellar. */
const noFees = (row: { status?: unknown; receipt?: unknown }) => ({ platformFeeUnits: "", organizerFeeUnits: "",
  stellarCheck: row.status === "confirmed" && ledgerOf(row.receipt) ? "matched" as const : "" as const });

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
  // Oldest first, so a receipt saved while the pages are read lands after them; the report is sorted newest first below.
  const read = (table: string, columns: string) => everyRow((from, to) => {
    let query = db.from(table).select(columns);
    if (table === SETTLEMENT_RECEIPTS) query = query.not("transaction_hash", "is", null);
    if (scope !== "all") query = query.eq("owner_id", scope.ownerId).eq("wallet_address", scope.wallet);
    return query.order("created_at").order("intent_id").range(from, to);
  }).then(rows => rows as Record<string, unknown>[], () => null);
  const [segments, sent, piloted, causes] = await Promise.all([
    scope === "all" ? loadAdminDirectory({ wallets: false }).then(({ users }) => new Map(markTeam(users, teamIds()).map(user => [user.id, accountSegment(user)])), () => null) : null,
    read(SEND_RECEIPTS, "intent_id, owner_id, wallet_address, asset, method, recipient, amount_units, fee_stroops, transaction_hash, inner_hash, status, receipt, created_at, updated_at"),
    read(SETTLEMENT_RECEIPTS, "intent_id, owner_id, wallet_address, action, request, fee_stroops, transaction_hash, status, receipt, created_at, updated_at"),
    readCausePayments(scope).catch(() => null),
  ]);
  if (!sent || !causes || scope === "all" && !segments) return null;
  const rows: ReceiptExportRow[] = sent.map(row => ({
    source: "send", receiptId: text(row.intent_id), ownerId: text(row.owner_id), status: text(row.status),
    action: row.method === "tip" ? "tip" : "send", asset: text(row.asset), wallet: text(row.wallet_address),
    recipient: text(row.recipient), amountUnits: text(row.amount_units), maxFeeStroops: text(row.fee_stroops),
    ...receiptFee(row.receipt, text(row.wallet_address)),
    transactionHash: text(row.transaction_hash), innerHash: text(row.inner_hash), ledger: ledgerOf(row.receipt),
    createdAt: text(row.created_at), updatedAt: text(row.updated_at), ...noFees(row),
  }));
  // The pilot table exists only where the settlement preview was set up; elsewhere its read fails and is left out.
  for (const row of piloted ?? []) {
    rows.push({
      source: "settlement", receiptId: text(row.intent_id), ownerId: text(row.owner_id), status: text(row.status),
      action: text(row.action), asset: "USDC", wallet: text(row.wallet_address), recipient: "",
      amountUnits: pilotUnits(row.request), maxFeeStroops: text(row.fee_stroops),
      ...receiptFee(row.receipt, text(row.wallet_address)), transactionHash: text(row.transaction_hash),
      innerHash: "", ledger: ledgerOf(row.receipt), createdAt: text(row.created_at), updatedAt: text(row.updated_at), ...noFees(row),
    });
  }
  for (const { check, ...paid } of causes) {
    rows.push({
      source: "cause", receiptId: paid.receiptId, ownerId: paid.ownerId, status: paid.status, action: paid.action, asset: paid.asset,
      wallet: paid.wallet, recipient: paid.recipient, amountUnits: paid.amountUnits, maxFeeStroops: paid.maxFeeStroops,
      feeChargedStroops: check?.feeChargedStroops ?? "", feePayer: check?.feePayer ?? "", transactionHash: paid.hash, innerHash: "",
      ledger: check?.ledger ?? "", createdAt: paid.createdAt, updatedAt: paid.updatedAt,
      platformFeeUnits: paid.platformFeeUnits, organizerFeeUnits: paid.organizerFeeUnits, feesLater: paid.feesLater, stellarCheck: check?.result ?? "not_checked",
    });
  }
  return rows.map((row): ReceiptExportRow => {
    const segment = segments?.get(row.ownerId) ?? "real";
    return segment === "real" ? row : { ...row, account: segment === "team" ? "team" : "test" };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
