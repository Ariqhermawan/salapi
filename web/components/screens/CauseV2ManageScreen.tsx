"use client";

// v4.2 source Manage32 (hub, settings) and Manage33 (payout, proof upload, claim) for a Cause v2 campaign.
// The adapter reads the campaign from Stellar and runs every write as Prepare → Confirm → Reconcile; a saved
// hash is never resubmitted. Amounts read USD first (market estimate or the published USD terms) with the
// exact XLM under them.

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RiArrowRightSLine, RiEdit2Line, RiHandHeartLine, RiImageAddLine, RiImageEditLine, RiInformationFill, RiMegaphoneLine, RiSettings3Line,
  RiShieldCheckLine } from "@remixicon/react";
import { causeApiNamespace, causeGoalMetStillOpen, causeRaisedUnits, causeStorageId, causeV2LinkId, causeV2RouteId } from "@/lib/cause-deployment";
import { causeHeldFeeStroops, type CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { Btn, PoweredByStellar } from "@/components/ui/kit";
import { Guarded } from "@/components/wallet/WalletKit";
import { useT } from "@/components/I18nProvider";
import { useWebView, WebColumn } from "@/components/WebView";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useGoBack } from "@/lib/ui/useGoBack";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { takeTypedBefore } from "@/lib/ui/typed-before";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeV1ProgressPercent } from "@/lib/cause-v1-detail";
import { causeV2ProofDue } from "@/lib/cause-v2-view";
import { formatCauseDate } from "@/lib/cause-date";
import { useClientReady } from "@/components/cause/CauseParts";
import { estimateUsdc } from "@/lib/market-prices";
import { formatStroops } from "@/lib/format-stroops";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { formatUsdCents } from "@/lib/ui/cause-amounts";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { CAUSE_USDC_NOTES, causeUsdcLineText, ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import { shareCauseText } from "@/lib/cause-poster";
import { causeOrganizerCopy, causeOrganizerText, type CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";
import { CAUSE_KYC_ACTION, CAUSE_KYC_LABEL, CAUSE_KYC_NOTE, CAUSE_KYC_TONE, CAUSE_V2_RATINGS_NEEDED, causeKycSoon, causeKycSoonNote,
  causeV2Claimable, causeV2ClaimMissing, causeV2EscrowEmpty, causeV2FeeStage, causeV2Proof, causeV2ProofOpen, causeV2StageViews, causeV2Turn,
  readCauseKyc, type CauseKycView } from "@/lib/cause-v2-manage";
import { causeV2CheckManageAction, causeV2CheckOperation, causeV2CheckReview, causeV2ConfirmManageAction, causeV2ConfirmProof,
  causeV2ConfirmClaimFee, causeV2ConfirmRefund, causeV2ConfirmRelease, causeV2PrepareClaimFee, causeV2PendingManageAction, causeV2PrepareManageAction,
  causeV2PrepareProof, causeV2PrepareRefund, causeV2PrepareRelease, causeV2ReadPendingOperation, causeV2ReadPayout } from "@/app/cause-v2-actions";
import { CauseChip, CauseScreenHeader, CauseSheet, CauseStageList, CauseStageRow, causeDateTag, causeDay, useCauseToast } from "./CauseOrganizerParts";
import { CauseV2EditTabs, causeV2EditStatus, useCauseV2EditLeft } from "./CauseV2EditScreen";
import { YOUR_CAUSES_PATH } from "@/lib/ui/app-tabs";
import styles from "./CauseV2ManageScreen.module.css";
import { passkeyApprovalMessage, startPasskeyApproval, usePasskeyCustody } from "@/lib/passkey-approval";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { readPastWarmCopies } from "@/lib/catalog-fresh";

export type Section = "hub" | "payout" | "proof" | "claim" | "refund" | "settings";
type ManageAction = "pause" | "unlist" | "end";
type PayoutView = Extract<Awaited<ReturnType<typeof causeV2ReadPayout>>, { ok: true }>;
type ProofReview = Extract<Awaited<ReturnType<typeof causeV2PrepareProof>>, { ok: true }>;
type ReleaseReview = Extract<Awaited<ReturnType<typeof causeV2PrepareRelease>>, { ok: true }>;
type RefundReview = Extract<Awaited<ReturnType<typeof causeV2PrepareRefund>>, { ok: true }>;
type FeeReview = Extract<Awaited<ReturnType<typeof causeV2PrepareClaimFee>>, { ok: true }>;
type Review = { kind: "proof"; value: ProofReview } | { kind: "release"; value: ReleaseReview } | { kind: "refund"; value: RefundReview }
  | { kind: "fee"; value: FeeReview };
/** The saved operation each review becomes. */
const REVIEW_ACTION = { proof: "submit_proof", release: "release", fee: "claim_fee", refund: "refund" } as const;
type Receipt = { hash: string; link: string; pending?: boolean; message: string };
/** True for every review: it is used once, and asked again it answers with what it did (takeReview, app/cause-v2-actions.ts). */
const LOST_ANSWER = "The answer didn't arrive. Try again, it won't be sent twice.";
type Proof = { stageIndex: number; note: string; imageUrl: string; transactionHash: string; proofHash: string };

/** A confirmation that survives the move back to Payout (the source's toast after `back()`). */
const flashKey = (id: string) => `salapi:cause-v2-manage-flash:${id}`;
function setFlash(id: string, text: string) { try { sessionStorage.setItem(flashKey(id), text); } catch { /* optional */ } }
function takeFlash(id: string) {
  try { const text = sessionStorage.getItem(flashKey(id)); sessionStorage.removeItem(flashKey(id)); return text; } catch { return null; }
}

function dateLabel(seconds: string | null | undefined, tag: string, notSet: string) {
  if (!seconds || seconds === "0") return notSet;
  const date = new Date(Number(BigInt(seconds) * 1000n));
  return Number.isNaN(date.valueOf()) ? notSet : causeDay(date, tag);
}

/** Where the cause stands, in one phrase, as the prototype's Manage hub shows it. */
function standing(campaign: CauseV2Campaign) {
  if (campaign.state === "TestnetWaived") return "Proof approved" as const;
  if (campaign.state === "AwaitingProof") return "Awaiting proof" as const;
  if (campaign.state === "InReview") return "In review" as const;
  if (campaign.state === "Approved") return "Proof approved" as const;
  if (campaign.state === "Scheduled") return "Next stage scheduled" as const;
  if (campaign.state === "Refundable") return "Refunds open" as const;
  if (campaign.state === "Released") return "Released" as const;
  if (campaign.state === "Closed") return "Ended" as const;
  if (campaign.paused) return "Paused" as const;
  return campaign.unlisted ? "Hidden from search" as const : "Live" as const;
}

const STEP_NAMES = ["Proof uploaded", "Donor ratings", "Benefit claimed"] as const;
const STEPS = {
  none: ["Waiting", "Waiting", "Waiting"], review: ["Done", "In review", "Waiting"],
  approved: ["Done", "Done", "Waiting"], released: ["Done", "Done", "Done"],
} as const;
const STEP_TONE = { Done: "success", "In review": "info", Waiting: "faded" } as const;

function Money({ value }: { value: { primary: string; secondary: string | null } }) {
  return <>{value.primary}{value.secondary && <small className={styles.exact}>{value.secondary}</small>}</>;
}

export default function CauseV2ManageScreen({ routeId: routeIdProp, campaign: initialCampaign, section = "payout", goalUsdCents = null, payoutUsername = null, stageUsdCents = [],
  asset = "XLM", payoutUsdcWarning = false, kycReady = false }: {
  /** The cause in full (`v2-5`, `v3-5`): every action, link and flash note carries it, never the bare number [C2]. */
  routeId: string;
  campaign: CauseV2Campaign; section?: Section; goalUsdCents?: number | null; payoutUsername?: string | null; stageUsdCents?: Array<number | null>;
  /** The cause's asset, from its deployment (the server's, never a flag): USDC figures are exact `$`, with no quote. */
  asset?: "XLM" | "USDC";
  /** USDC: the creator or the payout wallet can't receive USDC yet. Shown as a note with Enable USDC, never a block. */
  payoutUsdcWarning?: boolean;
  /** The identity provider is connected (the server's kycReady(), as Create's page passes it). */
  kycReady?: boolean;
}) {
  const router = useRouter();
  usePasskeyCustody(section === "refund");
  const { locale } = useT();
  const usdcViewer = useXlmDollarsOnly();
  const dollarsOnly = usdcViewer && asset !== "USDC";
  // A USDC viewer or a USDC cause names no XLM, so the review has no network-fee line (owner decision, 7 Dec 2026).
  const showXlmFee = !usdcViewer && asset !== "USDC";
  const c: CauseOrganizerCopy = useMemo(() => causeOrganizerCopy(locale), [locale]);
  const tag = causeDateTag(locale);
  const { prices } = useMarketPrices();
  const routeId = causeV2LinkId(routeIdProp);
  const storageId = causeStorageId(routeId);
  const namespace = causeApiNamespace(causeV2RouteId(routeId)?.key ?? "v2");
  const hubPath = `/manage/${routeId}`;
  const payoutPath = `${hubPath}/payout`;
  const back = useGoBack(section === "hub" ? YOUR_CAUSES_PATH : section === "payout" || section === "settings"
    ? hubPath : payoutPath);
  // Proof sent, a stage claimed or a refund confirmed: back to Payout, which opened the step (source `back()`).
  const exitFlow = useExitFlow();
  const fileRef = useRef<HTMLInputElement>(null);
  /** The review whose Confirm was sent and not answered yet. */
  const unanswered = useRef("");
  const [view, setView] = useState<PayoutView | null>(null);
  const [viewLoaded, setViewLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [rawError, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [testnetWaiverOptIn, setTestnetWaiverOptIn] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [proofSheet, setProofSheet] = useState(false);
  const [busyAction, setBusyAction] = useState<ManageAction | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [pendingHash, setPendingHash] = useState("");
  const [pendingLink, setPendingLink] = useState("");
  const [rawPendingError, setPendingError] = useState("");
  // The server answers in English: every sentence a dictionary knows is shown in the reader's language.
  const say = (text: string) => causeOrganizerText(locale, causeUsdcLineText(locale, text));
  const error = rawError && say(rawError), pendingError = say(rawPendingError);
  const [kyc, setKyc] = useState<CauseKycView>("loading");
  const [sent, setSent] = useState(false);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const [toastNode, toast] = useCauseToast();

  const campaign = view?.campaign ?? initialCampaign;
  const { left: editLeft } = useCauseV2EditLeft(campaign);
  const currentStage = campaign.stages[campaign.currentStage];
  const turn = causeV2Turn(campaign);
  const proofState = causeV2Proof(campaign);
  const staged = campaign.config.recurring && turn >= 0 && proofState !== "released";
  const stageName = staged ? c("Stage {n} of {total}", { n: turn + 1, total: campaign.stages.length }) : "";
  const empty = causeV2EscrowEmpty(campaign);
  const proofOpen = causeV2ProofOpen(campaign);
  const claimable = causeV2Claimable(campaign);
  const kycOpen = !!view && (view.kycApproved || !!view.testnetKycWaivedAt || view.testnetKycWaiverEnabled);
  // Create's rule (causeKycSoon): until the provider is connected Verify stays off on Payout and Claim, and the note says
  // whether the Testnet waiver already opens the claim, instead of sending the organizer to a check that cannot start.
  const kycSoon = !view?.kycApproved && causeKycSoon(kyc, kycReady);
  const kycNote = view?.kycApproved ? CAUSE_KYC_NOTE.approved : kycSoon ? causeKycSoonNote(view, viewLoaded) : CAUSE_KYC_NOTE[kyc];

  const amount = (stroops: string) => {
    // A USDC cause's amounts are exact dollars (toward zero on lists), never an estimate and never "XLM".
    if (asset === "USDC") return { primary: formatUsdcList(stroops), secondary: null };
    const usd = estimateUsdc(stroops, prices);
    // An XLM cause for a viewer whose money is USDC (owner decision, 7 Dec 2026): the "≈" estimate alone, or "Value
    // unavailable" without a quote; never its XLM. Every amount here is fixed by the contract (a stage, a claim, the
    // escrow), so the estimate is enough to know what a claim does; the network fee stays in XLM.
    if (dollarsOnly) return usd === null ? { primary: VALUE_UNAVAILABLE[locale], secondary: null, unknown: true }
      : { primary: `≈ ${formatUsdCents(Math.round(usd * 100))}`, secondary: null };
    const exact = `${formatStroops(stroops)} XLM`;
    return usd === null ? { primary: exact, secondary: null } : { primary: `≈ ${formatUsdCents(Math.round(usd * 100))}`, secondary: exact };
  };
  const stageTarget = (index: number) => {
    const usd = stageUsdCents[index];
    return typeof usd === "number" ? formatUsdCents(usd) : amount(campaign.stages[index].amount).primary;
  };
  const due = (index: number) => {
    const value = campaign.stages[index]?.dueDate;
    return value && value !== "0" ? causeDay(new Date(Number(BigInt(value) * 1000n)), tag) : null;
  };

  async function refreshView() {
    const result = await causeV2ReadPayout(routeId);
    if (result.ok) setView(result);
    else setError(result.error);
  }

  useEffect(() => { setFrame(document.querySelector<HTMLElement>(".sl-app-frame")); }, []);
  useEffect(() => {
    let cancelled = false;
    void causeV2ReadPayout(routeId).then(result => {
      if (cancelled) return;
      if (result.ok) setView(result);
      setViewLoaded(true);
    });
    return () => { cancelled = true; };
  }, [routeId]);
  useEffect(() => {
    const flash = takeFlash(storageId);
    if (flash) toast(flash);
  }, [storageId, toast]);
  useEffect(() => {
    if (section !== "payout" && section !== "claim") return;
    const controller = new AbortController();
    void readCauseKyc(fetch, controller.signal).then(result => {
      if (!controller.signal.aborted) setKyc(result === "guest" ? "unavailable" : result);
    });
    return () => controller.abort();
  }, [section]);
  useEffect(() => {
    const action = section === "proof" ? "submit_proof" : section === "claim" ? "release" : section === "refund" ? "refund" : null;
    if (!action) return;
    let cancelled = false;
    void causeV2ReadPendingOperation(routeId, action).then(result => {
      if (!cancelled && result.ok && result.pending) setReceipt({ hash: result.pending.transactionHash,
        link: result.pending.link, pending: true, message: c("This transaction may still be confirming. Check its status before trying again.") });
    });
    return () => { cancelled = true; };
  }, [routeId, section, c]);
  useEffect(() => {
    if (!localPhoto) return;
    return () => URL.revokeObjectURL(localPhoto);
  }, [localPhoto]);
  useEffect(() => {
    if (section !== "payout") return;
    const stageIndex = campaign.currentStage;
    const stage = campaign.stages[stageIndex];
    if (!stage?.proofHash) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setProofLoading(true);
      return fetch(`/api/public/${namespace}/${campaign.id}/proof/${stageIndex}`, { cache: "no-store" });
    })
      .then(response => response.json()).then((body: unknown) => {
        if (cancelled) return;
        if (body && typeof body === "object" && !Array.isArray(body) && (body as Record<string, unknown>).ok === true) {
          const row = (body as Record<string, unknown>).proof as Record<string, unknown>;
          if (row && typeof row.note === "string" && typeof row.imageUrl === "string"
            && typeof row.transactionHash === "string" && typeof row.proofHash === "string")
            setProof({ stageIndex, note: row.note, imageUrl: row.imageUrl, transactionHash: row.transactionHash, proofHash: row.proofHash });
        }
      }).catch(() => undefined)
      .finally(() => { if (!cancelled) setProofLoading(false); });
    return () => { cancelled = true; };
  }, [campaign.id, namespace, campaign.stages, campaign.currentStage, section]);

  // Proof is for a stage that has none yet, and a claim for a stage that can be claimed. Anything else goes
  // back to Payout, which says where the cause stands (source ProofUpload34 / Release33b).
  const inFlight = !!review || !!receipt || loading || sent;
  useEffect(() => {
    if (!viewLoaded || inFlight) return;
    if (section === "proof" && !proofOpen) router.replace(payoutPath);
    if (section === "claim" && !claimable) router.replace(payoutPath);
  }, [section, viewLoaded, inFlight, proofOpen, claimable, router, payoutPath]);

  // A settings transaction left in flight blocks a second submission until its ledger result is read back.
  useEffect(() => {
    if (section !== "settings" || !view?.owner) return;
    let cancelled = false;
    void causeV2PendingManageAction(routeId).then(result => {
      if (cancelled) return;
      if (result.ok && result.pending) { setPendingHash(result.pending.transactionHash); setPendingLink(result.link); }
      else if (!result.ok) setPendingError(result.error);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [routeId, section, view?.owner]);

  useEffect(() => {
    if (!pendingHash) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const result = await causeV2CheckManageAction(pendingHash).catch(() => null);
      if (cancelled) return;
      if (!result) {
        setPendingError(c("Transaction status is temporarily unavailable. Do not submit again."));
        timer = setTimeout(() => void check(), 5000);
        return;
      }
      if (result.ok || "failed" in result && result.failed) {
        setPendingHash(""); setPendingLink(""); setPendingError("");
        if (!result.ok) setError(result.error); else readPastWarmCopies();
        await refreshView();
        return;
      }
      if ("link" in result && result.link) setPendingLink(result.link);
      setPendingError(result.error);
      timer = setTimeout(() => void check(), 5000);
    };
    void check();
    return () => { cancelled = true; clearTimeout(timer); };
    // refreshView reads the latest campaign for the same id; it is stable for this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHash]);

  const pageTitle = section === "hub" ? c("Manage cause") : section === "proof" ? c("Upload proof")
    : section === "claim" ? campaign.feeClaims ? c("Claim the cause funds") : c("Claim your benefit") : section === "refund" ? c("Claim a refund")
      : section === "settings" ? c("Edit cause") : c("Payout");
  // K14: a released stage's organizer fee stays in the contract until claim_fee, so it is held, not released.
  const heldFee = causeHeldFeeStroops(campaign);
  const released = campaign.stages.reduce((sum, stage) => sum + (stage.released ? BigInt(stage.grossFunded) : 0n), 0n) - heldFee;
  const benefitStroops = campaign.stages.reduce((sum, stage) => sum + BigInt(stage.organizerFee), 0n).toString();
  const feePercent = `${(campaign.config.organizerFeeBps / 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  const payTo = payoutUsername ? `@${payoutUsername}` : `${campaign.config.beneficiary.slice(0, 4)}…${campaign.config.beneficiary.slice(-4)}`;
  // What this claim pays out of escrow: the stage's net to the payout account, and the organizer's share
  // when the organizer is that account. Salapi 1% and the Disaster Vault 1% leave in the same transaction.
  // K14 (`feeClaims`, contract version 3): the organizer's share stays apart and is claimed after, on its own.
  const toYouStroops = currentStage ? (BigInt(currentStage.funded)
    + (!campaign.feeClaims && campaign.config.beneficiary === campaign.config.creator ? BigInt(currentStage.organizerFee) : 0n)).toString() : "0";
  const feeStage = causeV2FeeStage(campaign);
  const serviceStroops = currentStage ? (BigInt(currentStage.vaultFee) + BigInt(currentStage.salapiFee)).toString() : "0";

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!picked) return;
    // Any size: shrunk here, so the receipt fits the 1 MB Server Action request that sends it.
    const chosen = await shrinkPhoto(picked).catch((failure: unknown) => { setError(c(photoProblemText(failure))); return null; });
    if (!chosen) return;
    if (localPhoto) URL.revokeObjectURL(localPhoto);
    setFile(chosen);
    setLocalPhoto(URL.createObjectURL(chosen));
    setError(null);
  }

  /** The answer of a step that sends nothing. One that never comes frees the buttons again and says so. */
  async function answerOf<T>(step: () => Promise<T>): Promise<T | null> {
    setLoading(true); setError(null); setReceipt(null);
    try { return await step(); }
    catch { setError(c("Check your connection and try again.")); return null; }
    finally { setLoading(false); }
  }

  async function prepareProof() {
    if (!file) { setError(c("Add a receipt photo first.")); return; }
    const result = await answerOf(() => causeV2PrepareProof(routeId, note, file));
    if (!result) return;
    if (!result.ok) { setError(result.error); return; }
    setReview({ kind: "proof", value: result });
  }

  async function prepareRelease() {
    const result = await answerOf(() => causeV2PrepareRelease(routeId, testnetWaiverOptIn));
    if (!result) return;
    if (!result.ok) { setError(result.error); return; }
    setReview({ kind: "release", value: result });
  }

  async function prepareFee() {
    const result = await answerOf(() => causeV2PrepareClaimFee(routeId, feeStage));
    if (!result) return;
    if (!result.ok) { setError(result.error); return; }
    setReview({ kind: "fee", value: result });
  }

  async function prepareRefund() {
    const result = await answerOf(() => causeV2PrepareRefund(routeId));
    if (!result) return;
    if (!result.ok) { setError(say(result.error)); return; }
    setReview({ kind: "refund", value: result });
  }

  /** Prepare -> Confirm -> Reconcile for one organizer setting. A saved hash is never resubmitted. */
  async function perform(action: ManageAction, value: boolean | null) {
    if (busyAction || pendingHash) return;
    setBusyAction(action); setError(null); setPendingError("");
    try {
      const prepared = await causeV2PrepareManageAction(routeId, action, value);
      if (!prepared.ok) { setError(prepared.error); return; }
      const submitted = await causeV2ConfirmManageAction(prepared.intentId, action).finally(invalidateMoneyReads);
      if (submitted.ok) {
        readPastWarmCopies();
        toast(action === "pause" ? value ? c("Donations are off") : c("Donations are on")
          : action === "unlist" ? value ? c("Hidden from search") : c("Showing in search") : c("Cause ended"));
        await refreshView(); router.refresh(); return;
      }
      if ("hash" in submitted && submitted.hash) {
        setPendingHash(submitted.hash); setPendingLink(submitted.link ?? ""); setPendingError(submitted.error); return;
      }
      setError(submitted.error);
    } catch {
      const unresolved = await causeV2PendingManageAction(routeId).catch(() => null);
      if (unresolved?.ok && unresolved.pending) {
        setPendingHash(unresolved.pending.transactionHash); setPendingLink(unresolved.link);
        setPendingError(c("The confirmation response was interrupted. Checking the saved transaction."));
      } else setError(c("The cause setting could not be confirmed. Check settings before trying again."));
    } finally { setBusyAction(null); setConfirmEnd(false); }
  }

  /** Source `useShareCause`: the share sheet on a phone, the clipboard elsewhere, and a toast that says which. */
  async function share() {
    const url = `${window.location.origin}/cause/${routeId}`;
    const result = await shareCauseText(`${campaign.title} · ${url}`);
    if (result === "copied") toast(c("Link copied"));
    else if (result === "failed") toast(c("Couldn't copy the link"));
  }

  function finished(kind: Review["kind"]) {
    // The fee is claimed from Payout itself: it stays there, read again.
    if (kind === "fee") { setReview(null); setReceipt(null); toast(c("Benefit claimed")); void refreshView(); router.refresh(); return; }
    setSent(true);
    if (kind === "proof") setFlash(storageId, c("Proof sent for review"));
    else if (kind === "release") setFlash(storageId, c("Released {amount} to {to}", { amount: amount(toYouStroops).primary, to: payTo }));
    else setFlash(storageId, c("Refund confirmed"));
    setReview(null);
    exitFlow(FLOW_EXITS.step(payoutPath, window.location.pathname), { refresh: true });
  }

  async function confirm() {
    if (!review) return;
    // A donor's passkey wallet approves its refund first, in a window opened by this tap (lib/passkey-approval.ts). One whose
    // Confirm got no answer is approved already: asked again, the server says what it did or sends it for the first time.
    const approval = review.kind === "refund" && unanswered.current !== review.value.intentId ? startPasskeyApproval(review.value.intentId) : null;
    const { kind, value: { intentId } } = review;
    setLoading(true); setError(null);
    try {
      const outcome = approval ? await approval.wait() : "signed";
      if (outcome !== "signed") { setError(passkeyApprovalMessage(outcome)); return; }
      unanswered.current = intentId;
      const result = await (kind === "proof" ? causeV2ConfirmProof(intentId) : kind === "release" ? causeV2ConfirmRelease(intentId)
        : kind === "fee" ? causeV2ConfirmClaimFee(intentId) : causeV2ConfirmRefund(intentId)).catch(async () => {
        // The answer was lost on the way: what this review did is read back, and nothing is sent again.
        const read = await causeV2CheckReview(intentId, REVIEW_ACTION[kind]);
        return read.ok ? read.operation : null;
      }).finally(invalidateMoneyReads);
      // After a refusal the review is used up, and asking again never gets a new answer.
      if (!result || (!result.ok && "pending" in result && result.pending && !result.hash)) {
        setError(c(receipt ? "This confirmation expired or was already used. Review the action again." : LOST_ANSWER)); return;
      }
      unanswered.current = "";
      settle(kind, result);
    } catch { setError(c(LOST_ANSWER)); }
    finally { setLoading(false); }
  }

  function settle(kind: Review["kind"], result: { ok: true } | { ok: false; error: string }) {
    if (!result.ok) {
      const hash = "hash" in result && typeof result.hash === "string" ? result.hash : "";
      const link = "link" in result && typeof result.link === "string" ? result.link
        : hash ? `https://stellar.expert/explorer/testnet/tx/${hash}` : "";
      const pending = "pending" in result && result.pending === true;
      setReceipt({ hash, link, pending, message: pending
        ? c("The transaction may still be confirming. Check its on-chain status before trying again.")
        : say(result.error) });
      return;
    }
    if (kind === "release") setTestnetWaiverOptIn(false);
    finished(kind);
  }

  async function checkReceipt() {
    if (!receipt?.hash) return;
    setLoading(true); setError(null);
    try {
      const result = await causeV2CheckOperation(receipt.hash);
      if (!result.ok) {
        // An answer without the transaction's hash says nothing about it: it is still to be checked.
        setReceipt({ ...receipt, pending: "pending" in result ? result.pending === true : !("hash" in result), message: say(result.error) });
        return;
      }
      setReceipt({ hash: result.hash, link: result.link, message: c("Confirmed on Stellar.") });
      if (review) finished(review.kind);
      else { await refreshView(); router.refresh(); }
    } catch { setReceipt({ ...receipt, message: c("Check your connection and try again.") }); }
    finally { setLoading(false); }
  }

  const goalPercent = causeV1ProgressPercent(causeRaisedUnits(campaign), campaign.goal);
  const raised = amount(causeRaisedUnits(campaign));
  const goalMet = campaign.state === "Funding" && causeGoalMetStillOpen({ ...campaign, id: routeId })
    ? <p className={styles.balanceNote} data-testid="cause-goal-met">{c("Donors gave the full goal. This cause closes when the amount after fees reaches it too, or at the deadline.")}</p> : null;
  // Every organizer action on the cause, in the source's order (manageActions).
  const hubRows: Array<{ title: string; sub: string; detail?: string; info?: boolean; icon: typeof RiShieldCheckLine; path: string }> = [
    ...(view?.owner ? [{ title: c("Edit cause"), sub: campaign.config.recurring
      ? c("You can edit the title, story and photos for 15 minutes after you launch your cause.")
      : c("You can edit the title, goal, story and photos for 15 minutes after you launch your cause."),
      detail: causeV2EditStatus(editLeft, c), info: true, icon: RiEdit2Line, path: "edit" },
    { title: c("Updates"), sub: c("Post news for your donors"), icon: RiMegaphoneLine, path: "updates" },
    { title: c("Donations"), sub: c("See who gave and how much"), icon: RiHandHeartLine, path: "donations" }] : []),
    { title: c("Payout"), sub: c("Proof, review and release"), icon: RiShieldCheckLine, path: "payout" },
    ...(view?.owner ? [{ title: c("Settings"), sub: c("Turn donations off or end the cause"), icon: RiSettings3Line, path: "settings" }] : []),
  ];
  const inEscrow = amount((BigInt(campaign.escrow) + heldFee).toString());
  const exactAmount = (stroops: string) => asset === "USDC" ? formatUsdcExact(stroops) : dollarsOnly ? amount(stroops).primary : `${formatStroops(stroops)} XLM`;
  const reviewAmount = review && review.kind !== "proof" ? exactAmount(review.value.amountStroops) : null;
  const reviewFee = review ? review.value.feeStroops : "0";
  const missing = causeV2ClaimMissing(campaign, kycOpen);
  const proofDue = causeV2ProofDue(campaign);
  const missingLine = missing === null ? "" : "due" in missing
    ? c(missing.key, { n: missing.stage, date: due(missing.stage - 1) ?? "" })
    : "rated" in missing ? c(missing.key, { rated: missing.rated, needed: CAUSE_V2_RATINGS_NEEDED })
      : "stage" in missing ? c(missing.key, { n: missing.stage }) : c(missing.key);
  // The deadline's clock is the organizer's own, so it is written once the page runs in their browser.
  const ready = useClientReady();
  const hold = view?.claimHold ?? null, feeHold = view?.feeHold ?? null;
  const until = [hold, feeHold].flatMap(value => value?.until ? [Number(value.until)] : []).sort((a, b) => a - b)[0];
  // An admin's hold on the cause has no day it ends on (lib/server/causeControls.ts).
  const held = [hold, feeHold].some(value => value?.reason === "held");
  const waitText = (value: typeof hold) => value?.reason === "held" ? c(CAUSE_HELD) : value && ready ? c(value.reason === "report"
    ? "Salapi is checking a report about this cause. You can claim once it is closed, or from {date} at the latest."
    : "You can claim from {date}. A payout opens 24 hours after the third rating, so donors have time to report a problem.",
  { date: formatCauseDate(value.until, locale, { withYear: false, withTime: true }) }) : "";
  const holdText = waitText(hold), feeHoldText = waitText(feeHold);
  // The wait can end, or the report can be closed, while the page is open: at that time, or on coming back to the page,
  // the cause is read again. A timer holds at most 24.8 days, and no hold lasts longer than 23.
  const opensInMs = until && view ? (until - Number(view.now)) * 1000 : 0;
  useEffect(() => {
    if (!opensInMs && !held) return;
    const reread = () => void causeV2ReadPayout(routeId).then(result => { if (result.ok) setView(result); });
    const timer = opensInMs ? window.setTimeout(reread, opensInMs + 6_000) : undefined; // one ledger later
    window.addEventListener("focus", reread);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", reread); };
  }, [opensInMs, held, routeId]);
  const missingText = missingLine && proofDue && ready
    ? `${missingLine} ${c("If no proof is posted by {date}, refunds open.", { date: formatCauseDate(proofDue, locale, { withYear: false, withTime: true }) })}` : missingLine;
  const ratings = Math.min(currentStage?.ratingsCount ?? 0, CAUSE_V2_RATINGS_NEEDED);
  const verify = () => router.push(`/you/kyc-tier?returnTo=${encodeURIComponent(`/manage/${routeId}/${section === "claim" ? "release" : "payout"}`)}`);
  const uploadedAt = currentStage?.reviewDeadline && currentStage.reviewDeadline !== "0"
    ? new Date(Number((BigInt(currentStage.reviewDeadline) - 7n * 86_400n) * 1000n)) : null;
  const ownerLine = (text: string) => view && !view.owner ? <p className={styles.hint}>{text}</p> : null;

  const cta = (children: ReactNode) => frame ? createPortal(<div className={styles.cta}>{children}</div>, frame) : null;
  // DESIGN PR-08: a USDC cause whose payout wallet can't receive USDC yet would fail at its first claim. Say so early,
  // with the way to fix it; creating, donating and managing go on as usual.
  const usdcWarning = asset === "USDC" && payoutUsdcWarning ? <section className={styles.card} role="status" data-testid="cause-payout-usdc-warning">
    <h2 className={styles.cardTitle}>{causeUsdcLineText(locale, CAUSE_USDC_NOTES.payoutWarning)}</h2>
    <p className={styles.intro}>{causeUsdcLineText(locale, CAUSE_USDC_NOTES.payoutWarningBody)}</p>
    <a className={styles.secondaryButton} href={ENABLE_USDC_HREF}>{causeUsdcLineText(locale, CAUSE_USDC_NOTES.enableUsdc)}</a>
  </section> : null;

  // The web version on a computer: the hub and Payout in two columns, every form as one (the CSS module).
  const web = useWebView() ? { "data-web-wide": "", "data-web-manage": section === "hub" || section === "payout" ? "split" : "" } : {};
  return <>
    <main className={styles.screen} {...web}>
      <CauseScreenHeader title={pageTitle} onBack={back} backLabel={c("Back")} />
      {section === "hub" && <>
        <WebColumn className={styles.webSide}><section className={styles.card}>
          <h2 className={`${styles.hubTitle} sl-cause-title`}>{campaign.title}</h2>
          <p className={styles.standing}>{c(standing(campaign))}</p>
          <div className={styles.goalLine}><span>{c("Goal")}</span><span>{goalUsdCents !== null ? `${formatUsdCents(goalUsdCents).slice(1)} USDC`
            : asset === "USDC" ? `${formatUsdcExact(campaign.goal).slice(1)} USDC` : dollarsOnly ? amount(campaign.goal).primary : `${formatStroops(campaign.goal)} XLM`}</span></div>
          <div className={styles.progress} role="img" aria-label={c("{percent} of goal", { percent: `${Number(goalPercent.toFixed(2))}%` })}><span style={{ width: `${goalPercent}%` }} /></div>
          <p className={styles.progressLabel}>{BigInt(causeRaisedUnits(campaign)) === 0n ? c("0 USDC raised · No donors yet")
            : "unknown" in raised ? raised.primary : c("{percent} of goal · {raised} raised", { percent: `${Number(goalPercent.toFixed(2))}%`, raised: raised.primary })}</p>
          {BigInt(causeRaisedUnits(campaign)) > 0n && raised.secondary && <p className={styles.exactLine}>{c("{amount} raised", { amount: raised.secondary })}</p>}
          {goalMet}
        </section>
        {usdcWarning}
        <div className={styles.shareSlot}><button type="button" className={styles.primaryButton} onClick={() => void share()}>{c("Share")}</button></div></WebColumn>
        <WebColumn className={styles.webMain}><section className={styles.navRows} aria-label={c("Cause management")}>
          {hubRows.map(({ title, sub, detail, info, icon: Icon, path }) => <button key={path} type="button" className={styles.navRow}
            onClick={() => router.push(`${hubPath}/${path}`)}>
            <span className={styles.methodBadge} aria-hidden="true"><Icon size={20} /></span>
            <span className={styles.navCopy}><strong>{title}{info && <RiInformationFill size={16} className={styles.infoIcon} aria-hidden="true" />}</strong>
              <small>{sub}</small>{detail && <small>{detail}</small>}</span>
            <RiArrowRightSLine size={20} aria-hidden="true" />
          </button>)}
        </section>
        {error && <p className={styles.error} role="alert">{error}</p>}</WebColumn>
      </>}

      {section === "settings" && <>
        <CauseV2EditTabs hubPath={hubPath} active="settings" c={c} />
        <section className={styles.navRows}>
          <div className={styles.switchRow}>
            <span><strong>{c("Accept donations")}</strong><small>{c("Donors can give to this cause.")}</small></span>
            <button type="button" className={styles.switch} role="switch" aria-checked={!campaign.paused} aria-label={c("Accept donations")}
              disabled={!view?.owner || !!busyAction || !!pendingHash || campaign.state !== "Funding"}
              onClick={() => void perform("pause", !campaign.paused)} />
          </div>
          <div className={styles.switchRow}>
            <span><strong>{c("Appear in search")}</strong><small>{c("The cause appears in lists and search.")}</small></span>
            <button type="button" className={styles.switch} role="switch" aria-checked={!campaign.unlisted} aria-label={c("Appear in search")}
              disabled={!view?.owner || !!busyAction || !!pendingHash || campaign.state === "Released" || campaign.state === "Closed"}
              onClick={() => void perform("unlist", !campaign.unlisted)} />
          </div>
        </section>
        {view && !view.owner && <p className={styles.reason} role="status">{c("Only this cause's organizer can change these settings.")}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!pendingHash && pendingError && <p className={styles.error} role="alert">{pendingError}</p>}
        {pendingHash && <p className={styles.reason} role="status">{pendingError || c("Cause setting is being confirmed.")} {c("Do not submit again.")} {pendingLink && <a href={pendingLink} target="_blank" rel="noreferrer">{c("Check transaction")}</a>}</p>}
        <h2 className={styles.sectionHeading}>{c("End this cause")}</h2>
        <p className={styles.sectionLine}>{campaign.state === "Funding"
          ? c("Ending stops all donations for good. To pause, turn off Accept donations.")
          : c("This cause has ended. Money in escrow still follows the payout steps.")}</p>
        {campaign.state === "Funding" && <button type="button" className={styles.dangerButton} disabled={!view?.owner || !!busyAction || !!pendingHash} onClick={() => setConfirmEnd(true)}>{c("End this cause")}</button>}
      </>}

      {section === "payout" && <>
        <WebColumn className={styles.webSide}>{usdcWarning}
        <section className={styles.card}>
          <h2 className={`${styles.cardTitle} sl-cause-title`}>{campaign.title}</h2>
          <div className={styles.stats}>
            <div className={styles.stat}><p>{c("Raised")}</p><strong><Money value={raised} /></strong></div>
            <div className={styles.stat}><p>{c("Your benefit")}</p><strong><Money value={amount(benefitStroops)} /></strong>
              <p className={styles.statNote}>{campaign.config.organizerFeeBps ? c("{percent} of what is raised", { percent: feePercent }) : c("You take no fee on this cause")}</p></div>
          </div>
          {released > 0n && <p className={styles.balanceNote}>{c("{released} released so far · {escrow} in escrow", { released: amount(released.toString()).primary, escrow: inEscrow.primary })}</p>}
          {goalMet}
        </section></WebColumn>

        <WebColumn className={styles.webMain}>{campaign.config.recurring && <section className={styles.card}>
          <h2 className={styles.cardTitle}>{c("Payout stages")}</h2>
          <p className={styles.intro}>{c("Funds leave escrow one stage at a time, each after donors rate its proof.")}</p>
          <CauseStageList>{causeV2StageViews(campaign).map(stageView => {
            const stage = campaign.stages[stageView.index];
            const sub = stage.released ? c("{amount} · Paid", { amount: amount(stage.grossFunded).primary })
              : due(stageView.index) ? c("{amount} · Due {date}", { amount: stageTarget(stageView.index), date: due(stageView.index)! }) : stageTarget(stageView.index);
            return <CauseStageRow key={stageView.index} title={stage.title} sub={sub} current={staged && stageView.current}
              note={stageView.state === "In review" ? c("Donors are rating the proof: {rated} of {needed}.", { rated: stageView.ratings ?? 0, needed: CAUSE_V2_RATINGS_NEEDED }) : undefined}
              right={<CauseChip tone={stageView.tone}>{c(stageView.state)}</CauseChip>} />;
          })}</CauseStageList>
        </section>}

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>{staged ? `${stageName} · ${campaign.stages[turn].title}` : c("Payout steps")}</h2>
          <p className={styles.intro}>{!staged ? c("Funds stay in escrow until every step is done.")
            : campaign.state === "Funding" || empty ? c("The first stage opens after donations close.")
              : turn < campaign.stages.length - 1
                ? c("{amount} stays in escrow until these steps are done. Then the next stage opens.", { amount: amount(campaign.stages[turn].grossFunded).primary })
                : c("{amount} stays in escrow until these steps are done.", { amount: amount(campaign.stages[turn].grossFunded).primary })}</p>
          <div className={styles.stepStack}>
            <ol className={styles.steps}>
              {STEP_NAMES.map((name, index) => {
                // K14: the benefit is claimed on its own after release, so its step waits for claim_fee.
                const status = index === 2 && proofState === "released" && feeStage >= 0 ? "Waiting" : STEPS[proofState][index];
                const noteText = index === 0 ? staged && turn > 0 ? c("After stage {n} is paid.", { n: turn }) : c("After donations close.")
                  : index === 1 ? c("3 ratings minimum, from donors.") : "";
                return <li key={name} className={styles.step}>
                  <span className={styles.stepMain}><span><span className={styles.stepName}>{c(name)}</span>{noteText && <span className={styles.stepNote}>{noteText}</span>}</span></span>
                  <CauseChip tone={STEP_TONE[status]}>{index === 1 && proofState === "review" ? c("{rated} of {needed}", { rated: ratings, needed: CAUSE_V2_RATINGS_NEEDED }) : c(status)}</CauseChip>
                </li>;
              })}
            </ol>
            {proofState !== "released" && <div className={styles.kycRow} data-kyc={kyc}>
              <span className={styles.kycCopy}>
                <span className={styles.kycTitle}>{c("Identity check (KYC)")} <CauseChip tone={view?.kycApproved ? "success" : CAUSE_KYC_TONE[kyc]}>{view?.kycApproved ? c(CAUSE_KYC_LABEL.approved) : c(CAUSE_KYC_LABEL[kyc])}</CauseChip></span>
                <span className={styles.kycNote}>{c(kycNote)}</span>
                {view?.testnetKycWaivedAt && <span className={styles.kycNote}>{c("Testnet-only waiver recorded on Stellar at {date}. This is not an identity check.", { date: dateLabel(view.testnetKycWaivedAt, tag, c("Not set")) })}</span>}
              </span>
              {!view?.kycApproved && kyc !== "approved" && <button type="button" className={styles.secondaryButton} disabled={kyc === "loading" || kycSoon} onClick={verify}>{c(CAUSE_KYC_ACTION[kyc])}</button>}
            </div>}
            {proofState === "none" && <button type="button" className={styles.secondaryButton} disabled={!view?.owner || !proofOpen}
              onClick={() => router.push(`/manage/${routeId}/proof`)}>{c("Upload proof")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>}
            {proofState === "review" && <button type="button" className={styles.tintButton} onClick={() => setProofSheet(true)}>{c("View proof")}</button>}
            {proofState === "released" ? <p className={styles.centerNote}>{feeStage >= 0 ? c("Cause funds claimed to {to}. Your benefit is still in escrow.", { to: payTo })
              : c("Claimed to {to}. Nothing is left in escrow.", { to: payTo })}</p> : <>
              <button type="button" className={styles.primaryButton} disabled={!view?.owner || !claimable || !kycOpen || !!hold}
                onClick={() => router.push(`/manage/${routeId}/release`)}>{staged ? c("Claim stage {n}", { n: turn + 1 }) : campaign.feeClaims ? c("Claim the cause funds") : c("Claim your benefit")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
              {(missingText || holdText) && <p className={styles.centerNote}>{missingText || holdText}</p>}
            </>}
            {feeStage >= 0 && <div className={styles.kycRow}>
              <span className={styles.kycCopy}>
                <span className={styles.kycTitle}>{c("Your benefit · {percent}", { percent: feePercent })}</span>
                <span className={styles.kycNote}>{c("Held apart from the cause funds. Donors see when you claim it.")}</span>
              </span>
              <button type="button" className={styles.secondaryButton} disabled={loading || !view?.owner || !!feeHold} onClick={() => void prepareFee()}>
                {c("Claim {amount}", { amount: amount(campaign.stages[feeStage].organizerFee).primary })}</button>
            </div>}
            {feeHoldText && !holdText && <p className={styles.centerNote}>{feeHoldText}</p>}
            {feeStage >= 0 && error && !review && <p className={styles.error} role="alert">{error}</p>}
            {campaign.state === "Refundable" && <button type="button" className={styles.secondaryButton} onClick={() => router.push(`/manage/${routeId}/refund`)}>{c("Claim a refund")}</button>}
            {ownerLine(c("Only this cause's organizer can upload proof or claim the payout."))}
          </div>
        </section></WebColumn>
      </>}

      {section === "proof" && <>
        <section ref={takeTypedBefore} className={styles.card}>
          {staged && currentStage && <div className={styles.stageFor}>
            <p className={styles.stageForN}>{stageName}</p>
            <p className={styles.stageForTitle}>{currentStage.title}</p>
            <p className={styles.stageForSub}>{due(turn) ? c("{amount} · Due {date}", { amount: amount(currentStage.grossFunded).primary, date: due(turn)! }) : amount(currentStage.grossFunded).primary}</p>
          </div>}
          <p className={styles.fieldLabel}>{c("Receipt photo")}</p>
          <input ref={fileRef} id="cause-v2-receipt" className={styles.fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={event => void choosePhoto(event)} />
          {localPhoto ? <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={localPhoto} alt={c("Receipt preview")} className={styles.coverPick} />
            <button type="button" className={`${styles.secondaryButton} ${styles.replace}`} onClick={() => fileRef.current?.click()}><RiImageEditLine size={18} aria-hidden="true" />{c("Replace photo")}</button>
          </> : <button type="button" className={`${styles.coverPick} ${styles.coverAdd}`} onClick={() => fileRef.current?.click()}>
            <RiImageAddLine size={28} aria-hidden="true" /><span>{c("Add a photo")}</span>
          </button>}
          <label className={styles.fieldLabel} htmlFor="cause-v2-note">{c("What the money paid for")}</label>
          <textarea id="cause-v2-note" className={styles.textarea} maxLength={200} value={note} onChange={event => setNote(event.target.value)}
            placeholder={c("Clinic receipts for sessions 1 to 4")} />
          <p className={styles.fieldHint}>{c("Donors see the photo and the note on your cause page once its proof is confirmed on Stellar.")}</p>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {ownerLine(c("Only this cause's organizer can upload proof."))}
        </section>
        {cta(<>
          <button type="button" className={styles.primaryButton} disabled={!file || !note.trim() || !view?.owner || !proofOpen || loading} onClick={() => void prepareProof()}>{loading ? c("Preparing…") : c("Send for review")}</button>
          <p className={styles.ctaHint}>{c("{amount} stays in escrow until the proof is reviewed.", { amount: amount(staged && currentStage ? currentStage.grossFunded : campaign.escrow).primary })}</p>
        </>)}
      </>}

      {section === "claim" && currentStage && <>
        <div className={styles.shortBody}>
          <section className={styles.rows}>
            <div className={styles.row}><span>{c("Cause")}</span><strong>{campaign.title}</strong></div>
            <div className={styles.row}><span>{c("Raised")}</span><strong><Money value={raised} /></strong></div>
            <div className={styles.row}><span>{c("In escrow")}</span><strong><Money value={inEscrow} /></strong></div>
            {staged && <div className={styles.row}><span>{stageName}</span><strong>{currentStage.title}</strong></div>}
            <div className={styles.row}><span>{c("This claim")}</span><strong><Money value={amount(toYouStroops)} /></strong></div>
            <div className={styles.row}><span>{c("Proof")}</span><strong>{c("Rated by {count} donors", { count: currentStage.ratingsCount })}</strong></div>
            {campaign.config.organizerFeeBps > 0 && <div className={styles.row}><span>{c("Your benefit · {percent}", { percent: feePercent })}</span><strong><Money value={amount(currentStage.organizerFee)} /></strong></div>}
            <div className={styles.row}><span>{c("Goes to")}</span><strong>{payTo}</strong></div>
            <div className={styles.row}><span>{c("Arrives")}</span><strong>{c("Instantly")}</strong></div>
          </section>
          <p className={styles.footnote}>{c("Salapi's 2% fee ({amount}) leaves escrow in the same transaction.", { amount: amount(serviceStroops).primary })}</p>
          {campaign.feeClaims && campaign.config.organizerFeeBps > 0 && <p className={styles.footnote}>{c("Your benefit stays apart and opens after this claim. Donors see when you claim it.")}</p>}
          {!view?.kycApproved && view?.testnetKycWaiverEnabled && <label className={styles.waiverOption}>
            <input type="checkbox" checked={testnetWaiverOptIn} onChange={event => setTestnetWaiverOptIn(event.target.checked)} />
            <span><strong>{c("Use Testnet-only KYC waiver for this claim")}</strong><small>{c("Confirming records the waiver on Testnet and sends this stage payout. This is not identity verification.")}</small></span>
          </label>}
          {view && !view.kycApproved && (kycSoon ? <p className={styles.hint}>{c(kycNote)}</p>
            : !view.testnetKycWaiverEnabled && <p className={styles.hint}>{c("The Testnet-only waiver is disabled. Finish the identity check to claim.")}</p>)}
          {view && !view.kycApproved && <button type="button" className={styles.secondaryButton} disabled={kycSoon} onClick={verify}>{c(CAUSE_KYC_ACTION[kyc === "approved" ? "none" : kyc])}</button>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          {ownerLine(c("Only this cause's organizer can claim the payout."))}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className={styles.doodle} aria-hidden="true"><img src="/prototype-ui/doodle-coins.png" alt="" /></div>
        </div>
        {cta(<>
          <button type="button" className={styles.primaryButton} disabled={loading || !view?.owner || !claimable || !!hold
            || (!view.kycApproved && !(view.testnetKycWaiverEnabled && testnetWaiverOptIn))} onClick={() => void prepareRelease()}>
            {loading ? c("Claiming…") : c("Claim {amount}", { amount: amount(toYouStroops).primary })}</button>
          <p className={styles.ctaHint}>{holdText || c("Claimed funds can't be pulled back.")}</p>
        </>)}
      </>}

      {section === "refund" && <section className={styles.card}>
        <h2 className={styles.cardTitle}>{c("Refund your cause allocation")}</h2>
        <p className={styles.intro}>{c("After a stage's deadline, eligible donors can return unreleased gross allocations, including fees. Any stage already paid stays final.")}</p>
        <p className={styles.notice}>{c("The first confirmed refund closes the organizer's payout path. A late KYC result cannot reopen released funds.")}</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.stepStack}><Btn onClick={prepareRefund} loading={loading} disabled={campaign.state !== "Refundable"}>{c("Review refund")}</Btn>
          {campaign.state !== "Refundable" && <p className={styles.hint}>{c("Refunds are not open yet for this cause.")}</p>}
        </div>
      </section>}

      {receipt && !review && <section className={styles.card} role="status">
        <h2 className={styles.cardTitle}>{receipt.pending ? c("Transaction is confirming") : receipt.hash ? c("Transaction status") : c("Action could not be completed")}</h2>
        <p className={styles.intro}>{receipt.message}</p>
        {receipt.hash && <p className={styles.hash}>{receipt.hash}</p>}
        {receipt.pending && <button type="button" className={styles.secondaryButton} disabled={loading} onClick={() => void checkReceipt()}>{c("Check transaction status")}</button>}
        {receipt.link && <a href={receipt.link} className={styles.link} target="_blank" rel="noreferrer">{c("View Stellar transaction")}</a>}
      </section>}
      <div className={styles.powered}><PoweredByStellar /></div>
    </main>

    <CauseSheet open={proofSheet} onClose={() => setProofSheet(false)} title={c("Proof of delivery")} closeLabel={c("Close")}>
      {proofLoading ? <p className={styles.intro}>{c("Loading proof…")}</p> : proof?.stageIndex === campaign.currentStage ? <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={proof.imageUrl} alt={c("Receipt photo")} className={styles.coverPick} />
        <p className={styles.proofNote}>{proof.note}</p>
      </> : <p className={styles.intro}>{c("Proof is anchored on Stellar and its public evidence is syncing.")}</p>}
      <section className={styles.rows}>
        <div className={styles.row}><span>{c("Uploaded")}</span><strong>{uploadedAt ? causeDay(uploadedAt, tag) : c("Not set")}</strong></div>
        <div className={styles.row}><span>{c("Rated by")}</span><strong>{c("{rated} of {needed} donors", { rated: ratings, needed: CAUSE_V2_RATINGS_NEEDED })}</strong></div>
        <div className={styles.row}><span>{c("Status")}</span><strong>{proofState === "review" ? c("Waiting for ratings") : c("Rated")}</strong></div>
      </section>
      <button type="button" className={`${styles.secondaryButton} ${styles.sheetAction}`} onClick={() => setProofSheet(false)}>{c("Close")}</button>
    </CauseSheet>

    <CauseSheet open={confirmEnd} onClose={() => { if (!busyAction) setConfirmEnd(false); }} title={c("End this cause?")} closeLabel={c("Close")}>
      <p className={styles.sheetLine}>{c("Donors can no longer give, and the cause can't be reopened. The page and its receipts stay public.")}
        {BigInt(campaign.escrow) > 0n ? ` ${c("{amount} in escrow still follows the payout steps.", { amount: inEscrow.primary })}` : ""}</p>
      <div className={styles.sheetStack}>
        {/* It can lie where the button that asks was: a second tap ends nothing. */}
        <Guarded><button type="button" className={styles.dangerButton} disabled={!!busyAction} onClick={() => void perform("end", null)}>{busyAction === "end" ? c("Ending…") : c("End cause")}</button></Guarded>
        <button type="button" className={styles.secondaryButton} disabled={!!busyAction} onClick={() => setConfirmEnd(false)}>{c("Keep it live")}</button>
      </div>
    </CauseSheet>

    <CauseSheet open={!!review} onClose={() => { if (!loading) { setReview(null); setReceipt(null); } }}
      title={review?.kind === "proof" ? c("Send proof for review?") : review?.kind === "release" ? c("Claim this payout?") : review?.kind === "fee" ? c("Claim your benefit?") : c("Review refund")} closeLabel={c("Close")}>
      {review?.kind === "proof" ? <p className={styles.sheetLine}>{c("{title} · stage {n}. The photo hash and note will be anchored on Stellar.", { title: review.value.title, n: review.value.stageIndex + 1 })}</p>
        : review?.kind === "release" ? <p className={styles.sheetLine}>{c("{amount} leaves escrow: {toYou} to {to}, {service} as Salapi's 2% fee.", { amount: reviewAmount ?? "", toYou: exactAmount(toYouStroops), to: payTo, service: exactAmount(serviceStroops) })}</p>
          : review?.kind === "fee" ? <p className={styles.sheetLine}>{c("{amount} goes to your wallet. Donors see this claim on the cause page.", { amount: reviewAmount ?? "" })}</p>
            : review ? <p className={styles.sheetLine}>{c("{amount} to your donor wallet.", { amount: reviewAmount ?? "" })}</p> : null}
      {review?.kind === "release" && campaign.feeClaims && campaign.config.organizerFeeBps > 0 &&
        <p className={styles.notice}>{c("Your benefit stays apart and opens after this claim. Donors see when you claim it.")}</p>}
      {review?.kind === "release" && review.value.kycMode === "testnet_waiver" &&
        <p className={styles.notice}>{c("Testnet-only KYC waiver selected. Confirming records it on Testnet and releases this stage. It is not an identity check.")}</p>}
      {showXlmFee ? <p className={styles.sheetLine}>{c("Maximum network fee · {fee}", { fee: `${formatStroops(reviewFee)} XLM` })}</p> : null}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {receipt && <p className={styles.notice}>{receipt.message}</p>}
      <div className={styles.sheetStack}>
        {/* It lies where Claim was on some phones: only a press after this review was shown approves it. */}
        {!receipt?.pending && !receipt?.hash && <Guarded step={review?.value.intentId}><Btn onClick={confirm} loading={loading}>{c("Confirm Testnet transaction")}</Btn></Guarded>}
        {receipt?.pending && <Btn onClick={checkReceipt} loading={loading}>{c("Check transaction status")}</Btn>}
        <button type="button" className={styles.secondaryButton} onClick={() => { setReview(null); setReceipt(null); }} disabled={loading}>{c("Cancel")}</button>
      </div>
    </CauseSheet>
    {toastNode}
  </>;
}
