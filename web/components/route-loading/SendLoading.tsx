"use client";

import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { Card, WalletHeader, walletStyles as kit } from "@/components/wallet/WalletKit";
import { moneyCopy } from "@/lib/i18n/revamp-money";
import { useGoBack } from "@/lib/ui/useGoBack";
import send from "@/components/screens/SendRevamp.module.css";
import styles from "./RouteLoading.module.css";

/** Send while the server checks the session and starts the balance read: its header (Back works), the To and Amount
 *  cards shimmer. Its boundary sits in the `(form)` route group, so `/send/success/<id>` is not wrapped. */
export default function SendLoading() {
  const { t, locale } = useT();
  const m = moneyCopy(locale);
  const goBack = useGoBack("/");
  return <div className={`${kit.screen} ${send.screen}`} data-testid="send-loading">
    <WalletHeader title={t("send.title")} backLabel={m("Back")} onBack={goBack} />
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <div className={styles.stack} aria-hidden="true">
      <Card><div className={styles.lines}><SkeletonLine width="16%" /><SkeletonLine height={48} /><SkeletonLine width="24%" /><SkeletonLine width="72%" height={20} /></div></Card>
      <Card><div className={styles.lines}><SkeletonLine width="28%" center /><SkeletonLine width="40%" height={56} center /><SkeletonLine width="60%" center /><SkeletonLine height={40} /></div></Card>
    </div>
  </div>;
}
