"use client";

// Port of src/components/AmountCard.tsx, AmountField.tsx and Money.tsx: the big amount with four quick amounts.
// The digits roll when a quick amount changes the figure (DESIGN.md, "Money moves"); the input stays the one
// value that is read and edited. Amounts here are display strings only; callers convert them exactly.
import { createContext, useContext, useRef, useState, type CSSProperties, type ReactNode } from "react";
import styles from "./AmountCard.module.css";

/** True while the amount field has focus. Typing answers at once, so nothing rolls while it is true. */
const Typing = createContext(false);
const DIGIT = /\d/;
const magnitude = (value: string) => {
  const [whole = "0", fraction = ""] = value.replace(/[^\d.]/g, "").split(".");
  return { whole: whole.replace(/^0+(?=\d)/, ""), fraction };
};
/** -1, 0 or 1, compared as decimal strings so no float is involved. */
function compare(a: string, b: string) {
  const x = magnitude(a), y = magnitude(b);
  if (x.whole.length !== y.whole.length) return x.whole.length > y.whole.length ? 1 : -1;
  const width = Math.max(x.fraction.length, y.fraction.length);
  const left = x.whole + x.fraction.padEnd(width, "0"), right = y.whole + y.fraction.padEnd(width, "0");
  return left === right ? 0 : left > right ? 1 : -1;
}

/** An amount whose changed digits roll: up when it grew, down when it shrank. Nothing plays on first sight. */
export function Money({ value }: { value: string }) {
  const [state, setState] = useState({ cur: value, prev: null as string | null });
  if (state.cur !== value) setState({ cur: value, prev: state.cur });
  const { cur, prev } = state;
  const dir = prev !== null && compare(cur, prev) < 0 ? "down" : "up";
  let moved = 0;
  return <span className={styles.money} data-dir={dir}>
    {[...cur].map((ch, i) => {
      const right = cur.length - 1 - i;
      if (!DIGIT.test(ch)) return <span key={`t${right}`}>{ch}</span>;
      const was = prev === null ? ch : prev[prev.length - 1 - right];
      if (prev === null || was === ch) return <span key={`d${right}`} className={styles.digit}>{ch}</span>;
      const old = was !== undefined && DIGIT.test(was) ? was : "";
      return <span key={`d${right}:${prev}>${ch}`} className={styles.digit} data-prev={old} style={{ "--i": moved++ } as CSSProperties}><span>{ch}</span></span>;
    })}
  </span>;
}

/** A figure worked out from the amount (≈ XLM). It rolls with the amount and stands still while typing. */
export function Equivalent({ value }: { value: string }) {
  return useContext(Typing) ? <>{value}</> : <Money value={value} />;
}

/** "Lets 5. through": an in-progress amount, up to six digits and two decimals (src/lib/money.ts isAmountDraft). */
export function isAmountDraft(text: string) {
  return /^\d{0,6}(\.\d{0,2})?$/.test(text);
}

export type AmountPreset = { label: string; text: string; off?: boolean };

type Props = {
  id: string;
  label: string;
  /** The card's region name, when it should differ from the field's label. */
  regionLabel?: string;
  text: string;
  onChange: (text: string) => void;
  presets: AmountPreset[];
  presetsLabel: string;
  sub?: ReactNode;
  invalid?: boolean;
  off?: boolean;
  /** The amount field's own validation: the default lets through what isAmountDraft allows. */
  accept?: (text: string) => boolean;
};

export default function AmountCard({ id, label, regionLabel, text, onChange, presets, presetsLabel, sub, invalid, off, accept = isAmountDraft }: Props) {
  const [typing, setTyping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return <Typing.Provider value={typing}>
    <section className={styles.card} aria-label={regionLabel ?? label} data-off={off || undefined} inert={off || undefined}>
      <label htmlFor={id} className={styles.label}>{label}</label>
      <div className={styles.figure} data-amount-row="" onClick={event => { if (event.target !== input.current) input.current?.focus(); }}>
        <span className={styles.dollar} aria-hidden>$</span>
        <span className={styles.field} data-rolling={!typing || undefined}>
          <input ref={input} id={id} className={styles.input} inputMode="decimal" autoComplete="off" value={text} placeholder="0"
            aria-invalid={invalid || undefined} disabled={off} style={{ width: `${Math.max(1, text.length)}ch` }}
            onChange={event => { if (accept(event.target.value)) onChange(event.target.value); }}
            onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
          {!typing ? <span className={styles.roll} data-empty={text === "" || undefined} aria-hidden><Money value={text || "0"} /></span> : null}
        </span>
      </div>
      {sub ? <div className={styles.sub}>{sub}</div> : null}
      <div className={styles.presets} role="group" aria-label={presetsLabel}>
        {presets.map(preset => <button key={preset.label} type="button" className={styles.preset} aria-pressed={text === preset.text}
          disabled={off || preset.off} onClick={() => onChange(preset.text)}>{preset.label}</button>)}
      </div>
    </section>
  </Typing.Provider>;
}
