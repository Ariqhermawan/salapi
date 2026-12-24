"use client";

// "Where the money went" (board Y4): the Proof tab of a Cause v5's page (DonorScreen.tsx) and of its card in the web
// Activity (components/web/WebActivityCause.tsx).
import CauseHistory from "@/components/cause/CauseHistory";
import { useCauseLocale, type useCauseCopy } from "@/components/cause/useCauseCopy";
import styles from "@/components/cause/CauseSource.module.css";
import { causeV5History } from "@/lib/cause-history";
import type { CauseV5PublicView } from "@/lib/cause-v5-view";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { formatUsdcList } from "@/lib/usdc-money";

export function galleryLabels(t: ReturnType<typeof useCauseCopy>, dialog: string, video?: string) {
  return { dialog, close: t("Close photos"), previous: t("Previous photo"), next: t("Next photo"), ...(video ? { video } : {}),
    count: (n: number, total: number) => t("{n} of {total}", { n, total }), photo: (n: number, total: number) => t("Photo {n} of {total}", { n, total }) };
}

/** Board Y4: every withdrawal and every set of photos, newest first. The money in another currency is not shown: the
 *  receipt in the photos has it, and Salapi does not read it. */
export default function MoneyWent({ view, className = "" }: { view: CauseV5PublicView; className?: string }) {
  const v = causeV5GiveCopy(useCauseLocale());
  const items = causeV5History({ withdrawals: view.withdrawals ?? [], proofs: view.proofs ?? [] });
  return <section className={`${styles.card} ${className}`} aria-labelledby="cause-v5-money" data-testid="cause-v5-money">
    <h2 id="cause-v5-money" className={styles.cardTitle}>{v("Where the money went")}</h2>
    <p className={`${styles.paraSm} ${styles.sub}`}>{v("The organizer withdraws to an exchange to get local money, then posts photos of what it bought.")}</p>
    <div className={`${styles.proofStats} ${styles.mt3}`}>
      <div className={styles.stat}><p className={styles.statLabel}>{v("In the cause now")}</p><p className={styles.statTotal}>{formatUsdcList(view.poolUnits)}</p></div>
      <div className={styles.stat}><p className={styles.statLabel}>{v("Withdrawn so far")}</p><p className={styles.statTotal}>{formatUsdcList(view.withdrawnUnits)}</p>
        {view.withdrawnUnits !== "0" && <p className={styles.statLine}>{v("Fees included")}</p>}</div>
    </div>
    {view.withdrawals === null && <p className={`${styles.paraSm} ${styles.sub} ${styles.mt3}`} role="status">{v("The withdrawals could not be read. Refresh the page in a moment.")}</p>}
    {view.proofs === null && <p className={`${styles.paraSm} ${styles.sub} ${styles.mt3}`} role="status">{v("The photos could not be read. Refresh the page in a moment.")}</p>}
    {view.withdrawals?.length === 0 && view.withdrawnUnits === "0" && <p className={`${styles.paraSm} ${styles.sub} ${styles.mt3}`}>{v("Nothing has been withdrawn yet.")}</p>}
    {items.length > 0 && <div className={styles.mt3}><CauseHistory items={items} none="" network={view.network} /></div>}
  </section>;
}
