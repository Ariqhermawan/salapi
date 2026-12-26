// How the screens of Add money and Withdraw read an order (lib/ramp.ts): the figures, the stages and the words. Pure, so
// scripts/provider-demo-flow.test.mts holds it. Money is bigint units; the local figures are estimates, always "≈".
import type { Locale } from "./i18n/config";
import type { RampText } from "./i18n/ramp.ts";
import { localTextToUsd, minorText, QUICK_LOCAL, type LocalCurrency } from "./local-amount.ts";
import type { MarketPriceResult } from "./market-prices.ts";
import { RAMP_CURRENCIES, RAMP_FEE_PERCENT, RAMP_MAX_CENTS, RAMP_OPEN_STAGES, type RampCurrency, type RampKind, type RampOrder, type RampStage } from "./ramp.ts";
import { formatLocalText, formatUsdcExact, usdcUnitsToLocalText, usdTextToCents } from "./usdc-money.ts";

const LOCAL: Record<RampCurrency, LocalCurrency | null> = { IDR: "id", PHP: "tl", VND: "vi", USD: null, EUR: "eur", SGD: "sgd" };
/** What the app's money helpers call this currency; null for US dollars, which need no rate. */
export const rampLocal = (currency: RampCurrency): LocalCurrency | null => LOCAL[currency];

/** The person's own currency first (by their language), then the usual order. */
export function rampCurrencyOrder(locale: Locale | undefined): RampCurrency[] {
  const own = RAMP_CURRENCIES.find(currency => LOCAL[currency] === (locale === "en" ? null : locale ?? null)) ?? "USD";
  return [own, ...RAMP_CURRENCIES.filter(currency => currency !== own)];
}

export const rampCurrencyOf = (value: string | undefined): RampCurrency | null =>
  RAMP_CURRENCIES.find(currency => currency === value?.toUpperCase()) ?? null;

/** Quick amounts between 1 and 10 dollars, as they are typed. */
export const RAMP_PRESETS: Record<RampCurrency, readonly { text: string; label: string }[]> = {
  IDR: [{ text: "20000", label: "Rp 20k" }, { text: "50000", label: "Rp 50k" }, { text: "100000", label: "Rp 100k" }, { text: "150000", label: "Rp 150k" }],
  PHP: [{ text: "100", label: "₱100" }, { text: "200", label: "₱200" }, { text: "300", label: "₱300" }, { text: "500", label: "₱500" }],
  VND: [{ text: "50000", label: "50k ₫" }, { text: "100000", label: "100k ₫" }, { text: "150000", label: "150k ₫" }, { text: "250000", label: "250k ₫" }],
  USD: [{ text: "2", label: "$2" }, { text: "3", label: "$3" }, { text: "5", label: "$5" }, { text: "10", label: "$10" }],
  EUR: QUICK_LOCAL.eur, SGD: QUICK_LOCAL.sgd,
};
/** The same as they are labelled: "Rp 50rb" is Indonesian. */
export const rampPresets = (currency: RampCurrency, locale: Locale | undefined) => currency === "IDR" && locale === "id"
  ? RAMP_PRESETS.IDR.map(({ text, label }) => ({ text, label: label.replace("k", "rb") })) : [...RAMP_PRESETS[currency]];

const CENT = 100_000n;
/** The fee and what is left of these cents, as the partner counts them before it has answered. */
export function rampEstimate(cents: bigint): { feeUnits: bigint; getUnits: bigint } {
  const fee = cents * RAMP_FEE_PERCENT / 100n;
  return { feeUnits: fee * CENT, getUnits: (cents - fee) * CENT };
}

/** The most USDC one order brings. */
export const RAMP_MOST_UNITS = rampEstimate(RAMP_MAX_CENTS).getUnits;

/** The first quick amount that brings these USDC units once the fee is off, or the largest, not `enough`, when none does.
 *  Null while no rate says what a local amount brings. */
export function rampPresetFor(currency: RampCurrency, units: bigint, prices: MarketPriceResult, now = Date.now()): { text: string; enough: boolean } | null {
  const local = LOCAL[currency];
  const amounts = RAMP_PRESETS[currency].flatMap(({ text }) => {
    const cents = usdTextToCents(local ? localTextToUsd(text, prices, local, now) : text);
    return cents !== null && cents <= RAMP_MAX_CENTS ? [{ text, get: rampEstimate(cents).getUnits }] : [];
  });
  const pick = amounts.find(({ get }) => get >= units) ?? amounts.at(-1);
  return pick ? { text: pick.text, enough: pick.get >= units } : null;
}

/** An order keeps dollars to the cent, and a cent is Rp 178: an estimate is rounded to a step above that, in the smallest
 *  unit shown, so an amount typed as Rp 50.000 does not read Rp 49.950 afterwards. */
const STEP: Record<LocalCurrency, bigint> = { id: 500n, vi: 500n, tl: 100n, sgd: 5n, eur: 1n };

/** A figure without its currency sign, for a box that names the currency beside it. */
const bare = (text: string) => text.replace(/^[^\d]+|[^\d]+$/g, "");

/** These dollar units in one currency, "≈ 50.000" for rupiah and "2.81" for dollars. Null while no rate is known. */
export function rampFigure(units: bigint | string, currency: RampCurrency, prices: MarketPriceResult, nowMs?: number): string | null {
  const local = LOCAL[currency];
  if (!local) return bare(formatUsdcExact(units));
  const text = usdcUnitsToLocalText(units, prices, local, nowMs);
  if (text === null) return null;
  const step = STEP[local], minor = BigInt(text.replace(".", "")), decimals = text.split(".")[1]?.length ?? 0;
  const near = minor < step ? minor : (minor + step / 2n) / step * step;
  return `≈ ${bare(formatLocalText(minorText(near, decimals), local))}`;
}
/** A typed local amount without its sign, "50.000". */
export const rampTyped = (text: string, local: LocalCurrency): string => bare(formatLocalText(text.replace(/\.$/, "") || "0", local));
/** USDC or dollar units without a sign, every unit shown. */
export const rampExact = (units: bigint | string): string => bare(formatUsdcExact(units));

export const isRampOpen = (stage: RampStage) => RAMP_OPEN_STAGES.includes(stage);

export type RampLook = "idle" | "wait" | "done" | "fail";
export type RampView = {
  look: RampLook;
  /** The step going on now; past the last one when all are done. */
  steps: readonly RampText[]; at: number;
  title: RampText; line: RampText;
  /** What is happening now, or what to do next. */
  call: { title: RampText; body: RampText } | null;
};

const STEPS: Record<RampKind, readonly RampText[]> = { deposit: ["Created", "Processed", "Arrived"], withdraw: ["Approve", "Sent", "Paid out"] };
const ENDED: Partial<Record<RampStage, RampText>> = { cancelled: "This order was cancelled", expired: "This order has expired" };

/** The USDC of a failed withdrawal that Stellar shows came back, and whether that is all of it. The partner's own figure can
 *  miss by a few units; a fee it keeps makes it a part, because nobody agreed to one for a return. */
export function rampReturned(order: Pick<RampOrder, "payUnits" | "returned">): { units: string; transactionHash: string; whole: boolean } | null {
  const { payUnits, returned } = order;
  return returned && returned !== "unknown" ? { ...returned, whole: BigInt(payUnits) - BigInt(returned.units) <= 10n } : null;
}

/** Whether an order can still say something new: it runs, or nobody could say yet whether its USDC came back. */
export const isRampUnsettled = (order: Pick<RampOrder, "stage" | "returned">) => isRampOpen(order.stage) || order.returned === "unknown";

/** Everything the status screen says, from the order alone: no timer moves a stage. `line` may name {back} and {sent}. */
export function rampView(order: Pick<RampOrder, "kind" | "stage" | "transactionHash" | "payUnits" | "returned">): RampView {
  const { kind, stage } = order, steps = STEPS[kind], deposit = kind === "deposit";
  const wait = (at: number, title: RampText, line: RampText, now: RampText, body: RampText): RampView => ({ look: "wait", steps, at, title, line, call: { title: now, body } });
  const stays: RampText = "You can close this page. The order keeps going.";
  if (stage === "done") return { look: "done", steps, at: steps.length, call: null,
    title: deposit ? "The money is in your balance" : "Your withdrawal is done",
    line: deposit ? "Ready to donate or send." : "The USDC left your balance. No real bank was paid." };
  if (stage === "review") return { look: "idle", steps, at: 0, title: "Approve this withdrawal?", line: "Nothing has left your balance.", call: null };
  if (stage === "started") return deposit
    ? wait(1, "Your order is being processed", stays, "Asking the partner", "This usually takes a few seconds.")
    : wait(0, "Your withdrawal is being prepared", "Nothing has left your balance.", "Asking the partner", "This usually takes a few seconds.");
  if (stage === "processing") return wait(2, "Your order is being processed", stays, "The partner is sending USDC", "It counts once Stellar shows it in your balance.");
  if (stage === "sending") return wait(1, "Your money is on its way", stays, "Waiting for Stellar", "Do not send it again.");
  if (stage === "sent") return wait(2, "Your money is on its way", stays, "The partner has your USDC", "It is finishing the simulated payout.");
  // A withdrawal shows its transaction only once that landed: the money is out, whatever the partner did next.
  const paid = !deposit && order.transactionHash !== null;
  const back = paid ? rampReturned(order) : null, unknown = paid && order.returned === "unknown";
  if (back?.whole) return { look: "fail", steps, at: 2, title: "Your USDC came back", line: "The partner could not pay it out and sent it back.", call: null };
  if (back) return { look: "fail", steps, at: 2, title: "Only part of your USDC is back", line: "The partner sent back {back} of {sent} USDC.",
    call: { title: "What now?", body: "Salapi gets a daily report of orders like this. Keep the order number and write to us." } };
  return { look: "fail", steps, at: paid ? 2 : deposit ? 1 : 0, title: unknown ? "We are checking this withdrawal" : ENDED[stage] ?? "This order did not finish",
    line: unknown ? "The USDC left, but the payout is not confirmed."
      : paid ? "The USDC left your balance, but the partner did not finish the payout." : "Your balance has not changed.",
    call: unknown ? { title: "Did the USDC come back?", body: "We cannot tell yet. This page keeps checking, or you can write to us." }
      : { title: "What now?", body: paid ? "Salapi gets a daily report of orders like this. Keep the order number and write to us."
      : deposit && stage === "failed" ? "You can start a new one. If USDC still arrives later, you will see it in Activity." : "You can start a new one any time." } };
}

/** How long to wait before the next look: about a second at first, slower once an order takes its time, and slowest for one
 *  that ended and may only still learn that its USDC came back. */
export const rampPollMs = (watchedMs: number, ended = false): number => ended ? 10_000 : watchedMs < 20_000 ? 1_200 : 4_000;

const UNITS = /^\d{1,19}$/, HASH = /^[a-f0-9]{64}$/, STAGES: readonly string[] = [...RAMP_OPEN_STAGES, "done", "cancelled", "expired", "failed"];
/** An order as the server sent it, or null when it does not read as one. */
export function rampOrderFrom(value: unknown): RampOrder | null {
  if (!value || typeof value !== "object") return null;
  const order = value as Record<string, unknown>;
  const text = (key: string) => typeof order[key] === "string";
  const back = order.returned as Record<string, unknown> | "unknown" | null | undefined;
  const maybe = (key: string, pattern?: RegExp) => order[key] === null || typeof order[key] === "string" && (!pattern || pattern.test(order[key]));
  return text("id") && (order.kind === "deposit" || order.kind === "withdraw") && STAGES.includes(order.stage as string)
    && RAMP_CURRENCIES.includes(order.currency as RampCurrency) && text("method") && typeof order.payUnits === "string" && UNITS.test(order.payUnits)
    && maybe("feeUnits", UNITS) && maybe("getUnits", UNITS) && maybe("partnerOrderId") && maybe("transactionHash", HASH)
    && text("createdAt") && maybe("completedAt") && maybe("payBy")
    && (back === undefined || back === null || back === "unknown" || typeof back.units === "string" && UNITS.test(back.units) && typeof back.transactionHash === "string" && HASH.test(back.transactionHash)) ? value as RampOrder : null;
}

export const rampOrderPath = (order: Pick<RampOrder, "id" | "kind">, next?: string | null): string =>
  `/${order.kind === "deposit" ? "topup" : "withdraw"}/order/${encodeURIComponent(order.id)}${next ? `?${new URLSearchParams({ next })}` : ""}`;
