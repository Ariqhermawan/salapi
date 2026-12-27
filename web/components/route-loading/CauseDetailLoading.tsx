"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useParams } from "next/navigation";
import { RiArrowRightSLine, RiBookmarkLine, RiInformationFill, RiPercentLine, RiSettings3Line } from "@remixicon/react";
import { useAppFrame } from "@/components/cause/CauseParts";
import { loadCauseScreen } from "@/components/cause/CauseScreens";
import FloatingCauseHeader, { CausePageTitle } from "@/components/ui/FloatingCauseHeader";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import MediaImg from "@/components/ui/MediaImg";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { keptCauseCard, shownCover } from "@/lib/ui/cause-card-handoff";
import { ownHandle } from "@/lib/ui/private-cache";
import { useGoBack } from "@/lib/ui/useGoBack";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import facts from "@/components/cause/CauseFacts.module.css";
import cause from "@/components/cause/CauseSource.module.css";
import organizer from "@/components/ui/CauseOrganizerRow.module.css";
import styles from "./RouteLoading.module.css";

/** A cause page while its verified Stellar record is read: the floating bar (Back works), the cover, title and funding
 *  card shimmer in their places. Shown at once on a tap, instead of the previous screen staying put. Built only from
 *  parts the cause page already ships, so the route's bundle does not grow. The cover, title and organizer of the card
 *  that was tapped are drawn at once, as Donate's frame does (owner decision 5: never a figure), and the page's code is
 *  asked for now, not once the server has answered (25 Dec 2026). The photo strip, the organizer's fee, the funding lines and
 *  the Donate bar stand where the page has them, so nothing below them jumps when it lands (27 Dec 2026: some 100 px).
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
  const appFrame = useAppFrame();
  const line = (width: string) => <span className={styles.textLine}><SkeletonLine width={width} /></span>;
  // A figure still read: a shimmer in the shape of a word, so the line keeps its height and its breaks.
  const shape = (word: string) => <span className={`${styles.textShape} sl-skel`}>{word}</span>;
  useEffect(() => loadCauseScreen(id), [id]);
  return <main className={cause.screen} data-testid="cause-detail-loading" data-web-wide={web || undefined} data-web-cause={web || undefined}>
    <FloatingCauseHeader title={card?.title ?? ""} onBack={back} overlay backLabel={copy("Back")} />
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <div className={cause.hero} aria-hidden="true">{card?.cover
      ? <MediaImg className={shown ? cause.heroImage : `${cause.heroImage} sl-skel`} style={shown} src={card.cover} alt="" fetchPriority="high" minWidth={384}
        sizes={`${web ? "(min-width: 1024px) and (pointer: fine) 820px, " : ""}(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px`} />
      : <div className={`${styles.cover} sl-skel`} />}</div>
    {!!card?.thumbs && <div className={cause.thumbs} aria-hidden="true">{Array.from({ length: card.thumbs }, (_, index) => <span key={index} className={`${styles.thumb} sl-skel`} />)}</div>}
    {card ? <CausePageTitle className={cause.title} title={card.title} />
      : <div className={styles.causeTitle} aria-hidden="true"><SkeletonLine width="88%" height={24} /><SkeletonLine width="56%" height={24} /></div>}
    {!!card && card.organizer === `@${ownHandle()}` && <section className={cause.rows} aria-hidden="true"><div className={cause.navRow}>
      <span className={cause.methodBadge}><RiSettings3Line size={20} /></span>
      <span className={cause.navRowText}><span className={cause.labelSm}>{copy("Manage cause")}</span><span className={`${cause.paraXs} ${cause.sub}`}>{copy("You run this cause")}</span></span>
      <RiArrowRightSLine size={20} />
    </div></section>}
    <div className={facts.organizer} aria-hidden={!card || undefined}>
      <div className={organizer.row}>
        <span className={`${styles.organizerMark} sl-skel`} /><span className={`${organizer.copy} ${styles.organizerText}`}><strong>{card?.organizer || <SkeletonLine width={120} />}</strong><small><SkeletonLine width={80} /></small></span>
      </div>
      {/* Whether they take a fee is still read, so its line and its percent shimmer. */}
      <div className={facts.fee} aria-hidden="true">
        <span className={facts.feeMark}><RiPercentLine size={16} /></span>
        <span className={facts.feeCopy}><b>{shape(copy("Organizer fee"))}</b><small>{copy("Set by the organizer, from 0 to 5%.")}</small></span>
        <strong className={facts.feeFigure}>{shape("0%")}</strong><span className={facts.feeInfo}><RiInformationFill size={18} /></span>
      </div>
    </div>
    <WebColumn className={cause.webAside}>
      <section className={`${cause.card} ${cause.funding}`} aria-hidden="true">
        <div className={cause.fundingAmounts}><p className={cause.raised}>{shape("USDC USDC")} <span>{copy("raised")}</span></p><p className={cause.goal}>{shape("USDC USDC")}</p></div>
        <div className={cause.progress} /><p className={cause.reach}>{shape(copy("No donors yet"))}</p>
        {webLayout && <SkeletonLine height={54} className={styles.causeBar} />}
      </section>
      {web && <div className={cause.webFeed} aria-hidden="true">
        <div className={`${cause.segmented} ${cause.causeTabs}`}><span className={`${styles.causeTab} sl-skel`} /><span /></div>
        <div className={styles.lines}><SkeletonLine width="62%" /><SkeletonLine width="40%" /></div>
      </div>}
    </WebColumn>
    <section className={`${cause.card} ${cause.story}`} aria-hidden="true">
      <h2 className={cause.cardTitle}>{copy("Story")}</h2>
      <div className={cause.storyBody}>{line("100%")}{line("96%")}{line("100%")}{line("72%")}</div>
    </section>
    {/* The bar pinned under a phone's page, for a cause just tapped: it does not take a tap before the page knows the cause is open. */}
    {card && appFrame && !webLayout && createPortal(<div className={cause.ctaBar} data-cause="" aria-hidden="true" inert>
      <button type="button" className={`${cause.btn} ${cause.btnSecondary} ${cause.btnSave}`} disabled><RiBookmarkLine size={20} aria-hidden="true" /></button>
      <button type="button" className={`${cause.btn} ${cause.btnSecondary}`} disabled>{copy("Share")}</button>
      <button type="button" className={`${cause.btn} ${cause.btnPrimary}`} disabled>{copy("Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
    </div>, appFrame)}
  </main>;
}
