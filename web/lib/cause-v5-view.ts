import type { CauseBudgetLine } from "./cause-budget.ts";
import type { CausePartner } from "./cause-partner.ts";
import type { CauseV5SettingChange } from "./cause-v5-settings.ts";
import type { CauseBeneficiaryProof } from "./cause-v2-view.ts";
import type { UsdcBalanceRefusedResult, UsdcTrustlineRefusedResult } from "./spend-check.ts";
import type { UsdcBalanceUnavailableResult, UsdcShortfallResult } from "./usdc-spend-check.ts";

// What the Cause v5 screens receive from the server, and the actions they call. Types only and client-safe.
// Every `...Units` value is USDC in 7-decimal units as a digit string (`"150000000"` is $15.00): BigInt for arithmetic,
// never Number. Times are milliseconds. The screens own every word shown, in 4 languages; the server answers codes.

export type CauseV5State = "Open" | "Paused" | "Ended" | "Refunding" | "Closed" | "Frozen";
export type CauseV5Network = "testnet" | "mainnet";
export type CauseV5Exchange = "binance" | "other";

/** Why an action is off. `under_review`: the team is reviewing a report, so no money goes out. `open_report`: any report
 *  is open, which holds the photos for at most 23 days. `ended`: donations are over, so they cannot be paused or ended.
 *  `held`: an admin holds the cause (lib/server/causeControls.ts), so neither the withdrawal nor the fee and tips go out.
 *  `hold_unread`: nobody could say whether one does. `edit_closed`: the first 15 minutes, in which the organizer may edit, are over. */
export type CauseV5BlockReason =
  | "not_owner" | "nothing_to_withdraw" | "withdrawal_in_flight" | "arrival_not_confirmed" | "withdrawals_closed"
  | "under_review" | "held" | "hold_unread" | "frozen" | "passkey_wallet" | "nothing_withdrawn" | "nothing_new_to_prove" | "open_report"
  | "proof_needed" | "nothing_to_claim" | "address_not_confirmed" | "ended" | "edit_closed" | "unavailable";
export type CauseV5Capability = { allowed: true } | { allowed: false; reason: CauseV5BlockReason };

/** One withdrawal as Stellar recorded it, for donors. The exchange, its address and its memo are never in here. */
export type CauseV5PublicWithdrawal = {
  index: number;
  grossUnits: string;
  /** What the organizer gets: gross less Salapi's 2% (`vaultUnits` + `salapiUnits`) and the organizer fee held. */
  arriveUnits: string;
  /** Whether that has reached their exchange. Until then it is in the cause's own wallet: never say it was paid out. */
  forwarded: boolean;
  /** Salapi stopped the cause before that: it stays in the cause's own wallet until its donors take it back. */
  stopped?: true;
  vaultUnits: string;
  salapiUnits: string;
  organizerUnits: string;
  /** Salapi stopped the cause before a proof opened `organizerUnits`: that fee is the donors' again, also when the money arrived. */
  feeReturned?: true;
  /** What the organizer wrote for donors. For the first small withdrawal the server writes it. */
  note: string;
  at: number;
  hash: string;
};

/** Where a withdrawal's money is, for every list that tells of one: nothing once the organizer has it. */
export const withdrawalStands = (out: Pick<CauseV5PublicWithdrawal, "forwarded" | "stopped">): { underway?: true; returned?: true } =>
  out.forwarded ? {} : out.stopped ? { returned: true } : { underway: true };

/** What the organizer posted after a withdrawal: public paths of its photos, or none when Salapi does not hold them. */
export type CauseV5PublicProof = { index: number; at: number; photos: string[] };

/** What the organizer wrote and uploaded at launch, held to the hash on Stellar. */
export type CauseV5Page = {
  story: string;
  /** The organizer's @username without the @, as it was at launch. */
  organizer: string | null;
  /** Who the cause helps, and where. */
  helps: string;
  location: string;
  /** Cover first. */
  photos: string[];
  video: string | null;
  /** The organizer's own budget, which adds up to the goal; [] when they gave none. */
  budget: CauseBudgetLine[];
  /** An NGO the organizer named: their claim, not checked by Salapi. */
  partner: CausePartner | null;
  /** The public files about who the cause helps. */
  helpsProofs: CauseBeneficiaryProof[];
};

/** One public gift. `donor` is "@name" only when that donor chose to show it; null is Anonymous. */
export type CauseV5PublicGift = { hash: string; donor: string | null; donorPhotoUrl: string | null; amountUnits: string; at: number };

/** Public: the cause page, lists and Home. The goal percentage is `donatedUnits` (gross) over `goalUnits`. */
export type CauseV5PublicView = {
  /** `v5-12`. */
  routeId: string;
  title: string;
  category: string;
  summary: string;
  photoUrl: string | null;
  /** Null when it could not be read or does not match Stellar: the title, summary and money still can be shown. */
  page: CauseV5Page | null;
  /** `page` is null because the published text is not the one on Stellar: an edit landed and its text is being saved. Left out for
   *  any other reason, such as a launch whose page was never published: nothing says when that one comes. */
  storyUpdating?: true;
  network: CauseV5Network;
  state: CauseV5State;
  /** Salapi holds it: no donation is taken now. Left out when it could not be read, and the server refuses all the same. */
  held?: true;
  unlisted: boolean;
  /** The organizer check was waived on Testnet: never show it as a real identity check. */
  kycWaived: boolean;
  creator: string;
  createdAt: number;
  deadlineAt: number;
  goalUnits: string;
  donatedUnits: string;
  donorCount: number;
  /** Gross taken out so far, fees included. */
  withdrawnUnits: string;
  /** Gross taken back by donors. `refundFee`: Salapi's 2% came off it, as it does unless Salapi stopped the cause. */
  refundedUnits: string;
  refundFee?: true;
  /** The cause's contract on Stellar. */
  contractId?: string;
  /** Gross still in the cause: donated - withdrawn - refunded - forfeited. */
  poolUnits: string;
  organizerFeeBps: number;
  proofCount: number;
  lastProofAt: number | null;
  /** Newest first. Null when the list could not be read: say so, never "no withdrawals". */
  withdrawals: CauseV5PublicWithdrawal[] | null;
  /** Newest first, the newest 20. Null when the list could not be read. */
  proofs: CauseV5PublicProof[] | null;
  /** The newest gifts made in Salapi, tips apart. Null when the list could not be read. */
  gifts: CauseV5PublicGift[] | null;
};

/** The organizer's saved exchange address (the last one used). Verified per organizer, address and memo together. */
/** Donors can take money back now: the whole cause is being refunded or was stopped, or a withdrawal of it was. */
export const causeV5Refunding = (view: Pick<CauseV5PublicView, "state" | "withdrawals">): boolean =>
  view.state === "Refunding" || view.state === "Frozen" || !!view.withdrawals?.some(out => out.stopped);

export type CauseV5Destination = {
  exchange: CauseV5Exchange;
  address: string;
  /** As typed, or "" when the exchange needs none. */
  memo: string;
  verified: boolean;
  /** The Testnet practice exchange. Never present it as a real one. */
  practice: boolean;
};

/**
 * Where a withdrawal stands. Two payments: the contract pays the cause wallet, then the cause wallet pays the exchange.
 * - `checking`: an outcome is not known yet. No button: it is reconciled, never sent again.
 * - `not_sent`: the money left the cause, and the payment to the exchange provably did not land. "Send again" repeats
 *   only that payment, to the same address; the organizer may also name another one for it.
 * - `sent`: both landed on Stellar, and the organizer has not said they see it (first withdrawal to an address only).
 * - `arrived`: confirmed by the organizer, or not a first withdrawal.
 * - `failed`: the first payment provably did not land, so nothing left the cause. Only the newest row is ever listed.
 */
export type CauseV5WithdrawalState = "checking" | "not_sent" | "sent" | "arrived" | "failed";

/** Private to the organizer. */
export type CauseV5Withdrawal = {
  id: string;
  state: CauseV5WithdrawalState;
  /** To an address nobody had seen money arrive at: the first small withdrawal, or held money sent somewhere else. */
  first: boolean;
  arriveUnits: string;
  grossUnits: string;
  note: string;
  at: number;
  exchange: CauseV5Exchange;
  practice: boolean;
  address: string;
  memo: string;
  /** Why a `not_sent` one went no further just now, only in the answer to the Confirm that took it out or changed its address. */
  refused?: CauseV5ActionCode;
  /** The payment to the exchange, for "See receipt". Null until it is known to have landed. */
  hash: string | null;
};

/** What may be withdrawn now, in GROSS units (lib/cause-v5-money.ts `withdrawRule`). */
export type CauseV5WithdrawRule =
  | { kind: "none" }
  /** A new address: one fixed withdrawal. $15.00 arrives, or less when the whole cause cannot deliver $15.00. */
  | { kind: "first"; grossUnits: string; arriveUnits: string }
  /** min = max when less than $15.00 is left: withdraw all of it. */
  | { kind: "range"; minUnits: string; maxUnits: string };

/** Contract figures only. Before a proof the money is held; a proof makes it claimable and `feeHeldUnits` starts over. */
export type CauseV5Share = {
  heldUnits: string;
  /** The organizer fee inside `heldUnits`; the rest is tips. */
  feeHeldUnits: string;
  /** The amount on the button. The contract does not split it into fee and tips, so show one total. */
  claimableUnits: string;
  claimedUnits: string;
};

/**
 * The fee and tips sent on to the exchange: the contract pays the Personal wallet, then that wallet pays the exchange.
 * - `checking`: an outcome is not known yet. No button: it is reconciled, never sent again.
 * - `not_sent`: the claim landed, and Salapi's payment to the exchange provably did not. The money went to the Personal
 *   wallet; the organizer may have used or sent it from there since, which nobody can tell apart.
 * - `sent`: both landed on Stellar.
 * - `failed`: the claim provably did not land, so nothing left the cause.
 * - `unknown_amount`: the claim landed and nobody can read any more what it paid, so Salapi sends nothing on. For good.
 */
export type CauseV5IncomeSend = {
  id: string;
  state: "checking" | "not_sent" | "sent" | "failed" | "unknown_amount";
  /** Whether a `not_sent` one may still go on to this address now. */
  again: CauseV5Capability;
  /** Why a `not_sent` one went no further just now, only in the answer to the Confirm that claimed it. */
  refused?: CauseV5ActionCode;
  /** What the contract said the claim paid. Null until it is known to have landed, and for `unknown_amount`. */
  amountUnits: string | null;
  at: number;
  exchange: CauseV5Exchange;
  practice: boolean;
  address: string;
  memo: string;
  /** The payment to the exchange, for "See receipt". Null until it is known to have landed. */
  hash: string | null;
};
export type CauseV5Income = {
  can: CauseV5Capability;
  /** The exchange this cause's last withdrawal went to, once the organizer saw money arrive there. */
  destination: Omit<CauseV5Destination, "verified"> | null;
  /** False when the saved sends could not be read: `last`, `sentUnits` and `movedUnits` then say nothing. */
  recordsAvailable: boolean;
  /** The newest send, or null when there is none or the organizer left its money in the Personal wallet. */
  last: CauseV5IncomeSend | null;
  /** What was claimed, in two parts: what reached the exchange this way, and what stays in the Personal wallet. A send that
   *  is still open is in neither: `last` tells it. */
  sentUnits: string;
  movedUnits: string;
};

/** Step 2 opens again after every new withdrawal; step 3 is `done` only after the money moved. */
export type CauseV5StepState = "locked" | "open" | "done";

export type CauseV5OrganizerView = {
  routeId: string;
  title: string;
  photoUrl: string | null;
  network: CauseV5Network;
  state: CauseV5State;
  kycWaived: boolean;
  organizerFeeBps: number;
  donatedUnits: string;
  goalUnits: string;
  poolUnits: string;
  withdrawnUnits: string;
  /** The deadline plus 60 days: no withdrawal after it. */
  withdrawClosesAt: number;
  steps: { withdraw: CauseV5StepState; proof: CauseV5StepState; share: CauseV5StepState };
  /** `send`: whether money already in the cause wallet (a `not_sent` withdrawal) may go on to the exchange. */
  can: { withdraw: CauseV5Capability; send: CauseV5Capability; proof: CauseV5Capability; claim: CauseV5Capability };
  /** `donations`: pause, resume and end. `listing`: hide and show. */
  settings: { unlisted: boolean; donations: CauseV5Capability; listing: CauseV5Capability; edit: CauseV5Edits };
  /** For `destination`. A changed address or memo is always `kind: "first"` again; prepareWithdraw answers the figures. */
  rule: CauseV5WithdrawRule;
  /** The rule for a new address, for the sheet behind "Change". */
  firstRule: CauseV5WithdrawRule;
  destination: CauseV5Destination | null;
  /** The practice exchange to prefill on Testnet, when one is configured. */
  practiceDestination: { address: string; memo: string } | null;
  /** Newest first. */
  withdrawals: CauseV5Withdrawal[];
  share: CauseV5Share;
  income: CauseV5Income;
  proofCount: number;
  lastProofAt: number | null;
  /** False when the saved withdrawals could not be read: the contract's figures still show, every button is off. */
  recordsAvailable: boolean;
};

/** What the organizer may still change of what donors read. */
export type CauseV5Edits = {
  can: CauseV5Capability;
  closesAt: number;
  /** Null when it could not be read, or is not the text on Stellar yet: say so, never show an empty story. */
  story: string | null;
  photoCount: number;
};
/** One change of it, as typed. The cover travels apart (`prepareCover`). */
export type CauseV5EditInput = { title: string } | { story: string } | { goalUsd: string };

/** What the donor typed, in dollars: `"25"`, `"12.50"`. An empty or zero `tipUsd` is no tip. */
export type CauseV5GiftInput = { routeId: string; amountUsd: string; tipUsd: string };

/** One gift and its tip, in one payment. Nothing is taken from the gift now: Salapi's 2% and the organizer fee come off
 *  when the organizer withdraws. The tip pays its 2% (`tipVaultUnits` + `tipSalapiUnits`) at once and the rest waits for a proof. */
export type CauseV5GiftFigures = {
  routeId: string; title: string;
  amountUnits: string; tipUnits: string; tipVaultUnits: string; tipSalapiUnits: string; tipOrganizerUnits: string;
  /** What leaves the donor's wallet: the gift and the tip. */
  totalUnits: string;
};
export type CauseV5GiftReview = CauseV5GiftFigures & { ok: true; intentId: string; expiresAt: number };
export type CauseV5GiftReceipt = CauseV5GiftFigures & { hash: string; at: number };

/** What became of a confirmed gift. `checking` is never sent again, and never followed by "try again"; its hash is null
 *  only when the saved gift itself could not be read. `failed` moved nothing. */
export type CauseV5Gift = { state: "confirmed"; receipt: CauseV5GiftReceipt } | { state: "checking"; hash: string | null } | { state: "failed"; hash: string };
export type CauseV5GiftCode =
  | "signed_out" | "no_wallet" | "not_found" | "unavailable" | "invalid_amount" | "invalid_tip" | "own_wallet"
  | "paused" | "closed" | "held" | "hold_unread"
  /** An earlier gift to this cause comes first: show it (`gift`, or `pendingGift` without one), do not offer a new one. */
  | "gift_checking" | "expired" | "network_fee" | "too_many_reviews" | "passkey_signature_needed";
/** The last four carry their own figures: lib/ui/shortfall-line.ts puts them into words. */
export type CauseV5GiftFailure = { ok: false; code: CauseV5GiftCode; /** With `gift_checking`: that earlier gift, when Confirm met it. */ gift?: CauseV5Gift }
  | UsdcShortfallResult | UsdcBalanceUnavailableResult | UsdcBalanceRefusedResult | UsdcTrustlineRefusedResult;
export type CauseV5GiftResult = { ok: true; gift: CauseV5Gift } | CauseV5GiftFailure;

/** The donate screen's `actions`. */
export type CauseV5GiftActions = {
  prepareGift(input: CauseV5GiftInput): Promise<CauseV5GiftReview | CauseV5GiftFailure>;
  /** Only an explicit `true` shows the donor's @username. A review already used answers with what it did. */
  confirmGift(intentId: string, showUsername: boolean): Promise<CauseV5GiftResult>;
  /** The gift behind a hash (Thank you after a reload, or "check again"). Reads Stellar, never sends. */
  checkGift(hash: string): Promise<CauseV5GiftResult>;
  /** The donor's gift to this cause whose outcome is still unknown, or null. */
  pendingGift(routeId: string): Promise<{ ok: true; gift: CauseV5Gift | null } | CauseV5GiftFailure>;
  cancelGift(intentId: string): Promise<{ ok: boolean }>;
};

/** What one donor gets back from a cause, by the contract's own figures. The donor types nothing: the contract knows the amount. */
export type CauseV5RefundFigures = {
  routeId: string; title: string;
  /** Their part of what was never withdrawn. "0" for a donor who already took it before Salapi stopped the cause. */
  shareUnits: string;
  /** Salapi's 2%, in the contract's two parts of 1% off `shareUnits`: shown added up. "0" for a cause Salapi stopped. */
  vaultUnits: string; salapiUnits: string;
  /** A stopped cause only: their own tips and the organizer fee on their money that no proof had unlocked yet. */
  incomeUnits: string;
  /** What reaches their wallet: share - vault - salapi + income. */
  payoutUnits: string;
};
export type CauseV5RefundReview = CauseV5RefundFigures & { ok: true; intentId: string; expiresAt: number };
export type CauseV5RefundReceipt = CauseV5RefundFigures & { hash: string; at: number };
/** This donor's part of a withdrawal that was still in the cause's own wallet when Salapi stopped the cause: Salapi pays it
 *  back from there, apart from the contract's refund and once. `checking` is looked up and never sent again. */
export type CauseV5Return = { units: string; state: "waiting" | "checking" | "confirmed"; hash: string | null; at: number };
export type CauseV5ReturnResult = { ok: true; back: CauseV5Return } | CauseV5RefundFailure;
/** What became of a confirmed refund, as `CauseV5Gift`: `checking` is looked up and never sent again. */
export type CauseV5Refund = { state: "confirmed"; receipt: CauseV5RefundReceipt } | { state: "checking"; hash: string | null } | { state: "failed"; hash: string };
export type CauseV5RefundCode =
  | "signed_out" | "no_wallet" | "not_found" | "unavailable" | "not_open" | "nothing_to_refund"
  /** The donor's own wallet cannot receive USDC yet, or Circle froze it. */
  | "no_trustline" | "unauthorized"
  /** An earlier refund from this cause has no known outcome yet: show it (`refundStatus`), do not offer a new one. */
  | "refund_checking" | "expired" | "network_fee" | "too_many_reviews" | "passkey_signature_needed"
  /** The cause's wallet is paying another donor back right now. It pays one at a time. */
  | "return_busy";
export type CauseV5RefundFailure = { ok: false; code: CauseV5RefundCode };
export type CauseV5RefundResult = { ok: true; refund: CauseV5Refund } | CauseV5RefundFailure;
/** `offer`: what this donor can take now, or null. `last`: their newest refund here that did not fail, or null. After
 *  `closesAt` what nobody took goes to Salapi. */
export type CauseV5RefundStatus = { ok: true; offer: CauseV5RefundFigures | null; last: CauseV5Refund | null; closesAt: number;
  /** Their part of a stopped withdrawal, null when they have none. "unavailable": it can't be read now, and there may be one. */
  back: CauseV5Return | "unavailable" | null };

/** The refund card's `actions`. */
export type CauseV5RefundActions = {
  refundStatus(routeId: string): Promise<CauseV5RefundStatus | CauseV5RefundFailure>;
  prepareRefund(routeId: string): Promise<CauseV5RefundReview | CauseV5RefundFailure>;
  /** Pays what was reviewed, or more when the contract owes more by then; never less. */
  confirmRefund(intentId: string): Promise<CauseV5RefundResult>;
  /** The refund behind a hash. Reads Stellar, never sends. */
  checkRefund(hash: string): Promise<CauseV5RefundResult>;
  cancelRefund(intentId: string): Promise<{ ok: boolean }>;
  /** Pays them their part of a stopped withdrawal, once. It goes to their own wallet and nothing is signed by them. */
  takeReturn(routeId: string): Promise<CauseV5ReturnResult>;
};

/** A cause's two balances after fees, worked out on the server (lib/cause-v5-money.ts homeMoney). `firstUnits`: what the
 *  first withdrawal to a new exchange address brings. `unprovenUnits`: what was withdrawn since the last photos. The
 *  organizer's fee and the tips are locked until photos, then open to move, then moved. */
export type CauseV5HomeMoney = {
  toWithdrawUnits: string; firstUnits: string; reachedUnits: string; unprovenUnits: string;
  lockedUnits: string; lockedFeeUnits: string; openUnits: string; movedUnits: string;
};

/** Home and Your causes: one row per cause of the signed-in organizer. `withdrawableUnits` is what the contract still
 *  lets them take out ("0" once refunds opened or a freeze), and `withdrawSplit` of it says what reaches their exchange. */
export type CauseV5HomeRow = {
  routeId: string; title: string; photoUrl: string | null; state: CauseV5State; organizerFeeBps: number;
  category: string; createdAt: number; donorCount: number; unlisted: boolean;
  donatedUnits: string; goalUnits: string; withdrawableUnits: string; withdrawnUnits: string;
  /** Still in the cause, whoever it belongs to by now: once refunds open, what donors can take back. */
  poolUnits: string;
  /** Whether the organizer's public profile lists it: not while it is hidden or stopped, nor while v5 is a preview.
   *  Null: could not be read, so nothing says either. */
  onProfile: boolean | null;
  /** The newest withdrawal while its money has not settled at the exchange, and what should arrive; null when all of it
   *  did. `unread`: the saved withdrawals could not be read, so nothing may say that the money arrived. */
  unsettled: { state: Exclude<CauseV5WithdrawalState, "arrived" | "failed"> | "unread"; units: string } | null;
  money: CauseV5HomeMoney;
  /** What a report on it holds back, by the rules the server refuses by (sendBlock and proofBlock, lib/cause-v5-view-model.ts).
   *  `unread`: the reports could not be read, so nothing may say that money is ready. Absent when there is nothing to hold. */
  held?: { withdraw: boolean; proof: boolean; /** An admin holds the cause itself: nothing goes out and no gift comes in. */ paused?: true } | "unread";
};
/** No rows for anyone who never launched a v5 cause. On `unavailable` say so: never "no causes", there may be money. */
export type CauseV5OwnedResult = { ok: true; rows: CauseV5HomeRow[] } | { ok: false; code: "signed_out" | "unavailable" };

/** Inline errors of the address and memo sheet. */
export type CauseV5AddressCode =
  | "not_stellar" | "no_account" | "no_trustline" | "unauthorized" | "own_wallet" | "memo_required" | "memo_invalid"
  | "memo_leading_zero" | "memo_with_muxed" | "unavailable";

export type CauseV5ActionCode =
  | CauseV5AddressCode | CauseV5BlockReason
  /** The confirmed address the fee and tips go to can't take them now. */
  | "saved_address"
  | "signed_out" | "not_found" | "invalid_amount" | "note_required" | "note_too_long" | "expired" | "not_sent" | "not_in_personal"
  | "checking" | "network_fee" | "too_many_reviews" | "invalid_photos"
  /** A title, story or goal outside its limits, or a goal under what donors already gave. */
  | "invalid_edit"
  /** A passkey wallet's review its owner has not approved yet: it stays open. */
  | "passkey_signature_needed";
export type CauseV5Failure = { ok: false; code: CauseV5ActionCode; view?: CauseV5OrganizerView };
export type CauseV5ViewResult = { ok: true; view: CauseV5OrganizerView } | CauseV5Failure;

export type CauseV5DestinationInput = { routeId: string; exchange: CauseV5Exchange; address: string; memo: string };
/** Another address for the money of a `not_sent` withdrawal. */
export type CauseV5AddressInput = Omit<CauseV5DestinationInput, "routeId"> & { withdrawalId: string };
/** `note` is ignored for a first withdrawal: the server writes it, without the exchange's name (notes are public). */
export type CauseV5WithdrawInput = CauseV5DestinationInput & { grossUnits: string; note: string };
export type CauseV5WithdrawReview = {
  ok: true; intentId: string; expiresAt: number; first: boolean; note: string;
  grossUnits: string; arriveUnits: string; vaultUnits: string; salapiUnits: string; organizerUnits: string;
};

/** "Send again", as the server reviewed it on the saved payment: everything the sheet shows comes from here. */
export type CauseV5AgainReview = CauseV5IncomeReview & { practice: boolean };
export type CauseV5IncomeReview = { ok: true; intentId: string; expiresAt: number; amountUnits: string } & Pick<CauseV5Destination, "exchange" | "address" | "memo">;

/** The `actions` prop. Every write answers with the latest view, so the screen always shows what the server read. */
export type CauseV5OrganizerActions = {
  checkDestination(input: CauseV5DestinationInput): Promise<{ ok: true } | { ok: false; code: CauseV5AddressCode }>;
  prepareWithdraw(input: CauseV5WithdrawInput): Promise<CauseV5WithdrawReview | CauseV5Failure>;
  confirmWithdraw(intentId: string): Promise<CauseV5ViewResult>;
  /** Reviews repeating only the payment to the exchange of a `not_sent` withdrawal. Nothing moves yet. */
  prepareSendAgain(withdrawalId: string): Promise<CauseV5AgainReview | CauseV5Failure>;
  /** Pays what was reviewed, once. */
  confirmSendAgain(intentId: string): Promise<CauseV5ViewResult>;
  /** Reviews sending a `not_sent` withdrawal to another address: all of it, in one payment. Nothing changes yet. */
  prepareAddress(input: CauseV5AddressInput): Promise<CauseV5WithdrawReview | CauseV5Failure>;
  /** Saves the reviewed address and pays it. */
  confirmAddress(intentId: string): Promise<CauseV5ViewResult>;
  /** Reads Stellar for every open payment of this cause. Never sends money out of the cause. */
  reconcile(routeId: string): Promise<CauseV5ViewResult>;
  /** "Yes, I see it": the address and memo become verified. */
  markSeen(withdrawalId: string): Promise<CauseV5ViewResult>;
  /** Photos are JPEG, already shrunk on the device (lib/photo-shrink). */
  prepareProof(form: FormData): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure>;
  confirmProof(intentId: string): Promise<CauseV5ViewResult>;
  prepareShare(routeId: string): Promise<{ ok: true; intentId: string; expiresAt: number; amountUnits: string } | CauseV5Failure>;
  confirmShare(intentId: string): Promise<CauseV5ViewResult>;
  /** Reviews one change of the settings. Nothing changes yet. */
  prepareSetting(routeId: string, change: CauseV5SettingChange): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure>;
  /** Reviews one new title, story or goal, or a new cover (`routeId` and `photo`, a JPEG already shrunk on the device). */
  prepareEdit(routeId: string, edit: CauseV5EditInput): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure>;
  prepareCover(form: FormData): Promise<{ ok: true; intentId: string; expiresAt: number } | CauseV5Failure>;
  /** Confirms a change or an edit. An edit is `checking` until donors read it: on Stellar, and its text saved. */
  confirmSetting(intentId: string): Promise<CauseV5ViewResult>;
  /** What became of a setting or an edit nobody saw land: `checking` while that is still unknown, or its text is not saved
   *  yet (then this saves it). Never sends. */
  checkSetting(routeId: string): Promise<CauseV5ViewResult>;
  /** Reviews sending the open fee and tips to the exchange of the last withdrawal. Nothing moves yet. */
  prepareIncomeSend(routeId: string): Promise<CauseV5IncomeReview | CauseV5Failure>;
  /** Claims them into the Personal wallet, then sends exactly what the claim paid on to the reviewed address. */
  confirmIncomeSend(intentId: string): Promise<CauseV5ViewResult>;
  /** Reviews repeating only the payment to the exchange of a `not_sent` one, from the Personal wallet as it is now. */
  prepareIncomeAgain(sendId: string): Promise<CauseV5AgainReview | CauseV5Failure>;
  /** Pays what was reviewed, once. */
  confirmIncomeAgain(intentId: string): Promise<CauseV5ViewResult>;
  /** Leaves the money of a `not_sent` one in the Personal wallet, for good. */
  keepIncome(sendId: string): Promise<CauseV5ViewResult>;
};
