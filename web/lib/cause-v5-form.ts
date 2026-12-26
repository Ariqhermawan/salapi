// What the withdraw sheets decide while someone types, before the server checks it again: pure and client-safe.
import { CAUSE_HELD, CAUSE_HOLD_UNREAD } from "./cause-controls.ts";
import { classifyExchangeAddress, grossForArrival, parseExchangeMemo, withdrawSplit } from "./cause-v5-money.ts";
import type { CauseV5ActionCode, CauseV5AddressCode, CauseV5Capability, CauseV5Exchange, CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5ViewResult, CauseV5Withdrawal, CauseV5WithdrawRule } from "./cause-v5-view.ts";
import { addressFromQr, otherNetwork } from "./qr-read.ts";
import { USDC_UNITS_PER_CENT, usdTextToUsdcUnits } from "./usdc-money.ts";
import type { CauseV5Copy } from "./i18n/cause-v5.ts";

/** A full address this long is worth an answer at once; a shorter one may still be being typed. */
const FULL_ADDRESS = 56;
export const NOTE_MAX = 140;

export const isStellarAddress = (text: string) => classifyExchangeAddress(text).startsWith("stellar");
export const isMuxedAddress = (text: string) => classifyExchangeAddress(text) === "stellar_muxed";

/** `done`: the field was left, pasted into or filled from a QR. While typing, only a clear mistake is named. */
export function addressProblem(text: string, done: boolean): CauseV5AddressCode | null {
  const value = text.trim();
  if (!value || isStellarAddress(value)) return null;
  return done || otherNetwork(value) || value.length >= FULL_ADDRESS ? "not_stellar" : null;
}

/** A memo belongs to one address. Another address in its place (typed, pasted, from a QR or a photo) starts without one,
 *  so an old memo can never send the money to someone else. Correcting a wrong address keeps what was typed. */
export function withAddress<T extends { address: string; memo: string; noMemo: boolean }>(draft: T, address: string): T {
  const old = draft.address.trim();
  return { ...draft, address, ...(isStellarAddress(old) && old !== address.trim() ? { memo: "", noMemo: false } : {}) };
}

/** The newest withdrawal as it stands. After a lost answer, a different mark is news about that payment; the same mark
 *  is not: the request may still be on its way. */
export function withdrawalMark(view: Pick<CauseV5OrganizerView, "withdrawals">): string {
  const row = view.withdrawals[0];
  return row ? `${row.id}:${row.state}` : "";
}

/** Something on this page is not known yet, so it is read again until it is. Records that could not be read count too: a
 *  payment on its way may be among them. */
export const unknownYet = ({ withdrawals, income }: Pick<CauseV5OrganizerView, "withdrawals" | "income">): boolean =>
  withdrawals[0]?.state === "checking" || income.last?.state === "checking" || !income.recordsAvailable;

/** Whether a card says by itself what became of money that waited to be sent: it does not wait any more, or the card names
 *  why it still does. Records or reports that can't be read say neither, and then an answer keeps its own words. */
const told = (read: boolean, state: string | undefined, can: CauseV5Capability | undefined): boolean =>
  read && (state !== "not_sent" || can?.allowed === false && can.reason !== "unavailable");
export const withdrawalTold = ({ recordsAvailable, withdrawals: [last], can }: CauseV5OrganizerView): boolean => told(recordsAvailable, last?.state, can.send);
export const incomeTold = ({ income: { recordsAvailable, last } }: CauseV5OrganizerView): boolean => told(recordsAvailable, last?.state, last?.again);

/** A photo or share confirm whose answer was lost: read the cause once. News of it is the answer; anything else stays
 *  `checking`, never "nothing was sent". */
export async function readBack(actions: Pick<CauseV5OrganizerActions, "reconcile">, routeId: string, landed: (view: CauseV5OrganizerView) => boolean): Promise<CauseV5ViewResult> {
  const read = await actions.reconcile(routeId).catch(() => null);
  if (read?.ok && landed(read.view)) return read;
  return { ok: false, code: "checking", ...(read?.ok ? { view: read.view } : {}) };
}

export function memoProblem(memo: string, address: string): CauseV5AddressCode | null {
  const value = memo.trim();
  if (!value) return null;
  if (isMuxedAddress(address)) return "memo_with_muxed";
  if (/^0\d+$/.test(value)) return "memo_leading_zero";
  return parseExchangeMemo(value).type === "invalid" ? "memo_invalid" : null;
}

/** What the server can answer, and what only this screen can know. */
export type ScreenProblem = CauseV5ActionCode | "unknown" | "memo_qr_address" | "memo_qr_other";

/** The memo's own QR (the small icon beside Memo). What exchanges put in it is not proven, and a wrong memo sends the
 *  money to someone else, so anything that is not plainly a memo is refused and typed instead. Binance's is a number. */
export function memoFromQr(text: string, exchange: CauseV5Exchange): { memo: string } | { problem: ScreenProblem } {
  const value = text.trim();
  if (isStellarAddress(addressFromQr(value).trim()) || otherNetwork(value)) return { problem: "memo_qr_address" };
  if (!value || (exchange === "binance" ? !/^\d+$/.test(value) : /[^ -~]|:\/\//.test(value))) return { problem: "memo_qr_other" };
  const problem = memoProblem(value, "");
  return problem ? { problem } : { memo: value };
}

const MEMO_CODES = new Set<ScreenProblem>(["memo_required", "memo_invalid", "memo_leading_zero", "memo_with_muxed", "memo_qr_address", "memo_qr_other"]);
export const isMemoCode = (code: ScreenProblem) => MEMO_CODES.has(code);

/** Every code the server or the form can answer, as a sentence. `ex` is `exchangeName`, `address` what was typed. */
export function problemText(t: CauseV5Copy, code: ScreenProblem, ex: string, address = "", practice = false): string {
  switch (code) {
    case "not_stellar": {
      if (/^\d{1,20}$/.test(address)) return t("This is a memo, not an address. The address in {ex} starts with G: scan the big QR or copy it.", { ex });
      const network = otherNetwork(address);
      return network === "evm" ? t("This is not a Stellar address. It looks like an Ethereum or BNB Chain address. USDC sent there can be lost. In {ex}, choose the Stellar network.", { ex })
        : network === "tron" ? t("This is not a Stellar address. It looks like a Tron address. USDC sent there can be lost. In {ex}, choose the Stellar network.", { ex })
          : t("This is not a full Stellar address. It starts with G and has 56 characters. Copy it again from {ex}.", { ex });
    }
    case "no_account": return practice ? t("There is no account at this address on Stellar Testnet. An address from a real exchange works on Mainnet only.")
      : t("There is no account at this address on Stellar yet, so it can't receive USDC. Copy the address from the USDC deposit page in {ex}.", { ex });
    case "no_trustline": return practice ? t("This account isn't set up to hold USDC on Stellar Testnet. Use another Testnet address.")
      : t("This account isn't set up to hold USDC. Copy the address from the USDC deposit page in {ex}.", { ex });
    case "memo_qr_address": return t("This is the address QR, not the memo. Tap the small QR icon beside Memo in {ex} and scan that one.", { ex });
    case "memo_qr_other": return t("This QR doesn't hold a memo. Type what you see beside Memo in {ex}.", { ex });
    case "unauthorized": return t("This Stellar address can't receive USDC. Copy the address from the USDC deposit page in {ex}.", { ex });
    case "own_wallet": return t("This is a Salapi wallet, not an exchange address. Copy the address from the USDC deposit page in {ex}.", { ex });
    case "memo_required": return t("Add the number under the address in {ex}. Without it, {ex} can't tell the money is yours.", { ex });
    case "memo_invalid": return t("This memo is too long for Stellar. Copy it again from {ex}.", { ex });
    case "memo_leading_zero": return t("This memo starts with 0, and a number memo can't. Copy it again from {ex}.", { ex });
    case "memo_with_muxed": return t("This address starts with M, so the memo is already inside it. Leave the memo empty.");
    case "saved_address": return t("The saved address at {ex} can't receive USDC right now. Nothing was sent there. Your Personal wallet can hold this money instead.", { ex });
    case "unavailable": return t("Stellar can't be checked right now. Nothing was sent. Try again in a moment.");
    case "unknown": return t("We lost the connection, so we don't know yet if this worked. Wait a moment, then check this page again.");
    case "expired": return t("This took too long, so nothing was sent. Check it and try again.");
    case "signed_out": return t("Sign in again to continue.");
    case "network_fee": return t("The network fee is too high right now. Nothing was sent. Try again later.");
    case "too_many_reviews": return t("You've already reviewed many transactions this hour. Nothing was sent. Try again later.");
    case "invalid_edit": return t("This can't be saved as it is. Nothing was sent. Check it and try again.");
    case "invalid_photos": return t("These photos could not be used. Choose other ones.");
    case "withdrawal_in_flight": case "checking": return t("A withdrawal is still being checked. Wait until it is done.");
    case "arrival_not_confirmed": case "address_not_confirmed": return t("First confirm that the last withdrawal arrived.");
    case "not_in_personal": return t("Your Personal wallet holds less than this now. Add money there first, or keep it in Personal.");
    case "nothing_to_withdraw": return t("There is nothing to withdraw right now.");
    case "not_owner": return t("Only this cause's organizer can do this.");
    case "passkey_wallet": return t("This isn't available for passkey wallets yet. Nothing was sent or changed.");
    case "frozen": return t("Salapi stopped this cause. Donors can take back what is left. What you already earned can still be moved.");
    case "held": return t(CAUSE_HELD);
    case "hold_unread": return t(CAUSE_HOLD_UNREAD);
    case "under_review": return t("Salapi is checking a report. Withdrawals wait until this is done.");
    case "open_report": return t("Someone reported this cause. You can add photos once Salapi has checked it, or after 23 days at the latest.");
    default: return t("That didn't work, and nothing was sent. Try again in a moment.");
  }
}

export type AmountPlan = {
  /** What leaves the donations, or null while the amount can't be used. */
  gross: bigint | null;
  /** What reaches the exchange for `gross`. */
  arrive: bigint;
  problem: "empty" | "too_small" | "too_much" | null;
};

/** The rule's limits as people read them: what reaches the exchange, in whole cents (`max` rounds down). */
export function arrivalLimits(rule: Extract<CauseV5WithdrawRule, { kind: "range" }>, feeBps: number) {
  const min = withdrawSplit(BigInt(rule.minUnits), feeBps).toCause;
  const max = withdrawSplit(BigInt(rule.maxUnits), feeBps).toCause;
  const maxCents = max - max % USDC_UNITS_PER_CENT;
  const half = max / 2n - (max / 2n) % USDC_UNITS_PER_CENT;
  // Limits compare in gross, as the contract does: the arrival steps back by a unit or two where a fee steps up.
  return { min, max, maxCents, half: half > 0n && grossForArrival(half, feeBps) >= BigInt(rule.minUnits) ? half : null, onlyAll: rule.minUnits === rule.maxUnits };
}

/** A typed arrival ("50") as the gross to take out. Typing the "All" amount takes the whole pool, so no cent is stranded. */
export function amountPlan(text: string, rule: Extract<CauseV5WithdrawRule, { kind: "range" }>, feeBps: number): AmountPlan {
  const limits = arrivalLimits(rule, feeBps);
  const all = { gross: BigInt(rule.maxUnits), arrive: limits.max, problem: null };
  if (limits.onlyAll) return all;
  const typed = usdTextToUsdcUnits(text);
  if (typed === null) return { gross: null, arrive: 0n, problem: "empty" };
  if (typed > limits.maxCents) return { gross: null, arrive: typed, problem: "too_much" };
  if (typed === limits.maxCents) return all;
  const gross = grossForArrival(typed, feeBps);
  if (gross < BigInt(rule.minUnits)) return { gross: null, arrive: typed, problem: "too_small" };
  return { gross, arrive: withdrawSplit(gross, feeBps).toCause, problem: null };
}

/** What reached the exchange, or is on its way there, after `since` (the last proof). Never a withdrawal that failed. */
export function arrivedSince(withdrawals: CauseV5Withdrawal[], since: number | null): bigint {
  return withdrawals.reduce((sum, row) => (row.state === "sent" || row.state === "arrived") && row.at > (since ?? 0) ? sum + BigInt(row.arriveUnits) : sum, 0n);
}

/**
 * The server answers what the contract allows; the page points at what to do next. A withdrawal that arrived ticks step 1
 * although more may be left, and photos wait until money really reached the exchange.
 */
export function shownSteps(view: CauseV5OrganizerView): CauseV5OrganizerView["steps"] {
  const newest = view.withdrawals[0]?.state;
  const moving = newest === "checking" || newest === "not_sent" || newest === "sent";
  const nothingOut = view.recordsAvailable && arrivedSince(view.withdrawals, null) === 0n;
  const proof = view.steps.proof === "open" && nothingOut ? "locked" : view.steps.proof;
  return { ...view.steps, proof, withdraw: view.steps.withdraw === "open" && proof !== "locked" && !moving ? "done" : view.steps.withdraw };
}

/** The first withdrawal that already went to another address than `address`: a new address starts over with $15.00. */
export function earlierFirst(view: CauseV5OrganizerView, address: string): CauseV5Withdrawal | null {
  return view.withdrawals.find(row => row.first && (row.state === "sent" || row.state === "arrived") && row.address !== address.trim()) ?? null;
}
