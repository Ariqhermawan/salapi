"use client";

import { useEffect } from "react";
import { useParams, usePathname } from "next/navigation";
import { RiArrowLeftSLine } from "@remixicon/react";
import { loadDonateScreen } from "@/components/cause/CauseScreens";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { keptCauseCard } from "@/lib/ui/cause-card-handoff";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useWebLayoutShown } from "@/components/WebView";
import { WebDonatePhoto } from "@/components/web/WebDonateCause";
import donate from "@/components/screens/PrototypeDonationScreen.module.css";
import cause from "@/components/cause/CauseSource.module.css";
import styles from "./RouteLoading.module.css";

/** The two sides Donate has on a computer in the web version (CauseV2DonationScreen), so the form lands where its cards shimmer. */
const WEB_SIDES = { "data-donate": "", "data-one-page": "", "data-web-wide": "", "data-web-donate": "" };

/** Donate while the server reads the cause's verified record: the header (Back works) and the form's cards shimmer.
 *  Opened from the cause page, the header names that cause at once (owner decision 5; since K2, 19 Dec 2026, Donate has
 *  no cause card). The form's code is asked for now, not once the server has answered (25 Dec 2026).
 *  `/review` is an old link the route sends on to Donate (a local preview's sample cause keeps Review).
 *  Thank you (`/success`) has no boundary: Donate's sits in the `(amount)` route group. */
export default function DonateLoading() {
  const { t: common } = useT();
  const t = useCauseCopy();
  const params = useParams<{ id?: string }>();
  const goBack = useGoBack(typeof params?.id === "string" ? `/cause/${encodeURIComponent(params.id)}` : "/causes");
  const card = typeof params?.id === "string" ? keptCauseCard(params.id) : null;
  useEffect(() => { if (typeof params?.id === "string") loadDonateScreen(params.id); }, [params?.id]);
  const pathname = usePathname() ?? "";
  const review = pathname.endsWith("/review");
  const web = useWebLayoutShown();
  return <div className={donate.screen} data-testid="donate-loading" {...(web ? WEB_SIDES : null)}>
    {web && <WebDonatePhoto cover={card?.cover ?? null} loading />}
    <header className={donate.header}>
      <button type="button" aria-label={t("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <div className={donate.headerText}><h1>{review ? t("Review donation") : t("Donate")}</h1>{card ? <p>{card.title}</p> : <SkeletonLine width="60%" />}</div>
    </header>
    <div role="status" aria-busy="true"><span className="sr-only">{common("common.loading")}</span></div>
    <section className={`${cause.card} ${styles.causeCard} ${styles.cardLines}`} aria-hidden="true">
      <SkeletonLine width="40%" /><SkeletonLine width="56%" height={40} center /><SkeletonLine width="32%" center />
    </section>
    <section className={`${cause.card} ${styles.causeCard} ${styles.cardLines}`} aria-hidden="true">
      <SkeletonLine width="72%" /><SkeletonLine width="48%" /><SkeletonLine width="64%" />
    </section>
  </div>;
}
