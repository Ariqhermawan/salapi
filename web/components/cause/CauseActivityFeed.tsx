"use client";

import { useState } from "react";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CauseSource.module.css";

/**
 * The Activity tab of a cause (prototype `ActivityTimeline`): a switch of User and Organizer, then the donor list or
 * the organizer's updates in one card.
 *
 * Today Salapi has no per-donation feed and no organizer updates for Cause v1/v2, so the card shows the source's own
 * empty states and never a sample donor. The owner has approved both: donors listed as "Anonymous" unless they opt in
 * to show their @username, and organizer Updates. A follow-up fills `donations` and `updates` from their own tables;
 * the cause page passes them through without changing its own structure.
 */
export type CauseActivityDonation = { id: string; name: string | null; time: string; amount: string; note?: string; link?: string };
export type CauseActivityUpdate = { id: string; when: string; title: string; body: string };

export default function CauseActivityFeed({ donorCount, donations = [], updates = [] }: {
  /** The confirmed on-chain donor count, so an empty list never reads as "nobody gave". */
  donorCount: number;
  donations?: CauseActivityDonation[];
  updates?: CauseActivityUpdate[];
}) {
  const t = useCauseCopy();
  const [source, setSource] = useState<"User" | "Organizer">("User");
  return <>
    <div className={`${styles.segmented} ${styles.sourceSwitch}`} role="group" aria-label={t("Activity source")}>
      {(["User", "Organizer"] as const).map(item => <button type="button" key={item} aria-pressed={source === item}
        onClick={() => setSource(item)}>{t(item)}</button>)}
    </div>
    <div className={styles.feed} data-testid="cause-activity-feed">
      {source === "User" && donations.length === 0 && <div className={styles.empty}>
        <h3>{donorCount > 0 ? t("No donations listed yet") : t("No donations yet")}</h3>
        {donorCount > 0 && <p>{donorCount === 1 ? t("1 donor gave, confirmed on Stellar. Each donation will be listed here.")
          : t("{n} donors gave, confirmed on Stellar. Each donation will be listed here.", { n: donorCount.toLocaleString("en-US") })}</p>}
      </div>}
      {source === "Organizer" && updates.length === 0 && <div className={styles.empty}><h3>{t("No updates yet")}</h3></div>}
    </div>
  </>;
}
