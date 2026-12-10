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
 *  answers at once, as the amount field does while it has focus. */
export default function MoneyFlow({ value, animated = true }: { value: string; animated?: boolean }) {
  const parts = moneyFlowParts(value);
  // ponytail: a figure NumberFlow would print differently ("007", "Loading…") stays plain text and does not roll.
  if (!parts) return <span className={styles.money}>{value}</span>;
  // NumberFlow formats the decimal string exactly; it parses it to a float only for the roll's direction (up or down).
  // Rounding to a float keeps the order of two figures, so that direction is never reversed, and nothing is computed.
  // role and aria-label repeat what NumberFlow gives assistive tech through ElementInternals, as plain attributes, so
  // every browser and the E2E tests read the whole figure (its shadow DOM holds 0-9 for each rolling digit).
  return <NumberFlow className={`${styles.money} ${styles.flow}`} role="img" aria-label={value} value={parts.value}
    locales={parts.locale} format={parts.format} prefix={parts.prefix} suffix={parts.suffix} animated={animated} />;
}
