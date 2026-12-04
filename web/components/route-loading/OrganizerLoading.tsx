"use client";

import { useParams } from "next/navigation";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { CauseScreenHeader } from "@/components/screens/CauseOrganizerParts";
import { CatalogSkeleton } from "@/components/screens/PrototypeCausesScreen";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { useGoBack } from "@/lib/ui/useGoBack";
import organizer from "@/components/screens/OrganizerProfileScreen.module.css";
import styles from "./RouteLoading.module.css";

/** An organizer page while the username is resolved on Stellar: the header and the @handle from the link are drawn
 *  at once; the figures and causes shimmer. Built only from parts the organizer page already ships. */
export default function OrganizerLoading() {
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
      <p className={organizer.followers} aria-hidden="true"><SkeletonLine width={96} height={20} /></p>
      <div className={styles.lines} aria-hidden="true"><SkeletonLine height={40} /></div>
    </section>
    <CatalogSkeleton part="featured" />
  </div>;
}
