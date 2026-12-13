"use client";

import { useParams } from "next/navigation";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { Card, CtaBar, WalletButton, WalletHeader, walletStyles as kit } from "@/components/wallet/WalletKit";
import { organizerTipCopy } from "@/lib/i18n/organizer-tip";
import { useGoBack } from "@/lib/ui/useGoBack";
import tip from "@/components/screens/TipScreen.module.css";
import styles from "./RouteLoading.module.css";

/** Tip while the server checks the session and the organizer's wallet: the Tip screen's own header, recipient and amount
 *  card in their places (owner, 13 Dec 2026: the organizer's loading frame used to show here first). */
export default function TipLoading() {
  const { t, locale } = useT();
  const c = organizerTipCopy(locale);
  const params = useParams<{ username?: string }>();
  const handle = typeof params?.username === "string" && /^[a-z0-9_]{3,32}$/i.test(params.username) ? params.username.toLowerCase() : null;
  const goBack = useGoBack(handle ? `/organizer/${handle}` : "/causes");
  return <div className={`${kit.screen} ${tip.screen}`} data-testid="tip-loading">
    <WalletHeader title={c("Tip")} backLabel={c("Back")} onBack={goBack} />
    <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>
    <div className={tip.content} aria-hidden="true">
      <section className={tip.recipient}>
        <span className={`${styles.tipAvatar} sl-skel`} />
        <div>{handle ? <strong>@{handle}</strong> : <SkeletonLine width="40%" />}
          {handle && <small>{c("Goes straight to @{handle}’s own wallet. It is a thank-you to the organizer, not a donation to a cause.", { handle })}</small>}</div>
      </section>
      <Card><div className={styles.lines}><SkeletonLine width="28%" center /><SkeletonLine width="30%" height={56} center /><SkeletonLine width="34%" center /><SkeletonLine height={40} /></div></Card>
    </div>
    <CtaBar><WalletButton chevron disabled>{c("Review tip")}</WalletButton></CtaBar>
  </div>;
}
