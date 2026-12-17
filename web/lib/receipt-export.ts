// D4 restricted receipt reports (SOW Appendix B, D4 A4). Pure: the routes decide who may read which rows
// (app/api/receipts/export for the owner, app/api/admin/receipts/* for admins), this file only shapes them.
//
// * Every cell is quoted, and a cell that a spreadsheet would read as a formula (=, +, -, @, tab, carriage return) is
//   prefixed with an apostrophe, so an exported value can never run as a formula.
// * The label is the server's (team or participant, from SALAPI_ADMIN_USER_IDS and SALAPI_TEAM_USER_IDS), never a
//   value a client sent, and the deployment environment is the server's too.
// * Counts are of wallets and accounts. Neither is a count of distinct people, and the report says so.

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
  feeStroops: string;
  transactionHash: string;
  innerHash: string;
  ledger: string;
  createdAt: string;
  updatedAt: string;
};

export const RECEIPT_EXPORT_COLUMNS = ["source", "receipt_id", "status", "network", "environment", "label", "action", "asset",
  "wallet", "recipient", "amount_units", "fee_stroops", "transaction_hash", "inner_hash", "ledger", "created_at", "updated_at"] as const;
/** The admin report also names the account; an owner's report is all one account, so it leaves the column out. */
export const ADMIN_RECEIPT_EXPORT_COLUMNS = [...RECEIPT_EXPORT_COLUMNS, "account_id"] as const;

const FORMULA = /^[=+\-@\t\r]/;

/** One CSV cell: neutralized against formulas, then quoted. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (FORMULA.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function receiptLabel(ownerId: string, team: ReadonlySet<string>): "team" | "participant" {
  return team.has(ownerId) ? "team" : "participant";
}

export function receiptsCsv(rows: ReceiptExportRow[], context: { environment: string; team: ReadonlySet<string>; admin: boolean }): string {
  const columns = context.admin ? ADMIN_RECEIPT_EXPORT_COLUMNS : RECEIPT_EXPORT_COLUMNS;
  const lines = [columns.map(csvCell).join(",")];
  for (const row of rows) {
    const values: Record<string, string> = {
      source: row.source, receipt_id: row.receiptId, status: row.status, network: "testnet", environment: context.environment,
      label: receiptLabel(row.ownerId, context.team), action: row.action, asset: row.asset, wallet: row.wallet,
      recipient: row.recipient, amount_units: row.amountUnits, fee_stroops: row.feeStroops,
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
  note: string;
};

export function receiptSummary(rows: ReceiptExportRow[], context: { environment: string; team: ReadonlySet<string> }): ReceiptSummary {
  const byStatus: Record<string, number> = {}, bySource: Record<string, number> = {};
  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    bySource[row.source] = (bySource[row.source] ?? 0) + 1;
  }
  const accounts = new Set(rows.map(row => row.ownerId));
  return {
    network: "testnet", environment: context.environment, receipts: rows.length, byStatus, bySource,
    wallets: new Set(rows.map(row => row.wallet)).size, accounts: accounts.size,
    teamAccounts: [...accounts].filter(id => context.team.has(id)).length,
    note: "Wallet and account counts are technical validation, not counts of distinct people.",
  };
}
