// D4 restricted receipt reports (SOW Appendix B, D4 A4). Pure: the routes decide who may read which rows
// (app/api/receipts/export for the owner, app/api/admin/receipts/* for admins), this file only shapes them.
//
// * Every cell is quoted, and a cell that a spreadsheet would read as a formula (=, +, -, @, tab, carriage return) is
//   prefixed with an apostrophe, so an exported value can never run as a formula.
// * The label is the server's (team or participant, and for admins also test: whose account it is by the rules of the admin
//   panel, lib/admin-users.ts), never a value a client sent, and the deployment environment is the server's too.
// * Counts are of wallets and accounts. Neither is a count of distinct people, and the report says so.
// * Fees are reported as the chain charged them. max_fee_stroops is the ceiling the wallet reviewed, fee_charged_stroops
//   is what the confirmed or failed transaction was charged, and fee_payer is the account charged: a fee-bump sponsor,
//   not the wallet, when Salapi paid the network fee. A receipt the chain has not settled has neither of the last two.

export type ReceiptExportRow = {
  source: "send" | "settlement";
  receiptId: string;
  ownerId: string;
  status: string;
  action: string;
  asset: string;
  wallet: string;
  recipient: string;
  amountUnits: string;
  maxFeeStroops: string;
  feeChargedStroops: string;
  feePayer: string;
  transactionHash: string;
  innerHash: string;
  ledger: string;
  createdAt: string;
  updatedAt: string;
  /** Not a real person's account, as the admin panel counts them. In the admin reports only: an owner's own never shows it. */
  account?: "team" | "test";
};

export const RECEIPT_EXPORT_COLUMNS = ["source", "receipt_id", "status", "network", "environment", "label", "action", "asset",
  "wallet", "recipient", "amount_units", "max_fee_stroops", "fee_charged_stroops", "fee_payer",
  "transaction_hash", "inner_hash", "ledger", "created_at", "updated_at"] as const;
/** The admin report also names the account; an owner's report is all one account, so it leaves the column out. */
export const ADMIN_RECEIPT_EXPORT_COLUMNS = [...RECEIPT_EXPORT_COLUMNS, "account_id"] as const;

const STROOPS = /^(0|[1-9]\d{0,18})$/;
const ACCOUNT = /^G[A-Z2-7]{55}$/;

/**
 * The fee a receipt's transaction was charged and who paid it, from the chain result saved on the receipt. A receipt
 * saved before the payer was recorded names the wallet only when there was no fee bump; with one, the payer stays blank
 * rather than guessed.
 */
export function receiptFee(receipt: unknown, wallet: string): { feeChargedStroops: string; feePayer: string } {
  const saved = receipt && typeof receipt === "object" ? receipt as { feeChargedStroops?: unknown; feePayer?: unknown; innerHash?: unknown } : {};
  const charged = typeof saved.feeChargedStroops === "string" && STROOPS.test(saved.feeChargedStroops) ? saved.feeChargedStroops : "";
  if (!charged) return { feeChargedStroops: "", feePayer: "" };
  if (typeof saved.feePayer === "string" && ACCOUNT.test(saved.feePayer)) return { feeChargedStroops: charged, feePayer: saved.feePayer };
  return { feeChargedStroops: charged, feePayer: saved.innerHash === null && ACCOUNT.test(wallet) ? wallet : "" };
}

const FORMULA = /^[=+\-@\t\r]/;

/** One CSV cell: neutralized against formulas, then quoted. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (FORMULA.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function receiptLabel(row: Pick<ReceiptExportRow, "ownerId" | "account">, team: ReadonlySet<string>): "team" | "test" | "participant" {
  return row.account ?? (team.has(row.ownerId) ? "team" : "participant");
}

export function receiptsCsv(rows: ReceiptExportRow[], context: { environment: string; team: ReadonlySet<string>; admin: boolean }): string {
  const columns = context.admin ? ADMIN_RECEIPT_EXPORT_COLUMNS : RECEIPT_EXPORT_COLUMNS;
  const lines = [columns.map(csvCell).join(",")];
  for (const row of rows) {
    const values: Record<string, string> = {
      source: row.source, receipt_id: row.receiptId, status: row.status, network: "testnet", environment: context.environment,
      label: receiptLabel(row, context.team), action: row.action, asset: row.asset, wallet: row.wallet,
      recipient: row.recipient, amount_units: row.amountUnits, max_fee_stroops: row.maxFeeStroops,
      fee_charged_stroops: row.feeChargedStroops, fee_payer: row.feePayer,
      transaction_hash: row.transactionHash, inner_hash: row.innerHash, ledger: row.ledger,
      created_at: row.createdAt, updated_at: row.updatedAt, account_id: row.ownerId,
    };
    lines.push(columns.map(column => csvCell(values[column])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

export type ReceiptSummary = {
  network: "testnet";
  environment: string;
  receipts: number;
  byStatus: Record<string, number>;
  bySource: Record<string, number>;
  wallets: number;
  accounts: number;
  teamAccounts: number;
  testAccounts: number;
  note: string;
};

export function receiptSummary(rows: ReceiptExportRow[], context: { environment: string; team: ReadonlySet<string> }): ReceiptSummary {
  const byStatus: Record<string, number> = {}, bySource: Record<string, number> = {};
  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    bySource[row.source] = (bySource[row.source] ?? 0) + 1;
  }
  const accounts = new Set(rows.map(row => row.ownerId));
  const labelled = (label: "team" | "test") => new Set(rows.filter(row => receiptLabel(row, context.team) === label).map(row => row.ownerId)).size;
  return {
    network: "testnet", environment: context.environment, receipts: rows.length, byStatus, bySource,
    wallets: new Set(rows.map(row => row.wallet)).size, accounts: accounts.size,
    teamAccounts: labelled("team"), testAccounts: labelled("test"),
    note: "Wallet and account counts are technical validation, not counts of distinct people.",
  };
}
