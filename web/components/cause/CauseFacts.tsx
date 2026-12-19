"use client";

import { useState, type ReactNode } from "react";
import { RiInformationFill, RiPercentLine } from "@remixicon/react";
import { CauseSheet } from "./CauseParts";
import { useCauseCopy } from "./useCauseCopy";
import source from "./CauseSource.module.css";
import styles from "./CauseFacts.module.css";

/** The fee's percent as the app writes it elsewhere (Manage, Edit): 200 bps to "2%", 150 to "1.5%". */
export const organizerFeePercent = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;

/**
 * The organizer fee under the organizer (K3, Ariq 20 Dec 2026, board R3): "Organizer fee · Set by the organizer, from 0
 * to 5%" with the cause's percent on the right, and no @username again (it sits right above). A 0% cause reads "No
 * organizer fee", as Donate does. The Disaster Vault and Salapi shares are not here: Donate shows them as the amount is
 * typed. `info` adds the (i) that explains the fee in a sheet; Quick donate's popup leaves it out.
 */
export function CauseFeeRow({ bps, info = true, className }: { bps: number; info?: boolean; className?: string }) {
  const t = useCauseCopy();
  const [open, setOpen] = useState(false);
  return <div className={`${styles.fee} ${className ?? ""}`} data-testid="cause-organizer-fee">
    <span className={styles.feeMark} aria-hidden="true"><RiPercentLine size={16} /></span>
    <span className={styles.feeCopy}><b>{bps > 0 ? t("Organizer fee") : t("No organizer fee")}</b>
      <small>{t("Set by the organizer, from 0 to 5%.")}</small></span>
    <strong className={styles.feeFigure}>{organizerFeePercent(bps)}</strong>
    {info && <>
      <button type="button" className={styles.feeInfo} aria-haspopup="dialog" aria-label={t("What is the organizer fee?")}
        onClick={() => setOpen(true)}><RiInformationFill size={18} aria-hidden="true" /></button>
      <CauseSheet open={open} onClose={() => setOpen(false)} title={t("Organizer fee")} closeLabel={t("Close")}>
        <p className={source.sheetText}>{t("The organizer chose this fee when they made the cause, from 0 to 5% of each donation. It pays them for running the cause. Donate shows every part of your gift before you give.")}</p>
        <button type="button" className={`${source.btn} ${source.btnPrimary} ${source.btnFull}`} onClick={() => setOpen(false)}>{t("Got it")}</button>
      </CauseSheet>
    </>}
  </div>;
}

/** The organizer row and what they set on the cause, in one card (board R3 K3). */
export function CauseOrganizerCard({ children }: { children: ReactNode }) {
  return <div className={styles.organizer}>{children}</div>;
}

export { styles as causeFactsStyles };
