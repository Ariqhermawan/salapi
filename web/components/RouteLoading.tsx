"use client";

import { useParams } from "next/navigation";
import FloatingCauseHeader from "@/components/ui/FloatingCauseHeader";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { CauseScreenHeader } from "@/components/screens/CauseOrganizerParts";
import { CatalogSkeleton } from "@/components/screens/PrototypeCausesScreen";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { useGoBack } from "@/lib/ui/useGoBack";
import cause from "@/components/cause/CauseSource.module.css";
import organizer from "@/components/screens/OrganizerProfileScreen.module.css";
import styles from "./RouteLoading.module.css";

/** A cause page while its verified Stellar record is read: the floating bar (Back works), the cover, title and funding
 *  card shimmer in their places. Shown at once on a tap, instead of the previous screen staying put. */
export function CauseDetailLoading() {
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

/** An organizer page while the username is resolved on Stellar: the header and the @handle from the link are drawn
 *  at once; the figures and causes shimmer. */
export function OrganizerLoading() {
  const { t, locale } = useT();
  const c = organizerProfileCopy(locale);
  const back = useGoBack("/causes");
  const params = useParams<{ username?: string }>();
  const handle = typeof params?.username === "string" && /^[a-z0-9_]{3,32}$/i.test(params.username) ? params.username.toLowerCase() : null;
  return <div className={organizer.screen} data-testid="organizer-loading">
    <CauseScreenHeader title={c("Organizer")} onBack={back} backLabel={c("Back")} />
    <section className={`${organizer.identity} ${styles.organizerIdentity}`} aria-label={c("Organizer profile")}>
      <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
      <div className={organizer.identityTop}>
        <span className={`${styles.avatar} sl-skel`} aria-hidden="true" />
        <div className={organizer.identityCopy}>
          {handle ? <h2>@{handle}</h2> : <SkeletonLine width="60%" height={24} />}
          <div className={styles.lines} aria-hidden="true"><SkeletonLine width="40%" /></div>
        </div>
      </div>
      <div className={styles.lines} aria-hidden="true"><SkeletonLine height={40} /></div>
    </section>
    <CatalogSkeleton part="featured" />
  </div>;
}
