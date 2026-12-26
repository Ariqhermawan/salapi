import type { AdminAuthUser, AdminSegment } from "./admin-users.ts";

/** Shared by the admin panel's money screens (Fee masuk, Gas fee, Ringkasan). Types only: the ledger is read in
 *  lib/server/feeLedger.ts, accounts in lib/server/accountSegments.ts, and lib/admin-money-view.ts draws both. */

/** `salapi`: the payer is one of Salapi's own wallets. `unknown`: a wallet with no account, never counted as real. */
export type Segment = AdminSegment | "salapi" | "unknown";
export type Person = { wallet: string; userId: string | null; username: string | null; segment: Segment };
export type FeeKind = "cause_withdrawal" | "cause_refund" | "gift_tip" | "tip" | "withdrawal_fee" | "network_fee" | "other";

/** One move of a fee wallet (USDC) or of the gas wallet (XLM), in signed base units: in is positive, out negative. */
export type FeeRow = {
  account: string; eventId: string; leg: number; kind: FeeKind; action: string | null; units: bigint;
  amountUnits: bigint | null; tipUnits: bigint | null; payerWallet: string | null; toWallet: string | null;
  contractId: string | null; campaignId: string | null; hash: string; at: string;
};

/** `gap`: what Horizon holds minus what the rows add up to; 0n proves the rows are complete, null that Horizon did not answer. */
export type FeeLedger = {
  rows: readonly FeeRow[]; accounts: readonly { address: string; held: bigint | null; gap: bigint | null }[];
  caughtUp: boolean;
  /** Everything up to this moment is in `rows`. */
  readAt: string;
  /** The rows are the table's alone and nothing was asked of Horizon: what happened after `readAt` is not known. */
  stored?: boolean;
};
export type Accounts = { users: AdminAuthUser[]; person(wallet: string): Person };
