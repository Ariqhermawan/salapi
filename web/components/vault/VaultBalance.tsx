"use client";

import type { ReactNode } from "react";
import SilkDrift from "@/components/ui/SilkDrift";
import styles from "./VaultBalance.module.css";

/** The vault now holds …: its figure on the landing's waves, with what last came in beside it. */
export default function VaultBalance({ copy, figure, sentence, chip, pulse }: {
  copy: (phrase: string) => string; figure: ReactNode; sentence: string; chip: string; pulse: number;
}) {
  return <div className={styles.balance}>
    <SilkDrift className={styles.balanceWaves} />
    <span key={pulse} className={styles.balanceSweep} aria-hidden="true" />
    <span className="sr-only" aria-live="polite">{sentence}</span>
    <span className={styles.balanceTop} aria-hidden="true"><span>{copy("The vault now holds")}</span><span className={styles.balanceLive}>{copy("Live")}</span></span>
    <span className={styles.balanceRow} aria-hidden="true">
      <span className={styles.balanceFigure}>{figure}</span>
      <span key={chip} className={styles.balanceChip}>{chip}</span>
    </span>
  </div>;
}
