"use client";

import { useT } from "@/components/I18nProvider";
import { Equivalent } from "@/components/wallet/AmountCard";
import { localAmountText } from "@/lib/i18n/local-amount";
import { moneySign } from "@/lib/ui/currency";
import type { LocalAmount } from "@/lib/ui/useLocalAmount";
import styles from "./TypeInRow.module.css";

/**
 * Under an amount that can be typed in the Currency setting (K10): what it makes in the other currency and the chip that
 * flips what is typed. Its line is held while the first rate is on its way, so nothing under it moves. Without a usable
 * rate it says so, with a retry, and the chip still leads to dollars. Nothing at all while Currency is USD.
 */
export default function TypeInRow({ typed, units, typing, disabled, onFlip }: {
  typed: LocalAmount; units: bigint | null;
  /** Whether the amount field has focus, for a screen that does not use AmountCard. */ typing?: boolean;
  disabled?: boolean; onFlip: () => void;
}) {
  const { locale } = useT();
  if (!typed.local && !typed.offered) return null;
  const equivalent = typed.equivalent(units);
  const waiting = typed.needsRate && (typed.text !== "" || !typed.loading);
  return <span className={styles.row} data-testid="type-in-row">
    {waiting ? <span className={styles.recovery} role="status">
      <span>{localAmountText(locale, typed.loading ? "Loading the CoinGecko quote…" : "A fresh CoinGecko quote is unavailable.")}</span>
      {!typed.loading ? <button type="button" onClick={() => void typed.refresh(true)}>{localAmountText(locale, "Refresh quote")}</button> : null}
    </span> : equivalent ? <span><Equivalent value={equivalent} typing={typing} /></span> : null}
    {typed.local || typed.rate ? <button type="button" className={styles.chip} disabled={disabled} onClick={onFlip}>
      {localAmountText(locale, "Type in {currency}", moneySign(typed.local ? "en" : typed.offered ?? "en").code)}</button> : null}
  </span>;
}
