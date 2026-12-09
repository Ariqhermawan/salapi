"use client";

// Port of src/components/AmountCard.tsx, AmountField.tsx and Money.tsx: the big amount with four quick amounts.
// The digits roll when a quick amount changes the figure (DESIGN.md, "Money moves"); the input stays the one
// value that is read and edited. Amounts here are display strings only; callers convert them exactly.
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import AmountTapArea from "@/components/ui/AmountTapArea";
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

/** The longest roll: the last digit's 30 ms stagger plus digitIn's 420 ms (AmountCard.module.css), with some slack. */
const settleMs = (moved: number) => 470 + 30 * Math.max(0, moved - 1);

/** An amount whose changed digits roll: up when it grew, down when it shrank. Nothing plays on first sight. A still
 *  figure is one text node, so a screen reader reads "118.45" and not digit by digit; it splits only while it rolls. */
export function Money({ value }: { value: string }) {
  const [state, setState] = useState({ cur: value, prev: null as string | null });
  if (state.cur !== value) setState({ cur: value, prev: state.cur });
  const { cur, prev } = state;
  const moves = prev === null ? 0 : [...cur].filter((ch, i) => DIGIT.test(ch) && prev[prev.length - cur.length + i] !== ch).length;
  useEffect(() => {
    if (prev === null) return;
    const settle = setTimeout(() => setState(now => now.cur === cur ? { cur, prev: null } : now), settleMs(moves));
    return () => clearTimeout(settle);
  }, [cur, prev, moves]);
  if (prev === null) return <span className={styles.money}>{cur}</span>;
  const dir = compare(cur, prev) < 0 ? "down" : "up";
  let moved = 0;
  return <span className={styles.money} data-dir={dir}>
    {[...cur].map((ch, i) => {
      const right = cur.length - 1 - i;
      if (!DIGIT.test(ch)) return <span key={`t${right}`}>{ch}</span>;
      const was = prev[prev.length - 1 - right];
      if (was === ch) return <span key={`d${right}`} className={styles.digit}>{ch}</span>;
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
      <AmountTapArea className={styles.figure} data-amount-row="">
        <span className={styles.dollar} aria-hidden>$</span>
        <span className={styles.field} data-rolling={!typing || undefined}>
          <input ref={input} id={id} className={styles.input} inputMode="decimal" autoComplete="off" value={text} placeholder="0"
            aria-invalid={invalid || undefined} disabled={off} style={{ width: `${Math.max(1, text.length)}ch` }}
            onChange={event => { if (accept(event.target.value)) onChange(event.target.value); }}
            onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
          {!typing ? <span className={styles.roll} data-empty={text === "" || undefined} aria-hidden><Money value={text || "0"} /></span> : null}
        </span>
      </AmountTapArea>
      {sub ? <div className={styles.sub}>{sub}</div> : null}
      <div className={styles.presets} role="group" aria-label={presetsLabel}>
        {presets.map(preset => <button key={preset.label} type="button" className={styles.preset} aria-pressed={text === preset.text}
          disabled={preset.off} onClick={() => onChange(preset.text)}>{preset.label}</button>)}
      </div>
    </section>
  </Typing.Provider>;
}
