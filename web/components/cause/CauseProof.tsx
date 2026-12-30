"use client";

// The Proof tab of every cause (owner, 30 Dec 2026: "masih membingungkan"), in the order a reader asks: where the money is
// now, what was shown so far, what happens next and what if it does not, and one way to check it on Stellar. Drawing only:
// CauseProofOfDelivery.tsx (Cause v2 to v4) and cause-v5/MoneyWent.tsx say what is true for their cause.
import { useId, type ReactNode } from "react";
import { RiExternalLinkLine } from "@remixicon/react";
import { formatUsdcFees, formatUsdcList, ROUNDING_DUST } from "@/lib/usdc-money";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CauseSource.module.css";

/** An XLM cause's parts as printed (two decimals), the largest made to take what rounding left: they add up to the total as
 *  printed. Text without a figure stays as it is. */
export function addUp(texts: string[], total: string): string[] {
  const figure = /[\d,]+\.\d\d/, cents = (text: string) => BigInt(figure.exec(text)?.[0].replace(/\D/g, "") ?? 0);
  const parts = texts.map(cents), most = parts.reduce((best, part, at) => part > parts[best] ? at : best, 0);
  const left = parts.reduce((sum, part, at) => at === most ? sum : sum - part, cents(total));
  return texts.map((text, at) => at === most && left > 0n ? text.replace(figure, formatUsdcList(left * 100_000n).slice(1)) : text);
}

export type MoneyRow = { key: "held" | "paid" | "returned"; label: string; small?: string; units: bigint };

/** Rows of nothing are left out, and so is a contract's rounding dust. One row is the whole of it; more are drawn with their
 *  total, printed so the cents add up to it. What was paid keeps its own figure, the one its payment has in the history. */
export default function CauseProof({ className = "", raised, rows, none, amount, note, history, next, otherwise, parts, link, children }: {
  className?: string;
  /** Everything given, in the cause's seven-decimal units. */
  raised: bigint;
  /** Null when the record contradicts itself: only the total is said. */
  rows: MoneyRow[] | null;
  /** What it says while nothing was given. */
  none: string;
  /** An amount's text when the cause does not hold USDC. */
  amount?: (units: string) => string;
  note?: ReactNode; history: ReactNode; next?: ReactNode; otherwise?: ReactNode; parts?: ReactNode;
  /** The cause's contract on a public Stellar explorer. */
  link?: string; children?: ReactNode;
}) {
  const t = useCauseCopy(), heading = useId();
  const shown = (rows ?? []).filter(row => row.units > ROUNDING_DUST), several = shown.length > 1, whole = amount ? amount(raised.toString()) : formatUsdcList(raised);
  const main = Math.max(0, shown.findIndex(row => row.key === "paid")), others = shown.filter((_, at) => at !== main).map(row => row.units);
  const kept = raised - others.reduce((sum, units) => sum + units, 0n), rest = formatUsdcFees(kept, others);
  const figures = amount ? addUp(shown.map(row => amount(row.units.toString())), whole) : [...rest.slice(0, main), formatUsdcList(kept), ...rest.slice(main)];
  return <section className={`${styles.card} ${className}`} aria-labelledby={heading} data-testid="cause-proof">
    <div className={styles.proofPart}>
      <h2 id={heading} className={styles.cardTitle}>{t("Where the money is now")}</h2>
      {raised === 0n ? <p className={`${styles.paraSm} ${styles.sub}`}>{none}</p> : <>
        {several && <div className={styles.moneyBar} aria-hidden="true">{shown.map(row => <span key={row.key} data-key={row.key}
          style={{ flexGrow: Number(row.units * 1_000n / raised) || 1 }} />)}</div>}
        <ul className={styles.moneyRows}>
          {shown.map((row, index) => <li key={row.key}>
            {several && <i data-key={row.key} aria-hidden="true" />}
            <span><b>{row.label}</b>{row.small && <small>{row.small}</small>}</span>
            <strong>{figures[index]}</strong></li>)}
          {shown.length !== 1 && <li data-total><span>{t("Raised in all")}</span><strong>{whole}</strong></li>}
        </ul>
        {note}</>}
    </div>
    <div className={styles.proofPart}><h2 className={styles.cardTitle}>{t("Photos and payments so far")}</h2>{history}</div>
    {(next || parts || children) && <div className={styles.proofPart}>
      {next && <><h2 className={styles.cardTitle}>{t("What happens next")}</h2><p className={styles.paraSm}>{next}</p>
        {otherwise && <p className={`${styles.paraSm} ${styles.sub} ${styles.proofElse}`}>{otherwise}</p>}</>}
      {parts}{children}</div>}
    {link && <a className={`${styles.navRow} ${styles.proofPart}`} href={link} target="_blank" rel="noopener noreferrer">
      <span className={styles.navRowText}><span className={styles.labelXs}>{t("Check it on Stellar")}</span>
        <span className={`${styles.paraXs} ${styles.sub}`}>{t("The public record. Anyone can open it.")}</span></span>
      <RiExternalLinkLine size={20} aria-hidden="true" /></a>}
  </section>;
}
