"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CauseScreenHeader } from "@/components/screens/CauseOrganizerParts";
import { useCauseV5 } from "@/components/cause-v5/parts";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "../[id]/not-found.module.css";

/** The organizer's cause could not be read just now: never "it doesn't exist", there may be money in it. */
export default function CauseV5Unreadable() {
  const router = useRouter();
  const { t } = useCauseV5();
  const back = useGoBack("/app");
  const [reading, startReading] = useTransition();
  return <div className={styles.screen}>
    <CauseScreenHeader title={t("Your cause")} onBack={back} backLabel={t("Back")} />
    <section className={styles.empty} role="status">
      <h2>{t("Your cause can't be loaded right now")}</h2>
      <p>{t("Your money is safe. Try again in a moment.")}</p>
      <button type="button" disabled={reading} onClick={() => startReading(() => router.refresh())}>{t("Try again")}</button>
    </section>
  </div>;
}
