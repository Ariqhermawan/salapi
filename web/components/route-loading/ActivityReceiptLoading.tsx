"use client";

import { RiArrowLeftSLine } from "@remixicon/react";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { moneyCopy } from "@/lib/i18n/revamp-money";
import { useGoBack } from "@/lib/ui/useGoBack";
import receipt from "@/components/screens/TransferActivityDetail.module.css";
import styles from "./RouteLoading.module.css";

/** A receipt while the server reads its transaction: the receipt's header (Back works), its hero and detail rows
 *  shimmer in their places. The title names the transfer, so it shimmers too until the record arrives. */
export default function ActivityReceiptLoading() {
  const { t, locale } = useT();
  const m = moneyCopy(locale);
  const goBack = useGoBack("/activity");
  return <div className={receipt.screen} data-testid="activity-receipt-loading">
    <header className={receipt.header} data-top-bar="">
      <button type="button" className={receipt.back} aria-label={m("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden /></button>
      <SkeletonLine width="52%" height={24} />
    </header>
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <span className={`${styles.block} sl-skel`} style={{ height: 184, marginBottom: 12 }} aria-hidden="true" />
    <section className={`${receipt.rows} ${styles.cardLines}`} aria-hidden="true">
      <SkeletonLine width="64%" /><SkeletonLine width="48%" /><SkeletonLine width="72%" /><SkeletonLine width="40%" />
    </section>
  </div>;
}
