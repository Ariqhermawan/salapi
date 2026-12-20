"use client";

import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { ScreenHeader } from "@/components/screens/AccountKit";
import { notificationLabels, WebNotifications } from "@/components/screens/NotificationsScreen";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "@/components/screens/NotificationsScreen.module.css";

/** Notifications while its screen arrives: the header (Back works) and the screen's own loading line, exactly as the
 *  screen draws them while its reads are in flight. The page itself reads nothing on the server. In the web version the
 *  web layout's own loading look comes first, so a computer's window keeps its width (as VaultLoading does). */
export default function NotificationsLoading() {
  const { locale } = useT();
  const web = useWebView();
  const copy = notificationLabels[locale as keyof typeof notificationLabels] ?? notificationLabels.en;
  const goBack = useGoBack("/");
  const phone = <div className={styles.screen} data-testid="notifications-loading">
    <ScreenHeader title={copy.title} onBack={goBack} backLabel={copy.back} />
    <div className={styles.body}><p className={styles.loading} role="status">{copy.loading}</p></div>
  </div>;
  return web ? <><WebNotifications copy={copy} locale={locale as keyof typeof notificationLabels} onBack={goBack} guest={false} loading pending
    unavailable={false} entries={[]} seenAt={null} onRetry={() => {}} />{phone}</> : phone;
}
