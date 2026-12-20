"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import PrototypeDoodle from "@/components/screens/PrototypeDoodle";
import { ArrowRight } from "@phosphor-icons/react";
import { RiAddLine, RiArrowRightSLine, RiEdit2Line, RiHandHeartLine, RiInformationFill, RiSettings3Line, RiShieldCheckLine } from "@remixicon/react";
import { AppBar, Btn, Ico, IconButton, PoweredByStellar } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import WebYourCauses, { type WebOwnedCause, type WebYourCausesState } from "@/components/web/WebYourCauses";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { estimateUsdc } from "@/lib/market-prices";
import { formatStroops } from "@/lib/format-stroops";
import { formatUsdCents } from "@/lib/ui/cause-amounts";
import { formatUsdcList } from "@/lib/usdc-money";
import { shareCauseText } from "@/lib/cause-poster";
import { causeOrganizerCopy, causeOrganizerText, type CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";
import { CauseScreenHeader, useCauseToast } from "./CauseOrganizerParts";
import hub from "./CauseV2ManageScreen.module.css";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { causeV1ProgressPercent, causeV1StatusLabel } from "@/lib/cause-v1-detail";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import {
  causeV1CheckManageAction, causeV1ConfirmManageAction, causeV1PendingManageAction,
  causeV1CheckMetadataEdit, causeV1ConfirmMetadataEdit, causeV1PrepareMetadataEdit,
  causeV1CheckGoalEdit, causeV1ConfirmGoalEdit, causeV1PrepareGoalEdit,
  causeV1CreateCoverEditTicket, causeV1DiscardCoverEditAsset,
  causeV1PrepareManageAction, causeV1ReadOwnedCause,
} from "@/app/cause-v1-actions";
import { readOwnedCausePages } from "@/app/owned-causes-actions";
import styles from "./PrototypeManageScreen.module.css";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";

type Mode = "list" | "hub" | "section";
type ManageAction = "pause" | "unlist" | "end";
type EditField = "title" | "story";
type ManageCause = { ownerId: string; campaign: CauseV1Campaign; metadata: unknown };
const EDIT_WINDOW_MS = 15 * 60_000;

function xlm(stroops: string) {
  const value = BigInt(stroops);
  const whole = value / 10_000_000n;
  const cents = (value % 10_000_000n) / 100_000n;
  return `${whole.toLocaleString("en-US")}.${String(cents).padStart(2, "0")}`;
}

function metadataText(metadata: unknown, key: string, fallback: string) {
  if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    const value = (metadata as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return fallback;
}

function metadataGoalCents(metadata: unknown) {
  if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    const goal = (metadata as Record<string, unknown>).goal;
    if (goal && typeof goal === "object" && !Array.isArray(goal)) {
      const cents = (goal as Record<string, unknown>).usdCents;
      if (typeof cents === "number" && Number.isSafeInteger(cents) && cents >= 100 && cents <= 99_999_999) return cents;
    }
  }
  return null;
}

function usdCents(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function parseUsdCents(value: string) {
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  return Number.isSafeInteger(cents) && cents >= 100 && cents <= 99_999_999 ? cents : null;
}

function isUsdAmountDraft(value: string) { return /^\d{0,6}(?:\.\d{0,2})?$/.test(value); }

/** Where a cause stands, in the source's words (Manage32 `standing`), for every chain state. */
function labelFor(campaign: CauseV1Campaign | CauseV2Campaign) {
  if (campaign.state === "TestnetWaived" || campaign.state === "Approved") return "Proof approved" as const;
  if (campaign.state === "AwaitingProof") return "Awaiting proof" as const;
  if (campaign.state === "InReview") return "In review" as const;
  if (campaign.state === "Scheduled") return "Next stage scheduled" as const;
  if (campaign.state === "Refundable") return "Refunds open" as const;
  if (campaign.state === "Released") return "Released" as const;
  if (campaign.state === "Closed") return "Ended" as const;
  if (campaign.paused) return "Paused" as const;
  return campaign.unlisted ? "Hidden from search" as const : "Live" as const;
}

/** How a status reads on the web card's chip: still taking gifts, a proof step, refunds, or at rest. */
function toneFor(label: ReturnType<typeof labelFor>): WebOwnedCause["tone"] {
  if (label === "Live" || label === "Proof approved" || label === "Released") return "live";
  if (label === "Awaiting proof" || label === "In review" || label === "Next stage scheduled") return "proof";
  return label === "Refunds open" ? "refund" : "quiet";
}

/** A stroop amount USD first (market estimate), with the exact XLM under it. `unavailable` (the "Value unavailable" copy)
 *  is passed for a viewer whose money is USDC (owner decision, 7 Dec 2026): the estimate alone, or that copy without a
 *  quote, never the XLM. */
function usdFirst(stroops: string, prices: Parameters<typeof estimateUsdc>[1], unavailable: string | null = null) {
  const usd = estimateUsdc(stroops, prices);
  if (unavailable !== null) return usd === null ? { primary: unavailable, secondary: null, known: false }
    : { primary: `≈ ${formatUsdCents(Math.round(usd * 100))}`, secondary: null, known: true };
  const exact = `${formatStroops(stroops)} XLM`;
  return usd === null ? { primary: exact, secondary: null, known: true } : { primary: `≈ ${formatUsdCents(Math.round(usd * 100))}`, secondary: exact, known: true };
}

function ManageCard({ campaign, onShare, onBack, c, goalCents }: { campaign: CauseV1Campaign; onShare: () => void; onBack: () => void; c: CauseOrganizerCopy; goalCents: number | null }) {
  const router = useRouter();
  const { prices } = useMarketPrices();
  const { locale } = useT();
  const unavailable = useXlmDollarsOnly() ? VALUE_UNAVAILABLE[locale] : null;
  const [now, setNow] = useState(() => Date.now());
  const editLeft = campaign.state === "Funding" ? Math.max(0, Number(BigInt(campaign.createdAt) * 1000n + BigInt(EDIT_WINDOW_MS)) - now) : 0;
  const editing = editLeft > 0;
  useEffect(() => {
    if (!editing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [editing]);
  const editSeconds = Math.ceil(editLeft / 1000);
  const editStatus = editLeft > 0 ? c("Time left to edit: {time}", { time: `${Math.floor(editSeconds / 60)}:${String(editSeconds % 60).padStart(2, "0")}` })
    : c("Closed 15 minutes after launch");
  const alias = `v1-${campaign.id}`;
  const percent = causeV1ProgressPercent(campaign.netTotal, campaign.goal);
  const raised = usdFirst(campaign.netTotal, prices, unavailable);
  const rows = [
    { title: c("Edit cause"), sub: campaign.config.recurring
      ? c("You can edit the title, story and photos for 15 minutes after you launch your cause.")
      : c("You can edit the title, goal, story and photos for 15 minutes after you launch your cause."),
      detail: editStatus, icon: RiEdit2Line, path: "edit", info: true },
    // Cause v1 has no organizer Updates or donor list behind it (new v1 donations are closed), so the hub offers
    // only the rows with a working screen.
    { title: c("Payout"), sub: c("Proof, review and release"), icon: RiShieldCheckLine, path: "payout" },
    { title: c("Settings"), sub: c("Turn donations off or end the cause"), icon: RiSettings3Line, path: "settings" },
  ];
  return <div className={hub.screen}>
    <CauseScreenHeader title={c("Manage cause")} onBack={onBack} backLabel={c("Back")} />
    <section className={hub.card}>
      <h2 className={`${hub.hubTitle} sl-cause-title`}>{campaign.title}</h2>
      <p className={hub.standing}>{c(labelFor(campaign))}</p>
      <div className={hub.goalLine}><span>{c("Goal")}</span><span>{goalCents !== null ? `${formatUsdCents(goalCents).slice(1)} USDC` : unavailable !== null ? usdFirst(campaign.goal, prices, unavailable).primary : `${formatStroops(campaign.goal)} XLM`}</span></div>
      <div className={hub.progress} role="img" aria-label={c("{percent} of goal", { percent: `${percent.toFixed(2)}%` })}><span style={{ width: `${percent}%` }} /></div>
      <p className={hub.progressLabel}>{BigInt(campaign.netTotal) === 0n ? c("0 USDC raised · No donors yet")
        : raised.known ? c("{percent} of goal · {raised} raised", { percent: `${percent.toFixed(2)}%`, raised: raised.primary }) : raised.primary}</p>
      {BigInt(campaign.netTotal) > 0n && raised.secondary && <p className={hub.exactLine}>{c("{amount} raised", { amount: raised.secondary })}</p>}
    </section>
    <div className={hub.shareSlot}><button type="button" className={hub.primaryButton} onClick={onShare}>{c("Share")}</button></div>
    <section className={hub.navRows} aria-label={c("Cause management")}>
      {rows.map(({ title, sub, detail, icon: Icon, path, info }) => <button key={path} type="button" className={hub.navRow} onClick={() => router.push(`/manage/${alias}/${path}`)}>
        <span className={hub.methodBadge} aria-hidden="true"><Icon size={20} /></span>
        <span className={hub.navCopy}><strong>{title}{info && <RiInformationFill size={16} className={styles.info} aria-hidden="true" />}</strong><small>{sub}</small>{detail && <small>{detail}</small>}</span>
        <RiArrowRightSLine size={20} aria-hidden="true" />
      </button>)}
    </section>
    <div className={hub.powered}><PoweredByStellar /></div>
  </div>;
}

export default function CauseV1ManageScreen({ mode = "list", id = "", section = "" }: { mode?: Mode; id?: string; section?: string }) {
  const router = useRouter();
  const { locale } = useT();
  const web = useWebView();
  const c = useMemo(() => causeOrganizerCopy(locale), [locale]);
  const known = (text: string) => causeOrganizerText(locale, text);
  const { prices } = useMarketPrices();
  // A viewer whose money is USDC sees an XLM cause's figures as the "≈" estimate or "Value unavailable", never XLM.
  const dollarsOnly = useXlmDollarsOnly();
  const unavailable = dollarsOnly ? VALUE_UNAVAILABLE[locale] : null;
  const xlmFigure = (stroops: string) => usdFirst(stroops, prices, unavailable).primary;
  const [toastNode, toast] = useCauseToast();
  const listMode = mode === "list";
  const back = useGoBack(listMode ? "/you" : mode === "hub" ? "/manage"
    : section === "goal" ? `/manage/v1-${id}/edit` : `/manage/v1-${id}`);
  const exitFlow = useExitFlow();
  const [list, setList] = useState<{ causes: CauseV1Campaign[]; nextBefore: string | null } | null>(null);
  const [v2List, setV2List] = useState<{ causes: CauseV2Campaign[]; nextBefore: string | null } | null>(null);
  // The organizer's USDC causes (PR-08). Empty, with no extra Testnet read, until this account has one.
  const [v3List, setV3List] = useState<{ causes: CauseV2Campaign[]; nextBefore: string | null } | null>(null);
  // The organizer's causes on the K14 USDC deployment (v4), read the same way.
  const [v4List, setV4List] = useState<{ causes: CauseV2Campaign[]; nextBefore: string | null } | null>(null);
  const [cause, setCause] = useState<ManageCause | null>(null);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [historyWarning, setHistoryWarning] = useState("");
  const [loading, setLoading] = useState(true);
  const [olderLoading, setOlderLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<ManageAction | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [pendingHash, setPendingHash] = useState("");
  const [pendingLink, setPendingLink] = useState("");
  const [pendingKind, setPendingKind] = useState<"settings" | "edit_metadata" | "update_goal">("settings");
  const [pendingError, setPendingError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [editField, setEditField] = useState<EditField | null>(null);
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [goalText, setGoalText] = useState("");
  const coverInput = useRef<HTMLInputElement>(null);
  const refresh = useCallback(() => setRefreshKey(value => value + 1), []);

  useEffect(() => {
    if (!listMode) return;
    let active = true;
    // One Server Action for the four histories: separate calls ran one after another on the client.
    void readOwnedCausePages("0", "0", "0", "0").then(({ v1: result, v2: v2Result, v3: v3Result, v4: v4Result }) => {
      if (!active) return;
      if (!result || !v2Result || !v3Result || !v4Result) throw new Error("Cause history is unavailable.");
      setList(result.ok ? { causes: result.causes, nextBefore: result.nextBefore } : null);
      setV2List(v2Result.ok ? { causes: v2Result.causes, nextBefore: v2Result.nextBefore } : null);
      setV3List(v3Result.ok ? { causes: v3Result.causes, nextBefore: v3Result.nextBefore } : null);
      setV4List(v4Result.ok ? { causes: v4Result.causes, nextBefore: v4Result.nextBefore } : null);
      // Not being signed in is not a load failure: it gets the empty sign-in state, not Try again.
      const guest = !result.ok && !v2Result.ok && result.guest && v2Result.guest;
      setSignedOut(guest);
      // Both reads can fail for the same reason, and one reason is shown once.
      setError(!result.ok && !v2Result.ok && !guest ? [...new Set([result.error, v2Result.error])].join(" ") : "");
      setHistoryWarning(result.ok === v2Result.ok && (v3Result.ok && v4Result.ok || !result.ok) ? "" : "Some cause history could not be loaded. Try again.");
      setLoading(false);
    }).catch(() => { if (active) { setError("Cause history is unavailable. Refresh and try again."); setSignedOut(false); setList(null); setV2List(null); setV3List(null); setV4List(null); setLoading(false); } });
    return () => { active = false; };
  }, [listMode, refreshKey]);

  async function loadOlderCauses() {
    if (olderLoading) return;
    const v1Cursor = list?.nextBefore;
    const v2Cursor = v2List?.nextBefore;
    const v3Cursor = v3List?.nextBefore;
    const v4Cursor = v4List?.nextBefore;
    if (!v1Cursor && !v2Cursor && !v3Cursor && !v4Cursor) return;
    setOlderLoading(true);
    const { v1: result, v2: v2Result, v3: v3Result, v4: v4Result } = await readOwnedCausePages(v1Cursor || null, v2Cursor || null,
      v3Cursor || null, v4Cursor || null);
    const errors: string[] = [];
    if (result) {
      if (!result.ok) errors.push(result.error);
      else setList(current => ({ causes: [...(current?.causes ?? []), ...result.causes], nextBefore: result.nextBefore }));
    }
    if (v2Result) {
      if (!v2Result.ok) errors.push(v2Result.error);
      else setV2List(current => ({ causes: [...(current?.causes ?? []), ...v2Result.causes], nextBefore: v2Result.nextBefore }));
    }
    if (v3Result) {
      if (!v3Result.ok) errors.push(v3Result.error);
      else setV3List(current => ({ causes: [...(current?.causes ?? []), ...v3Result.causes], nextBefore: v3Result.nextBefore }));
    }
    if (v4Result) {
      if (!v4Result.ok) errors.push(v4Result.error);
      else setV4List(current => ({ causes: [...(current?.causes ?? []), ...v4Result.causes], nextBefore: v4Result.nextBefore }));
    }
    setHistoryWarning(errors.length ? "Some older causes could not be loaded. Try again." : "");
    setOlderLoading(false);
  }

  useEffect(() => {
    if (listMode) return;
    let active = true;
    void Promise.all([causeV1ReadOwnedCause(id), causeV1PendingManageAction(id)]).then(([result, pending]) => {
      if (!active) return;
      if (!result.ok) { setError(result.error); setLoading(false); return; }
      setCause({ ownerId: result.ownerId, campaign: result.campaign, metadata: result.metadata });
      const goal = metadataGoalCents(result.metadata);
      if (goal !== null) setGoalText((goal / 100).toFixed(2));
      if (pending.ok && pending.pending) { setPendingHash(pending.pending.transactionHash); setPendingLink(pending.link ?? "");
        setPendingKind(pending.pending.action === "edit_metadata" ? "edit_metadata"
          : pending.pending.action === "update_goal" ? "update_goal" : "settings"); }
      else if (!pending.ok) setPendingError(pending.error);
      else { setPendingError(""); setPendingKind("settings"); }
      setLoading(false);
    }).catch(() => { if (active) { setError("Cause data is unavailable. Refresh and try again."); setCause(null); setLoading(false); } });
    return () => { active = false; };
  }, [id, listMode, refreshKey]);

  useEffect(() => {
    if (!pendingHash) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const result = await (pendingKind === "edit_metadata" ? causeV1CheckMetadataEdit(pendingHash)
        : pendingKind === "update_goal" ? causeV1CheckGoalEdit(pendingHash)
          : causeV1CheckManageAction(pendingHash)).catch(() => null);
      if (!active) return;
      if (!result) {
        setPendingError(c("Transaction status is temporarily unavailable. Do not submit again."));
        timer = setTimeout(check, 5000);
        return;
      }
      if (result.ok) {
        setPendingHash(""); setPendingLink(""); setPendingError(""); setPendingKind("settings"); refresh();
        return;
      }
      if ("failed" in result && result.failed) {
        setPendingHash(""); setPendingLink(""); setPendingError(""); setPendingKind("settings"); setError(result.error); refresh();
        return;
      }
      if ("link" in result && result.link) setPendingLink(result.link);
      setPendingError(result.error);
      timer = setTimeout(check, 5000);
    };
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [pendingHash, pendingKind, refresh]);

  useEffect(() => {
    if (listMode || !id || !["edit", "goal"].includes(section)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [id, listMode, section]);

  useEffect(() => {
    if (listMode || mode !== "section" || section !== "goal" || !cause) return;
    if (cause.campaign.config.recurring || cause.campaign.state !== "Funding"
      || now >= Number(BigInt(cause.campaign.createdAt) * 1000n + BigInt(EDIT_WINDOW_MS))
      || metadataGoalCents(cause.metadata) === null) router.replace(`/manage/v1-${id}/edit`);
  }, [cause, id, listMode, mode, now, router, section]);

  /** Source `useShareCause`: the share sheet on a phone, the clipboard elsewhere, and a toast that says which. */
  const share = async () => {
    const url = `${window.location.origin}/cause/v1-${id}`;
    const result = await shareCauseText(`${cause?.campaign.title ?? ""} · ${url}`);
    if (result === "copied") toast(c("Link copied"));
    else if (result === "failed") toast(c("Couldn't copy the link"));
  };

  const ownedRows = [
    ...(list?.causes ?? []).map(campaign => ({ source: "v1" as const, campaign })),
    ...(v2List?.causes ?? []).map(campaign => ({ source: "v2" as const, campaign })),
    ...(v3List?.causes ?? []).map(campaign => ({ source: "v3" as const, campaign })),
    ...(v4List?.causes ?? []).map(campaign => ({ source: "v4" as const, campaign })),
  ].sort((a, b) => BigInt(a.campaign.createdAt) > BigInt(b.campaign.createdAt) ? -1
    : BigInt(a.campaign.createdAt) < BigInt(b.campaign.createdAt) ? 1 : 0);

  // A USDC cause's total is exact dollars, never an XLM estimate.
  const amountOf = (source: (typeof ownedRows)[number]["source"], stroops: string) => source === "v3" || source === "v4"
    ? { primary: `${formatUsdcList(stroops).replace("$", "")} USDC`, secondary: null, known: true } : usdFirst(stroops, prices, unavailable);
  const hasOlder = Boolean(list?.nextBefore || v2List?.nextBefore || v3List?.nextBefore || v4List?.nextBefore);
  // The web version on a computer draws Your causes as cards (WebYourCauses) over the phone list, kept underneath out of
  // sight (globals.css [data-web-manage] ~ *); both read the same state.
  const webList = (state: WebYourCausesState) => <WebYourCauses c={c} state={state} warning={historyWarning ? known(historyWarning) : ""}
    older={hasOlder} olderLoading={olderLoading} onOlder={() => void loadOlderCauses()} onRetry={refresh} onBack={back} />;
  const webCauses = (): WebOwnedCause[] => ownedRows.map(({ source, campaign }) => {
    const raised = amountOf(source, campaign.netTotal);
    const label = labelFor(campaign);
    return { key: `${source}-${campaign.id}`, href: `/manage/${source}-${campaign.id}`, title: campaign.title, category: campaign.category,
      status: c(label), tone: toneFor(label), raised: BigInt(campaign.netTotal) === 0n ? "0 USDC" : raised.primary,
      goal: amountOf(source, campaign.goal).primary, percent: causeV1ProgressPercent(campaign.netTotal, campaign.goal), donors: campaign.donorCount };
  });

  const perform = async (action: ManageAction, value: boolean | null) => {
    if (!cause || busyAction || pendingHash) return;
    setBusyAction(action); setError(""); setPendingError("");
    try {
      const prepared = await causeV1PrepareManageAction(id, action, value);
      if (!prepared.ok) { setError(prepared.error); return; }
      const submitted = await causeV1ConfirmManageAction(prepared.intentId, action).finally(invalidateMoneyReads);
      if (submitted.ok) {
        setNotice(action === "pause" ? value ? c("Donations are off") : c("Donations are on")
          : action === "unlist" ? value ? c("Hidden from search") : c("Showing in search") : c("Cause ended"));
        refresh(); return;
      }
      if ("pending" in submitted && submitted.pending) { setPendingHash(submitted.hash); setPendingLink(submitted.link); setPendingKind("settings"); setPendingError(submitted.error); return; }
      if ("hash" in submitted && submitted.hash) { setPendingHash(submitted.hash); setPendingLink(submitted.link ?? ""); setPendingKind("settings"); setPendingError(submitted.error); return; }
      const unresolved = await causeV1PendingManageAction(id);
      if (unresolved.ok && unresolved.pending) {
        setPendingHash(unresolved.pending.transactionHash); setPendingLink(unresolved.link ?? "");
        setPendingKind(unresolved.pending.action === "edit_metadata" ? "edit_metadata" : "settings"); setPendingError(submitted.error); return;
      }
      if (!unresolved.ok) setPendingError(unresolved.error);
      setError(submitted.error);
    } catch {
      const unresolved = await causeV1PendingManageAction(id).catch(() => null);
      if (unresolved?.ok && unresolved.pending) {
        setPendingHash(unresolved.pending.transactionHash); setPendingLink(unresolved.link ?? "");
        setPendingError(c("The confirmation response was interrupted. Checking the saved transaction."));
      } else setError(c("The cause setting could not be confirmed. Check settings before trying again."));
    }
    finally { setBusyAction(null); setConfirmEnd(false); }
  };

  const editCause = async () => {
    if (!cause || !editField || editBusy || pendingHash) return;
    setEditBusy(true); setError(""); setPendingError("");
    try {
      const title = editField === "title" ? editText : cause.campaign.title;
      const story = editField === "story" ? editText : metadataText(cause.metadata, "story", cause.campaign.summary);
      const prepared = await causeV1PrepareMetadataEdit(id, title, story);
      if (!prepared.ok) { setError(prepared.error); return; }
      const submitted = await causeV1ConfirmMetadataEdit(prepared.intentId);
      if (submitted.ok) {
        setNotice(editField === "title" ? c("Title updated") : c("Story updated"));
        setEditField(null); refresh(); return;
      }
      if ("pending" in submitted && submitted.pending) {
        setPendingHash(submitted.hash); setPendingLink(submitted.link); setPendingKind("edit_metadata");
        setPendingError(submitted.error); setEditField(null); return;
      }
      setError(submitted.error);
    } catch {
      setError(c("Cause details could not be updated. Refresh and try again."));
    } finally { setEditBusy(false); }
  };

  const saveGoal = async () => {
    if (!cause || editBusy || pendingHash || !parseUsdCents(goalText)) return;
    setEditBusy(true); setError(""); setPendingError("");
    try {
      const prepared = await causeV1PrepareGoalEdit(id, goalText);
      if (!prepared.ok) { setError(prepared.error); return; }
      const submitted = await causeV1ConfirmGoalEdit(prepared.intentId);
      if (submitted.ok) {
        setNotice(c("Goal is now {goal}", { goal: usdCents(submitted.goalUsdCents) }));
        // Back to Details, which opened the goal form, rather than a second Details on top of it.
        exitFlow(FLOW_EXITS.step(`/manage/v1-${id}/edit`, window.location.pathname)); refresh(); return;
      }
      if ("pending" in submitted && submitted.pending) {
        setPendingHash(submitted.hash); setPendingLink(submitted.link); setPendingKind("update_goal");
        setPendingError(submitted.error); return;
      }
      setError(submitted.error);
    } catch {
      const unresolved = await causeV1PendingManageAction(id).catch(() => null);
      if (unresolved?.ok && unresolved.pending?.action === "update_goal") {
        setPendingHash(unresolved.pending.transactionHash); setPendingLink(unresolved.link ?? "");
        setPendingKind("update_goal"); setPendingError(c("The confirmation response was interrupted. Checking the saved transaction."));
      } else setError(c("The cause goal could not be updated. Refresh and check its status before trying again."));
    } finally { setEditBusy(false); }
  };

  const pickCover = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !cause || editBusy || pendingHash) return;
    if (cause.campaign.state !== "Funding"
      || Date.now() >= Number(BigInt(cause.campaign.createdAt) * 1000n + BigInt(EDIT_WINDOW_MS))) {
      setError(c("This cause can only be edited for 15 minutes after launch.")); return;
    }
    setEditBusy(true); setError(""); setPendingError("");
    let ticketPath = "";
    try {
      // Any size: the cover is shrunk on this device first.
      const photo = await shrinkPhoto(file).catch(failure => { throw new Error(photoProblemText(failure)); });
      const ticket = await causeV1CreateCoverEditTicket(cause.ownerId, id, photo.type, photo.size);
      if (!ticket.ok) throw new Error(ticket.error);
      ticketPath = ticket.path;
      const uploaded = await createSupabaseBrowser().storage.from("cause-campaign-v1-media")
        .uploadToSignedUrl(ticket.path, ticket.token, photo, { contentType: photo.type, upsert: false });
      if (uploaded.error) throw new Error(c("The cause cover could not be uploaded. Try again."));
      const prepared = await causeV1PrepareMetadataEdit(id, cause.campaign.title,
        metadataText(cause.metadata, "story", cause.campaign.summary),
        { path: ticket.path, type: ticket.type, size: ticket.size });
      if (!prepared.ok) throw new Error(prepared.error);
      ticketPath = "";
      const submitted = await causeV1ConfirmMetadataEdit(prepared.intentId);
      if (submitted.ok) { setNotice(c("Cover photo updated")); refresh(); return; }
      if ("pending" in submitted && submitted.pending) {
        setPendingHash(submitted.hash); setPendingLink(submitted.link); setPendingKind("edit_metadata");
        setPendingError(submitted.error); return;
      }
      setError(submitted.error);
    } catch (error) {
      if (ticketPath) await causeV1DiscardCoverEditAsset(cause.ownerId, id, ticketPath);
      setError(error instanceof Error ? error.message : c("The cause cover could not be updated."));
    } finally { setEditBusy(false); }
  };

  if (loading) {
    const phone = <div className={hub.screen}><CauseScreenHeader title={listMode ? c("Your causes") : c("Manage cause")} onBack={back} backLabel={c("Back")} /><p className={hub.reason} role="status">{listMode ? c("Loading your causes…") : c("Loading this cause…")}</p></div>;
    return web && listMode ? <>{webList({ kind: "loading" })}{phone}</> : phone;
  }

  if (listMode) {
    const phone = <div className={hub.screen}>
    <CauseScreenHeader title={c("Your causes")} onBack={back} backLabel={c("Back")} />
    {error ? <section className={styles.emptyState} role="alert">
        <span className={styles.emptyArt} aria-hidden="true"><img src="/illustrations/empty-causes.png" alt="" /></span>
        <h2>{c("Couldn't load your causes")}</h2><p>{known(error)}</p>
        <button type="button" className={styles.emptyAction} onClick={refresh}>{c("Try again")}</button>
      </section>
      : signedOut ? <section className={styles.emptyState}>
        <span className={styles.emptyArt} aria-hidden="true"><img src="/illustrations/empty-causes.png" alt="" /></span>
        <h2>{c("Sign in to see your causes")}</h2><p>{c("Causes you start show here.")}</p>
        <button type="button" className={styles.emptyAction} onClick={() => router.push("/signin?next=%2Fmanage")}>{c("Sign in")}</button>
      </section>
      : ownedRows.length ? <>
        {historyWarning && <p className={hub.reason} role="status">{known(historyWarning)}</p>}
        <section className={hub.navRows} aria-label={c("Your causes")}>
          {ownedRows.map(({ source, campaign }) => {
            const raised = amountOf(source, campaign.netTotal);
            return <button key={`${source}-${campaign.id}`} type="button" className={hub.navRow}
              onClick={() => router.push(`/manage/${source}-${campaign.id}`)}>
              <span className={hub.methodBadge} aria-hidden="true"><RiHandHeartLine size={20} /></span>
              <span className={hub.navCopy}><strong className="sl-cause-title">{campaign.title}</strong>
                <small>{BigInt(campaign.netTotal) === 0n ? c("0 USDC raised") : !raised.known ? raised.primary : c("{amount} raised", { amount: raised.secondary ? `${raised.primary} USDC` : raised.primary })}</small>
                {BigInt(campaign.netTotal) > 0n && raised.secondary && <small className={styles.exactSmall}>{raised.secondary}</small>}</span>
              <span className={styles.listStatus}>{c(labelFor(campaign))}</span>
              <RiArrowRightSLine size={20} aria-hidden="true" />
            </button>;
          })}
        </section>
        {(list?.nextBefore || v2List?.nextBefore || v3List?.nextBefore || v4List?.nextBefore) && <button type="button" className={`${hub.secondaryButton} ${styles.listAction}`} disabled={olderLoading} onClick={() => void loadOlderCauses()}>{olderLoading ? c("Loading…") : c("Load older causes")}</button>}
        <button type="button" className={`${hub.secondaryButton} ${styles.listAction}`} onClick={() => router.push("/create")}><RiAddLine size={18} aria-hidden="true" />{c("Create cause")}</button>
      </> : <section className={styles.emptyState}>
        <span className={styles.emptyArt} aria-hidden="true"><img src="/illustrations/empty-causes.png" alt="" /></span>
        <h2>{c("No causes yet")}</h2><p>{c("Start one and manage it here.")}</p>
        <button type="button" className={styles.emptyAction} onClick={() => router.push("/create")}>{c("Create cause")}</button>
        {historyWarning && <p className={hub.reason} role="status">{known(historyWarning)}</p>}
        {(list?.nextBefore || v2List?.nextBefore || v3List?.nextBefore || v4List?.nextBefore) && <button type="button" className={styles.emptyLink} disabled={olderLoading} onClick={() => void loadOlderCauses()}>
          {olderLoading ? c("Loading…") : c("Load older causes")}
        </button>}
      </section>}
    <div className={hub.powered}><PoweredByStellar /></div>
  </div>;
    if (!web) return phone;
    return <>{webList(error ? { kind: "error", message: known(error) } : signedOut ? { kind: "signed-out" } : { kind: "list", causes: webCauses() })}{phone}</>;
  }

  if (!cause) return <div className={hub.screen}><CauseScreenHeader title={c("Manage cause")} onBack={back} backLabel={c("Back")} />
    <section className={styles.emptyState} role="alert">
      <span className={styles.emptyArt} aria-hidden="true"><img src="/illustrations/empty-missing.png" alt="" /></span>
      <h2>{c("This cause can't be managed here")}</h2><p>{error ? known(error) : c("This account cannot manage this cause.")}</p>
      <button type="button" className={styles.emptyAction} onClick={() => router.push("/manage")}>{c("Your causes")}</button>
    </section></div>;

  if (mode === "hub") return <><ManageCard campaign={cause.campaign} onShare={() => void share()} onBack={back} c={c} goalCents={metadataGoalCents(cause.metadata)} />{toastNode}</>;

  const { campaign } = cause;
  const alias = `v1-${id}`;
  const story = metadataText(cause.metadata, "story", campaign.summary);
  const editLocked = campaign.state !== "Funding" || now >= Number(BigInt(campaign.createdAt) * 1000n + BigInt(EDIT_WINDOW_MS));
  const editValue = editText.trim();
  const editProblem = editField === "title"
    ? editValue.length === 0 ? c("Add a title.") : editValue.length < 3 ? c("Use at least 3 characters.") : editValue.length > 90 ? c("Use 90 characters or fewer.") : null
    : editField === "story" ? editValue.length < 40 ? c("Write at least {min} characters.", { min: 40 })
      : editValue.length > 1500 ? c("Use 1,500 characters or fewer.") : null : null;
  const sectionTitle: Record<string, string> = { edit: c("Edit cause"), goal: c("Edit goal"), settings: c("Edit cause"), updates: c("Updates"),
    "updates/new": c("Post an update"), donations: c("Donations"), payout: c("Payout"), proof: c("Upload proof"), release: c("Claim benefit") };
  const currentGoalCents = metadataGoalCents(cause.metadata);
  const goalAmountCents = parseUsdCents(goalText);
  const goalProblem = goalText === "" ? null : goalAmountCents === null ? c("Enter a goal of $1 or more, up to $999,999.99.") : null;
  const goalEditable = !campaign.config.recurring && !editLocked && currentGoalCents !== null;
  const tabs = <div className={styles.segmented}>
    <button type="button" aria-current={section === "settings" ? undefined : "page"} onClick={() => router.replace(`/manage/${alias}/edit`)}>{c("Details")}</button>
    <button type="button" aria-current={section === "settings" ? "page" : undefined} onClick={() => router.replace(`/manage/${alias}/settings`)}>{c("Settings")}</button>
  </div>;

  return <div className={styles.screen}>
    <AppBar leading={<IconButton ariaLabel={c("Back")} onClick={back}>{Ico.back({})}</IconButton>} title={sectionTitle[section] ?? c("Manage cause")} />
    {section === "goal" ? <div className={styles.goalScreen}>
      <div className={styles.goalShortBody}>
        <section className={styles.card}>
          <label htmlFor="cause-goal-target">{c("Goal amount · USD")}</label>
          <input id="cause-goal-target" inputMode="decimal" autoComplete="off" value={goalText}
            aria-invalid={!!goalProblem || undefined}
            onChange={event => { if (isUsdAmountDraft(event.target.value)) setGoalText(event.target.value); }} />
          <p className={goalProblem ? styles.editError : undefined}>
            {goalProblem ?? c("Donors see the new goal right away. Money already given stays in escrow.")}
          </p>
          {!goalEditable && <p role="alert">{campaign.config.recurring
            ? c("A recurring cause's goal is fixed by its payout stages.")
            : currentGoalCents === null ? c("The saved USD goal could not be verified.")
              : c("This cause can only be edited for 15 minutes after launch.")}</p>}
          {error && <p className={styles.editError} role="alert">{known(error)}</p>}
          {pendingHash && <p className={styles.reason} role="status">{pendingError ? known(pendingError) : c("Cause goal edit is being confirmed.")} {c("Do not submit again.")} {pendingLink && <a href={pendingLink} target="_blank" rel="noreferrer">{c("Check transaction")}</a>}</p>}
        </section>
        <PrototypeDoodle kind="coins" />
      </div>
      <div className={styles.goalActions}>
        <Btn disabled={!goalEditable || goalAmountCents === null || !!goalProblem || editBusy || !!pendingHash}
          onClick={() => void saveGoal()}>{editBusy ? c("Saving…") : c("Save")}</Btn>
      </div>
    </div> : null}
    {section === "edit" ? <>
      <section className={styles.card}>
        {tabs}<h1>{c("What donors see")}</h1>
        {editLocked && <p className={styles.reason}>{campaign.state === "Funding" ? c("Closed 15 minutes after launch") : c("This cause has ended, so it can no longer be edited.")}</p>}
        <div className={styles.endedRows}>
          {editLocked ? <ReadonlyRow label={c("Title")} value={campaign.title} /> : <EditRow label={c("Title")} value={campaign.title} onClick={() => { setEditText(campaign.title); setEditField("title"); }} />}
          {!campaign.config.recurring && (editLocked ? <ReadonlyRow label={c("Target")} value={currentGoalCents === null ? c("USD goal unavailable") : usdCents(currentGoalCents)} />
            : <EditRow label={c("Target")} value={currentGoalCents === null ? c("USD goal unavailable") : usdCents(currentGoalCents)} onClick={() => router.push(`/manage/${alias}/goal`)} />)}
          {editLocked ? <ReadonlyRow label={c("Story")} value={story} /> : <EditRow label={c("Story")} value={story} onClick={() => { setEditText(story); setEditField("story"); }} />}
          {editLocked ? <ReadonlyRow label={c("Cover")} value={c("{count} photos", { count: campaign.photoCount })} />
            : <EditRow label={c("Cover")} value={c("{count} photos", { count: campaign.photoCount })} onClick={() => coverInput.current?.click()} />}
        </div>
        <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={event => void pickCover(event)} />
        {error && <p className={styles.reason} role="alert">{known(error)}</p>}
        {notice && <p className={styles.reason} role="status">{notice}</p>}
        {pendingHash && <p className={styles.reason} role="status">{pendingError ? known(pendingError) : c("Cause edit is being confirmed.")} {c("Do not submit again.")} {pendingLink && <a href={pendingLink} target="_blank" rel="noreferrer">{c("Check transaction")}</a>}</p>}
      </section>
      <section className={styles.card}><h2>{c("Terms")}</h2><div className={styles.endedRows}>
        {campaign.config.recurring && <ReadonlyRow label={c("Target")} value={dollarsOnly ? xlmFigure(campaign.goal) : `${xlm(campaign.goal)} XLM`} />}
        {campaign.config.recurring && <ReadonlyRow label={c("Payout")} value={c("{count} stages", { count: campaign.stages.length })} />}
        <ReadonlyRow label={c("Receives")} value={metadataText(cause.metadata && typeof cause.metadata === "object"
          ? (cause.metadata as Record<string, unknown>).beneficiary : null, "name", campaign.config.beneficiary)} />
        <ReadonlyRow label={c("Organizer fee")} value={`${(campaign.config.organizerFeeBps / 100).toFixed(campaign.config.organizerFeeBps % 100 ? 1 : 0)}%`} />
        <ReadonlyRow label={c("Release")} value={c("By the on-chain payout stages")} />
      </div></section>
    </> : null}

    {editField && <div className={styles.proofBackdrop} role="presentation" onClick={event => { if (event.target === event.currentTarget && !editBusy) setEditField(null); }}>
      <section className={styles.proofSheet} role="dialog" aria-modal="true" aria-labelledby="cause-edit-title">
        <span className={styles.proofHandle} />
        <header><h2 id="cause-edit-title">{editField === "story" ? c("Edit story") : c("Edit title")}</h2><button type="button" aria-label={c("Close")} disabled={editBusy} onClick={() => setEditField(null)}>×</button></header>
        {editField === "story" ? <textarea aria-label={c("Story")} maxLength={1500} value={editText} aria-invalid={!!editProblem} onChange={event => setEditText(event.target.value)} />
          : <input aria-label={c("Title")} maxLength={90} value={editText} aria-invalid={!!editProblem} onChange={event => setEditText(event.target.value)} />}
        <p className={editProblem ? styles.editError : styles.reason}>{editProblem ?? c("{count} / {max} characters", { count: editValue.length, max: editField === "story" ? "1,500" : 90 })}</p>
        <div className={styles.updateFormActions}><Btn kind="secondary" disabled={editBusy} onClick={() => setEditField(null)}>{c("Cancel")}</Btn><Btn disabled={!!editProblem || editBusy || !!pendingHash} onClick={() => void editCause()}>{editBusy ? c("Saving…") : c("Save")}</Btn></div>
      </section>
    </div>}

    {section === "settings" ? <>
      <section className={styles.card}>{tabs}
        <button type="button" className={styles.settingRow} role="switch" aria-checked={!campaign.paused} disabled={!!busyAction || !!pendingHash || campaign.state !== "Funding"} onClick={() => void perform("pause", !campaign.paused)}>
          <span><strong>{c("Accept donations")}</strong><small>{c("Donors can give to this cause.")}</small></span><span className={styles.toggle} data-on={!campaign.paused} />
        </button>
        <button type="button" className={styles.settingRow} role="switch" aria-checked={!campaign.unlisted} disabled={!!busyAction || !!pendingHash || campaign.state === "Released" || campaign.state === "Closed"} onClick={() => void perform("unlist", !campaign.unlisted)}>
          <span><strong>{c("Appear in search")}</strong><small>{c("The cause appears in lists and search.")}</small></span><span className={styles.toggle} data-on={!campaign.unlisted} />
        </button>
        {error && <p className={styles.reason} role="alert">{known(error)}</p>}
        {notice && <p className={styles.reason} role="status">{notice}</p>}
        {!pendingHash && pendingError && <p className={styles.reason} role="alert">{known(pendingError)} <button type="button" onClick={() => { setPendingError(""); refresh(); }}>{c("Retry status")}</button></p>}
        {pendingHash && <p className={styles.reason} role="status">{pendingError ? known(pendingError) : c("Cause setting is being confirmed.")} {c("Do not submit again.")} {pendingLink && <a href={pendingLink} target="_blank" rel="noreferrer">{c("Check transaction")}</a>}</p>}
      </section>
      <h2 className={styles.sectionHeading}>{c("End this cause")}</h2>
      <p className={styles.reason}>{campaign.state === "Funding" ? c("Ending stops all donations for good. To pause, turn off Accept donations.") : c("This cause has ended. Money in escrow still follows the payout steps.")}</p>
      {campaign.state === "Funding" && <Btn kind="danger" disabled={!!busyAction || !!pendingHash} onClick={() => setConfirmEnd(true)}>{c("End this cause")}</Btn>}
      {confirmEnd && <div className={styles.proofBackdrop} role="presentation" onClick={event => { if (event.target === event.currentTarget) setConfirmEnd(false); }}>
        <section className={styles.proofSheet} role="dialog" aria-modal="true" aria-labelledby="end-cause-title">
          <header><h2 id="end-cause-title">{c("End this cause?")}</h2></header>
          <p>{c("Donors can no longer give, and the cause can't be reopened. The page and its receipts stay public.")}{BigInt(campaign.escrow) > 0n ? ` ${c("{amount} in escrow still follows the payout steps.", { amount: dollarsOnly ? xlmFigure(campaign.escrow) : `${xlm(campaign.escrow)} XLM` })}` : ""}</p>
          <button className={styles.proofClose} type="button" disabled={!!busyAction} onClick={() => void perform("end", null)}>{c("End cause")}</button>
          <button className={styles.secondaryAction} type="button" onClick={() => setConfirmEnd(false)}>{c("Keep it live")}</button>
        </section>
      </div>}
    </> : null}

    {section === "updates" ? <>
      <section className={styles.card}><h2>Updates aren’t available yet</h2><p>Cause v1 update history and publishing are not connected to the organizer tools. No updates can be read or published from this screen.</p><Btn disabled>New update</Btn></section>
    </> : null}
    {section === "updates/new" ? <section className={styles.updateFormCard}>
      <label htmlFor="update-title">Title</label><input id="update-title" maxLength={60} disabled />
      <label htmlFor="update-story">Your update</label><textarea id="update-story" maxLength={500} disabled />
      <div className={styles.uploadLabel}>Photos and videos · 0 of 5</div>
      <p className={styles.formHint}>Organizer updates and media publishing are not connected to Cause v1.</p>
      <div className={styles.updateFormActions} data-dock><Btn disabled>Post update</Btn></div>
    </section> : null}
    {section === "donations" ? <>
      {dollarsOnly ? <div className={styles.donationStats}><article><span>Raised</span><strong>{xlmFigure(campaign.netTotal)}</strong></article><article><span>In escrow</span><strong>{xlmFigure(campaign.escrow)}</strong></article></div>
        : <div className={styles.donationStats}><article><span>Raised</span><strong>{xlm(campaign.netTotal)} XLM</strong></article><article><span>In escrow</span><strong>{xlm(campaign.escrow)} XLM</strong></article></div>}
      <section className={styles.card}><h2>Donation activity</h2><p>Individual donor receipts are not available in the Cause v1 organizer view yet.</p></section>
    </> : null}
    {section === "payout" ? <>
      <section className={styles.card}><h2 className="sl-cause-title">{campaign.title}</h2>{dollarsOnly ? <p>Raised {xlmFigure(campaign.netTotal)} · {xlmFigure(campaign.escrow)} in escrow</p> : <p>Raised {xlm(campaign.netTotal)} XLM · {xlm(campaign.escrow)} XLM in escrow</p>}
        <ol className={styles.steps}>{campaign.stages.map((stage, index) => <li key={index}>
          <span className={styles.stepNumber}>{index + 1}</span><span className={styles.stepInfo}><strong>{stage.title}</strong>{dollarsOnly ? <small>{xlmFigure(stage.funded)} funded · {stage.ratingsCount} donor ratings</small> : <small>{xlm(stage.funded)} XLM funded · {stage.ratingsCount} donor ratings</small>}</span>
          <em>{stage.released ? "Done" : stage.proofHash ? stage.approved ? "Approved" : "In review" : "Waiting"}</em>
        </li>)}</ol>
        <p className={styles.reason}>Cause v1 proof upload and benefit claim controls are not connected in the organizer view.</p>
        <Btn kind="secondary" onClick={() => router.push(`/cause/${alias}?tab=proof`)}>View cause proof</Btn>
        <Btn kind="secondary" disabled>Upload proof</Btn><Btn kind="secondary" disabled>Claim your benefit</Btn>
      </section>
    </> : null}
    {!["edit", "goal", "settings", "updates", "updates/new", "donations", "payout"].includes(section) && <section className={styles.empty} role="alert"><h1>{c("Manage section unavailable")}</h1><Btn size="md" full={false} onClick={() => router.push(`/manage/${alias}`)}>{c("Manage cause")}</Btn></section>}
    <div className={styles.powered}><PoweredByStellar /></div>
  </div>;
}

function ReadonlyRow({ label, value }: { label: string; value: string }) {
  return <div className={styles.endedRow}><span>{label}</span><strong>{value}</strong></div>;
}

function EditRow({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return <button type="button" className={styles.editRow} onClick={onClick}>
    <span>{label}</span><strong>{value}</strong><ArrowRight size={16} aria-hidden />
  </button>;
}
