"use client";

// The prototype's ReceiptMissing (src/components/ReceiptMissing.tsx): a receipt link that points at
// nothing says so and offers the list, in place of dropping the person on another page with no word.
// `unavailable` is the honest state for a receipt that exists but could not be read just now.

import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { receiptCopy } from "@/lib/i18n/activity-receipts";
import { useGoBack } from "@/lib/ui/useGoBack";
import { EmptyState, ScreenHeader, accountKitStyles as kit } from "./AccountKit";

export default function ReceiptMissing({ unavailable = false }: { unavailable?: boolean }) {
  const { locale } = useT();
  const t = receiptCopy(locale);
  const router = useRouter();
  const back = useGoBack("/activity");
  return <div className={kit.screen} data-receipt-state={unavailable ? "unavailable" : "missing"} data-web-wide="" data-web-missing="" data-missing-drawing="">
    <ScreenHeader title={t("receipt")} onBack={back} backLabel={accountCopy(locale).back} />
    {unavailable
      ? <EmptyState art="missing" title={t("unavailableTitle")} line={t("unavailableLine")}>
        <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} onClick={() => router.refresh()}>{t("tryAgain")}</button>
        <button type="button" className={kit.link} style={{ marginTop: 12 }} onClick={() => router.replace("/activity")}>{t("openActivity")}</button>
      </EmptyState>
      : <EmptyState art="missing" title={t("missingTitle")} line={t("missingLine")}>
        <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} onClick={() => router.replace("/activity")}>{t("openActivity")}</button>
      </EmptyState>}
  </div>;
}
