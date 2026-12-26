"use client";

import { longTitle } from "@/lib/ui/web-title";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RiApps2Line, RiArrowDownLine, RiArrowLeftDownLine, RiArrowLeftSLine, RiArrowRightSLine, RiArrowUpLine, RiDoorLockBoxLine, RiFileUploadLine, RiGroupLine, RiHandHeartLine, RiMegaphoneLine, RiRefund2Line, RiSendPlaneLine, RiShieldUserLine, RiStarLine, RiWallet3Line } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { activityCopy, activityDayLabel } from "@/lib/i18n/wallet-activity";
import { inboxTime, receiptCopy } from "@/lib/i18n/activity-receipts";
import { isCauseReportId, isCauseReportStatus, isReportEntityType, isReportUuid, isVaultNgoReport, VAULT_REPORT_SCOPE, type CauseReportStatus } from "@/lib/cause-reports";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import { activityAmountText, activityValueAtTime, approximateFigure, isWalletActivityCursor, USDC_TESTNET_ISSUER, USDC_TESTNET_SAC, walletActivityDetailHref, type WalletActivityContext, type WalletActivityIdentity, type WalletActivityItem, type WalletActivityResult } from "@/lib/wallet-activity";
import { ARISAN_GATHERING_UUID, arisanGatheringScope, arisanRoomHref, type ArisanGatheringInboxResult, type ArisanGatheringNotification } from "@/lib/arisan-gatherings";
import { useGoBack } from "@/lib/ui/useGoBack";
import { ScreenHeader } from "@/components/screens/AccountKit";
import { causeNoticeEntryId, causeNoticeRow, isNewNotice, markInboxSeen, newestNotice, readInboxMark, walletNotice, type CauseNotice, type InboxKind } from "@/lib/inbox";
import { readInboxCauseNotices } from "@/app/inbox-actions";
import { PRIVATE_KEYS, readCached, writeCached } from "@/lib/ui/private-cache";
import { privateCacheOwner } from "@/lib/ui/private-read";
import { inboxCopy } from "@/lib/i18n/inbox";
import { anonymousTip, contextTitle } from "@/lib/activity-receipt";
import { RAMP_PARTNER_NAME } from "@/lib/ramp";
import { hiddenVaultRoute, partnerWalletPath, VAULT_HIDDEN } from "@/lib/vault-key";
import styles from "./NotificationsScreen.module.css";

const labels = {
  en: { title: "Notifications", back: "Back", guestTitle: "Sign in to see notifications", help: "Payments and cause news show up here.", signIn: "Sign in", emptyTitle: "No notifications yet", emptyHelp: "Payments and cause news show up here.", today: "Today", earlier: "Earlier", loading: "Checking your notifications…", unavailable: "Some notifications could not be verified.", retry: "Try again", open: "Open", report: { received: "Your report was received", under_review: "Your report is under review", resolved: "Your report was resolved", no_action: "No action was taken on your report" }, cause: "Cause #{id}", ngo: "NGO {id}", recorded: "Recorded on Stellar", filter: "Filter", all: "All", payments: "Payments", causes: "Causes" },
  id: { title: "Notifikasi", back: "Kembali", guestTitle: "Masuk untuk melihat notifikasi", help: "Pembayaran dan kabar galang dana muncul di sini.", signIn: "Masuk", emptyTitle: "Belum ada notifikasi", emptyHelp: "Pembayaran dan kabar galang dana muncul di sini.", today: "Hari ini", earlier: "Sebelumnya", loading: "Lagi cek notifikasimu…", unavailable: "Sebagian notifikasi belum bisa diverifikasi.", retry: "Coba lagi", open: "Buka", report: { received: "Laporanmu sudah diterima", under_review: "Laporanmu sedang ditinjau", resolved: "Laporanmu sudah selesai ditangani", no_action: "Laporanmu ditutup tanpa tindakan" }, cause: "Galang dana #{id}", ngo: "LSM {id}", recorded: "Tercatat di Stellar", filter: "Filter", all: "Semua", payments: "Pembayaran", causes: "Galang dana" },
  tl: { title: "Mga notification", back: "Bumalik", guestTitle: "Mag-sign in para makita ang notifications", help: "Dito lalabas ang mga payment at update ng fundraiser.", signIn: "Mag-sign in", emptyTitle: "Wala pang notification", emptyHelp: "Dito lalabas ang mga payment at update ng fundraiser.", today: "Ngayon", earlier: "Mas maaga", loading: "Chine-check ang notifications…", unavailable: "Hindi ma-verify ang ilang notification.", retry: "Subukan ulit", open: "Buksan", report: { received: "Natanggap na ang report mo", under_review: "Nire-review ang report mo", resolved: "Na-resolve na ang report mo", no_action: "Walang action na ginawa sa report mo" }, cause: "Fundraiser #{id}", ngo: "NGO {id}", recorded: "Naka-record sa Stellar", filter: "I-filter", all: "Lahat", payments: "Mga payment", causes: "Mga fundraiser" },
  vi: { title: "Thông báo", back: "Quay lại", guestTitle: "Đăng nhập để xem thông báo", help: "Thông báo thanh toán và tin gây quỹ sẽ hiện ở đây.", signIn: "Đăng nhập", emptyTitle: "Chưa có thông báo", emptyHelp: "Thông báo thanh toán và tin gây quỹ sẽ hiện ở đây.", today: "Hôm nay", earlier: "Trước đó", loading: "Đang kiểm tra thông báo…", unavailable: "Chưa xác minh được một số thông báo.", retry: "Thử lại", open: "Mở", report: { received: "Báo cáo của bạn đã được nhận", under_review: "Báo cáo của bạn đang được xem xét", resolved: "Báo cáo của bạn đã được xử lý", no_action: "Không có hành động nào được thực hiện" }, cause: "Mục đích gây quỹ #{id}", ngo: "NGO {id}", recorded: "Đã ghi trên Stellar", filter: "Lọc", all: "Tất cả", payments: "Thanh toán", causes: "Gây quỹ" },
} as const;
/** The screen's words, also drawn by its route loading frame (components/route-loading/NotificationsLoading.tsx). */
export { labels as notificationLabels };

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
/** `href` is null for a row whose page does not open for its reader. */
type InboxEntry = { id: string; createdAt: string; title: string; subtitle: string; href: string | null; kind: InboxKind; unread?: boolean };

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
  return isReportUuid(value.id) && (isCauseReportId(value.causeId) || isVaultNgoReport(value.causeId, value.subjectType, value.subjectId))
    && isReportEntityType(value.subjectType)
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
    && (value.causeVersion === undefined || value.causeVersion === 1 || value.causeVersion === 2 || value.causeVersion === 3 || value.causeVersion === 4 || value.causeVersion === 5)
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
    && (context === undefined || validActivityContext(context))
    && (value.tip === undefined || isRecord(value.tip) && typeof value.tip.anonymous === "boolean")
    && (value.grant === undefined || value.grant === true) && (value.topup === undefined || value.topup === true) && (value.cashout === undefined || value.cashout === true);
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

/** The public username the activity read attached to an address, checked like Activity checks it. */
function identityHandles(activity: WalletActivityRead | null): Map<string, string> {
  const handles = new Map<string, string>();
  for (const entry of (Array.isArray(activity?.identities) ? activity.identities : []).slice(0, 12) as Partial<WalletActivityIdentity>[]) {
    if (entry && typeof entry.address === "string" && /^G[A-Z2-7]{55}$/.test(entry.address)
      && typeof entry.handle === "string" && /^[a-z0-9_]{3,32}$/.test(entry.handle)) handles.set(entry.address, entry.handle);
  }
  return handles;
}

/** The room a deposit line names: the room's public title, else its number. */
function roomName(item: WalletActivityItem, copy: ReturnType<typeof activityCopy>) {
  const context = item.context;
  if (!context || !/^(?:arisan|paluwagan)-/.test(context.type)) return null;
  if (context.title) return context.title;
  return context.referenceId && context.type.startsWith("arisan-") ? copy("arisanName", { id: context.referenceId }) : null;
}

function activitySubtitle(item: WalletActivityItem, copy: ReturnType<typeof activityCopy>, labelsForLocale: (typeof labels)[Locale], locale: Locale, handle: string | null) {
  const context = item.context;
  if (item.grant && !context) return receiptCopy(locale)("kindGrant");
  if (item.cashout || (item.topup && !context)) return RAMP_PARTNER_NAME;
  if (item.tip && !context) return handle ? inboxCopy(locale, "Tip · @{name}", { name: handle }) : anonymousTip(item) ? inboxCopy(locale, "Tip · Anonymous") : receiptCopy(locale)("kindTip");
  // The line under the title names the transaction (source Notifications12: "Sent · @jamamam").
  if (!context) return handle ? inboxCopy(locale, item.direction === "sent" ? "Sent · @{name}" : "Received · @{name}", { name: handle }) : labelsForLocale.recorded;
  if (context.title) return contextTitle(context, locale);
  if (!context.referenceId) return copy(context.type);
  if (context.type.startsWith("campaign-")) return context.referenceId.startsWith("r")
    ? copy("recurringCampaignName", { id: context.referenceId.slice(1) })
    : copy("campaignName", { id: context.referenceId });
  if (context.type.startsWith("arisan-")) return copy("arisanName", { id: context.referenceId });
  return copy(context.type);
}

function inboxEntries(activity: WalletActivityRead | null, reports: CauseReportsRead | null, arisan: Extract<ArisanGatheringInboxResult, { ok: true }> | null, locale: Locale, causes: CauseNotice[] = []): InboxEntry[] {
  const copy = activityCopy(locale);
  const text = labels[locale];
  const entries: InboxEntry[] = [];
  for (const notice of causes) entries.push({ id: causeNoticeEntryId(notice), createdAt: notice.at, ...causeNoticeRow(notice, locale) });
  for (const report of reports?.reports ?? []) entries.push({
    id: `report:${report.id}`,
    createdAt: report.statusUpdatedAt,
    title: text.report[report.status],
    // A Disaster Vault NGO report has no cause: it names the wallet and opens its NGO page, while that page is open.
    ...report.causeId === VAULT_REPORT_SCOPE
      ? { subtitle: text.ngo.replace("{id}", `${report.subjectId.slice(0, 6)}…${report.subjectId.slice(-4)}`), href: hiddenVaultRoute(partnerWalletPath(report.subjectId), VAULT_HIDDEN) ? null : partnerWalletPath(report.subjectId) }
      : { subtitle: text.cause.replace("{id}", report.causeId), href: `/cause/${report.causeId}` },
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
  const handles = identityHandles(activity);
  for (const item of activity?.items ?? []) {
    // From the movement's own asset, as its Activity row reads: XLM unchanged ("10.5 XLM"), USDC in dollars ("$100.00").
    // For a viewer whose money is USDC an XLM movement reads its dollars at the time ("≈ $2.36"), never XLM (owner
    // decision, 7 Dec 2026), or "Value unavailable".
    const atTime = activityValueAtTime(item);
    const amount = atTime ? atTime.usd ? approximateFigure(atTime.usd) : receiptCopy(locale)("valueUnavailable") : activityAmountText(item, "list");
    // Decided per row: an Anonymous tip received never takes a name, even one this page knows from another row.
    const handle = item.counterparty && !item.context && !anonymousTip(item) ? handles.get(item.counterparty) ?? null : null;
    const notice = walletNotice(item, amount, locale, handle, roomName(item, copy));
    entries.push({
      id: `activity:${item.id}`,
      createdAt: item.createdAt,
      title: notice.title,
      subtitle: activitySubtitle(item, copy, text, locale, handle),
      // A notice opens its own receipt (Notifications12); only a movement with no receipt route
      // falls back to the transaction page.
      href: walletActivityDetailHref(item) ?? `/tx/${item.hash.toLowerCase()}`,
      kind: notice.kind,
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

/** One round icon per kind (source `FeedIcon`). */
const FEED_ICON: Record<InboxKind, typeof RiMegaphoneLine> = {
  report: RiMegaphoneLine, arisan: RiGroupLine, sent: RiSendPlaneLine, received: RiArrowLeftDownLine, donated: RiHandHeartLine,
  vault: RiDoorLockBoxLine, room: RiGroupLine, topup: RiArrowDownLine, withdraw: RiArrowUpLine, payout: RiArrowLeftDownLine,
  rate: RiStarLine, live: RiMegaphoneLine, proof: RiFileUploadLine, refund: RiRefund2Line, identity: RiShieldUserLine,
};

/** A row of the inbox: a link to what it is about, or, with nowhere to go, the same words in the same place. */
function EntryRow({ entry, open, className, children }: { entry: InboxEntry; open: string; className: string; children: ReactNode }) {
  return entry.href ? <Link className={className} href={entry.href} aria-label={`${entry.title}. ${open}`}>{children}</Link>
    : <div className={className}>{children}</div>;
}

type WebFilter = "all" | "payments" | "causes";
const WEB_FILTERS = ["all", "payments", "causes"] as const;
/** Which filter of the web rail a kind falls under: money that moved in or out of the wallet is Payments, a gift to a
 *  cause and a cause's own news (live, proof to rate, a report's outcome) is Causes. The Disaster Vault, Arisan rooms and
 *  the account's own identity check are neither, so they show under All only. */
const KIND_FILTER: Record<InboxKind, Exclude<WebFilter, "all"> | null> = {
  sent: "payments", received: "payments", topup: "payments", withdraw: "payments", payout: "payments",
  donated: "causes", live: "causes", rate: "causes", report: "causes", proof: "causes", refund: "causes",
  vault: null, room: null, arisan: null, identity: null,
};
const FILTER_ICON: Record<WebFilter, typeof RiMegaphoneLine> = { all: RiApps2Line, payments: RiWallet3Line, causes: RiHandHeartLine };

/** Notifications across a computer's window (owner, 20 Dec 2026: "jangan seperti tampilan hp"): the web pages' title row,
 *  a sticky rail of filters (All, Payments, Causes) read from the rows the screen already has, and the day groups with
 *  wider rows beside it. The guest, loading, warning and empty states are the phone screen's, in the main column. */
export function WebNotifications({ copy, locale, onBack, guest, loading, pending, unavailable, entries, seenAt, onRetry }: {
  copy: (typeof labels)[Locale]; locale: Locale; onBack: () => void; guest: boolean; loading: boolean; pending: boolean;
  unavailable: boolean; entries: InboxEntry[]; seenAt: number | null; onRetry: () => void;
}) {
  const [filter, setFilter] = useState<WebFilter>("all");
  const shown = filter === "all" ? entries : entries.filter(entry => KIND_FILTER[entry.kind] === filter);
  const groups = notificationGroups(shown, locale, copy.today, copy.earlier);
  const count = (key: WebFilter) => key === "all" ? entries.length : entries.filter(entry => KIND_FILTER[entry.kind] === key).length;
  const empty = (title: string, help: string | null, action: ReactNode = null) => <section className={styles.webEmpty}>
    <Image className={styles.webEmptyArt} src="/illustrations/empty-bell.png" alt="" width={200} height={200} />
    <h2>{title}</h2>
    {help ? <p>{help}</p> : null}
    {action}
  </section>;
  return <div className={styles.webPage} data-web-only data-web-wide data-web-notifications>
    <header className={styles.webHead}>
      <button type="button" className={styles.webBack} aria-label={copy.back} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1 data-long={longTitle(copy.title)}>{copy.title}</h1>
    </header>
    <div className={styles.webColumns} data-guest={guest ? "" : undefined}>
      {guest ? null : <nav className={styles.webRail} aria-label={copy.filter}>
        <p>{copy.filter}</p>
        <ol>{WEB_FILTERS.map(key => {
          const Icon = FILTER_ICON[key];
          return <li key={key}><button type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
            <span aria-hidden="true"><Icon size={20} /></span>{copy[key]}{loading ? null : <b>{count(key)}</b>}
          </button></li>;
        })}</ol>
      </nav>}
      <div className={styles.webMain}>
        {guest ? empty(copy.guestTitle, copy.help, <Link className={styles.signIn} href="/signin?next=%2Fnotifications">{copy.signIn}</Link>) : loading ? <p className={styles.loading} role="status">{copy.loading}</p> : <>
          {unavailable ? <p className={styles.error} role="alert">
            {copy.unavailable} <button type="button" onClick={onRetry}>{copy.retry}</button>
          </p> : null}
          {!entries.length && !unavailable && !pending ? empty(copy.emptyTitle, copy.emptyHelp)
            : entries.length && !groups.length && !pending ? empty(copy.emptyTitle, null) : null}
          {groups.map(group => <section className={styles.webGroup} aria-label={group.title} key={group.title}>
            <h2>{group.title}</h2>
            <ul className={styles.webList}>{group.entries.map(entry => {
              const Icon = FEED_ICON[entry.kind];
              return <li key={entry.id}>
                {/* On a computer a payment opens in Activity, its row picked and its receipt in the panel beside the list. */}
                <EntryRow className={styles.webRow} entry={{ ...entry, href: entry.href?.replace(/^\/activity\//, "/activity?receipt=") ?? null }} open={copy.open}>
                  <span className={styles.webIcon} data-filter={KIND_FILTER[entry.kind] ?? undefined} aria-hidden="true"><Icon size={22} /></span>
                  <span className={styles.webText}>
                    <strong>{entry.title}</strong>
                    <span>{entry.subtitle}</span>
                  </span>
                  <span className={styles.webTime}>{entry.unread ?? isNewNotice(entry.createdAt, seenAt) ? <span className={styles.unread} role="img" aria-label={unreadLabels[locale]} /> : null}<time dateTime={entry.createdAt}>{inboxTime(entry.createdAt, locale)}</time></span>
                  {entry.href ? <RiArrowRightSLine className={styles.webChev} size={20} aria-hidden="true" /> : null}
                </EntryRow>
              </li>;
            })}</ul>
          </section>)}
          {pending && !unavailable ? <p className={styles.loading} role="status">{copy.loading}</p> : null}
        </>}
      </div>
    </div>
  </div>;
}

export default function NotificationsScreen() {
  const { locale } = useT();
  const web = useWebView();
  const copy = labels[locale as Locale] ?? labels.en;
  const goBack = useGoBack("/");
  const walletActivity = useOwnedAccountRead("/api/account/activity", validWalletActivity);
  const causeReports = useOwnedAccountRead("/api/cause-reports", validCauseReports);
  const arisanInbox = useOwnedAccountRead("/api/arisan/gatherings/inbox", validArisanInbox);
  const arisanStatus = arisanInbox.status;
  // Cause v2 news for this wallet (source Notifications12): "Rate the proof" on a stage it gave to, "<cause> is live"
  // for a cause it created. Read from the chain at once, beside the three account reads (perf round 3): the server finds
  // the account's donations itself, so this no longer waits for /api/account/activity. Read again only when Activity
  // later names a different owner than the notices were read for (an account switch); the owner check below hides
  // another owner's notices meanwhile.
  const [causeNotices, setCauseNotices] = useState<{ ownerId: string; notices: CauseNotice[] } | null>(null);
  const activityOwner = walletActivity.status === "ready" ? walletActivity.value?.ownerId ?? null : null;
  const noticesRead = useRef<{ owner: string | null } | null>(null);
  // Set when that read may have missed an open refund: the inbox then says so instead of looking empty.
  const [causesUnread, setCausesUnread] = useState(false);
  const [causesTry, setCausesTry] = useState(0);
  useEffect(() => {
    const started = noticesRead.current;
    if (started && (activityOwner === null || started.owner === null || started.owner === activityOwner)) return;
    const read = { owner: null as string | null };
    noticesRead.current = read;
    // The notices this tab last read for this account show while they are read again (lib/ui/private-cache.ts).
    void privateCacheOwner().then(owner => {
      const kept = readCached<{ ownerId: string; notices: CauseNotice[] }>(owner, PRIVATE_KEYS.causeNotices)?.value;
      if (noticesRead.current === read && read.owner === null && kept?.ownerId === owner && Array.isArray(kept.notices))
        setCauseNotices(current => current ?? kept);
    }).catch(() => {});
    const since = Date.now();
    void readInboxCauseNotices().then(result => {
      if (noticesRead.current !== read) return;
      read.owner = result.ok ? result.ownerId : "";
      setCausesUnread(!result.complete);
      if (result.ok) {
        const notices = { ownerId: result.ownerId, notices: result.notices };
        // Not kept when a money write or a sign-out (any tab) dropped it while this read ran.
        if (result.complete) writeCached(result.ownerId, PRIVATE_KEYS.causeNotices, notices, { since });
        setCauseNotices(notices);
      }
    }).catch(() => { if (noticesRead.current === read) { read.owner = ""; setCausesUnread(true); } });
  }, [activityOwner, causesTry]);
  const arisanValue = arisanInbox.value;
  const refreshArisan = arisanInbox.refresh;
  const handledArisanOwner = useRef<string | null>(null);
  const guest = walletActivity.status === "guest" && causeReports.status === "guest" && arisanStatus === "guest";
  const statuses = [walletActivity.status, causeReports.status, arisanStatus];
  // Each section shows as soon as its own read arrives: the page waits on nothing but the first answer, and the
  // loading line stays under the rows until the last one is in.
  const loading = statuses.every(status => status === "loading");
  const pending = statuses.some(status => status === "loading");
  const owners = [walletActivity.value?.ownerId, causeReports.value?.ownerId, arisanValue?.ownerId, causeNotices?.ownerId].filter((value): value is string => Boolean(value));
  const ownerMismatch = new Set(owners).size > 1;
  const settled = statuses.filter(status => status !== "loading");
  const authMismatch = settled.some(status => status === "guest") && !settled.every(status => status === "guest");
  const unavailable = causesUnread || statuses.includes("unavailable") || ownerMismatch || authMismatch;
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
    ownerMismatch || authMismatch || arisanStatus !== "ready" ? null : arisanValue, locale as Locale,
    ownerMismatch || authMismatch ? [] : causeNotices?.notices ?? []);
  const groups = notificationGroups(entries, locale as Locale, copy.today, copy.earlier);
  // A notice since the last visit carries a dot; opening the inbox is the visit (source Notifications12, `unseen`).
  // The baseline is read once per account, before this visit marks everything seen.
  // The baseline is taken from the first section that arrives; the visit is marked only once every section is in.
  const owner = !guest && !loading && !unavailable && owners.length ? owners[0] : null;
  const seenAt = useMemo(() => owner ? readInboxMark(owner).seenAt : null, [owner]);
  const newest = newestNotice(entries.map(entry => entry.createdAt));
  useEffect(() => { if (owner && !pending) markInboxSeen(owner, newest); }, [owner, pending, newest]);
  const refresh = () => { walletActivity.refresh(); causeReports.refresh(); refreshArisan(); noticesRead.current = null; setCausesTry(attempt => attempt + 1); };

  // With nothing to list (signed out, loading, empty) the screen is one page (data-one-page, app/globals.css).
  const phone = <div className={styles.screen} data-one-page={groups.length ? undefined : ""}>
    <ScreenHeader title={copy.title} onBack={goBack} backLabel={copy.back} />
    <div className={styles.body}>
      {guest ? <section className={styles.empty}>
        <Image className={styles.emptyArt} src="/illustrations/empty-bell.png" alt="" width={240} height={240} data-give="" />
        <h2>{copy.guestTitle}</h2>
        <p>{copy.help}</p>
        <Link className={styles.signIn} href="/signin?next=%2Fnotifications">{copy.signIn}</Link>
      </section> : loading ? <p className={styles.loading} role="status">{copy.loading}</p> : <>
        {unavailable ? <p className={styles.error} role="alert">
          {copy.unavailable} <button type="button" onClick={refresh}>{copy.retry}</button>
        </p> : null}
        {!groups.length && !unavailable && !pending ? <section className={styles.empty}>
          <Image className={styles.emptyArt} src="/illustrations/empty-bell.png" alt="" width={240} height={240} data-give="" />
          <h2>{copy.emptyTitle}</h2>
          <p>{copy.emptyHelp}</p>
        </section> : null}
        {groups.map(group => <section className={styles.group} aria-label={group.title} key={group.title}>
          <h2>{group.title}</h2>
          <ul className={`${styles.list} sl-stagger`}>{group.entries.map(entry => {
            const Icon = FEED_ICON[entry.kind];
            return <li className={styles.item} key={entry.id}>
              <EntryRow className={styles.row} entry={entry} open={copy.open}>
                <span className={styles.icon} aria-hidden="true"><Icon size={20} /></span>
                <span className={styles.itemText}>
                  <strong className={styles.title}>{entry.title}</strong>
                  <span className={styles.subtitle}>{entry.subtitle}</span>
                </span>
                <span className={styles.time}><time dateTime={entry.createdAt}>{inboxTime(entry.createdAt, locale as Locale)}</time>{entry.unread ?? isNewNotice(entry.createdAt, seenAt) ? <span className={styles.unread} role="img" aria-label={unreadLabels[locale as Locale]} /> : null}</span>
                <span className={styles.chev} aria-hidden="true">{entry.href ? <RiArrowRightSLine size={18} /> : null}</span>
              </EntryRow>
            </li>;
          })}</ul>
        </section>)}
        {pending && !unavailable ? <p className={styles.loading} role="status">{copy.loading}</p> : null}
      </>}
    </div>
  </div>;
  // The web version on a computer: its own layout (WebNotifications), the phone screen kept underneath out of sight
  // (globals.css [data-web-notifications] ~ *), as Causes, the Vault and Docs do. One set of reads drives both.
  return web ? <><WebNotifications copy={copy} locale={locale as Locale} onBack={goBack} guest={guest} loading={loading} pending={pending}
    unavailable={unavailable} entries={entries} seenAt={seenAt} onRetry={refresh} />{phone}</> : phone;
}
