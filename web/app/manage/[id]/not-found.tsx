"use client";

// v4.2 source `CauseMissing`: a Manage link that points at no cause says so and offers the live causes,
// in place of the default 404. The Causes area builds its own copy for the cause page.

import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { CauseScreenHeader } from "@/components/screens/CauseOrganizerParts";
import { causeOrganizerCopy } from "@/lib/i18n/cause-organizer";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./not-found.module.css";

export default function ManageCauseNotFound() {
  const router = useRouter();
  const { locale } = useT();
  const c = causeOrganizerCopy(locale);
  const back = useGoBack("/causes");
  return <div className={styles.screen} data-web-wide="" data-web-missing="">
    <CauseScreenHeader title={c("Cause")} onBack={back} backLabel={c("Back")} />
    <section className={styles.empty}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={styles.art} aria-hidden="true"><img src="/illustrations/empty-missing.png" alt="" /></span>
      <h2>{c("This cause doesn't exist")}</h2>
      <p>{c("Check the link, or look through the causes that are live.")}</p>
      <button type="button" onClick={() => router.replace("/causes")}>{c("Browse causes")}</button>
    </section>
  </div>;
}
