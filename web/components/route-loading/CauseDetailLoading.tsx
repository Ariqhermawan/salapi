"use client";

import FloatingCauseHeader from "@/components/ui/FloatingCauseHeader";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { useGoBack } from "@/lib/ui/useGoBack";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import cause from "@/components/cause/CauseSource.module.css";
import organizer from "@/components/ui/CauseOrganizerRow.module.css";
import styles from "./RouteLoading.module.css";

/** A cause page while its verified Stellar record is read: the floating bar (Back works), the cover, title and funding
 *  card shimmer in their places. Shown at once on a tap, instead of the previous screen staying put. Built only from
 *  parts the cause page already ships, so the route's bundle does not grow.
 *  The web version draws the page's two columns (CauseSource.module.css [data-web-cause]): the funding card and the
 *  Activity card on the right, so on a computer the window keeps its width and the page lands in place (17 Dec 2026: a
 *  hard load painted a narrow frame for a moment, then the page, CLS 0.33). */
export default function CauseDetailLoading() {
  const { t } = useT();
  const copy = useCauseCopy();
  const back = useGoBack("/causes");
  const web = useWebView();
  const webLayout = useWebLayoutShown();
  return <main className={cause.screen} data-testid="cause-detail-loading" data-web-wide={web || undefined} data-web-cause={web || undefined}>
    <FloatingCauseHeader title="" onBack={back} overlay backLabel={copy("Back")} />
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <div className={cause.hero} aria-hidden="true"><div className={`${styles.cover} sl-skel`} /></div>
    <div className={styles.causeTitle} aria-hidden="true"><SkeletonLine width="88%" height={24} /><SkeletonLine width="56%" height={24} /></div>
    {webLayout && <div className={organizer.row} aria-hidden="true">
      <span className={`${styles.organizerMark} sl-skel`} /><span className={`${organizer.copy} ${styles.organizerText}`}><strong><SkeletonLine width={120} /></strong><small><SkeletonLine width={80} /></small></span>
    </div>}
    <WebColumn className={cause.webAside}>
      <section className={`${cause.card} ${cause.funding} ${styles.causeCard}`} aria-hidden="true">
        <SkeletonLine width="48%" height={28} /><SkeletonLine width="30%" /><SkeletonLine height={8} /><SkeletonLine width="40%" />
        {webLayout && <SkeletonLine height={54} className={styles.causeBar} />}
      </section>
      {web && <div className={cause.webFeed} aria-hidden="true">
        <div className={`${cause.segmented} ${cause.causeTabs}`}><span className={`${styles.causeTab} sl-skel`} /><span /></div>
        <div className={styles.lines}><SkeletonLine width="62%" /><SkeletonLine width="40%" /></div>
      </div>}
    </WebColumn>
    <section className={`${cause.card} ${cause.story} ${styles.causeCard}`} aria-hidden="true">
      <SkeletonLine width="24%" height={16} /><SkeletonLine /><SkeletonLine /><SkeletonLine width="72%" />
    </section>
  </main>;
}
