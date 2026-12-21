// What the Cause v5 screens receive from the server. Types only and client-safe: no contract id lookups, no secrets.
// Every amount is a USDC amount in 7-decimal units as a decimal string (`"150000000"` is $15.00). Convert it with
// BigInt for arithmetic, never Number. Times are Unix seconds as strings, as in the Cause v2 screens.

export type CauseV5Units = string;
export type CauseV5Seconds = string;

export type CauseV5State = "Open" | "Paused" | "Ended" | "Refunding" | "Closed" | "Frozen";

/** Why an action is off. The screen owns the words, in 4 languages. */
export type CauseV5BlockReason =
  | "not_owner" | "nothing_to_withdraw" | "withdrawal_in_flight" | "arrival_not_confirmed" | "withdrawals_closed"
  | "under_review" | "frozen" | "passkey_wallet" | "nothing_withdrawn" | "nothing_new_to_prove" | "open_report"
  | "proof_needed" | "nothing_to_claim" | "unavailable";
export type CauseV5Capability = { allowed: true } | { allowed: false; reason: CauseV5BlockReason };

/** Public: the cause page, lists and Home. The goal percentage uses `donated` (gross) over `goal`. */
export type CauseV5PublicView = {
  /** `v5-12`. */
  routeId: string;
  contractId: string;
  creator: string;
  title: string;
  category: string;
  summary: string;
  state: CauseV5State;
  unlisted: boolean;
  /** True when the organizer check was waived on Testnet: never show it as a real identity check. */
  kycWaived: boolean;
  createdAt: CauseV5Seconds;
  deadline: CauseV5Seconds;
  goal: CauseV5Units;
  donated: CauseV5Units;
  donorCount: number;
  /** Gross taken out of the cause so far, fees included. */
  withdrawn: CauseV5Units;
  /** Gross still in the cause: "Still to withdraw". */
  pool: CauseV5Units;
  organizerFeeBps: number;
  proofCount: number;
  withdrawals: CauseV5PublicWithdrawal[];
};

/** One withdrawal as the contract recorded it. The exchange, its address and its memo are never in here. */
export type CauseV5PublicWithdrawal = {
  index: number;
  gross: CauseV5Units;
  /** What left for the exchange: gross less 1% Vault, 1% Salapi and the organizer fee held. */
  toCause: CauseV5Units;
  vaultFee: CauseV5Units;
  salapiFee: CauseV5Units;
  organizerFeeHeld: CauseV5Units;
  /** What the organizer wrote for donors (public). For the first small withdrawal the server writes it. */
  note: string;
  at: CauseV5Seconds;
  transactionHash: string;
};

/** The saved exchange address. `verified` is per organizer, address and memo together. Private to the organizer. */
export type CauseV5Destination = {
  exchange: string;
  address: string;
  memo: { type: "none" } | { type: "id" | "text"; value: string };
  verified: boolean;
  /** The Testnet practice exchange: read from Stellar, never presented as a real exchange. */
  practice: boolean;
};

/**
 * Where a withdrawal stands. Two payments: the contract pays the cause wallet, then the cause wallet pays the exchange.
 * - `checking`: an outcome is not known yet. No button: it is only reconciled, never sent again.
 * - `not_sent_to_exchange`: the first payment landed and the second provably did not. "Send again" repeats the second only.
 * - `sent`: both landed on Stellar. `arrival` says whether the organizer has confirmed it.
 * - `failed`: the first payment provably did not land; nothing left the cause.
 */
export type CauseV5WithdrawalStatus = "checking" | "not_sent_to_exchange" | "sent" | "failed";

export type CauseV5OrganizerWithdrawal = {
  /** The saved row's id, passed to check, send again and confirm arrival. */
  id: string;
  /** Null until the contract confirmed it. */
  index: number | null;
  status: CauseV5WithdrawalStatus;
  /** The first small withdrawal to a new address. */
  first: boolean;
  arrival: "not_needed" | "waiting" | "confirmed" | "not_yet";
  gross: CauseV5Units;
  toExchange: CauseV5Units;
  organizerFeeHeld: CauseV5Units;
  note: string;
  destination: CauseV5Destination;
  createdAt: CauseV5Seconds;
  /** Saved before each payment is sent. Null while that payment does not exist. */
  withdrawHash: string | null;
  forwardHash: string | null;
};

/** What may be withdrawn now, in GROSS units (lib/cause-v5-money.ts `withdrawRule`). `arrive` is what the exchange gets. */
export type CauseV5WithdrawRuleView =
  | { kind: "none" }
  /** A new address: one fixed withdrawal. $15.00 arrives, or less when the whole cause cannot deliver $15.00. */
  | { kind: "first"; gross: CauseV5Units; arrive: CauseV5Units }
  | { kind: "range"; min: CauseV5Units; max: CauseV5Units };

/** The organizer's fee and tips, contract figures only. Before a proof it is `held`; a proof makes it `claimable`. */
export type CauseV5ShareView = {
  held: CauseV5Units;
  /** The parts of `held`. Hide the fee wording when the organizer fee is 0%. */
  heldFee: CauseV5Units;
  heldTips: CauseV5Units;
  /** The amount on the button. The contract does not split it, so show one total. */
  claimable: CauseV5Units;
  claimed: CauseV5Units;
};

/** Step 2 reopens after every new withdrawal; step 3 is `done` only after the money moved. */
export type CauseV5StepState = "locked" | "open" | "done";

export type CauseV5OrganizerView = {
  cause: CauseV5PublicView;
  steps: { withdraw: CauseV5StepState; proof: CauseV5StepState; share: CauseV5StepState };
  can: { withdraw: CauseV5Capability; proof: CauseV5Capability; claim: CauseV5Capability };
  rule: CauseV5WithdrawRuleView;
  /** Last day money can be withdrawn: the deadline plus 60 days. */
  withdrawClosesAt: CauseV5Seconds;
  destination: CauseV5Destination | null;
  /** The withdrawal that needs attention first (checking, not sent on, or arrival not confirmed), else null. */
  active: CauseV5OrganizerWithdrawal | null;
  withdrawals: CauseV5OrganizerWithdrawal[];
  share: CauseV5ShareView;
  /** False when the saved withdrawals could not be read: show figures from the contract and no withdraw button. */
  recordsAvailable: boolean;
};

/** Home: one row per cause. */
export type CauseV5HomeRow = { routeId: string; title: string; toWithdraw: CauseV5Units; withdrawn: CauseV5Units };

/** Inline errors of the address and memo sheet. */
export type CauseV5AddressError =
  | "empty" | "not_stellar" | "no_account" | "no_usdc" | "own_wallet" | "memo_required" | "memo_with_muxed"
  | "memo_leading_zero" | "memo_too_large" | "memo_too_long" | "unavailable";
