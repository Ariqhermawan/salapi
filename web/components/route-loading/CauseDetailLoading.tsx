"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { loadCauseScreen } from "@/components/cause/CauseScreens";
import FloatingCauseHeader, { CausePageTitle } from "@/components/ui/FloatingCauseHeader";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import MediaImg from "@/components/ui/MediaImg";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { keptCauseCard, shownCover } from "@/lib/ui/cause-card-handoff";
import { useGoBack } from "@/lib/ui/useGoBack";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import cause from "@/components/cause/CauseSource.module.css";
import organizer from "@/components/ui/CauseOrganizerRow.module.css";
import styles from "./RouteLoading.module.css";

/** A cause page while its verified Stellar record is read: the floating bar (Back works), the cover, title and funding
 *  card shimmer in their places. Shown at once on a tap, instead of the previous screen staying put. Built only from
 *  parts the cause page already ships, so the route's bundle does not grow. The cover, title and organizer of the card
 *  that was tapped are drawn at once, as Donate's frame does (owner decision 5: never a figure), and the page's code is
 *  asked for now, not once the server has answered (25 Dec 2026).
 *  The web version draws the page's two columns (CauseSource.module.css [data-web-cause]): the funding card and the
 *  Activity card on the right, so on a computer the window keeps its width and the page lands in place (17 Dec 2026: a
 *  hard load painted a narrow frame for a moment, then the page, CLS 0.33). */
export default function CauseDetailLoading() {
  const { t } = useT();
  const copy = useCauseCopy();
  const back = useGoBack("/causes");
  const web = useWebView();
  const webLayout = useWebLayoutShown();
  const id = useParams<{ id?: string }>()?.id ?? "";
  const card = keptCauseCard(id), shown = shownCover(id);
  useEffect(() => loadCauseScreen(id), [id]);
  return <main className={cause.screen} data-testid="cause-detail-loading" data-web-wide={web || undefined} data-web-cause={web || undefined}>
    <FloatingCauseHeader title={card?.title ?? ""} onBack={back} overlay backLabel={copy("Back")} />
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <div className={cause.hero} aria-hidden="true">{card?.cover
      ? <MediaImg className={shown ? cause.heroImage : `${cause.heroImage} sl-skel`} style={shown} src={card.cover} alt="" fetchPriority="high" minWidth={384}
        sizes={`${web ? "(min-width: 1024px) and (pointer: fine) 820px, " : ""}(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px`} />
      : <div className={`${styles.cover} sl-skel`} />}</div>
    {card ? <CausePageTitle className={cause.title} title={card.title} />
      : <div className={styles.causeTitle} aria-hidden="true"><SkeletonLine width="88%" height={24} /><SkeletonLine width="56%" height={24} /></div>}
    {(card || webLayout) && <div className={organizer.row} aria-hidden={!card || undefined}>
      <span className={`${styles.organizerMark} sl-skel`} /><span className={`${organizer.copy} ${styles.organizerText}`}><strong>{card?.organizer || <SkeletonLine width={120} />}</strong><small><SkeletonLine width={80} /></small></span>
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
