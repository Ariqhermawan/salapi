"use client";

import { RiCheckLine } from "@remixicon/react";
import { causeBudgetLineCents, causeBudgetTotal, type CauseBudgetLine } from "@/lib/cause-budget";
import { useCauseCopy } from "./useCauseCopy";
import source from "./CauseSource.module.css";
import styles from "./CauseBudget.module.css";

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * K13 (Ariq, 20 Dec 2026, boards k13-phone-cause-rab and k13-web-cause-rab): the organizer's budget from Create, above
 * the story. The phone lists each line with its quantity × unit price; the web version reads as a table. "Adds up to
 * the goal" only while the lines still equal the published goal (a goal changed after launch drops the badge). A cause
 * without a budget shows nothing.
 */
export default function CauseBudget({ lines, goalCents, web = false, className }: {
  lines: readonly CauseBudgetLine[]; goalCents?: number | null; web?: boolean; className?: string;
}) {
  const t = useCauseCopy();
  if (!lines.length) return null;
  const total = causeBudgetTotal(lines);
  const goal = typeof goalCents === "number" && goalCents > 0 ? goalCents : null;
  return <section className={`${source.card} ${styles.budget} ${className ?? ""}`} aria-labelledby="cause-budget-title" data-testid="cause-budget">
    <div className={styles.head}>
      <h2 id="cause-budget-title" className={source.cardTitle}>{t("Budget")}</h2>
      {goal === total && <span className={styles.badge}><RiCheckLine size={14} aria-hidden="true" />{t("Adds up to the goal")}</span>}
    </div>
    {web ? <table className={styles.table}>
      <thead><tr><th scope="col">{t("Item")}</th><th scope="col">{t("Qty")}</th><th scope="col">{t("Unit")}</th><th scope="col">{t("Total")}</th></tr></thead>
      <tbody>{lines.map((line, index) => <tr key={index}>
        <th scope="row">{line.item}</th><td>{line.qty.toLocaleString("en-US")}</td><td>{usd(line.unitCents)}</td><td><b>{usd(causeBudgetLineCents(line))}</b></td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">{t("Total")}</th><td /><td>{goal !== null ? t("Goal {goal}", { goal: usd(goal) }) : null}</td><td><b>{usd(total)}</b></td></tr></tfoot>
    </table> : <>
      <ul className={styles.list}>{lines.map((line, index) => <li key={index}>
        <span><b>{line.item}</b><small>{line.qty.toLocaleString("en-US")} × {usd(line.unitCents)}</small></span>
        <strong>{usd(causeBudgetLineCents(line))}</strong>
      </li>)}</ul>
      <p className={styles.total}><span><b>{t("Total")}</b>{goal !== null ? <small> · {t("Goal {goal}", { goal: usd(goal) })}</small> : null}</span>
        <strong>{usd(total)}</strong></p>
    </>}
    <p className={styles.note}>{t("Set by the organizer when the cause was created. Receipts in Proof should match these lines.")}</p>
  </section>;
}
