"use client";

import { useParams, usePathname } from "next/navigation";
import { RiArrowLeftSLine } from "@remixicon/react";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import MediaImg from "@/components/ui/MediaImg";
import { keptCauseCard } from "@/lib/ui/cause-card-handoff";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { useGoBack } from "@/lib/ui/useGoBack";
import donate from "@/components/screens/PrototypeDonationScreen.module.css";
import cause from "@/components/cause/CauseSource.module.css";
import styles from "./RouteLoading.module.css";

/** Donate (Amount, or Review on `/review`) while the server reads the cause's verified record: the step's header
 *  (Back works) and its cards shimmer. Opened from the cause page, Amount draws that cause's card (title, cover,
 *  organizer) and Review its title at once (owner decision 5); the raised figures shimmer until the read lands.
 *  Thank you (`/success`) has no boundary: Amount's sits in the `(amount)` route group. */
export default function DonateLoading() {
  const { t: common } = useT();
  const t = useCauseCopy();
  const params = useParams<{ id?: string }>();
  const goBack = useGoBack(typeof params?.id === "string" ? `/cause/${encodeURIComponent(params.id)}` : "/causes");
  const card = typeof params?.id === "string" ? keptCauseCard(params.id) : null;
  const pathname = usePathname() ?? "";
  const review = pathname.endsWith("/review");
  return <div className={donate.screen} data-testid="donate-loading">
    <header className={donate.header}>
      <button type="button" aria-label={t("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <div className={donate.headerText}><h1>{review ? t("Review donation") : t("Donate")}</h1>{review ? card ? <p>{card.title}</p> : <SkeletonLine width="60%" /> : null}</div>
    </header>
    <div role="status" aria-busy="true"><span className="sr-only">{common("common.loading")}</span></div>
    {card && !review ? <section className={donate.causeCard} aria-hidden="true">
      {card.cover ? <MediaImg src={card.cover} width={72} height={72} alt="" sizes="72px" maxWidth={256} /> : <span className={donate.coverBlank} />}
      <div><strong className="sl-cause-title">{card.title}</strong><small>{card.organizer}</small>
        <span className={`${donate.miniProgress} sl-skel`} /><small><span className={`${styles.figureLine} sl-skel`} /></small>
      </div>
    </section> : <section className={`${cause.card} ${styles.causeCard} ${styles.cardLines}`} aria-hidden="true">
      <SkeletonLine width="40%" /><SkeletonLine width="56%" height={40} center /><SkeletonLine width="32%" center />
    </section>}
    <section className={`${cause.card} ${styles.causeCard} ${styles.cardLines}`} aria-hidden="true">
      <SkeletonLine width="72%" /><SkeletonLine width="48%" />
    </section>
  </div>;
}
