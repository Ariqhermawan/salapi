"use client";

import FloatingCauseHeader from "@/components/ui/FloatingCauseHeader";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { useGoBack } from "@/lib/ui/useGoBack";
import cause from "@/components/cause/CauseSource.module.css";
import styles from "./RouteLoading.module.css";

/** A cause page while its verified Stellar record is read: the floating bar (Back works), the cover, title and funding
 *  card shimmer in their places. Shown at once on a tap, instead of the previous screen staying put. Built only from
 *  parts the cause page already ships, so the route's bundle does not grow. */
export default function CauseDetailLoading() {
  const { t } = useT();
  const copy = useCauseCopy();
  const back = useGoBack("/causes");
  return <main className={cause.screen} data-testid="cause-detail-loading">
    <FloatingCauseHeader title="" onBack={back} overlay backLabel={copy("Back")} />
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <div className={cause.hero} aria-hidden="true"><div className={`${styles.cover} sl-skel`} /></div>
    <div className={styles.causeTitle} aria-hidden="true"><SkeletonLine width="88%" height={24} /><SkeletonLine width="56%" height={24} /></div>
    <section className={`${cause.card} ${cause.funding} ${styles.causeCard}`} aria-hidden="true">
      <SkeletonLine width="48%" height={28} /><SkeletonLine width="30%" /><SkeletonLine height={8} /><SkeletonLine width="40%" />
    </section>
    <section className={`${cause.card} ${cause.story} ${styles.causeCard}`} aria-hidden="true">
      <SkeletonLine width="24%" height={16} /><SkeletonLine /><SkeletonLine /><SkeletonLine width="72%" />
    </section>
  </main>;
}
