"use client";

// Port of src/components/AmountCard.tsx and AmountField.tsx: the big amount with four quick amounts. The figure rolls
// when a quick amount changes it (MoneyFlow, @number-flow/react: owner decision 11, 10 Dec 2026); the input stays the
// one value that is read and edited. Amounts here are display strings only; callers convert them exactly.
import { createContext, useContext, useRef, useState, type CSSProperties, type ReactNode } from "react";
import AmountTapArea from "@/components/ui/AmountTapArea";
import MoneyFlow from "@/components/ui/MoneyFlow";
import type { LocalCurrency } from "@/lib/local-amount";
import { amountGo, amountInput } from "@/lib/ui/amount-input";
import styles from "./AmountCard.module.css";

/** True while the amount field has focus. Typing answers at once, so nothing rolls while it is true. */
const Typing = createContext(false);

/** A figure worked out from the amount (≈ XLM). It rolls with the amount and answers at once while typing. */
export function Equivalent({ value, typing }: { value: string; /** The field's focus, outside an AmountCard. */ typing?: boolean }) {
  const inCard = useContext(Typing);
  return <MoneyFlow value={value} animated={!(typing ?? inCard)} />;
}

/** "Lets 5. through": an in-progress amount, up to six digits and two decimals (src/lib/money.ts isAmountDraft). */
export function isAmountDraft(text: string) {
  return /^\d{0,6}(\.\d{0,2})?$/.test(text);
}

export type AmountPreset = { label: string; text: string; off?: boolean };

type Props = {
  id: string;
  /** Text, or a line with a figure in it that rolls (MoneyLine): then `regionLabel` names the card. */
  label: ReactNode;
  /** The card's region name, when it should differ from the field's label. */
  regionLabel?: string;
  text: string;
  onChange: (text: string) => void;
  presets: AmountPreset[];
  presetsLabel: string;
  sub?: ReactNode;
  invalid?: boolean;
  off?: boolean;
  /** Not to be changed for now, drawn as before. */
  still?: boolean;
  /** The amount field's own validation: the default lets through what isAmountDraft allows. */
  accept?: (text: string) => boolean;
  /** The most decimals this field keeps. */
  decimals?: number;
  /** The currency sign before the figure: "$" unless the screen types in another currency (K10). */
  symbol?: string;
  /** The local currency being typed, which groups the digits; null for dollars. */
  local?: LocalCurrency | null;
  /** The amount is still the one the screen suggested, not the person's: typing replaces it (AmountTapArea). */
  suggested?: boolean;
  /** What the screen's review button does, for Enter in the field (amountGo); null while that button is off. */
  onGo?: (() => void) | null;
};

export default function AmountCard({ id, label, regionLabel, text, onChange, presets, presetsLabel, sub, invalid, off, still, accept = isAmountDraft, decimals, symbol = "$", local = null, suggested, onGo }: Props) {
  const [typing, setTyping] = useState(false);
  const figure = amountInput(text, local, next => { if (accept(next)) onChange(next); }, decimals);
  const input = useRef<HTMLInputElement>(null);
  // Dollars keep their size up to "1234.56"; a longer figure (Max in USDC has seven decimals) shrinks to its row too.
  const long = !local && text.length > 7 ? { "data-local": "", style: { "--n": figure.wide } as CSSProperties } : {};
  return <Typing.Provider value={typing}>
    <section className={styles.card} aria-label={regionLabel ?? (typeof label === "string" ? label : undefined)} data-off={off || undefined} inert={off || still || undefined}>
      <label htmlFor={id} className={styles.label}>{label}</label>
      <AmountTapArea className={styles.figure} suggested={suggested} data-amount-row="" {...figure.row} {...long}>
        <span className={styles.dollar} aria-hidden>{symbol}</span>
        <span className={styles.field} data-rolling={!typing || undefined}>
          <input ref={input} id={id} className={styles.input} inputMode="decimal" autoComplete="off" placeholder="0"
            aria-invalid={invalid || undefined} disabled={off} {...figure.field} {...onGo === undefined ? {} : amountGo(onGo)}
            onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
          {!typing ? <span className={styles.roll} data-empty={text === "" || undefined} aria-hidden><MoneyFlow value={figure.shown || "0"} point={figure.point} /></span> : null}
        </span>
      </AmountTapArea>
      {sub ? <div className={styles.sub}>{sub}</div> : null}
      <div className={styles.presets} role="group" aria-label={presetsLabel} data-local={local ? "" : undefined}>
        {presets.map(preset => <button key={preset.label} type="button" className={styles.preset} aria-pressed={text === preset.text}
          disabled={preset.off} onClick={() => onChange(preset.text)}>{preset.label}</button>)}
      </div>
    </section>
  </Typing.Provider>;
}
