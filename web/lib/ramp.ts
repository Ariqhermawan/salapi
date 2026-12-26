// Add money and Withdraw with local money through a partner, today the Stellar test anchor (Ariq, 24 Dec 2026). Testnet
// only: the USDC side is a real Testnet transaction, the bank or e-wallet side is simulated by the test anchor, and every
// screen says so. Shared by the server (lib/server/rampOrders.ts) and the screens.

export const RAMP_CURRENCIES = ["IDR", "PHP", "VND", "USD", "EUR", "SGD"] as const;
export type RampCurrency = (typeof RAMP_CURRENCIES)[number];
export type RampKind = "deposit" | "withdraw";
/** The partner's name on every screen. A name, not translated. */
export const RAMP_PARTNER_NAME = "Stellar test anchor";

/** Ways to pay or be paid. On Testnet the choice is only remembered with the order: the test anchor charges and pays nobody. */
export const RAMP_METHODS: Record<RampKind, Record<RampCurrency, readonly string[]>> = {
  deposit: { IDR: ["qris", "bank", "card"], PHP: ["qrph", "gcash", "bank", "card"], VND: ["vietqr", "card"],
    USD: ["card", "bank"], EUR: ["card", "sepa"], SGD: ["card", "bank"] },
  withdraw: { IDR: ["bank", "ewallet"], PHP: ["bank", "ewallet"], VND: ["bank"], USD: ["bank"], EUR: ["sepa"], SGD: ["bank"] },
};

/** The test anchor takes orders of 1 to 10 US dollars. */
export const RAMP_MIN_CENTS = 100n;
export const RAMP_MAX_CENTS = 1000n;
/** Its fee, only for the estimate before an order exists. An order shows the fee the partner answered. */
export const RAMP_FEE_PERCENT = 10n;

/**
 * deposit:  started (saved, the partner is being asked) > processing (the partner has the simulated payment) > done
 *           (the USDC is in the wallet, read from Stellar).
 * withdraw: review (the partner's exact figures, waiting for approval) > sending (approved, its hash saved, not yet
 *           seen on Stellar) > sent (landed, the partner is paying out) > done.
 * Ends without money moving: cancelled, expired. `failed`: the partner refused, or a payment that never landed. A withdrawal
 * can also fail after its USDC landed at the partner, or be paid out for a part only; it then shows its transaction, and
 * `returned` says whether the USDC came back.
 */
export type RampStage = "started" | "processing" | "review" | "sending" | "sent" | "done" | "cancelled" | "expired" | "failed";
export const RAMP_OPEN_STAGES: readonly RampStage[] = ["started", "processing", "review", "sending", "sent"];

/** Amounts are units with seven decimals in a string (one US dollar or one USDC is "10000000"), never a float. */
export type RampOrder = {
  id: string;
  kind: RampKind;
  stage: RampStage;
  currency: RampCurrency;
  method: string;
  /** What goes in: US dollars paid (deposit) or USDC sent (withdraw). */
  payUnits: string;
  /** The partner's fee and what comes out: null until the partner answered. For a finished deposit, `getUnits` is what Stellar shows. */
  feeUnits: string | null;
  getUnits: string | null;
  partnerOrderId: string | null;
  /** The Stellar transaction: the USDC that arrived, or the USDC that was sent. */
  transactionHash: string | null;
  createdAt: string;
  completedAt: string | null;
  /** withdraw in review: the approval must come before this time. */
  payBy: string | null;
  /** Only for a withdrawal that failed after its USDC left: what Stellar shows came back, which can be less than was sent.
   *  Null: the partner was asked and speaks of no return. `unknown`: nobody asked or could say, so ask again. Only
   *  GET /api/ramp/orders/<id> asks. */
  returned?: { units: string; transactionHash: string } | "unknown" | null;
};

/** Reasons a screen puts in words (lib/i18n/ramp.ts). */
export type RampProblem = "off" | "signin" | "amount" | "method" | "trustline" | "balance" | "fee" | "passkey" | "open_order"
  | "daily_limit" | "partner" | "expired" | "changed" | "unknown" | "unavailable";
/**
 * `order` comes with `open_order` (the one that is still open), `changed` (its real figures), `unknown` (watch it) and
 * `expired` (it ended). Its `stage` says what really happened, so a screen picks its words from that:
 *   `expired`             stage expired (too late), cancelled (given up or replaced on another device) or failed. Without an
 *                         order this person has none with that id
 *   cancelRampOrder       `ok` with an order that is over: cancelled, here or elsewhere, or expired, failed, done.
 *                         `open_order` when it goes on: stage sending or sent (approved already, so its money is on its
 *                         way), or a deposit the partner already has (started or processing)
 */
export type RampResult = { ok: true; order: RampOrder } | { ok: false; problem: RampProblem; order?: RampOrder };

/**
 * What startRampDeposit and prepareRampWithdraw (app/ramp-actions.ts) take, both answering a RampResult:
 *   startRampDeposit({ currency, method, cents, requestId })      prepareRampWithdraw({ currency, method, cents, requestId })
 *
 * `requestId` is a new crypto.randomUUID() for every order the person asks for, made before the call. It becomes the order's
 * own `id`, so one id never makes two orders: asked again with it, both answer `ok` with that same order, at whatever stage
 * it is by then: `review`, still `started` (watch it), or an ended one. Once an answer did arrive, the next order needs a
 * new id. Anything but a UUID answers `unavailable`.
 *
 * When the answer got lost: GET /api/ramp/orders/<requestId>
 *   200 { ok: true, order }               this request made exactly this order
 *   404 { ok: false, code: "not_found" }  nothing is saved for it. It may still be on its way to the server, so trying again
 *                                         with the SAME id is always safe
 *   any other answer                      nobody can say yet: ask again
 */
export type RampRequest = { currency: string; method: string; /** US cents, "250". */ cents: string; requestId: string };
