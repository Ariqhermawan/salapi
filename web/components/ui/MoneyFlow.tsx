"use client";

// A money figure whose changed digits roll: @number-flow/react, in place of the source Money roll (owner decision 11,
// 10 Dec 2026, a deliberate deviation from DESIGN.md "Money moves"; docs/product/plan-v42.md). Only real changes move
// (§3 "only real changes"): NumberFlow sets its first value without animation, so nothing plays on first sight or when
// data first arrives, and later it animates only when the figure's text changes. Reduced motion shows the new figure
// at once (NumberFlow's respectMotionPreference). One module so the VM unit tests can stub it.
import NumberFlow from "@number-flow/react";
import { moneyFlowParts } from "@/lib/ui/money-flow";
import styles from "./MoneyFlow.module.css";

/** `value` is the text the app's formatter printed; it is shown exactly so (lib/ui/money-flow.ts). `animated={false}`
 *  answers at once, as the amount field does while it has focus. `checking`: a balance being read again after a money
 *  write (useOwnedAccountRead `checking`), drawn dimmed and busy, never as the confirmed figure; the new one then rolls.
 *  `point`: a point groups thousands though no "Rp" or "₫" is in the text (an amount field in rupiah or dong).
 *  `arrived={false}`: not come into view yet, drawn at zero and never spoken so; turned true, the figure rolls up to itself. Only
 *  the cause popup's figures do (Ariq, 27 Dec 2026, over decision 11's "only real changes"). */
export default function MoneyFlow({ value, animated = true, checking = false, point = false, arrived = true }: { value: string; animated?: boolean; checking?: boolean; point?: boolean; arrived?: boolean }) {
  const parts = moneyFlowParts(value, point);
  const mark = checking ? { "data-checking": "", "aria-busy": true } : {};
  // ponytail: a figure NumberFlow would print differently ("007", "Loading…") stays plain text and does not roll.
  if (!parts) return <span className={styles.money} {...mark}>{value}</span>;
  // NumberFlow formats the decimal string exactly; it parses it to a float only for the roll's direction (up or down).
  // Rounding to a float keeps the order of two figures, so that direction is never reversed, and nothing is computed.
  // role and aria-label repeat what NumberFlow gives assistive tech through ElementInternals, as plain attributes, so
  // every browser and the E2E tests read the whole figure (its shadow DOM holds 0-9 for each rolling digit).
  return <NumberFlow className={`${styles.money} ${styles.flow}`} role="img" aria-label={value} value={arrived ? parts.value : "0"}
    locales={parts.locale} format={parts.format} prefix={parts.prefix} suffix={parts.suffix} animated={animated} {...mark} />;
}

/** Stands in for the figure when a line is translated: `t("Salapi balance · {balance}", { balance: MONEY_SLOT })`. */
export const MONEY_SLOT = "⁣";

/** A translated line with one money figure in it: the words stay text and only the figure rolls, as Home's balance card
 *  does, so a balance that changes while the screen is open moves the same way everywhere (owner, 16 Dec 2026). */
export function MoneyLine({ line, value, checking = false, arrived = true }: { line: string; value: string; checking?: boolean; arrived?: boolean }) {
  const at = line.indexOf(MONEY_SLOT);
  if (at < 0) return <>{line}</>;
  return <>{line.slice(0, at)}<MoneyFlow value={value} checking={checking} arrived={arrived} />{line.slice(at + MONEY_SLOT.length)}</>;
}
