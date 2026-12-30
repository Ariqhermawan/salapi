"use client";

// The Proof tab of every cause (owner, 30 Dec 2026: "masih membingungkan"), in the order a reader asks: where the money is
// now, what was shown so far, what happens next and what if it does not, and one way to check it on Stellar. Drawing only:
// CauseProofOfDelivery.tsx (Cause v2 to v4) and cause-v5/MoneyWent.tsx say what is true for their cause.
import { useId, type ReactNode } from "react";
import { RiExternalLinkLine } from "@remixicon/react";
import { formatUsdcFees, formatUsdcList, ROUNDING_DUST } from "@/lib/usdc-money";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CauseSource.module.css";

export type MoneyRow = { key: "held" | "paid" | "returned"; label: string; small?: string; units: bigint };

/** Rows of nothing are left out, and so is a contract's rounding dust, which stays with the first one. One row is the whole of
 *  it; more are drawn with their total, printed so the cents add up to it. */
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
  const shown = (rows ?? []).filter(row => row.units > ROUNDING_DUST), others = shown.slice(1).map(row => row.units), kept = raised - others.reduce((sum, units) => sum + units, 0n);
  const figures = amount ? shown.map(row => amount(row.units.toString())) : [formatUsdcList(kept), ...formatUsdcFees(kept, others)];
  const several = shown.length > 1;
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
          {shown.length !== 1 && <li data-total><span>{t("Raised in all")}</span><strong>{amount ? amount(raised.toString()) : formatUsdcList(raised)}</strong></li>}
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
