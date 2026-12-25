// K10 (Ariq, 20 Dec 2026 for Send; 22 Dec 2026 for Donate, tips and the Vault): an amount typed in the reader's Currency
// (IDR, PHP or VND) is only a way to type exact dollars. This module is that text: what the field lets through, how it is
// grouped, the USDC cents it makes (lib/usdc-money.ts) and how a link carries it. Nothing here is a float.
// The state around it is lib/ui/useLocalAmount.ts.
import type { Locale } from "./i18n/config.ts";
import type { ExtraCurrency, MarketPriceResult } from "./market-prices.ts";
import { formatLocalText, localTextToUsdcCents, USDC_UNITS_PER_CENT, USDC_UNITS_PER_DOLLAR, usdCentsToText, usdcUnitsToLocalText } from "./usdc-money.ts";

/** The Currency setting, or one of the two currencies that only Add money and Withdraw let you type in. */
export type LocalCurrency = Exclude<Locale, "en"> | ExtraCurrency;
export const isLocalCurrency = (value: unknown): value is LocalCurrency => typeof value === "string" && Object.hasOwn(GROUP, value);

/** The quick amounts while an amount is typed in the Currency setting, with the chip's label. */
export const QUICK_LOCAL: Record<LocalCurrency, readonly { text: string; label: string }[]> = {
  tl: [{ text: "100", label: "₱100" }, { text: "500", label: "₱500" }, { text: "1000", label: "₱1,000" }, { text: "2000", label: "₱2,000" }],
  id: [{ text: "50000", label: "Rp 50k" }, { text: "100000", label: "Rp 100k" }, { text: "200000", label: "Rp 200k" }, { text: "500000", label: "Rp 500k" }],
  vi: [{ text: "50000", label: "50k ₫" }, { text: "100000", label: "100k ₫" }, { text: "200000", label: "200k ₫" }, { text: "500000", label: "500k ₫" }],
  // Typed only on Add money, so these are its amounts (1 to 10 dollars).
  eur: [{ text: "2", label: "€2" }, { text: "3", label: "€3" }, { text: "5", label: "€5" }, { text: "8", label: "€8" }],
  sgd: [{ text: "3", label: "S$3" }, { text: "5", label: "S$5" }, { text: "8", label: "S$8" }, { text: "10", label: "S$10" }],
};
/** What the local amount field lets through while typing: whole rupiah or dong (with the decimal comma that was typed after
 *  them, so the digits that follow it are not read as rupiah), pesos with up to two decimals. */
export const LOCAL_DRAFT: Record<LocalCurrency, RegExp> = { tl: /^\d{0,9}(\.\d{0,2})?$/, id: /^(\d{1,12}\.?)?$/, vi: /^(\d{1,12}\.?)?$/,
  eur: /^\d{0,6}(\.\d{0,2})?$/, sgd: /^\d{0,6}(\.\d{0,2})?$/ };

const GROUP: Record<LocalCurrency, "," | "."> = { tl: ",", id: ".", vi: ".", eur: ",", sgd: "," };
/** "1500000" as the field shows it, "1.500.000" ("1,500.5" in pesos). The text is grouped as it is, never re-written. */
export function groupLocalText(text: string, local: LocalCurrency): string {
  const [whole, ...rest] = text.split(".");
  return [whole.replace(/\B(?=(\d{3})+$)/g, GROUP[local]), ...rest].join(GROUP[local] === "." ? "," : ".");
}
/** The typed text back from the field, without the grouping. */
export const ungroupLocalText = (shown: string, local: LocalCurrency): string => shown.split(GROUP[local]).join("").replace(",", ".");

/**
 * A figure as a person writes it, with either mark, as plain digits and a decimal point; null when it is no figure. The
 * last mark is the decimal mark ("1,50", "1.250,50", "1,250.50") and the marks before it group thousands; the same mark
 * more than once groups ("1,500,000"). "1,000" could be one or a thousand: it is read as 1.00, the reading that never
 * pays more than was meant, and the field shows it at once. In rupiah and dong (`points`) one point groups ("1.500"). With
 * no decimals, what follows the decimal mark is dropped.
 */
function plainAmount(text: string, decimals: number, points: boolean): string | null {
  const [, head, mark, tail] = /^(.*)([.,])(\d*)$/.exec(text) ?? [, text, "", ""];
  const group = /[.,]/.exec(head)?.[0];
  if (group ? !new RegExp(`^\\d{1,3}(\\${group}\\d{3})+$`).test(head) : /\D/.test(head)) return null;
  const whole = head.replace(/\D/g, "");
  if (!mark) return whole;
  if (group === mark || !group && points && mark === "." && tail.length > 2) return tail.length === 3 && (group || whole.length < 4) ? whole + tail : null;
  return decimals ? `${whole}.${tail.slice(0, decimals)}` : tail ? whole : `${whole}.`;
}

/** What the browser says about an edit: where the caret stands after it, its `inputType`, and the text that was typed. */
export type AmountEdit = { caret?: number | null; type?: string; data?: string | null };

/**
 * The one reader of an edit in a money field: `raw`, what the field holds after it, becomes plain digits with a decimal
 * point, or null for an edit that changes nothing. A field shows only plain marks of its own, its grouping and one decimal
 * mark (`shown`), so those are taken off first and only what the person put in is read as they wrote it. A typed comma
 * can never be swallowed, which once made 1,50 into 150.
 */
export function editedAmount(shown: string, raw: string, local: LocalCurrency | null, { caret, type, data }: AmountEdit = {}, decimals = 2): string | null {
  const own = (text: string) => local ? ungroupLocalText(text, local) : text;
  if (type?.startsWith("delete")) return own(raw);
  const points = !!local && GROUP[local] === ".", places = points ? 0 : decimals;
  const end = caret ?? raw.length, tail = raw.slice(end);
  // Where the new text starts: known for typed text, else after what stood before the caret. A selection that was
  // replaced by a paste leaves neither, so all before the caret is read as the person's own.
  const before = shown.endsWith(tail) ? shown.slice(0, shown.length - tail.length) : null;
  const from = type === "insertText" && data && raw.slice(0, end).endsWith(data) ? end - data.length
    : before !== null && raw.slice(0, end).startsWith(before) ? before.length : 0;
  const head = own(raw.slice(0, from)), rest = own(tail), put = raw.slice(from, end).replace(/\s/g, "");
  if (/[.,]/.test(put)) {
    // A second decimal mark, and a point on its own in rupiah or dong, where the field groups by itself.
    if (/\./.test(head + rest) || points && put === ".") return null;
    // A mark typed among the digits: those after it stay only when they fit as its decimals. Else they go and the mark
    // stays, so that what is typed next is not read as more of the whole amount.
    return plainAmount(head + put + (/\d$/.test(put) || rest.length <= places ? rest : ""), places, points);
  }
  return places ? head + put + rest : (head + put + rest).replace(/\..*/, ".");
}

/** The dollars a typed local amount makes, "10.86", exact to the cent; "0.00" for a typed zero, and "" for an empty field
 *  or while no usable CoinGecko rate can say (`freshOnly`: none that is fresh). */
export function localTextToUsd(text: string, prices: MarketPriceResult, local: LocalCurrency, nowMs = Date.now(), freshOnly = false): string {
  // "5." and ".5" on the way to a peso amount read as they will be: 5 and 0.5.
  const value = `${text.startsWith(".") ? "0" : ""}${text}`.replace(/\.$/, "");
  const cents = localTextToUsdcCents(value, prices, local, nowMs, freshOnly);
  return cents !== null ? usdCentsToText(cents) : /^0+(\.0*)?$/.test(value) ? usdCentsToText(0n) : "";
}

/** A count of the smallest units shown as the decimal text of that currency: 862 with two decimals is "8.62". */
export function minorText(minor: bigint, decimals: number): string {
  const digits = minor.toString().padStart(decimals + 1, "0");
  return decimals ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : digits;
}

/** These whole cents as a figure that is never refused when it is typed. A euro cent is worth more than a dollar cent, so
 *  the nearest figure can make one cent too many (`side` -1, a most) or too few (1, a least): then it is one unit further in. */
function typeable(cents: bigint, side: 1n | -1n, prices: MarketPriceResult, local: LocalCurrency, nowMs: number): string | null {
  const text = usdcUnitsToLocalText(cents * USDC_UNITS_PER_CENT, prices, local, nowMs);
  const made = text === null ? null : localTextToUsdcCents(text, prices, local, nowMs);
  if (text === null || made === null || (made - cents) * side >= 0n) return text;
  return minorText(BigInt(text.replace(".", "")) + side, text.split(".")[1]?.length ?? 0);
}

/** "≈ Rp 1.694.714": the most that can be typed for this USDC. */
export function localLimit(units: bigint | string, prices: MarketPriceResult, local: LocalCurrency, nowMs = Date.now()): string | null {
  const text = typeable(BigInt(units) / USDC_UNITS_PER_CENT, -1n, prices, local, nowMs);
  return text === null ? null : `≈ ${formatLocalText(text, local)}`;
}

/** "Rp 18.421": the least to type, which makes $1.00. */
export function localMinimum(prices: MarketPriceResult, local: LocalCurrency, nowMs = Date.now()): string | null {
  const text = typeable(USDC_UNITS_PER_DOLLAR / USDC_UNITS_PER_CENT, 1n, prices, local, nowMs);
  return text === null ? null : formatLocalText(text, local);
}

/** Carried in place of a tag when dollars were chosen over the Currency setting: a field opened from that one starts in USD. */
export const TYPED_USD = "usd";
/** How a link or a kept form carries what was typed, "id-200000", beside the exact dollars it made. The dollars alone are
 *  always a valid amount: whoever does not know this tag reads dollars, never local digits as dollars. */
export const typedTag = (text: string, local: LocalCurrency | null): string | undefined => local && /\d/.test(text) ? `${local}-${text.replace(/\.$/, "")}` : undefined;
export function readTypedTag(value: unknown): { local: LocalCurrency; text: string } | null {
  const match = typeof value === "string" ? /^(tl|id|vi|eur|sgd)-(\d[\d.]*)$/.exec(value) : null;
  const local = match?.[1] as LocalCurrency | undefined;
  return match && local && LOCAL_DRAFT[local].test(match[2]) ? { local, text: match[2] } : null;
}
