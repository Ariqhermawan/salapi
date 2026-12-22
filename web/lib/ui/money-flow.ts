/**
 * The adapter behind components/ui/MoneyFlow.tsx (owner decision 11, 10 Dec 2026: @number-flow/react in place of the
 * source Money roll). The app's formatters stay the one source of every money figure ("$1,234.56", "≈ ₱5,598.88",
 * "≈ Rp 1.234.567", "≈ 1.234.567 ₫", "< 0.01", a typed "12.5"). This splits such a figure into the exact decimal string
 * plus the prefix, suffix, locale and Intl options that print the same text again, character for character, so a
 * golden text never changes. Display only: no amount here is converted, rounded or compared as a float.
 */

export type MoneyFlowParts = {
  prefix: string;
  /** The figure as an exact decimal string ("1234.56"), never a float. */
  value: `${number}`;
  suffix: string;
  locale: string;
  format: { minimumFractionDigits: number; maximumFractionDigits: number; useGrouping: boolean };
};

/** Grouping comma and decimal point (en, tl), or grouping point and decimal comma (id, vi): the app's four locales. */
const COMMA = { locale: "en-US", group: ",", decimal: "." };
const POINT = { locale: "id-ID", group: ".", decimal: "," };

/**
 * The parts NumberFlow formats back to `text`, or null when it would not print exactly `text` (no number or more than
 * one, a leading zero such as "007"): the caller then shows the text as it is. A draft's lone point ("5.", ".5") is
 * kept as a suffix or prefix, so it prints as typed.
 * "Rp 1.234" and "1.234 ₫" read the point as grouping, and so does `point` (a field whose sign stands beside it); any
 * other single point is a decimal point.
 */
export function moneyFlowParts(text: string, point = false): MoneyFlowParts | null {
  const runs = text.match(/\d+(?:[.,]\d+)*/g);
  if (!runs || runs.length !== 1) return null;
  const [run] = runs;
  const at = text.indexOf(run);
  const prefix = text.slice(0, at), suffix = text.slice(at + run.length);
  const order = point || /Rp|₫/.test(prefix + suffix) ? [POINT, COMMA] : [COMMA, POINT];
  for (const { locale, group, decimal } of order) {
    const [whole, fraction = "", extra] = run.split(decimal);
    if (extra !== undefined || fraction.includes(group)) continue;
    const digits = whole.split(group).join("");
    const value = (fraction ? `${digits}.${fraction}` : digits) as `${number}`;
    const format = {
      minimumFractionDigits: fraction.length, maximumFractionDigits: fraction.length, useGrouping: whole.includes(group),
    };
    // Proof by printing: the same Intl call NumberFlow makes must give back the very run, or the figure stays text.
    // A string value is formatted exactly (Intl.NumberFormat v3); where a browser turns it into a float first, any
    // digit that changes fails this check, so the text is still never different.
    if (new Intl.NumberFormat(locale, format).format(value) === run) return { prefix, value, suffix, locale, format };
  }
  return null;
}
