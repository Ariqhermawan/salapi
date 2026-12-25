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
// * Money of the causes (source "cause") has campaign fees: platform_fee_units is Salapi's, both parts of 1%, and
//   organizer_fee_units the organizer's. Blank means none is stated, never zero; a release states its own once Stellar matched
//   it. campaign_fee_status tells "charged" (taken by the contract in this very payment) from "agreed" (a gift to a cause made
//   before Cause v5: only its release would pay them, and states them again as charged). The two are never added together. A
//   withdrawal and the payment that sends it on ("forward") share a receipt_id, and move the same money one after the other.
// * stellar_check says whether Stellar was compared: matched, mismatch, not_successful (Stellar has no successful
//   transaction for a payment saved as confirmed) or not_checked. It never changes a status: an open payment is no success.

/** Blank on a Send that is not confirmed: only a confirmed one was compared. */
export type StellarCheck = "matched" | "mismatch" | "not_successful" | "not_checked" | "";

export type ReceiptExportRow = {
  source: "send" | "settlement" | "cause";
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
  platformFeeUnits: string;
  organizerFeeUnits: string;
  /** Those fees are only agreed: what the release of a cause made before Cause v5 would pay on this gift. */
  feesLater?: boolean;
  stellarCheck: StellarCheck;
  /** Not a real person's account, as the admin panel counts them. In the admin reports only: an owner's own never shows it. */
  account?: "team" | "test";
};

export const RECEIPT_EXPORT_COLUMNS = ["source", "receipt_id", "status", "network", "environment", "label", "action", "asset",
  "wallet", "recipient", "amount_units", "max_fee_stroops", "fee_charged_stroops", "fee_payer",
  "transaction_hash", "inner_hash", "ledger", "created_at", "updated_at"] as const;
/** Added on 25 Dec 2026, after every column there was, so a reader that counts columns still finds the earlier ones. */
const LATER_COLUMNS = ["platform_fee_units", "organizer_fee_units", "campaign_fee_status", "stellar_check"] as const;
/** The admin report also names the account; an owner's report is all one account, so it leaves the column out. */
const reportColumns = (admin: boolean) => [...RECEIPT_EXPORT_COLUMNS, ...(admin ? ["account_id"] : []), ...LATER_COLUMNS];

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

/** What the campaign fees on a row are. Blank when it states none, is not confirmed, or Stellar contradicts it. */
export function campaignFeeStatus(row: ReceiptExportRow): "charged" | "agreed" | "" {
  if (row.source !== "cause" || row.status !== "confirmed" || !row.asset || row.stellarCheck === "mismatch" || row.stellarCheck === "not_successful") return "";
  return !row.platformFeeUnits && !row.organizerFeeUnits ? "" : row.feesLater ? "agreed" : "charged";
}

export function receiptsCsv(rows: ReceiptExportRow[], context: { environment: string; team: ReadonlySet<string>; admin: boolean }): string {
  const columns = reportColumns(context.admin);
  const lines = [columns.map(csvCell).join(",")];
  for (const row of rows) {
    const values: Record<string, string> = {
      source: row.source, receipt_id: row.receiptId, status: row.status, network: "testnet", environment: context.environment,
      label: receiptLabel(row, context.team), action: row.action, asset: row.asset, wallet: row.wallet,
      recipient: row.recipient, amount_units: row.amountUnits, max_fee_stroops: row.maxFeeStroops,
      fee_charged_stroops: row.feeChargedStroops, fee_payer: row.feePayer,
      transaction_hash: row.transactionHash, inner_hash: row.innerHash, ledger: row.ledger,
      created_at: row.createdAt, updated_at: row.updatedAt, account_id: row.ownerId,
      platform_fee_units: row.platformFeeUnits, organizer_fee_units: row.organizerFeeUnits, campaign_fee_status: campaignFeeStatus(row), stellar_check: row.stellarCheck,
    };
    lines.push(columns.map(column => csvCell(values[column])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

type FeeTotals = Record<string, { platformUnits: string; organizerUnits: string }>;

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
  /** Fees of confirmed cause payments by status (`campaignFeeStatus`) and asset, in units of 7 decimals. */
  campaignFees: { charged: FeeTotals; agreed: FeeTotals };
  /** How many cause payments Stellar was compared for, by result. */
  causeChecks: Record<string, number>;
  note: string;
};

export function receiptSummary(rows: ReceiptExportRow[], context: { environment: string; team: ReadonlySet<string> }): ReceiptSummary {
  const byStatus: Record<string, number> = {}, bySource: Record<string, number> = {}, causeChecks: Record<string, number> = {};
  for (const row of rows) {
    if (row.source === "cause") causeChecks[row.stellarCheck] = (causeChecks[row.stellarCheck] ?? 0) + 1;
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    bySource[row.source] = (bySource[row.source] ?? 0) + 1;
  }
  const fees = (status: "charged" | "agreed") => {
    const totals: FeeTotals = {};
    for (const row of rows) if (campaignFeeStatus(row) === status) {
      const { platformUnits, organizerUnits } = totals[row.asset] ?? { platformUnits: "0", organizerUnits: "0" };
      totals[row.asset] = { platformUnits: String(BigInt(platformUnits) + BigInt(row.platformFeeUnits || 0)), organizerUnits: String(BigInt(organizerUnits) + BigInt(row.organizerFeeUnits || 0)) };
    }
    return totals;
  };
  const accounts = new Set(rows.map(row => row.ownerId));
  const labelled = (label: "team" | "test") => new Set(rows.filter(row => receiptLabel(row, context.team) === label).map(row => row.ownerId)).size;
  return {
    network: "testnet", environment: context.environment, receipts: rows.length, byStatus, bySource,
    // The payment that sends a withdrawal on leaves the wallet Salapi made for the cause: nobody's own, and one more a cause.
    wallets: new Set(rows.filter(row => row.action !== "forward").map(row => row.wallet)).size, accounts: accounts.size,
    teamAccounts: labelled("team"), testAccounts: labelled("test"),
    campaignFees: { charged: fees("charged"), agreed: fees("agreed") },
    causeChecks,
    note: "Wallet and account counts are technical validation, not counts of distinct people. "
      + "Most payments are deleted with the account that made them, so every figure here can be lower than the chain's. "
      + "Charged campaign fees were taken by the contract in the payment itself, a release once it was matched with Stellar; "
      + "the organizer's part of a Cause v5 withdrawal stays in the contract until a proof of use, and never reaches the organizer without one. "
      + "Agreed campaign fees were set at a gift to a cause made before Cause v5 and are not collected: only a release pays them, and then they are also under charged. "
      + "A gift that was refunded pays none and is still counted under agreed.",
  };
}
