"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowDownLine, RiArrowLeftDownLine, RiArrowRightUpLine, RiArrowUpLine, RiDoorLockBoxLine, RiGift2Line, RiGroupLine, RiHandHeartLine, RiHeartFill, RiSendPlaneLine, RiWalletLine } from "@remixicon/react";
import { readWalletActivity } from "@/lib/ui/wallet-activity-read";
import { knownOwner, PRIVATE_CACHE_INVALIDATED, PRIVATE_KEYS, readCached, rememberOwner, revalidateCached } from "@/lib/ui/private-cache";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { watchWalletActivity } from "@/lib/ui/watchWalletActivity";
import { replaceAppView } from "@/lib/ui/app-navigation";
import { activityAmountParts, activityContextHref, activityUsdcEquivalent, activityValueAtTime, approximateSignedFigure, filterWalletActivity, foldGiftTipRows, parseWalletActivityDetailId, signedAmountFigure, spokenAmountFigure, walletActivityDetailHref, type GiftTipRow, type WalletActivityFilter, type WalletActivityIdentity, type WalletActivityItem, type WalletActivityResult } from "@/lib/wallet-activity";
import { newestNotice, noteInboxLatest } from "@/lib/inbox";
import { anonymousTip, cardKindLabel, cardSide, purposeName, receiptKind, receiptTitle } from "@/lib/activity-receipt";
import { receiptCopy } from "@/lib/i18n/activity-receipts";
import { causeCopy } from "@/lib/i18n/cause-v42";
import AccountAvatar from "@/components/AccountAvatar";
import PersonLink from "@/components/ui/PersonLink";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { Ico, T } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { activityCopy, activityDayLabel } from "@/lib/i18n/wallet-activity";
import type { Locale } from "@/lib/i18n/config";
import { causeRowCover, donationRowCover, vaultCircleCover } from "@/lib/vault-campaign-cover";
import MediaImg from "@/components/ui/MediaImg";
import { formatLocal } from "@/lib/ui/currency";
import { isLocalPreview, PREVIEW_WALLET } from "@/lib/local-preview";
import {
  listPreviewTransfers,
  type PreviewTransfer,
} from "@/lib/local-preview-history";
import { useExitValue } from "@/lib/ui/useExitDelay";
import ActivityReceiptSheet from "./ActivityReceiptSheet";
import TransferActivityDetail from "./TransferActivityDetail";
import { useWebLayoutShown } from "@/components/WebView";
import { useScrolled } from "./AccountKit";
import { useNoSessionCookie } from "@/components/SessionCookieHint";
import { WebActivityHistory, WebActivityHistoryWaiting, WebActivityRail, WebActivityRailWaiting } from "@/components/web/WebActivity";
import { activityParty, partyTotal, signedUsdcTotal, WEB_ACTIVITY_FILTERS, type WebActivityFilter, monthRange } from "@/lib/web-activity";
import { webCopy } from "@/lib/i18n/web-version";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import { activityDiary, ActivityDayHead, ActivityDiaryLoading, ActivityMonthHead } from "./ActivityDiary";
import diary from "./ActivityDiary.module.css";
import styles from "./ActivityRevamp.module.css";

type Tab = "personal" | "proof";
const tabs = [
  { id: "personal", label: "My activity" },
  { id: "proof", label: "Public proof" },
] as const;
const personalFilters = [
  { id: "all", label: "filterAll" },
  { id: "donated", label: "filterDonated" },
  { id: "sent", label: "filterSent" },
  { id: "received", label: "filterReceived" },
  { id: "topup", label: "filterTopup" },
  { id: "withdraw", label: "filterWithdraw" },
] as const satisfies ReadonlyArray<{ id: WalletActivityFilter; label: "filterAll" | "filterDonated" | "filterSent" | "filterReceived" | "filterTopup" | "filterWithdraw" }>;
const emptyFilterCopy = {
  donated: "noDonations",
  sent: "nothingSent",
  received: "nothingReceived",
  topup: "noTopups",
  withdraw: "noWithdrawals",
} as const;

// Public proof (owner decision, 22 Dec 2026, docs/product/plan-v42.md): four rows the team picks, each opening the
// explorer. Never inserted into personal history. Both amounts were read from Horizon on 22 Dec 2026 (cause v4-1); the
// contracts are CONTRACTS.causeCampaignV5Usdc, where new causes run, and disasterV4Usdc (scripts/wallet-activity-ui.test.mts
// keeps them the same).
const EXPLORER = "https://stellar.expert/explorer/testnet";
const PUBLIC_PROOF = [
  { title: "proofRelease", note: "proofReleaseNote", path: "tx/3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546" },
  { title: "proofFee", note: "proofFeeNote", path: "tx/37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba" },
  { title: "proofCause", note: "proofCauseNote", path: "contract/CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL" },
  { title: "proofVault", note: "proofVaultNote", path: "contract/CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75" },
] as const;
/** The Vault's own row waits while the Vault is hidden (lib/vault-key.ts). */
const SHOWN_PROOF = PUBLIC_PROOF.filter(row => !VAULT_HIDDEN || row.title !== "proofVault");

function nativeAmount(stroops: string) {
  const units = BigInt(stroops);
  return `${units / 10_000_000n}.${String(units % 10_000_000n).padStart(7, "0")}`;
}
function receiptDate(iso: string, full = false, locale: Locale = "en") {
  const date = new Date(iso);
  if (!full) {
    const day = activityDayLabel(iso, locale);
    const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(date);
    return `${day}, ${time}`;
  }
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZoneName: "short", hour: "numeric", minute: "2-digit" }).format(date);
}

type PersonalHistory = {
  owner: string | null;
  address: string | null;
  items: WalletActivityItem[];
  identities: WalletActivityIdentity[];
  nextCursor: string | null;
  /** Some rows' top up and withdrawal labels could not be read. */
  labelsUnread?: boolean;
  status: "loading" | "ready" | "error";
  error: string;
};
const emptyHistory: PersonalHistory = {
  owner: null, address: null, items: [], identities: [], nextCursor: null, status: "loading", error: "",
};
/** A read that failed says nothing about the history: rows already read stay, and with none on screen the read failed, it
 *  never says "No activity yet" (that is only for an answer that came back empty). */
const failedHistory = (current: PersonalHistory, address: string | null = null): PersonalHistory => ({
  ...current, address: address ?? current.address, status: current.items.length ? "ready" : "error", error: "Your Testnet history could not be loaded. Try again.",
});
const validAddress = (value: string | null) => value && /^G[A-Z2-7]{55}$/.test(value) ? value : null;
const shortCounterparty = (address: string | null) => address && /^[GC][A-Z2-7]{55}$/.test(address)
  ? `${address.slice(0, 6)}…${address.slice(-6)}` : null;

/** A history page added to what is on screen (the merge every Activity read used before it was kept per owner). */
function mergeHistory(current: PersonalHistory, result: Extract<WalletActivityResult, { ok: true }>, requestedOwner: string,
  cursor: string | null, background: boolean): PersonalHistory {
  const sameWallet = current.owner === requestedOwner && current.address === result.address;
  // Retain loaded older pages only when the new head overlaps them. If
  // an entire page arrived meanwhile, reset pagination rather than leave
  // an invisible gap in the confirmed history. Rows whose labels were not read
  // go too once an answer has them: only a new read of their page can tell.
  const retainOlder = background && sameWallet && (!current.labelsUnread || result.labelsUnread) && result.items.some(item => current.items.some(previous => previous.id === item.id));
  const previous = (cursor || retainOlder) && sameWallet ? current.items : [];
  const items: WalletActivityItem[] = [];
  const seen = new Set<string>();
  for (const item of cursor ? [...previous, ...result.items] : [...result.items, ...previous]) {
    if (!seen.has(item.id)) { items.push(item); seen.add(item.id); }
  }
  const identities = new Map(((cursor || retainOlder) && sameWallet ? current.identities : []).map(identity => [identity.address, identity]));
  const participants = new Set([result.address, ...items.flatMap(item => [item.counterparty, item.fee.status === "available" ? item.fee.payer : null])]);
  const enrichment: unknown[] = Array.isArray(result.identities) ? result.identities.slice(0, 12) : [];
  for (const entry of enrichment) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const identity = entry as Partial<WalletActivityIdentity>;
    if (typeof identity.address !== "string" || !validAddress(identity.address) || !participants.has(identity.address)) continue;
    identities.set(identity.address, {
      address: identity.address,
      handle: typeof identity.handle === "string" && /^[a-z0-9_]{3,32}$/.test(identity.handle) ? identity.handle : null,
      photoUrl: typeof identity.photoUrl === "string" && identity.photoUrl.length <= 4096 ? identity.photoUrl : null,
    });
  }
  return { owner: requestedOwner, address: validAddress(result.address), items, identities: [...identities.values()], nextCursor: retainOlder ? current.nextCursor : result.nextCursor, status: "ready", error: "",
    labelsUnread: Boolean(result.labelsUnread || (previous.length && current.labelsUnread)) };
}

/** The account this tab already knows (a soft navigation) and the first page it kept for it: the first render shows the
 *  list, never "Checking…". The read below still runs and replaces it. A page load knows no account yet. */
function keptActivity(): { owner: string; history: PersonalHistory } | null {
  const owner = knownOwner();
  const kept = owner ? readCached<WalletActivityResult>(owner, PRIVATE_KEYS.activity)?.value : null;
  return owner && kept?.ok && kept.ownerId === owner ? { owner, history: mergeHistory(emptyHistory, kept, owner, null, false) } : null;
}

export default function ActivityScreen() {
  const { currency, locale } = useT();
  const m = moneyCopy(locale);
  const h = activityCopy(locale);
  const r = receiptCopy(locale);
  const scrolled = useScrolled();
  const { prices } = useMarketPrices();
  // A viewer whose money is USDC sees no XLM (owner decision, 7 Dec 2026): the notes under the list name none.
  const usdcViewer = useXlmDollarsOnly();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab: Tab = searchParams.get("tab") === "proof" ? "proof" : "personal";
  const [initial] = useState(() => isLocalPreview ? null : keptActivity());
  const [owner, setOwner] = useState<string | null | undefined>(isLocalPreview ? null : initial?.owner);
  const [authError, setAuthError] = useState(false);
  const [authAttempt, setAuthAttempt] = useState(0);
  const [history, setHistory] = useState<PersonalHistory>(initial?.history ?? emptyHistory);
  const [filter, setFilter] = useState<WalletActivityFilter>("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [transfers, setTransfers] = useState<PreviewTransfer[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  // A closed receipt sheet stays 200 ms on its row while it slides down (source BottomSheet).
  const sheetFor = useExitValue(expanded);
  const ownerRef = useRef<string | null | undefined>(initial?.owner);
  const requestId = useRef(0);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const pendingRefresh = useRef(false);

  const refresh = useCallback(async function refreshHistory(cursor: string | null = null, background = false) {
    if (isLocalPreview) {
      setTransfers(listPreviewTransfers());
      return;
    }
    const requestedOwner = ownerRef.current;
    if (!requestedOwner || !mounted.current) return;
    if (inFlight.current) { if (background) pendingRefresh.current = true; return; }
    inFlight.current = true;
    controller.current = new AbortController();
    const currentRequest = ++requestId.current;
    // A background read follows a signal that something moved (the live stream, a write, Try again). It skips the
    // server's few-second cache, which can still hold the list from just before that movement: without this a donation
    // Horizon listed a moment after Activity opened stayed hidden until a reload (owner report, 10 Dec 2026).
    const signalled = background;
    // Stale-while-revalidate: the first page this tab last read for this owner shows at once, and this read replaces it.
    const kept = !cursor && !background ? readCached<WalletActivityResult>(requestedOwner, PRIVATE_KEYS.activity) : null;
    const shown = kept && kept.value.ok && kept.value.ownerId === requestedOwner ? kept.value : null;
    if (shown) background = true;
    setLoadingMore(Boolean(cursor));
    setRefreshing(!cursor);
    setHistory((current) => {
      if (shown) return mergeHistory(emptyHistory, shown, requestedOwner, null, false);
      const from = (!cursor && !background) || current.owner !== requestedOwner ? emptyHistory : current;
      // Only a history that was read is "ready" while it is read again: Try again after a failure waits, it is not empty.
      return { ...from, owner: requestedOwner, status: from.status === "ready" ? "ready" : "loading", error: "" };
    });
    try {
      const signal = AbortSignal.any([controller.current.signal, AbortSignal.timeout(20_000)]);
      // The newest page is shared with a read already in flight (Home's warm-up) and kept for the next visit.
      const result = cursor ? await readWalletActivity(cursor, signal)
        : await revalidateCached(requestedOwner, PRIVATE_KEYS.activity, fresh => readWalletActivity(null, AbortSignal.timeout(20_000), fresh || signalled),
          value => value.ok && value.ownerId === requestedOwner);
      if (!mounted.current || currentRequest !== requestId.current || ownerRef.current !== requestedOwner) return;
      if (!result.ok && result.code === "unauthenticated") {
        ownerRef.current = null;
        setOwner(null);
        setHistory(emptyHistory);
        return;
      }
      // Cookies can change before the browser Auth event arrives. Bind every
      // scoped result to the server-verified owner, not just this request's UI
      // owner. A mismatch must not show even a wallet address from that result.
      if (result.ownerId !== requestedOwner) {
        ownerRef.current = undefined;
        setOwner(undefined);
        setAuthError(true);
        setHistory(emptyHistory);
        return;
      }
      if (!result.ok) {
        setHistory((current) => failedHistory(current, validAddress(result.address)));
        return;
      }
      setHistory((current) => mergeHistory(current, result, requestedOwner, cursor, background));
    } catch {
      if (mounted.current && currentRequest === requestId.current && ownerRef.current === requestedOwner)
        setHistory((current) => failedHistory(current));
    } finally {
      if (mounted.current && currentRequest === requestId.current) {
        inFlight.current = false;
        setLoadingMore(false);
        setRefreshing(false);
        if (pendingRefresh.current) {
          pendingRefresh.current = false;
          queueMicrotask(() => { if (mounted.current && ownerRef.current === requestedOwner) void refreshHistory(null, true); });
        }
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (isLocalPreview) return () => { mounted.current = false; };
    let active = true;
    let authRevision = 0;
    const requests = requestId;
    const applyOwner = (nextOwner: string | null) => {
      if (!active) return;
      if (ownerRef.current !== nextOwner) {
        ++requestId.current;
        controller.current?.abort();
        pendingRefresh.current = false;
        inFlight.current = false;
        ownerRef.current = nextOwner;
        rememberOwner(nextOwner);
        setExpanded(null);
        setLoadingMore(false);
        setRefreshing(false);
        setHistory(emptyHistory);
      }
      setAuthError(false);
      setOwner(nextOwner);
    };
    if (!supabaseConfigured()) {
      applyOwner(null);
      return () => { active = false; mounted.current = false; ++requests.current; };
    }
    const supabase = createSupabaseBrowser();
    // Synchronous callback: do not make an Auth API call inside the SDK lock.
    // Private GET independently authenticates ownership before any lookup.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      ++authRevision;
      applyOwner(session?.user.id ?? null);
    });
    const initialRevision = authRevision;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (!active || initialRevision !== authRevision) return;
      if (error && error.name !== "AuthSessionMissingError") { setAuthError(true); return; }
      applyOwner(data.user?.id ?? null);
    }).catch(() => {
      if (active && initialRevision === authRevision) setAuthError(true);
    });
    return () => {
      active = false;
      mounted.current = false;
      ++requests.current;
      controller.current?.abort();
      pendingRefresh.current = false;
      inFlight.current = false;
      subscription.unsubscribe();
    };
  }, [authAttempt]);

  useEffect(() => {
    const initialLoad = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(initialLoad);
  }, [owner, refresh]);
  // A money write dropped the kept page: read it again in place.
  useEffect(() => {
    const invalidated = (event: Event) => {
      const keys = (event as CustomEvent<unknown>).detail;
      if (Array.isArray(keys) && keys.includes(PRIVATE_KEYS.activity)) void refresh(null, true);
    };
    window.addEventListener(PRIVATE_CACHE_INVALIDATED, invalidated);
    return () => window.removeEventListener(PRIVATE_CACHE_INVALIDATED, invalidated);
  }, [refresh]);
  useEffect(() => {
    if (!isLocalPreview) return;
    const syncLocalHistory = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("pageshow", syncLocalHistory);
    document.addEventListener("visibilitychange", syncLocalHistory);
    return () => {
      window.removeEventListener("pageshow", syncLocalHistory);
      document.removeEventListener("visibilitychange", syncLocalHistory);
    };
  }, [refresh]);
  // A render after an Auth event never exposes the previous account's rows,
  // including the frame before the new account request has started.
  const personal = owner && history.owner === owner ? history : emptyHistory;
  // The web version on a computer (owner pick, 16 Dec 2026: board "Activity web · Opsi 2 + History"): the month and
  // the kind filters on a rail, the movements as a table by day, and beside it the History of the picked row's other
  // side (the newest row at first). A movement picked in the History opens its receipt there (TransferActivityDetail,
  // drawn from the row); Back or Done returns to the History. A phone keeps its cards, filters and receipt page.
  const web = useWebLayoutShown();
  const noSessionCookie = useNoSessionCookie();
  const [webFilter, setWebFilter] = useState<WebActivityFilter>("all");
  // A payment opened from the web version's Notifications (?receipt=<its receipt's id>): its row is picked and its receipt open.
  const askedId = searchParams.get("receipt") ?? "";
  const askedItem = parseWalletActivityDetailId(askedId)?.itemId ?? null;
  const [webPick, setWebPick] = useState<string | null>(askedItem);
  const [webOpen, setWebOpen] = useState<string | null>(askedItem);
  // "No top ups yet" is not said of rows whose labels could not be read. The web rail lists only the filters it has rows
  // for, so there it is said beside every list.
  const activeFilter = web ? webFilter : filter;
  const filterUnread = Boolean(personal.labelsUnread) && personal.items.length > 0 && (web || activeFilter === "topup" || activeFilter === "withdraw");
  // The phone writes a tip given with a gift inside that gift. Joined here, before the filters, and never kept.
  const phoneRows = web ? [] : foldGiftTipRows(personal.items, Boolean(personal.nextCursor));
  const filteredItems: GiftTipRow[] = web ? personal.items.filter(WEB_ACTIVITY_FILTERS[webFilter]) : filterWalletActivity(phoneRows, filter);
  const address = isLocalPreview ? PREVIEW_WALLET.address : personal.address;
  const webTable = web && tab === "personal" && !isLocalPreview && personal.items.length > 0;
  const webRow = webTable ? filteredItems.find(item => item.id === webPick) ?? filteredItems[0] : undefined;
  const webParty = webRow ? personal.items.filter(item => activityParty(item) === activityParty(webRow)) : [];
  const webReceipt = webOpen ? webParty.find(item => item.id === webOpen && walletActivityDetailHref(item)) : undefined;
  // The newest movement of the read on screen (its Horizon paging token, the operation id before the ":"), where the
  // live stream starts: the stream then needs no read of its own when it opens (lib/ui/watchWalletActivity.ts).
  const newestCursor = useRef<string | null>(null);
  const headId = personal.status === "ready" ? personal.items[0]?.id.split(":")[0] ?? null : null;
  useEffect(() => { newestCursor.current = headId; }, [headId]);
  useEffect(() => {
    if (isLocalPreview || !owner || !address || authError || tab !== "personal") return;
    // Started right after the first read: the watch reads only when the ledger moves, never again at once.
    return watchWalletActivity(address, () => refresh(null, true), { cursor: () => newestCursor.current });
  }, [owner, address, authError, tab, refresh]);
  // Each confirmed movement is also a notice: the Home bell keeps its dot until Notifications is opened.
  const newestMovement = isLocalPreview || personal.status !== "ready" ? null : newestNotice(personal.items.map(item => item.createdAt));
  useEffect(() => { if (owner && newestMovement !== null) noteInboxLatest(owner, newestMovement); }, [owner, newestMovement]);
  const identitiesByAddress = new Map(personal.identities.map(identity => [identity.address, identity]));
  const loading = !isLocalPreview && !authError && (owner === undefined || Boolean(owner && personal.status === "loading"));
  const webReceiptId = webReceipt?.id ?? null;
  // Not among the rows (an older payment, no list at all), or not on a computer: its own page shows it.
  const askedElsewhere = askedItem !== null && webOpen === askedItem && webReceiptId === null && tab === "personal" && (!web || !loading);
  useEffect(() => { if (askedElsewhere) router.replace(`/activity/${askedId}`); }, [askedElsewhere, askedId, router]);
  // Closed, or another row or filter picked: the address lets go of it, so a reload does not open it again.
  const askedLeft = askedItem !== null && webOpen !== askedItem;
  useEffect(() => { if (askedLeft) replaceAppView("/activity"); }, [askedLeft]);
  useEffect(() => {
    if (askedItem && webReceiptId === askedItem) document.querySelector(`[data-activity-receipt-trigger="${askedItem}"]`)?.scrollIntoView({ block: "nearest" });
  }, [askedItem, webReceiptId]);
  // A page load with a session cookie (the root layout read it, so the server's HTML has it too): until the first rows
  // come, the table's frame stands (the rail, the list's card and its head, the History), so nothing moves when they do
  // (Orchestrator, 17 Dec 2026: a signed-in hard load drew the guest's one column, then narrowed it, CLS 0.18).
  // ponytail: a cookie whose session turns out empty or stale still collapses to one column once that is known.
  const webWaiting = web && tab === "personal" && !isLocalPreview && loading && !webTable && supabaseConfigured() && !noSessionCookie;
  const webHead = <div className={styles.webHead} aria-hidden="true"><span>{webCopy(locale, "Time")}</span><span>{webCopy(locale, "Kind")}</span>
    <span>{webCopy(locale, "To or from")}</span><span>{webCopy(locale, "Amount")}</span></div>;
  // Who a movement is with, as its card names and pictures them; the web table and its History read the same.
  function whoOf(receipt: WalletActivityItem) {
    const context = receipt.context;
    const kind = receiptKind(receipt);
    const circleId = context && context.type !== "wallet-withdrawal" && context.type.startsWith("campaign-") ? context.circleId : undefined;
    const campaignCover = context?.type === "campaign-donation" ? vaultCircleCover(circleId) : null;
    // Source ActivityCard: a gift to a cause sits on its cover. Donations only (Cause v1/v2/v3 by the
    // server-verified cover, D4 by its verified Circles mapping); every other row stays plain.
    const rowCover = donationRowCover(context);
    const counterparty = shortCounterparty(receipt.counterparty);
    // A tip from someone who chose Anonymous names and pictures nobody (organizer_tips).
    const hiddenTipper = anonymousTip(receipt);
    const counterpartIdentity = receipt.counterparty && !hiddenTipper ? identitiesByAddress.get(receipt.counterparty) : undefined;
    const counterpartName = hiddenTipper ? r("anonymousTipper") : counterpartIdentity?.handle ? `@${counterpartIdentity.handle}` : receipt.counterparty === address
      ? h("you") : receipt.counterparty?.startsWith("C") ? h("contractWallet") : h("wallet");
    const purpose = purposeName(receipt, locale);
    const side = cardSide(receipt);
    const identitySide = purpose || counterparty ? r(side === "to" ? "sideTo" : side === "from" ? "sideFrom" : "sideFor") : null;
    const identityName = purpose ?? (hiddenTipper ? counterpartName : counterparty ? counterpartName : m("On-chain wallet activity"));
    const coverProps = { src: rowCover ?? "", alt: "", loading: "lazy", decoding: "async", sizes: "(max-width: 639px) calc(100vw - 32px), (pointer: coarse) calc(100vw - 32px), 408px", minWidth: 384, maxWidth: 828 } as const;
    // The 30 px picture before the name: the person, the cause (the same file as the card's cover, so no
    // second download), the vault's piggy bank, Salapi's mark, or an icon.
    const picture = purpose ? receipt.grant ? <Image className={styles.activityPurposeCover} src="/salapi-mark-prototype.svg" alt="" width={30} height={30} />
      : kind === "vault" || context?.type === "disaster-payout" ? <Image className={styles.activityPig} src="/prototype-ui/disaster-vault-funded-288.webp" alt="" width={30} height={30} />
        : campaignCover ? <Image className={styles.activityPurposeCover} src={campaignCover} alt="" width={30} height={30} />
          : rowCover ? <MediaImg className={styles.activityPurposeCover} {...coverProps} aria-hidden="true" />
            : <span aria-hidden="true">{kind === "donation" ? <RiHandHeartLine size={16} aria-hidden="true" /> : kind === "topup" || kind === "withdrawal" ? <RiWalletLine size={16} aria-hidden="true" /> : <RiGroupLine size={16} aria-hidden="true" />}</span>
      : counterparty ? kind === "withdrawal" || kind === "topup" ? <span aria-hidden="true"><RiWalletLine size={16} aria-hidden="true" /></span>
        : <AccountAvatar name={counterpartName.replace(/^@/, "")} photoUrl={counterpartIdentity?.photoUrl ?? null} size={30} alt={h("photo", { name: counterpartName })} /> : null;
    // The person on the other side, whose photo and name open their profile: never a cause, Salapi, an outside wallet, an
    // anonymous tipper or the viewer.
    const personHandle = kind === "transfer" && !purpose && !receipt.grant && receipt.counterparty !== address ? counterpartIdentity?.handle : null;
    return { context, kind, rowCover, counterpartIdentity, personHandle, hiddenTipper, purpose, identitySide, identityName, coverProps, picture };
  }
  // A movement's figure on one line: a USDC viewer's XLM movement as its dollars at the time ("≈ −$1.23") or "Value
  // unavailable", anything else as its own asset ("−$2.00", "−10.5 XLM").
  function figureOf(receipt: WalletActivityItem) {
    const sign = receipt.direction === "received" ? "+" : "−";
    const atTime = activityValueAtTime(receipt);
    if (atTime) return atTime.usd ? approximateSignedFigure(sign, atTime.usd) : r("valueUnavailable");
    const parts = activityAmountParts(receipt, "list");
    return `${signedAmountFigure(sign, parts.figure)}${parts.unit ? ` ${parts.unit}` : ""}`;
  }
  const clock = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  // What a row says, on the phone and in the web table: its kind, its other side, and its amount as shown and as spoken.
  function rowOf(receipt: WalletActivityItem) {
    const received = receipt.direction === "received";
    const who = whoOf(receipt);
    const { kind, rowCover, identitySide, identityName } = who;
    // PR-13 ([C16]): for a viewer whose money is USDC the server values an XLM row at its
    // transaction time, and the row never reads today's quote. Owner decision (7 Dec 2026): it then
    // shows those dollars alone ("≈ −$1.23") or "Value unavailable", never its XLM. For a viewer on
    // XLM (no `usdAtTime`), the row reads exactly as before.
    const atTime = activityValueAtTime(receipt);
    const equivalent = atTime ? null : activityUsdcEquivalent(receipt.amountStroops, receipt.asset, prices);
    const freshUsd = equivalent?.status === "fresh" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(equivalent.amount) : null;
    const amountSign = received ? "+" : "−";
    const usdLine = atTime ? atTime.usd ? approximateSignedFigure(amountSign, atTime.usd) : null
      : freshUsd ? `≈ ${amountSign}${freshUsd}` : null;
    const ActivityIcon = kind === "donation" ? RiHandHeartLine : kind === "vault" ? RiDoorLockBoxLine
      : kind === "roomDeposit" || kind === "roomRefund" ? RiGroupLine
        : kind === "withdrawal" ? RiArrowUpLine : kind === "topup" ? RiArrowDownLine
          : kind === "transfer" && receipt.grant ? RiGift2Line : received ? RiArrowLeftDownLine : RiSendPlaneLine;
    const kindLabel = cardKindLabel(receipt, locale);
    // From the row's own asset: XLM keeps its exact figure and unit ("−10.5 XLM"), USDC is
    // dollars to the cent ("+$100.00") with no unit after it and no market estimate.
    // A sub-cent figure ("< $0.01") takes no sign, and is spoken as "less than $0.01".
    const amountParts = activityAmountParts(receipt, "list");
    const native = signedAmountFigure(amountSign, amountParts.figure);
    const spoken = spokenAmountFigure(native, amount => h("lessThan", { amount }));
    const spokenUsd = usdLine ? spokenAmountFigure(usdLine, amount => h("lessThan", { amount })) : null;
    const spokenAmount = atTime ? spokenUsd ?? r("valueUnavailable")
      : `${spokenUsd ? `${spokenUsd}, ` : ""}${spoken}${amountParts.unit ? ` ${amountParts.unit}` : ""}`;
    const detailHref = walletActivityDetailHref(receipt);
    // Owner (10 Dec 2026): a doodle for a transfer, the Welcome USDC gift and a Disaster Vault contribution, drawn
    // for Light and for Dark (activity-art/*); a tip, sent or received, has the tip jar (owner pick, POV 7,
    // 13 Dec 2026). A row with its cause's cover shows that photo instead.
    const art = rowCover ? undefined : kind === "vault" ? "vault"
      : kind === "transfer" ? receipt.grant ? "grant" : receipt.tip ? "tip" : received ? "received" : "sent" : undefined;
    const label = `${kindLabel}. ${identitySide ? `${identitySide} ` : ""}${identityName}. ${spokenAmount}.`;
    return { ...who, received, atTime, equivalent, usdLine, ActivityIcon, kindLabel, amountParts, native, detailHref, art, label };
  }
  // The web table (board "Opsi 2 + History"): a row per movement under its day; a plain click shows the History of its
  // other side beside the table, and a new tab still opens the receipt page. Its rows carry the doodle or the cover
  // (owner, 16 Dec 2026: the table read too stiff).
  function webItem(receipt: WalletActivityItem, index: number) {
    const { context, kind, rowCover, personHandle, identityName, coverProps, picture, received, ActivityIcon, kindLabel, detailHref, art, label } = rowOf(receipt);
    const at = new Date(receipt.createdAt);
    const pick = () => { setWebPick(receipt.id); setWebOpen(null); };
    const rowProps = {
      className: styles.webRow,
      "aria-label": `${label} ${webCopy(locale, "History")}`,
      "aria-current": webRow?.id === receipt.id ? "true" as const : undefined,
      "data-activity-receipt-trigger": receipt.id,
      "data-art": art,
      "data-cover": rowCover ? "" : undefined,
    };
    // The doodle, or the cause's cover (the same file as the 30 px picture, so no second download),
    // eases in from the right just before the amount.
    const cells = <>
      {rowCover ? <MediaImg className={styles.webArtPhoto} {...coverProps} aria-hidden="true" />
        : art ? <span className={styles.webArt} aria-hidden="true" /> : null}
      <time dateTime={receipt.createdAt}>{clock.format(at)}</time>
      <span className={styles.webKind} data-kind={kind === "donation" || kind === "vault" ? "give" : receipt.tip ? "tip" : received ? "in" : "out"}>
        <ActivityIcon size={14} aria-hidden="true" /><span>{kindLabel}</span>
      </span>
      <span className={styles.webWho}>{picture}<span>{identityName}</span></span>
      <strong data-in={received ? "" : undefined}>{figureOf(receipt)}</strong>
    </>;
    const row = <li key={receipt.id} data-activity-purpose={context?.type ?? "transfer"} data-reveal="row">
      {detailHref ? <Link href={detailHref} prefetch={false} {...rowProps}
        onClick={event => { if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); pick(); }}>{cells}</Link>
        : <button type="button" {...rowProps} onClick={pick}>{cells}</button>}
      <PersonLink handle={personHandle} photo={40} className={styles.webPerson} />
    </li>;
    const prior = filteredItems[index - 1];
    if (prior && new Date(prior.createdAt).toDateString() === at.toDateString()) return row;
    const day = activityDayLabel(receipt.createdAt, locale);
    // A day row carries that day's USDC total and count, as the History writes its own.
    const dayItems = filteredItems.filter(other => new Date(other.createdAt).toDateString() === at.toDateString());
    const dayTotal = partyTotal(dayItems);
    return [<li key={`day:${at.toDateString()}`} className={styles.webDay} data-reveal="row">
      <b>{day}</b><small>{new Intl.DateTimeFormat(locale, /\d/.test(day) ? { weekday: "short" } : { weekday: "short", month: "short", day: "numeric" }).format(at)}</small>
      <span className={styles.webDayTotal}>
        {dayTotal !== null ? <><b data-in={dayTotal > 0n ? "" : undefined}>{signedUsdcTotal(dayTotal)}</b> · </> : null}
        {dayItems.length === 1 ? webCopy(locale, "1 transfer") : webCopy(locale, "{n} transfers", { n: dayItems.length })}
      </span>
    </li>, row];
  }
  // The phone's list (owner pick A, 26 Dec 2026): every movement is one row of the same shape: a picture, who or what it is
  // with, what and when, the amount on the right. A gift, refund or payout has its cause's photo; Send, Receive, a tip,
  // Welcome USDC and a vault gift keep the app's drawing, with the other person's photo on it. The row opens the receipt.
  function phoneItem(receipt: GiftTipRow) {
    const { context, kind, purpose, identityName, counterpartIdentity, personHandle, hiddenTipper, coverProps, received, atTime, equivalent, usdLine,
      ActivityIcon, kindLabel, amountParts, native, detailHref, art, label } = rowOf(receipt);
    const selected = expanded === receipt.id;
    const cover = causeRowCover(context);
    // Only money in has a sign: a row's words already say that the rest went out. The spoken label keeps it.
    const usd = received ? usdLine : usdLine?.replace("−", "");
    const nativeAmount = <strong data-activity-native-amount>{received ? native : amountParts.figure}{amountParts.unit ? <small> {amountParts.unit}</small> : null}</strong>;
    // A USDC viewer's XLM row: its dollars at the time alone, or "Value unavailable".
    const amount = <span className={diary.amount} data-in={received ? "" : undefined}>
      {atTime ? <strong data-activity-equivalent="at-time" data-activity-value-unavailable={usdLine ? undefined : ""}>{usd ?? r("valueUnavailable")}</strong>
        : usdLine ? <><strong data-activity-equivalent="fresh">{usd}</strong>{nativeAmount}</> : nativeAmount}
    </span>;
    // The tip inside this payment. An unread one says nothing, never "no tip".
    const tipUnits = context?.tipUnits;
    const tip = tipUnits && BigInt(tipUnits) > 0n ? causeCopy(locale)("incl. {amount} tip", { amount: activityAmountParts({ amountStroops: tipUnits, asset: receipt.asset }).figure }) : null;
    const [title, what] = kind === "topup" ? [receiptTitle(receipt, locale), h("toBalance")]
      : kind === "withdrawal" ? [kindLabel, purpose || counterpartIdentity?.handle ? h("to", { name: identityName }) : h("toAnotherWallet")]
        : [identityName, receiptTitle(receipt, locale)];
    // The person on the other side stands on the drawing; the drawing alone says a gift from Salapi or to the vault.
    const person = kind !== "transfer" || receipt.grant ? null : counterpartIdentity
      ? <AccountAvatar name={identityName.replace(/^@/, "")} photoUrl={counterpartIdentity.photoUrl} size={22} alt="" />
      : hiddenTipper ? null : <span className={diary.wallet} aria-hidden="true"><RiWalletLine size={12} aria-hidden="true" /></span>;
    const rowProps = {
      className: diary.row,
      "aria-label": `${label} ${tip ? `${tip}. ` : ""}${h("viewDetails")}`,
      "data-activity-receipt-trigger": receipt.id,
      "data-cover": cover ? "" : undefined,
      "data-art": cover ? undefined : art,
    };
    const row = <>
      {art && !cover ? <span className={diary.mark} data-art={art}><span className={diary.art} aria-hidden="true" />{person}</span>
        : <span className={diary.mark}>
          <span className={diary.pic} data-round={context?.type.startsWith("campaign-") ? undefined : ""}>
            {cover ? <MediaImg {...coverProps} src={cover} sizes="44px" minWidth={128} aria-hidden="true" /> : <ActivityIcon size={22} aria-hidden="true" />}</span>
          {cover ? <span className={diary.badge} data-in={received ? "" : undefined} aria-hidden="true">{received ? <RiArrowLeftDownLine size={12} /> : <RiHeartFill size={12} />}</span> : null}
        </span>}
      <span className={diary.main}>
        <span className={diary.words}>
          <span className={diary.title}>{title}</span>
          <span className={diary.sub}><span><span>{what}</span><time dateTime={receipt.createdAt}>{clock.format(new Date(receipt.createdAt))}</time>{tip ? <span data-activity-tip="">{tip}</span> : null}</span></span>
        </span>
        {amount}
      </span>
    </>;
    // A gift that holds a tip sent on its own names that tip's receipt, so both stay a tap away.
    const href = detailHref && receipt.tipReceiptId ? `${detailHref}?tip=${receipt.tipReceiptId}` : detailHref;
    return <li key={receipt.id} data-activity-purpose={context?.type ?? "transfer"}>
      {/* No prefetch, on sight or on hover, focus or press: Next holds a tap until a prefetch of its screen that is
          still on the way has arrived, and a prefetch is the browser's lowest priority, so on a busy connection
          (the list's photos loading) the receipt waited behind them (as the tab bar did, PR #385). The tap's own
          request brings the receipt's frame (app/activity/[id]/loading.tsx, drawn from this row) first. */}
      {href ? <Link href={href} prefetch={false} {...rowProps}>{row}</Link> :
        <button type="button" {...rowProps} aria-haspopup="dialog" aria-controls={selected ? `activity-receipt-${receipt.id}` : undefined} aria-expanded={selected}
          onClick={event => { event.currentTarget.focus({ preventScroll: true }); setExpanded(receipt.id); }}>{row}</button>}
      <PersonLink handle={personHandle} photo={56} className={diary.person} />
      {!href && sheetFor === receipt.id ? <ActivityReceiptSheet open={selected} receipt={receipt} address={address} identities={identitiesByAddress}
        locale={locale} equivalent={equivalent} purposeName={purpose ?? undefined} campaignCover={donationRowCover(context)}
        onClose={() => setExpanded(null)} /> : null}
    </li>;
  }
  const webFace = webRow ? whoOf(webRow) : null;
  const webLink = !webRow || !webFace ? null : webFace.context && webFace.context.type !== "wallet-withdrawal" && webFace.purpose
    ? { href: activityContextHref(webFace.context), label: webFace.context.type.startsWith("disaster-") ? r("viewVault") : h("viewCampaign") }
    : webFace.counterpartIdentity?.handle && !webFace.hiddenTipper
      ? { href: `/organizer/${encodeURIComponent(webFace.counterpartIdentity.handle)}`, label: webCopy(locale, "View profile") } : null;

  function navigateTabs(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let next = index;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight")
      next = 1 - index;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = 1;
    else return;
    event.preventDefault();
    selectTab(tabs[next].id);
    document.getElementById(`activity-tab-${tabs[next].id}`)?.focus();
  }
  function selectTab(nextTab: Tab) {
    const params = new URLSearchParams(searchParams.toString());
    if (nextTab === "proof") params.set("tab", "proof");
    else params.delete("tab");
    const query = params.toString();
    router.replace(`/activity${query ? `?${query}` : ""}`, { scroll: false });
    setExpanded(null);
  }
  // With nothing to list (signed out, empty, could not be read) the phone's screen is one page (app/globals.css).
  const onePage = !web && !isLocalPreview && tab === "personal" && !personal.items.length;
  return (
    <div className={styles.screen} data-one-page={onePage ? "" : undefined} data-tab-veil={web ? undefined : ""} data-web-wide={web ? "" : undefined} data-web-activity={web ? webTable || webWaiting ? "table" : "" : undefined}>
      <header className={styles.header} data-top-bar={web ? "" : "veil"} data-scrolled={scrolled}>
        <h1>{m("Activity")}</h1>
      </header>
      <div className={styles.tabs} role="tablist" aria-label={m("Activity source")}>
        {tabs.map((item, index) => (
          <button
            key={item.id}
            id={`activity-tab-${item.id}`}
            type="button"
            className={styles.tab}
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`activity-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => selectTab(item.id)}
            onKeyDown={(event) => navigateTabs(event, index)}
          >
            {moneyMessage(locale, item.label)}
          </button>
        ))}
      </div>
      {webTable ? <WebActivityRail items={personal.items} morePages={Boolean(personal.nextCursor)} filter={webFilter} owner={owner ?? null}
        refreshKey={headId} onFilter={next => { setWebFilter(next); setWebPick(null); setWebOpen(null); }} /> : webWaiting ? <WebActivityRailWaiting /> : null}

      {tab === "personal" ? (
        <section
          id="activity-panel-personal"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="activity-tab-personal"
          className={styles.creamPanel}
        >
          {!isLocalPreview && !web && personal.items.length > 0 ? <div className={styles.activityFilters} role="group" aria-label={h("activityFilters")}>
            {personalFilters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id}
              onClick={() => { setFilter(item.id); setExpanded(null); }}>{h(item.label)}</button>)}
          </div> : null}
          {!isLocalPreview ? (
            <div data-personal-history-state={authError ? "auth-error" : loading ? "loading" : !owner ? "signed-out" : personal.status === "error" ? "error" : !address ? "no-wallet" : personal.items.length ? "ready" : "empty"}>
              {loading ? (
                // Shaped like the list it stands for, so the rows take its place without a jump.
                web ? <>{webWaiting ? webHead : null}<SkeletonRows label={h("checking")} rows={5} testId="activity-loading" /></> : <ActivityDiaryLoading label={h("checking")} />
              ) : authError ? (
                <div className={styles.error} role="alert">
                  <strong>{m("Your account could not be checked. Try again.")}</strong>
                  <button type="button" onClick={() => { setAuthError(false); setAuthAttempt((current) => current + 1); }}>{m("Try again")}</button>
                </div>
              ) : !owner ? (
                <div className={styles.emptyState}>
                  <Image className={styles.emptyArt} src="/illustrations/empty-activity.png" alt="" width={240} height={240} data-give={onePage ? "" : undefined} />
                  <h2>{r("signInTitle")}</h2>
                  <p>{h("moneyAppears")}</p>
                  <Link href="/signin?next=%2Factivity" className={styles.sendButton}>{r("signIn")}</Link>
                </div>
              ) : (
                <>
                  {/* No headline and no refresh button (DESIGN.md, "History and inbox rows"): the tab names
                      the page and the list follows new transfers by itself. */}
                  {/* The web rail carries the totals' note and CoinGecko's credit instead. */}
                  {personal.items.length && !web ? (
                    <details className={styles.historyNotes}>
                      <summary>{h("historyDetails")}</summary>
                      <p>{h(usdcViewer ? "confirmedUsdc" : "confirmed")}</p>
                      <p>{h("identityScope")}</p>
                      {personal.items.some(item => item.asset.code === "XLM") ? <p>
                        {/* PR-13: once the server values XLM rows at their transaction time (a viewer whose money is
                            USDC), the note says so; for a viewer on XLM it reads exactly as before. */}
                        {h(personal.items.some(item => activityValueAtTime(item) !== undefined) ? "valueAtTimeScope" : "equivalentScope")} {h("attribution")} <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a>.
                      </p> : null}
                    </details>
                  ) : null}
                  {personal.error ? (
                    <div className={styles.error} role="alert">
                      {moneyMessage(locale, personal.error)}
                      <button type="button" disabled={loadingMore || refreshing} onClick={() => void refresh(null, true)}>{m("Try again")}</button>
                    </div>
                  ) : null}
                  {personal.status === "ready" && !address ? (
                    <div className={styles.emptyState}>
                      <h2>{m("No saved wallet yet.")}</h2>
                      <p>{m("Open your account to set up your Testnet wallet. History is shown only for your saved address.")}</p>
                      <Link href="/settings" className={styles.sendButton}>{m("Open your account")}</Link>
                    </div>
                  ) : personal.status === "ready" && !personal.items.length ? (
                    <div className={styles.emptyState}>
                      <Image className={styles.emptyArt} src="/illustrations/empty-activity.png" alt="" width={240} height={240} data-give={onePage ? "" : undefined} />
                      <h2>{personal.nextCursor ? h(usdcViewer ? "emptyPageUsdc" : "emptyPage") : h("empty")}</h2>
                      <p>{personal.nextCursor ? m("Other on-chain activity was found. Load earlier transfers to check older records.") : h("moneyAppears")}</p>
                      {!personal.nextCursor && <Link href="/topup" className={styles.sendButton}>{h("addMoney")}</Link>}
                    </div>
                  ) : null}
                  {filterUnread && !personal.error ? (
                    <div className={styles.error} role="alert">
                      {h("someUnread")}
                      <button type="button" disabled={loadingMore || refreshing} onClick={() => void refresh(null, true)}>{m("Try again")}</button>
                    </div>
                  ) : null}
                  {personal.items.length && !filteredItems.length && !filterUnread ? (
                    <div className={styles.emptyState} role="status">
                      <Image className={styles.emptyArt} src="/illustrations/empty-search.png" alt="" width={240} height={240} />
                      <h2>{h(filter === "all" ? "noFilteredActivity" : emptyFilterCopy[filter])}</h2>
                      <button type="button" className={styles.showAll} onClick={() => { setFilter("all"); setWebFilter("all"); }}>{h("showAllActivity")}</button>
                    </div>
                  ) : null}
                  {filteredItems.length ? (
                    web ? <>{webHead}
                    <ol className={styles.webTable} aria-label={m("Confirmed wallet transfers")}>
                      {filteredItems.map(webItem)}
                    </ol></> : <div className="sl-stagger" role="group" aria-label={m("Confirmed wallet transfers")}>
                      {activityDiary(filteredItems).map((month, index) => <section key={month.key} className={diary.month}>
                        {/* The last month on screen is whole only once no earlier page is left. */}
                        <ActivityMonthHead at={month.at} items={phoneRows} whole={!personal.nextCursor || monthRange(personal.items[personal.items.length - 1].createdAt).from < monthRange(month.at).from}
                          given={filter === "all" || filter === "donated"} owner={index === 0 ? owner : null} refreshKey={headId} />
                        {month.days.map(day => <section key={day.key} className={diary.day}>
                          <ActivityDayHead at={day.at} label={activityDayLabel(day.at, locale)} />
                          <ul className={diary.card}>{day.items.map(phoneItem)}</ul>
                        </section>)}
                      </section>)}
                    </div>
                  ) : null}
                  {personal.nextCursor ? (
                    <button type="button" className={styles.loadMore} disabled={loadingMore} aria-busy={loadingMore} onClick={() => void refresh(personal.nextCursor)}>
                      {loadingMore ? m("Loading more activity…") : m("Load earlier transfers")}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : transfers.length > 0 ? (
            <>
              <div className={styles.sectionHeading}>
                <div>
                  <h2>{m("Recorded in this browser.")}</h2>
                  <p>{m("Local demos only. No tokens moved.")}</p>
                </div>
                <button
                  type="button"
                  className={styles.refresh}
                  aria-label={m("Refresh local activity")}
                  onClick={() => void refresh()}
                >
                  {Ico.refresh({ size: 15, c: T.action })}
                </button>
              </div>
              <ol className={`${styles.timeline} ${styles.personalTimeline}`} aria-label={m("Recorded in this browser.")}>
                    {transfers.map((receipt) => (
                      <li key={receipt.id} className={styles.timelineItem}>
                        <div className={styles.receiptBody}>
                          <button
                            type="button"
                            className={`${styles.receiptButton} ${styles.transferButton}`}
                            aria-expanded={expanded === receipt.id}
                            aria-controls={`activity-receipt-${receipt.id}`}
                            onClick={() => setExpanded(current => current === receipt.id ? null : receipt.id)}
                          >
                            <div className={styles.transferHeading}>
                              <strong>{m("Sent XLM")}</strong>
                              <time dateTime={receipt.createdAt}>{receiptDate(receipt.createdAt, false, locale)}</time>
                            </div>
                            <div className={styles.transferIdentity}>
                              <span className={styles.counterparty}>
                                <AccountAvatar name={receipt.recipientHandle} photoUrl={null} size={32} alt="" />
                                <span><strong>@{receipt.recipientHandle}</strong><span>{m("Local demo")}</span></span>
                              </span>
                            </div>
                            <div className={styles.receiptAmount}>
                              <strong>{formatLocal(receipt.pesos, currency)}</strong>
                            </div>
                            <span className={styles.receiptToggle}>{h("viewDetails")} {Ico.chev({ size: 12, c: T.action })}</span>
                          </button>
                          {expanded === receipt.id && (
                            <div id={`activity-receipt-${receipt.id}`} className={styles.receiptDetails}>
                              <p>{m("A confirmed browser demonstration, not an on-chain transfer.")}</p>
                              <dl>
                                <dt>{m("Native amount")}</dt>
                                <dd>{nativeAmount(receipt.amountStroops)} Testnet XLM</dd>
                                <dt>{m("Exact native units")}</dt>
                                <dd>{receipt.amountStroops} stroops</dd>
                                <dt>{m("Recorded at")}</dt>
                                <dd>{receiptDate(receipt.createdAt, true, locale)}</dd>
                                <dt>{m("Recipient wallet")}</dt>
                                <dd className={styles.address}>{receipt.recipientAddress}</dd>
                              </dl>
                              <p>{m("No transaction hash was generated. Display currency is illustrative.")}</p>
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
              </ol>
              <Link href="/send" className={styles.sendButton}>
                {Ico.send({ size: 18, c: "#fff" })} {m("Send by @")}
              </Link>
            </>
          ) : (
            <div className={styles.emptyState}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className={styles.emptyArt}
                src="/illustrations/empty-activity.png"
                alt=""
                width={96}
                height={96}
              />
              <h2>
                {h("empty")}
              </h2>
              <p>
                {h("moneyAppears")}
              </p>
              <Link href="/topup" className={styles.sendButton}>
                {h("addMoney")}
              </Link>
            </div>
          )}
        </section>
      ) : (
        <section
          id="activity-panel-proof"
          role="tabpanel"
          tabIndex={0}
          aria-labelledby="activity-tab-proof"
          className={`${styles.creamPanel} ${styles.proofPanel}`}
        >
          <p className={styles.proofIntro}>{m("Project receipts, not your transactions.")}</p>
          {/* Source Activity55's one card of rows, then How Salapi works; here each row opens its record. */}
          <ul className={styles.proofRows} aria-label={m("Project receipts, not your transactions.")}>
            {SHOWN_PROOF.map(row => <li key={row.path}>
              <a href={`${EXPLORER}/${row.path}`} target="_blank" rel="noreferrer">
                <span><strong>{h(row.title)}</strong><small>{h(row.note)}</small></span>
                <RiArrowRightUpLine size={18} aria-hidden="true" />
                <span className="sr-only">{h("opensExplorer")}</span>
              </a>
            </li>)}
          </ul>
          <Link href="/learn" className={styles.projectDocs}>
            {h("howSalapiWorks")} {Ico.chev({ size: 13, c: T.action })}
          </Link>
        </section>
      )}
      {webWaiting ? <aside className={styles.webReceipt} data-web-only="" aria-hidden="true"><WebActivityHistoryWaiting /></aside> : null}
      {webRow && webFace ? <aside className={styles.webReceipt} data-web-only="" aria-label={webReceipt ? r("receipt") : webCopy(locale, "History")}>
        {webReceipt ? <TransferActivityDetail key={`${webReceipt.hash}.${webReceipt.id}`} receipt={webReceipt} address={address} identities={personal.identities}
          unavailable={false} fromRow onDone={() => setWebOpen(null)} />
          : <WebActivityHistory key={activityParty(webRow)} name={webFace.identityName} picture={webFace.picture} href={webLink?.href ?? null} linkLabel={webLink?.label ?? ""}
            items={webParty} picked={webRow.id} when={item => receiptDate(item.createdAt, false, locale)} kind={item => cardKindLabel(item, locale)}
            amount={figureOf} canOpen={item => Boolean(walletActivityDetailHref(item))} onOpen={setWebOpen}
            cause={webRow.context?.type === "campaign-donation" ? /^\/cause\/(v[345]-\d+)$/.exec(activityContextHref(webRow.context) ?? "")?.[1] ?? null : null} />}
      </aside> : null}
    </div>
  );
}
