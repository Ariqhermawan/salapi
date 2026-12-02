"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { RiArrowLeftDownLine, RiArrowLeftSLine, RiArrowRightSLine, RiGroupLine, RiHandHeartLine, RiMegaphoneLine, RiSendPlaneLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { activityCopy, activityDayLabel } from "@/lib/i18n/wallet-activity";
import { inboxTime } from "@/lib/i18n/activity-receipts";
import { isCauseReportId, isCauseReportStatus, isReportEntityType, isReportUuid, type CauseReportStatus } from "@/lib/cause-reports";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import { activityStroopsToXlm, isWalletActivityCursor, USDC_TESTNET_ISSUER, USDC_TESTNET_SAC, walletActivityDetailHref, type WalletActivityContext, type WalletActivityItem, type WalletActivityResult } from "@/lib/wallet-activity";
import { ARISAN_GATHERING_UUID, arisanGatheringScope, arisanRoomHref, type ArisanGatheringInboxResult, type ArisanGatheringNotification } from "@/lib/arisan-gatherings";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./NotificationsScreen.module.css";

const labels = {
  en: { title: "Notifications", back: "Back", guestTitle: "Sign in to see notifications", help: "Payments and report updates show up here.", signIn: "Sign in", emptyTitle: "No notifications yet", emptyHelp: "Confirmed payments and report updates show up here.", today: "Today", earlier: "Earlier", loading: "Checking your notifications…", unavailable: "Some notifications could not be verified.", retry: "Try again", open: "Open", donation: "Your {amount} donation was confirmed", sent: "You sent {amount}", received: "You received {amount}", report: { received: "Your report was received", under_review: "Your report is under review", resolved: "Your report was resolved", no_action: "No action was taken on your report" }, cause: "Cause #{id}", recorded: "Recorded on Stellar" },
  id: { title: "Notifikasi", back: "Kembali", guestTitle: "Masuk untuk melihat notifikasi", help: "Pembayaran dan update laporan akan muncul di sini.", signIn: "Masuk", emptyTitle: "Belum ada notifikasi", emptyHelp: "Pembayaran terkonfirmasi dan update laporan akan muncul di sini.", today: "Hari ini", earlier: "Sebelumnya", loading: "Memeriksa notifikasimu…", unavailable: "Sebagian notifikasi belum bisa diverifikasi.", retry: "Coba lagi", open: "Buka", donation: "Donasi {amount}-mu dikonfirmasi", sent: "Kamu mengirim {amount}", received: "Kamu menerima {amount}", report: { received: "Laporanmu telah diterima", under_review: "Laporanmu sedang ditinjau", resolved: "Laporanmu telah diselesaikan", no_action: "Tidak ada tindakan atas laporanmu" }, cause: "Galang dana #{id}", recorded: "Tercatat di Stellar" },
  tl: { title: "Mga notification", back: "Bumalik", guestTitle: "Mag-sign in para makita ang notifications", help: "Dito lalabas ang mga bayad at update sa ulat.", signIn: "Mag-sign in", emptyTitle: "Wala pang notification", emptyHelp: "Dito lalabas ang mga kumpirmadong bayad at update sa ulat.", today: "Ngayon", earlier: "Mas maaga", loading: "Sinusuri ang notifications…", unavailable: "Hindi ma-verify ang ilang notification.", retry: "Subukan ulit", open: "Buksan", donation: "Kumpirmado ang donasyon mong {amount}", sent: "Nagpadala ka ng {amount}", received: "Nakatanggap ka ng {amount}", report: { received: "Natanggap ang ulat mo", under_review: "Sinusuri ang ulat mo", resolved: "Nalutas ang ulat mo", no_action: "Walang aksyong ginawa sa ulat mo" }, cause: "Fundraiser #{id}", recorded: "Naitala sa Stellar" },
  vi: { title: "Thông báo", back: "Quay lại", guestTitle: "Đăng nhập để xem thông báo", help: "Thanh toán và cập nhật báo cáo sẽ xuất hiện tại đây.", signIn: "Đăng nhập", emptyTitle: "Chưa có thông báo", emptyHelp: "Thanh toán đã xác nhận và cập nhật báo cáo sẽ xuất hiện tại đây.", today: "Hôm nay", earlier: "Trước đó", loading: "Đang kiểm tra thông báo…", unavailable: "Không thể xác minh một số thông báo.", retry: "Thử lại", open: "Mở", donation: "Khoản quyên góp {amount} đã xác nhận", sent: "Bạn đã gửi {amount}", received: "Bạn đã nhận {amount}", report: { received: "Báo cáo của bạn đã được nhận", under_review: "Báo cáo của bạn đang được xem xét", resolved: "Báo cáo của bạn đã được xử lý", no_action: "Không có hành động nào được thực hiện" }, cause: "Mục đích gây quỹ #{id}", recorded: "Đã ghi trên Stellar" },
} as const;

type Locale = keyof typeof labels;
const unreadLabels: Record<Locale, string> = { en: "New", id: "Baru", tl: "Bago", vi: "Mới" };
type Report = {
  id: string;
  causeId: string;
  subjectType: "cause" | "ngo" | "organizer";
  subjectId: string;
  reason: string;
  status: CauseReportStatus;
  submittedAt: string;
  statusUpdatedAt: string;
  closedAt: string | null;
  evidencePurgedAt: string | null;
};
type CauseReportsRead = { ok: true; ownerId: string; reports: Report[] };
type WalletActivityRead = Extract<WalletActivityResult, { ok: true }>;
type InboxEntry = { id: string; createdAt: string; title: string; subtitle: string; href: string; kind: "report" | "sent" | "received" | "donated" | "arisan"; unread?: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REPORT_REASONS = ["fraud", "scam", "misleading_story", "money_not_used", "other"];
const ARISAN_NOTICE_TYPES = ["meeting_updated", "meeting_day_before", "meeting_hour_before", "funding_complete", "started", "round_changed", "completed", "cancelled", "funding_deadline_day_before", "funding_deadline_hour_before", "commit_deadline_hour_before", "reveal_deadline_hour_before"];
const ACTIVITY_CONTEXTS: readonly WalletActivityContext["type"][] = ["campaign-donation", "campaign-refund", "campaign-payout", "arisan-funding", "arisan-win", "arisan-refund", "paluwagan-funding", "paluwagan-payout", "disaster-contribution", "disaster-payout", "savings-deposit", "savings-withdrawal", "wallet-withdrawal"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validReport(value: unknown): value is Report {
  if (!isRecord(value)) return false;
  return isReportUuid(value.id) && isCauseReportId(value.causeId) && isReportEntityType(value.subjectType)
    && typeof value.subjectId === "string" && value.subjectId.length > 0 && value.subjectId.length <= 128
    && typeof value.reason === "string" && REPORT_REASONS.includes(value.reason)
    && isCauseReportStatus(value.status) && validTimestamp(value.submittedAt) && validTimestamp(value.statusUpdatedAt)
    && (value.closedAt === null || validTimestamp(value.closedAt))
    && (value.evidencePurgedAt === null || validTimestamp(value.evidencePurgedAt));
}

function validCauseReports(value: unknown): value is CauseReportsRead {
  return isRecord(value) && value.ok === true && typeof value.ownerId === "string" && UUID.test(value.ownerId)
    && Array.isArray(value.reports) && value.reports.length <= 50 && value.reports.every(validReport);
}

function validActivityContext(value: unknown): value is WalletActivityContext {
  if (!isRecord(value) || !ACTIVITY_CONTEXTS.includes(value.type as WalletActivityContext["type"])) return false;
  if (value.type === "wallet-withdrawal")
    return value.referenceId === null && value.title === null && value.contractId === undefined;
  const referenceId = value.referenceId;
  return typeof value.contractId === "string" && /^C[A-Z2-7]{55}$/.test(value.contractId)
    && (referenceId === null || typeof referenceId === "string" && /^(?:[1-9]\d{0,19}|r[1-9]\d{0,19})$/.test(referenceId))
    && (value.title === null || typeof value.title === "string" && value.title.length <= 160)
    && (value.circleId === undefined || typeof value.circleId === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.circleId) && value.circleId.length <= 80)
    && (value.causeVersion === undefined || value.causeVersion === 1 || value.causeVersion === 2)
    && (value.organizerFeeBps === undefined || Number.isInteger(value.organizerFeeBps) && Number(value.organizerFeeBps) >= 0 && Number(value.organizerFeeBps) <= 500)
    && (value.category === undefined || typeof value.category === "string" && value.category.length <= 40);
}

function validActivityItem(value: unknown): value is WalletActivityItem {
  if (!isRecord(value)) return false;
  const asset = value.asset;
  const knownAsset = isRecord(asset) && asset.network === "testnet" && asset.decimals === 7
    && (asset.code === "XLM" && asset.issuer === null && asset.contractId === null
      || asset.code === "USDC" && asset.issuer === USDC_TESTNET_ISSUER && asset.contractId === USDC_TESTNET_SAC);
  const context = value.context;
  return typeof value.id === "string" && value.id.length > 0 && value.id.length <= 256
    && typeof value.hash === "string" && /^[a-f0-9]{64}$/i.test(value.hash)
    && validTimestamp(value.createdAt) && (value.direction === "sent" || value.direction === "received")
    && typeof value.amountStroops === "string" && /^\d{1,40}$/.test(value.amountStroops)
    && knownAsset && ["payment", "soroban-transfer", "account-created", "path-payment"].includes(String(value.kind))
    && (context === undefined || validActivityContext(context));
}

function validWalletActivity(value: unknown): value is WalletActivityRead {
  if (!isRecord(value) || value.ok !== true || typeof value.ownerId !== "string" || !UUID.test(value.ownerId)
    || value.address !== null && (typeof value.address !== "string" || !/^G[A-Z2-7]{55}$/.test(value.address))
    || !Array.isArray(value.items) || value.items.length > 30 || !value.items.every(validActivityItem)) return false;
  return value.nextCursor === null || isWalletActivityCursor(value.nextCursor);
}

function validArisanNotification(value: unknown): value is ArisanGatheringNotification {
  if (!isRecord(value)) return false;
  const scope = arisanGatheringScope(value);
  return !!scope && typeof value.id === "string" && ARISAN_GATHERING_UUID.test(value.id)
    && typeof value.contractId === "string" && /^C[A-Z2-7]{55}$/.test(value.contractId)
    && typeof value.type === "string" && ARISAN_NOTICE_TYPES.includes(value.type)
    && typeof value.title === "string" && value.title.length > 0 && value.title.length <= 160
    && typeof value.body === "string" && value.body.length > 0 && value.body.length <= 1200
    && typeof value.roomName === "string" && value.roomName.length > 0 && value.roomName.length <= 120
    && validTimestamp(value.createdAt) && (value.readAt === null || validTimestamp(value.readAt))
    && (value.gatheringRevision === null || Number.isSafeInteger(value.gatheringRevision) && Number(value.gatheringRevision) > 0)
    && (value.startsAt === null || validTimestamp(value.startsAt))
    && typeof value.href === "string" && value.href.length <= 120;
}

function validArisanInbox(value: unknown): value is Extract<ArisanGatheringInboxResult, { ok: true }> {
  return isRecord(value) && value.ok === true && typeof value.ownerId === "string" && UUID.test(value.ownerId)
    && Array.isArray(value.notifications) && value.notifications.length <= 50 && value.notifications.every(validArisanNotification)
    && Number.isSafeInteger(value.unreadCount) && Number(value.unreadCount) >= 0
    && value.delivery === "in_app";
}

function activitySubtitle(item: WalletActivityItem, copy: ReturnType<typeof activityCopy>, labelsForLocale: (typeof labels)[Locale]) {
  const context = item.context;
  if (!context) return labelsForLocale.recorded;
  if (context.title) return context.title;
  if (!context.referenceId) return copy(context.type);
  if (context.type.startsWith("campaign-")) return context.referenceId.startsWith("r")
    ? copy("recurringCampaignName", { id: context.referenceId.slice(1) })
    : copy("campaignName", { id: context.referenceId });
  if (context.type.startsWith("arisan-")) return copy("arisanName", { id: context.referenceId });
  return copy(context.type);
}

function inboxEntries(activity: WalletActivityRead | null, reports: CauseReportsRead | null, arisan: Extract<ArisanGatheringInboxResult, { ok: true }> | null, locale: Locale): InboxEntry[] {
  const copy = activityCopy(locale);
  const text = labels[locale];
  const entries: InboxEntry[] = [];
  for (const report of reports?.reports ?? []) entries.push({
    id: `report:${report.id}`,
    createdAt: report.statusUpdatedAt,
    title: text.report[report.status],
    subtitle: text.cause.replace("{id}", report.causeId),
    href: `/cause/${report.causeId}`,
    kind: "report",
  });
  for (const notification of arisan?.notifications ?? []) {
    const scope = arisanGatheringScope(notification);
    if (!scope) continue;
    entries.push({
      id: `arisan:${notification.id}`,
      createdAt: notification.createdAt,
      title: notification.title,
      subtitle: `${notification.roomName} · ${notification.body}`,
      href: arisanRoomHref(scope),
      kind: "arisan",
      unread: !notification.readAt,
    });
  }
  for (const item of activity?.items ?? []) {
    const amount = `${activityStroopsToXlm(item.amountStroops)} ${item.asset.code}`;
    const donation = item.direction === "sent" && (item.context?.type === "campaign-donation" || item.context?.type === "disaster-contribution");
    entries.push({
      id: `activity:${item.id}`,
      createdAt: item.createdAt,
      title: donation ? text.donation.replace("{amount}", amount) : (item.direction === "sent" ? text.sent : text.received).replace("{amount}", amount),
      subtitle: activitySubtitle(item, copy, text),
      // A notice opens its own receipt (Notifications12); only a movement with no receipt route
      // falls back to the transaction page.
      href: walletActivityDetailHref(item) ?? `/tx/${item.hash.toLowerCase()}`,
      kind: donation ? "donated" : item.direction,
    });
  }
  return entries.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function notificationGroups(entries: InboxEntry[], locale: Locale, today: string, earlier: string) {
  const groups: { title: string; entries: InboxEntry[] }[] = [];
  const activityText = activityCopy(locale);
  for (const entry of entries) {
    const title = activityDayLabel(entry.createdAt, locale) === activityText("today") ? today : earlier;
    let group = groups.at(-1);
    if (!group || group.title !== title) groups.push(group = { title, entries: [] });
    group.entries.push(entry);
  }
  return groups;
}

const FEED_ICON = { report: RiMegaphoneLine, arisan: RiGroupLine, sent: RiSendPlaneLine, received: RiArrowLeftDownLine, donated: RiHandHeartLine } as const;

export default function NotificationsScreen() {
  const { locale } = useT();
  const copy = labels[locale as Locale] ?? labels.en;
  const goBack = useGoBack("/");
  const walletActivity = useOwnedAccountRead("/api/account/activity", validWalletActivity);
  const causeReports = useOwnedAccountRead("/api/cause-reports", validCauseReports);
  const arisanInbox = useOwnedAccountRead("/api/arisan/gatherings/inbox", validArisanInbox);
  const arisanStatus = arisanInbox.status;
  const arisanValue = arisanInbox.value;
  const refreshArisan = arisanInbox.refresh;
  const handledArisanOwner = useRef<string | null>(null);
  const guest = walletActivity.status === "guest" && causeReports.status === "guest" && arisanStatus === "guest";
  const loading = walletActivity.status === "loading" || causeReports.status === "loading" || arisanStatus === "loading";
  const owners = [walletActivity.value?.ownerId, causeReports.value?.ownerId, arisanValue?.ownerId].filter((value): value is string => Boolean(value));
  const ownerMismatch = new Set(owners).size > 1;
  const statuses = [walletActivity.status, causeReports.status, arisanStatus];
  const authMismatch = statuses.some(status => status === "guest") && !statuses.every(status => status === "guest");
  const unavailable = statuses.includes("unavailable") || ownerMismatch || authMismatch;
  useEffect(() => {
    const inbox = arisanValue;
    if (!inbox || arisanStatus !== "ready" || ownerMismatch || authMismatch) {
      handledArisanOwner.current = null;
      return;
    }
    if (handledArisanOwner.current === inbox.ownerId) return;
    handledArisanOwner.current = inbox.ownerId;
    const unreadIds = inbox.notifications.filter(item => !item.readAt).map(item => item.id);
    if (!unreadIds.length) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    void fetch("/api/arisan/gatherings/inbox", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: unreadIds }), signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const result: unknown = await response.json();
      if (!isRecord(result) || result.ok !== true || !Number.isSafeInteger(result.marked)) return;
      if (Number(result.marked) !== unreadIds.length) refreshArisan();
    }).catch(() => {}).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [arisanStatus, arisanValue, refreshArisan, ownerMismatch, authMismatch]);
  const entries = inboxEntries(ownerMismatch || authMismatch || walletActivity.status !== "ready" ? null : walletActivity.value,
    ownerMismatch || authMismatch || causeReports.status !== "ready" ? null : causeReports.value,
    ownerMismatch || authMismatch || arisanStatus !== "ready" ? null : arisanValue, locale as Locale);
  const groups = notificationGroups(entries, locale as Locale, copy.today, copy.earlier);
  const refresh = () => { walletActivity.refresh(); causeReports.refresh(); refreshArisan(); };

  return <div className={styles.screen}>
    <header className={styles.header}>
      <button type="button" className={styles.back} aria-label={copy.back} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1>{copy.title}</h1>
    </header>
    <main className={styles.body}>
      {guest ? <section className={styles.empty}>
        <Image className={styles.emptyArt} src="/illustrations/empty-bell.png" alt="" width={240} height={240} />
        <h2>{copy.guestTitle}</h2>
        <p>{copy.help}</p>
        <Link className={styles.signIn} href="/signin?next=%2Fnotifications">{copy.signIn}</Link>
      </section> : loading ? <p className={styles.loading} role="status">{copy.loading}</p> : <>
        {unavailable ? <p className={styles.error} role="alert">
          {copy.unavailable} <button type="button" onClick={refresh}>{copy.retry}</button>
        </p> : null}
        {!groups.length && !unavailable ? <section className={styles.empty}>
          <Image className={styles.emptyArt} src="/illustrations/empty-bell.png" alt="" width={240} height={240} />
          <h2>{copy.emptyTitle}</h2>
          <p>{copy.emptyHelp}</p>
        </section> : null}
        {groups.map(group => <section className={styles.group} aria-label={group.title} key={group.title}>
          <h2>{group.title}</h2>
          <ul className={styles.list}>{group.entries.map(entry => {
            const Icon = FEED_ICON[entry.kind];
            return <li className={styles.item} key={entry.id}>
              <Link className={styles.row} href={entry.href} aria-label={`${entry.title}. ${copy.open}`}>
                <span className={styles.icon} aria-hidden="true"><Icon size={20} /></span>
                <span className={styles.itemText}>
                  <strong className={styles.title}>{entry.title}</strong>
                  <span className={styles.subtitle}>{entry.subtitle}</span>
                </span>
                <span className={styles.time}><time dateTime={entry.createdAt}>{inboxTime(entry.createdAt, locale as Locale)}</time>{entry.unread ? <span className={styles.unread} role="img" aria-label={unreadLabels[locale as Locale]} /> : null}</span>
                <span className={styles.chev} aria-hidden="true"><RiArrowRightSLine size={18} /></span>
              </Link>
            </li>;
          })}</ul>
        </section>)}
      </>}
    </main>
  </div>;
}
