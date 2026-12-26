"use client";

import Image from "next/image";
import MediaImage from "@/components/ui/MediaImage";
import FloatingCauseHeader, { CausePageTitle } from "@/components/ui/FloatingCauseHeader";
import CauseOrganizerRow from "@/components/ui/CauseOrganizerRow";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, BookmarkSimple, Copy, DotsThree, Flag, GearSix, Info, ShareNetwork,
  Star, X,
} from "@phosphor-icons/react";
import { causeRaisedUnits } from "@/lib/cause-deployment";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import type { CauseV1RatingReview } from "@/lib/cause-v1-rating-reviews";
import { causeV1DetailPath, causeV1DonationPath } from "@/lib/cause-v1-route";
import { causeV1IsFinished, causeV1ProgressPercent, causeV1RatingAverage, causeV1RatingTotals,
  causeV1StatusLabel } from "@/lib/cause-v1-detail";
import { causeV1CancelRating, causeV1CheckRating, causeV1ConfirmRating, causeV1PendingDonation,
  causeV1PendingRating, causeV1PrepareRating, causeV1SignedInState, causeV1ViewerState } from "@/app/cause-v1-actions";
import { useT } from "@/components/I18nProvider";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { useGoBack } from "@/lib/ui/useGoBack";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { useSavedCauses } from "@/lib/ui/useSavedCauses";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { causeStoryStart } from "@/lib/cause-v2-view";
import { failureSentence } from "@/lib/spend-check";
import styles from "./CauseV1DetailSource.module.css";
import { Guarded } from "@/components/PressGuard";

type DetailTab = "Story" | "Activity" | "Proof" | "Reviews";
type Metadata = {
  title?: string; category?: string; summary?: string; story?: string;
  organizer?: { wallet?: string };
  beneficiary?: { kind?: string; name?: string; location?: string; about?: string; links?: string; username?: string; wallet?: string };
  goal?: { usdCents?: number; quoteUsdPerXlm?: number };
  media?: Array<{ url: string; type: "image" | "video"; cover?: boolean; sha256: string }>;
  beneficiaryProofs?: Array<{ url: string; mimeType: string; sha256: string }>;
};

type Viewer = NonNullable<Extract<Awaited<ReturnType<typeof causeV1ViewerState>>, { ok: true }>["viewer"]>;
type RatingPreview = Extract<Awaited<ReturnType<typeof causeV1PrepareRating>>, { ok: true }>;
/** `ngoWallet` reports a Disaster Vault NGO (source `Ngo.tsx` ReportSheet subject "NGO"): the cause id is then the vault scope. */
export type CauseV1ReportInput = { causeId: string; reason: string; text: string; files: File[]; organizerWallet?: string; ngoWallet?: string };
export type CauseV1ReportResult = { ok: true; reportId: string; status: "received" } | { ok: false; error: string };
export type CauseV1ReportSubmit = (input: CauseV1ReportInput) => Promise<CauseV1ReportResult>;

const stateCopy: Record<CauseV1Campaign["state"], string> = {
  Funding: "Donations are held in escrow until the proof is rated.",
  Scheduled: "The next payout stage is scheduled.",
  AwaitingProof: "The organizer needs to share proof for this payout.",
  InReview: "Donors who contributed to this stage are rating its proof.",
  Approved: "Three distinct donors have rated the proof. The organizer can release this payout.",
  Refundable: "This cause is refundable under its on-chain terms.",
  Released: "All available cause funds have been released.",
  Closed: "This cause is closed.",
};
const ratingWords = ["", "Poor", "Below what was promised", "Fine", "Good", "Delivered as promised"];
const reportReasons = ["Fraud", "Scam", "Misleading story", "Money not used as promised", "Something else"];

function metaObject(value: unknown): Metadata {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Metadata;
}

function usd(stroops: string, price: number | null) {
  if (price === null || !Number.isFinite(price) || price <= 0) return null;
  const amount = Number(BigInt(stroops)) / 10_000_000 * price;
  return Number.isFinite(amount) ? amount.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null;
}

function xlm(stroops: string, digits = 2) {
  const amount = Number(BigInt(stroops)) / 10_000_000;
  return `${amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits })} XLM`;
}

/** A viewer whose money is USDC (owner decision, 7 Dec 2026): a figure with no USD estimate reads this, never its XLM. */
const NO_VALUE = "Value unavailable";

function shortened(address: string) { return `${address.slice(0, 7)}…${address.slice(-5)}`; }

export async function submitCauseV1Report(input: CauseV1ReportInput): Promise<CauseV1ReportResult> {
  const form = new FormData();
  form.set("causeId", input.causeId);
  form.set("reason", input.reason);
  form.set("text", input.text);
  if (input.ngoWallet) {
    form.set("subjectType", "ngo");
    form.set("subjectId", input.ngoWallet);
  } else if (input.organizerWallet) {
    form.set("subjectType", "organizer");
    form.set("subjectId", input.organizerWallet);
  }
  for (const file of input.files) form.append("evidence", file, file.name);
  const response = await fetch("/api/cause-reports", { method: "POST", body: form, cache: "no-store", credentials: "same-origin" });
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && body && typeof body === "object" && !Array.isArray(body)
    && (body as Record<string, unknown>).ok === true && typeof (body as Record<string, unknown>).reportId === "string"
    && (body as Record<string, unknown>).status === "received")
    return { ok: true, reportId: (body as Record<string, unknown>).reportId as string, status: "received" };
  const message = body && typeof body === "object" && !Array.isArray(body)
    && typeof (body as Record<string, unknown>).error === "string"
    ? (body as Record<string, unknown>).error as string : "The report could not be confirmed as received.";
  return { ok: false, error: message };
}

export function CauseV1Sheet({ layer, open, id, title, onClose, children, closeDisabled = false }: {
  layer: HTMLElement | null; open: boolean; id: string; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean;
}) {
  useEffect(() => {
    if (!layer || !open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !closeDisabled) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [layer, open, onClose, closeDisabled]);
  if (!layer || !open) return null;
  const titleId = `${id}-title`;
  return createPortal(<div className={styles.sheetLayer} role="presentation" onClick={event => {
    if (event.target === event.currentTarget && !closeDisabled) onClose();
  }}>
    <section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className={styles.sheetHandle} aria-hidden="true" />
      <header className={styles.sheetHeader}>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className={styles.sheetClose} aria-label="Close" disabled={closeDisabled} onClick={onClose}><X size={18} /></button>
      </header>
      {children}
    </section>
  </div>, layer);
}

function CauseV1Gallery({ layer, photos, initialIndex, onClose }: {
  layer: HTMLElement | null; photos: Metadata["media"]; initialIndex: number | null; onClose: () => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(initialIndex ?? 0);
  const open = initialIndex !== null && !!photos?.length;
  const go = useCallback((index: number, smooth = true) => {
    if (!strip.current || !photos?.length) return;
    const next = Math.max(0, Math.min(photos.length - 1, index));
    strip.current.scrollTo({ left: next * strip.current.clientWidth, behavior: smooth ? "smooth" : "instant" });
  }, [photos]);
  useEffect(() => {
    if (!open || initialIndex === null) return;
    const frame = window.requestAnimationFrame(() => { setCurrent(initialIndex); go(initialIndex, false); });
    return () => window.cancelAnimationFrame(frame);
  }, [open, initialIndex, go]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") go(current + 1);
      if (event.key === "ArrowLeft") go(current - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, current, onClose, go]);
  if (!layer || !open || !photos) return null;
  return createPortal(<div className={styles.gallery} role="dialog" aria-modal="true" aria-label="Cause photos">
    <div className={styles.galleryBar}>
      <button type="button" className={styles.sheetClose} aria-label="Close photos" onClick={onClose}><X size={20} /></button>
      <p aria-live="polite">{current + 1} of {photos.length}</p><span aria-hidden="true" style={{ width: 36 }} />
    </div>
    <div ref={strip} className={styles.galleryTrack} onScroll={event => {
      const width = event.currentTarget.clientWidth;
      if (width) setCurrent(Math.round(event.currentTarget.scrollLeft / width));
    }}>
      {photos.map((photo, index) => <div key={photo.url}>
        <div className={styles.galleryImageWrap}>
          <MediaImage src={photo.url} fill sizes="100vw" alt={`Cause photo ${index + 1} of ${photos.length}`} />
        </div>
      </div>)}
    </div>
    {current > 0 && <button type="button" className={`${styles.galleryNav} ${styles.galleryPrev}`} aria-label="Previous photo" onClick={() => go(current - 1)}><ArrowLeft size={20} /></button>}
    {current < photos.length - 1 && <button type="button" className={`${styles.galleryNav} ${styles.galleryNext}`} aria-label="Next photo" onClick={() => go(current + 1)}><ArrowRight size={20} /></button>}
    <span className={styles.galleryCount}>{current + 1} / {photos.length}</span>
  </div>, layer);
}

export function CauseV1ReportSheet({ layer, open, causeId, name, organizerWallet, ngoWallet, onClose, onNotifications, onSubmit }: {
  layer: HTMLElement | null; open: boolean; causeId: string; name: string; onClose: () => void;
  onNotifications: () => void; onSubmit?: CauseV1ReportSubmit; organizerWallet?: string; ngoWallet?: string;
}) {
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);
  if (!open || !layer) return null;
  const close = () => { setReason(""); setText(""); setFiles([]); setError(""); setSent(false); onClose(); };
  // Photos of any size: each is shrunk on this device, one at a time, so five fit the report's single request.
  const pickPhotos = async (picked: File[]) => {
    if (!picked.length) return;
    setPreparing(true); setError("");
    try {
      const shrunk: File[] = [];
      for (const file of picked.slice(0, 5)) shrunk.push(await shrinkPhoto(file));
      setFiles(shrunk);
    } catch (failure) { setFiles([]); setError(photoProblemText(failure)); }
    finally { setPreparing(false); }
  };
  const canSend = !!reason && !!text.trim() && files.length > 0 && !busy && !preparing;
  const send = async () => {
    if (!canSend) return;
    if (!onSubmit) { setError("Cause reporting isn't available yet. This report wasn't submitted."); return; }
    setBusy(true); setError("");
    try {
      const result = await onSubmit({ causeId, reason, text: text.trim(), files, ...(ngoWallet ? { ngoWallet } : organizerWallet ? { organizerWallet } : {}) });
      if (result.ok && result.status === "received" && result.reportId) setSent(true);
      else setError(result.ok ? "The report could not be confirmed as received." : result.error);
    } catch (submitError) {
      setError(failureSentence(submitError, "The report could not be confirmed as received."));
    } finally { setBusy(false); }
  };
  return createPortal(<div className={styles.sheetLayer} role="presentation" onClick={event => {
    if (event.target === event.currentTarget && !busy) close();
  }}>
    <section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="cause-v1-report-title">
      <div className={styles.sheetHandle} aria-hidden="true" />
      <header className={styles.sheetHeader}><h2 id="cause-v1-report-title">{sent ? "Report sent" : ngoWallet ? "Report this NGO" : organizerWallet ? "Report this organizer" : "Report this cause"}</h2>
        <button type="button" className={styles.sheetClose} aria-label="Close" onClick={close}><X size={18} /></button></header>
      {sent ? <>
        <p>We review every report. You can follow what happens to it in Notifications.</p>
        <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} onClick={() => { close(); onNotifications(); }}>Go to Notifications</button>
        <button type="button" className={`${styles.sheetButton} ${styles.sheetWide}`} onClick={close}>Done</button>
      </> : <>
        <p className={styles.fileLabel}>{name}</p>
        <p>All fields are required. Add at least one photo.</p>
        <p className={styles.fileLabel} id="cause-v1-report-reason">Reason</p>
        <div className={styles.optionList} role="radiogroup" aria-labelledby="cause-v1-report-reason" aria-required="true">
          {reportReasons.map(item => <button type="button" key={item} className={styles.optionRow} role="radio" aria-checked={reason === item}
            onClick={() => setReason(item)}><span>{item}</span><span aria-hidden="true">{reason === item ? "●" : "○"}</span></button>)}
        </div>
        <label className={styles.fileLabel} htmlFor="cause-v1-report-text">What happened?</label>
        <textarea id="cause-v1-report-text" className={styles.reportTextarea} value={text} maxLength={500} placeholder="Tell us what you saw"
          onChange={event => setText(event.target.value)} />
        <label className={styles.fileLabel} htmlFor="cause-v1-report-files">{`Photos · ${files.length} of 5`}</label>
        <input id="cause-v1-report-files" className={styles.filePicker} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple
          disabled={preparing || busy} onChange={event => void pickPhotos(Array.from(event.target.files ?? []))} />
        {!!files.length && <ul className={styles.fileList}>{files.map((file, index) => <li key={`${file.name}-${index}`}>{file.name}</li>)}</ul>}
        {error && <p role="alert">{error}</p>}
        <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} disabled={!canSend}
          onClick={() => void send()}>{busy ? "Sending…" : "Send report"}</button>
      </>}
    </section>
  </div>, layer);
}

export default function CauseV1DetailScreen({ campaign, metadata: metadataValue, initialTab = "Story", initialDonate = false,
  initialRate = false, initialReport = false, xlmPriceUsd, onSubmitReport }:
  { campaign: CauseV1Campaign; metadata: unknown; initialTab?: DetailTab; initialDonate?: boolean; initialRate?: boolean;
    initialReport?: boolean; xlmPriceUsd: number | null; onSubmitReport?: CauseV1ReportSubmit }) {
  const metadata = metaObject(metadataValue);
  const router = useRouter();
  // A viewer whose money is USDC sees this XLM cause's figures as today's "≈" USD estimate, or "Value unavailable"
  // without a quote; never XLM. A viewer on XLM reads exactly as before.
  const dollarsOnly = useXlmDollarsOnly();
  const t = useCauseCopy();
  const back = useGoBack("/causes");
  const [requestedTab, setTab] = useState<DetailTab>(initialTab);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [image, setImage] = useState<number | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [infoType, setInfoType] = useState<"confirmed" | "escrow" | null>(null);
  const openedOptions = useRef(false);
  // Bookmarks belong to the signed-in account; a guest's tap goes to sign-in and comes back (useSavedCauses).
  const savedCauses = useSavedCauses(true);
  const saved = savedCauses.ids.includes(campaign.id);
  const [copyState, setCopyState] = useState("");
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [viewerLoaded, setViewerLoaded] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [signedInLoaded, setSignedInLoaded] = useState(false);
  const [signedInCheckDone, setSignedInCheckDone] = useState(false);
  const [pendingDonationChecked, setPendingDonationChecked] = useState(false);
  const [reportAccessError, setReportAccessError] = useState("");
  const [readMore, setReadMore] = useState(false);
  const [activityRefreshing, setActivityRefreshing] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [ratingReviews, setRatingReviews] = useState<CauseV1RatingReview[] | null>(null);
  const [ratingReviewsState, setRatingReviewsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [ratingReviewsAttempt, setRatingReviewsAttempt] = useState(0);

  const fundingPhase = campaign.state === "Funding";

  const [ratingOpen, setRatingOpen] = useState(false);
  const [ratingUnavailable, setRatingUnavailable] = useState(false);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState("");
  const [ratingIntent, setRatingIntent] = useState<string | null>(null);
  const [ratingPreview, setRatingPreview] = useState<RatingPreview | null>(null);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState("");
  const { locale } = useT();
  const [pendingRatingHash, setPendingRatingHash] = useState("");
  const [ratingReceipt, setRatingReceipt] = useState<Record<string, unknown> | null>(null);
  const handledInitialRate = useRef(false);

  const photos = useMemo(() => (metadata.media ?? []).filter(item => item?.type === "image" && typeof item.url === "string"), [metadata.media]);
  const proofs = useMemo(() => (metadata.beneficiaryProofs ?? []).filter(item => typeof item?.url === "string"), [metadata.beneficiaryProofs]);
  const heroIndex = Math.max(0, photos.findIndex(photo => photo.cover));
  const hero = photos[heroIndex]?.url;
  const currentStage = campaign.stages[campaign.currentStage];
  const isFinished = causeV1IsFinished(campaign);
  const tabs: DetailTab[] = isFinished ? ["Story", "Activity", "Proof", "Reviews"] : ["Story", "Activity", "Proof"];
  const tab = tabs.includes(requestedTab) ? requestedTab : "Story";
  const progress = causeV1ProgressPercent(causeRaisedUnits(campaign), campaign.goal);
  const raisedUsd = usd(causeRaisedUnits(campaign), xlmPriceUsd);
  const goalUsd = usd(campaign.goal, xlmPriceUsd);
  const deadline = Number(BigInt(campaign.config.fundingDeadline)) * 1000;
  const remainingMs = deadline - clockNow;
  // Whole days, rounded down like the Causes list (lib/cause-v2-view.ts causeDaysLeft); the last day shows a clock.
  const daysLeft = Math.max(0, Math.floor(remainingMs / 86_400_000));
  const ratingTotals = causeV1RatingTotals(campaign);
  const averageRating = causeV1RatingAverage(ratingTotals.count, ratingTotals.sum);
  const statusLabel = causeV1StatusLabel(campaign);
  const tone = campaign.paused && fundingPhase ? "faded"
    : campaign.state === "Released" || campaign.state === "Approved" ? "success"
      : ["InReview", "Scheduled"].includes(campaign.state) ? "active"
        : ["AwaitingProof", "Refundable"].includes(campaign.state) ? "waiting" : "faded";
  const story = metadata.story?.trim() || campaign.summary;
  const storyStart = causeStoryStart(story);
  const storyBody = !readMore && storyStart || story;

  useEffect(() => {
    let active = true;
    const frame = window.requestAnimationFrame(() => {
      setLayer(document.querySelector<HTMLElement>(".sl-app-frame"));
    });
    void causeV1ViewerState(campaign.id).then(result => {
      if (!active) return;
      const nextViewer = result.ok ? result.viewer : null;
      setViewer(nextViewer);
      setViewerLoaded(true);
    });
    void causeV1SignedInState().then(result => {
      if (!active) return;
      const verified = result.ok && result.available;
      const isSignedIn = result.ok && result.signedIn;
      setSignedIn(isSignedIn);
      setSignedInLoaded(verified);
      setSignedInCheckDone(true);
      if (initialReport && verified) {
        if (!isSignedIn) {
          router.replace(`/signin?next=${encodeURIComponent(causeV1DetailPath(campaign.id, { report: "1" }))}`);
        } else {
          setReportOpen(true);
          router.replace(causeV1DetailPath(campaign.id));
        }
      } else if (initialReport && !verified) {
        setReportAccessError("Sign-in status could not be verified. Try opening the report again.");
        setOptionsOpen(true);
      }
    }).catch(() => {
      if (active) setSignedInCheckDone(true);
      if (active && initialReport) {
        setReportAccessError("Sign-in status could not be verified. Try opening the report again.");
        setOptionsOpen(true);
      }
    });
    void causeV1PendingDonation(campaign.id).then(result => {
      if (!active) return;
      if (result.ok && result.pending)
        router.replace(causeV1DonationPath(campaign.id, "success", { tx: result.pending.transactionHash }));
      else setPendingDonationChecked(true);
    }).catch(() => { if (active) setPendingDonationChecked(false); });
    void causeV1PendingRating(campaign.id).then(result => {
      if (!active || !result.ok || !result.pending) return;
      setPendingRatingHash(result.pending.transactionHash);
      setRatingOpen(true);
      setRatingError("A previous rating is still being confirmed. Check its status before rating again.");
    });
    return () => { active = false; window.cancelAnimationFrame(frame); };
  }, [campaign.id, initialRate, initialReport, router]);

  useEffect(() => {
    if (initialDonate && fundingPhase && pendingDonationChecked) router.replace("/causes");
  }, [fundingPhase, initialDonate, pendingDonationChecked, router]);

  useEffect(() => {
    if (!initialRate || !viewerLoaded || !signedInCheckDone || handledInitialRate.current) return;
    handledInitialRate.current = true;
    if (signedInLoaded && !signedIn) {
      router.replace(`/signin?next=${encodeURIComponent(causeV1DetailPath(campaign.id, { tab: "proof", rate: "1" }))}`);
      return;
    }
    if (!signedInLoaded) {
      // Keep the return intent in the URL when the auth provider cannot tell
      // whether this viewer is a guest. A later retry can still resume rating.
      router.replace(causeV1DetailPath(campaign.id, { tab: "proof", rate: "1" }));
      const frame = window.requestAnimationFrame(() => {
        setTab("Proof");
        setRatingUnavailable(true);
        setRatingError("Sign-in and donor eligibility could not be verified. Refresh the cause and try again.");
        setRatingOpen(true);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    router.replace(causeV1DetailPath(campaign.id, { tab: "proof" }));
    const frame = window.requestAnimationFrame(() => {
      setTab("Proof");
      if (viewer) {
        setRatingUnavailable(!viewer.canRate);
        setRatingOpen(true);
      } else {
        setRatingUnavailable(true);
        setRatingError("Donor eligibility could not be verified. Refresh the cause and try again.");
        setRatingOpen(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [campaign.id, initialRate, router, signedIn, signedInCheckDone, signedInLoaded, viewer, viewerLoaded]);

  useEffect(() => {
    if (!fundingPhase || remainingMs <= 0 || remainingMs > 86_400_000) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [fundingPhase, remainingMs]);

  useEffect(() => {
    if (!viewer?.canRate || initialReport || initialRate) return;
    const timer = window.setTimeout(() => { if (!openedOptions.current) setRatingOpen(true); }, 600);
    return () => window.clearTimeout(timer);
  }, [initialRate, initialReport, viewer]);

  useEffect(() => {
    if (tab !== "Reviews" || !isFinished) return;
    const controller = new AbortController();
    let active = true;
    const frame = window.requestAnimationFrame(() => { if (active) setRatingReviewsState("loading"); });
    void fetch(`/api/public/cause-campaign-v1/${encodeURIComponent(campaign.id)}/ratings`, {
      cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const body: unknown = await response.json();
      if (!response.ok || !body || typeof body !== "object" || Array.isArray(body)
        || (body as Record<string, unknown>).ok !== true || !Array.isArray((body as Record<string, unknown>).reviews)
        || ((body as Record<string, unknown>).reviews as unknown[]).length > 200)
        throw new Error("Cause reviews are temporarily unavailable.");
      const reviews = (body as { reviews: unknown[] }).reviews.flatMap(value => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        const review = value as Record<string, unknown>;
        if (typeof review.id !== "string" || review.id.length > 80 || typeof review.by !== "string" || review.by.length > 80
          || !Number.isInteger(review.stars) || Number(review.stars) < 1 || Number(review.stars) > 5
          || !Number.isInteger(review.stage) || Number(review.stage) < 1 || Number(review.stage) > campaign.stages.length
          || typeof review.text !== "string" || review.text.length > 280
          || typeof review.createdAt !== "string" || !Number.isFinite(Date.parse(review.createdAt))) return [];
        return [{ id: review.id, by: review.by, stars: Number(review.stars), text: review.text,
          stage: Number(review.stage), createdAt: review.createdAt }];
      });
      if (active) { setRatingReviews(reviews); setRatingReviewsState("ready"); }
    }).catch(error => {
      if (active && (error as Error)?.name !== "AbortError") { setRatingReviews(null); setRatingReviewsState("error"); }
    });
    return () => { active = false; controller.abort(); window.cancelAnimationFrame(frame); };
  }, [campaign.id, campaign.stages.length, isFinished, ratingReviewsAttempt, tab]);

  function toggleSaved() { void savedCauses.toggle(campaign.id); }

  function openShare() { setOptionsOpen(false); setCopyState(""); setShareOpen(true); }
  function openReport() {
    setReportAccessError("");
    if (!signedInCheckDone) { setReportAccessError("Checking sign-in status. Try again in a moment."); setOptionsOpen(true); return; }
    if (!signedInLoaded) { setReportAccessError("Sign-in status could not be verified. Try again in a moment."); setOptionsOpen(true); return; }
    if (!signedIn) {
      setOptionsOpen(false);
      router.push(`/signin?next=${encodeURIComponent(causeV1DetailPath(campaign.id, { report: "1" }))}`);
      return;
    }
    setOptionsOpen(false);
    setReportOpen(true);
  }

  async function copyCauseLink() {
    const url = `${window.location.origin}${causeV1DetailPath(campaign.id)}`;
    try { await navigator.clipboard.writeText(url); setCopyState("Copied"); }
    catch { setCopyState("Couldn't copy link"); }
  }

  async function shareCause() {
    const url = `${window.location.origin}${causeV1DetailPath(campaign.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: campaign.title, text: metadata.summary || campaign.summary, url });
        setCopyState("Shared");
      } else await copyCauseLink();
    } catch (shareError) {
      if ((shareError as DOMException)?.name !== "AbortError") setCopyState("Couldn't share cause");
    }
  }

  function beginRating() {
    setOptionsOpen(false);
    if (!viewer) {
      router.push(`/signin?next=${encodeURIComponent(causeV1DetailPath(campaign.id, { tab: "proof", rate: "1" }))}`);
      return;
    }
    setRatingUnavailable(!viewer.canRate);
    setRatingError(""); setRatingReceipt(null); setRatingIntent(null); setRatingPreview(null); setRatingOpen(true);
  }

  async function reviewRating() {
    if (!viewer) { beginRating(); return; }
    if (!viewer.canRate) { setRatingUnavailable(true); return; }
    setRatingBusy(true); setRatingError("");
    const result = await causeV1PrepareRating(campaign.id, ratingStars, ratingComment);
    setRatingBusy(false);
    if (!result.ok) { setRatingError(result.error); return; }
    setRatingIntent(result.intentId); setRatingPreview(result);
  }

  async function confirmRating() {
    if (!ratingIntent || ratingBusy) return;
    setRatingBusy(true); setRatingError("");
    const result = await causeV1ConfirmRating(ratingIntent);
    setRatingBusy(false); setRatingIntent(null);
    if (result.ok) {
      setRatingReceipt(result);
      setPendingRatingHash("");
      setViewer(current => current ? { ...current, currentStageRating: ratingStars, canRate: false } : current);
      router.refresh();
    } else if ("pending" in result && result.pending) {
      setPendingRatingHash(result.hash); setRatingError(result.error);
    } else setRatingError(result.error);
  }

  async function checkRating() {
    if (!pendingRatingHash || ratingBusy) return;
    setRatingBusy(true);
    const result = await causeV1CheckRating(pendingRatingHash);
    setRatingBusy(false);
    if (result.ok) {
      setRatingReceipt(result.receipt as Record<string, unknown>);
      setPendingRatingHash("");
      setViewer(current => current ? { ...current, currentStageRating: ratingStars, canRate: false } : current);
      router.refresh();
    } else setRatingError(result.error);
  }

  async function closeRating() {
    if (pendingRatingHash) return;
    if (ratingIntent) await causeV1CancelRating(ratingIntent);
    setRatingOpen(false); setRatingUnavailable(false); setRatingIntent(null); setRatingPreview(null);
    setRatingError(""); setRatingReceipt(null);
  }

  function refreshActivity() {
    setActivityRefreshing(true);
    router.refresh();
    window.setTimeout(() => setActivityRefreshing(false), 500);
  }

  const categoryKey = campaign.category.toLowerCase().replace(/[^a-z]+/g, "-");
  const statusLine = !fundingPhase ? stateCopy[campaign.state] : "";
  const donationsLabel = campaign.donorCount === 1 ? "1 donor" : `${campaign.donorCount.toLocaleString("en-US")} donors`;
  const organizerFee = campaign.stages.reduce((sum, stage) => sum + BigInt(stage.organizerFee), 0n).toString();
  const stagedRatings = campaign.stages.flatMap((stage, index) => stage.ratingsCount > 0
    ? [{ title: stage.title, count: stage.ratingsCount, sum: stage.ratingsSum, index }]
    : []);
  const confirmedReviews = ratingReviews ?? [];

  return <>
    <div className={styles.screen} data-testid="cause-v1-detail">
      <FloatingCauseHeader title={campaign.title} onBack={back} trailing={
        <button type="button" className={styles.glassButton} aria-label="Cause options" aria-haspopup="dialog" onClick={() => { openedOptions.current = true; setOptionsOpen(true); }}><DotsThree size={22} weight="bold" /></button>
      } />

      <div className={styles.hero}>
        {hero ? <><MediaImage className={styles.heroImage} src={hero} fill priority sizes="100vw" alt="" />
          <button type="button" className={styles.heroHitArea} aria-label={`Open photos, ${photos.length} in total`} onClick={() => setImage(heroIndex)} />
        </> : <div className={styles.emptyImage}>No cover photo</div>}
        <div className={styles.heroCategories}><span className={styles.category} data-category={categoryKey}>{campaign.category}</span></div>
      </div>

      {photos.length > 1 && <div className={styles.thumbs} aria-label="Cause photos">
        {photos.filter((_, index) => index !== heroIndex).map(photo => <button type="button" key={photo.url}
          aria-label={`Open photo ${photos.indexOf(photo) + 1} of ${photos.length}`} onClick={() => setImage(photos.indexOf(photo))}>
          <MediaImage src={photo.url} width={72} height={52} alt="" />
        </button>)}
      </div>}

      <CausePageTitle className={styles.title} title={campaign.title} />
      {viewer?.isOrganizer && <button type="button" className={styles.manageRow} onClick={() => router.push(`/manage/v1-${campaign.id}`)}>
        <GearSix size={20} className={styles.manageIcon} aria-hidden="true" />
        <span><strong>Manage cause</strong><small>Open your organizer controls.</small></span>
      </button>}
      <CauseOrganizerRow wallet={campaign.config.creator} place={metadata.beneficiary?.location} />

      <section className={styles.card} aria-label="Cause funding">
        <div className={styles.fundingAmounts}>
          <strong>{raisedUsd ? `≈${raisedUsd} raised` : dollarsOnly ? NO_VALUE : `${xlm(causeRaisedUnits(campaign))} raised`}</strong>
          {goalUsd ? <span>{`of ≈${goalUsd} USD`}</span> : dollarsOnly ? null : <span>{`of ${xlm(campaign.goal)}`}</span>}
        </div>
        <span className={styles.progress} role="img" aria-label={`${progress}% of goal`}><span style={{ width: `${progress}%` }} /></span>
        <p className={styles.reach}>
          {fundingPhase ? <span>{remainingMs <= 86_400_000 && remainingMs > 0
            ? `${String(Math.floor(remainingMs / 3_600_000)).padStart(2, "0")}:${String(Math.floor(remainingMs / 60_000) % 60).padStart(2, "0")}:${String(Math.floor(remainingMs / 1000) % 60).padStart(2, "0")} left`
            : daysLeft === 1 ? "1 day left" : `${daysLeft} days left`}</span> : <span>{statusLabel}</span>}
          <span aria-hidden="true"> · </span><span>{campaign.donorCount ? donationsLabel : "No donors yet"}</span>
        </p>
        {statusLine && <div className={styles.standing} role="status">
          <span className={styles.status} data-tone={tone}>{statusLabel}</span><p>{statusLine}</p>
        </div>}
        {fundingPhase && <div className={styles.standing} role="status">
          <span className={styles.status}>Legacy cause</span>
          <p>New donations to Cause v1 are closed. Existing on-chain records, refund claims, and approved payouts remain available.</p>
        </div>}
      </section>

      <div className={styles.tabs} role="tablist" aria-label="Cause details">
        {tabs.map(item => <button type="button" role="tab" key={item} aria-selected={tab === item} onClick={() => setTab(item)}>{item}</button>)}
      </div>

      {tab === "Story" && <section className={`${styles.card} ${styles.story}`}>
        {metadata.summary && <p className={styles.storySummary}>{metadata.summary}</p>}
        <p className={styles.storyBody}>{storyBody}</p>
        {storyStart && <button type="button" className={styles.linkButton} onClick={() => setReadMore(value => !value)}>{readMore ? "Read less" : "Read more"}</button>}
        {metadata.beneficiary && <div className={styles.beneficiary}>
          <strong>Who this helps</strong>
          {(metadata.beneficiary.name || metadata.beneficiary.kind) && <span>{[metadata.beneficiary.name, metadata.beneficiary.kind].filter(Boolean).join(" · ")}</span>}
          {metadata.beneficiary.location && <small>{metadata.beneficiary.location}</small>}
          {metadata.beneficiary.about && <p>{metadata.beneficiary.about}</p>}
          {metadata.beneficiary.links?.startsWith("https://") && <a href={metadata.beneficiary.links} target="_blank" rel="noreferrer">More about the beneficiary</a>}
        </div>}
        {!!proofs.length && <div className={styles.proofPhotos} aria-label="Beneficiary proof files">
          {proofs.map(proof => <a href={proof.url} target="_blank" rel="noreferrer" key={proof.sha256} aria-label="Open beneficiary proof">
            {proof.mimeType.startsWith("image/")
              ? <MediaImage src={proof.url} width={88} height={88} alt="Beneficiary proof" />
              : <span>{proof.mimeType === "application/pdf" ? "PDF proof" : "Open proof"}</span>}
          </a>)}
        </div>}
      </section>}

      {tab === "Activity" && <section className={`${styles.card} ${styles.activity}`}>
        {campaign.donorCount > 0 ? <header className={styles.activityHeader}>
          <div><h2>Donor activity</h2><p>Confirmed donor count · Stellar Testnet<br />{donationsLabel}</p></div>
          <button type="button" className={styles.refresh} data-busy={activityRefreshing} aria-label="Refresh activity" onClick={refreshActivity}><ArrowRight size={20} /></button>
        </header> : <p className={styles.emptyState}>No confirmed donations yet.</p>}
        {campaign.donorCount > 0 && <p className={styles.activityNote}>Individual donation entries aren’t available in the public cause feed. Confirmed totals and the donor count are read from Stellar.</p>}
      </section>}

      {tab === "Proof" && <>
        <section className={`${styles.card} ${styles.activity}`}>
          <h2 className={styles.cardHeading}>Where the funds stand</h2>
          <div className={styles.proofStats}>
            {[{ label: "Confirmed contributions", amount: campaign.total, info: "confirmed" as const },
              { label: "Held in escrow", amount: campaign.escrow, info: "escrow" as const }].map(item => {
              const estimate = usd(item.amount, xlmPriceUsd);
              return <div className={styles.proofStat} key={item.label}>
                <p className={styles.proofStatLabel}>{item.label}
                  <button type="button" className={styles.info} aria-label={item.info === "escrow" ? "What is escrow?" : "What is a confirmed contribution?"}
                    onClick={() => setInfoType(item.info)}><Info size={16} /></button>
                </p>
                {dollarsOnly ? <strong>{estimate ? `≈${estimate}` : NO_VALUE} <small>{estimate ? "USD" : ""}</small></strong>
                  : <><strong>{estimate ? `≈${estimate}` : xlm(item.amount)} <small>{estimate ? "USD" : ""}</small></strong>
                    <span>{xlm(item.amount)}</span></>}
                {item.info === "confirmed" && BigInt(campaign.netTotal) > 0n && <em>
                  {t(campaign.config.organizerFeeBps > 0 ? "After the 2% and organizer fees · {amount}" : "After the 2% fee · {amount}",
                    { amount: usd(campaign.netTotal, xlmPriceUsd) ?? (dollarsOnly ? NO_VALUE : xlm(campaign.netTotal)) })}
                </em>}
                {item.info === "confirmed" && BigInt(organizerFee) > 0n && <em>
                  {`Organizer fee (${campaign.config.organizerFeeBps / 100}%) · ${usd(organizerFee, xlmPriceUsd) ?? (dollarsOnly ? NO_VALUE : xlm(organizerFee))}`}
                </em>}
                {item.info === "escrow" && BigInt(campaign.total) > 0n && <em>{`${Number((BigInt(campaign.escrow) * 10_000n) / BigInt(campaign.total)) / 100}% of gross donations`}</em>}
              </div>;
            })}
          </div>
          {xlmPriceUsd !== null && (BigInt(campaign.total) > 0n || BigInt(campaign.escrow) > 0n) && <p className={styles.priceNote}>{dollarsOnly ? "USD estimates use the latest available price." : "USD estimates use the latest available XLM price."}</p>}
        </section>

        {campaign.config.recurring && <section className={`${styles.card} ${styles.activity}`}>
          <h2 className={styles.cardHeading}>Payout stages</h2>
          <p className={styles.stageIntro}>Funds leave escrow one stage at a time, after donors rate its proof.</p>
          <ol className={styles.stageList}>{campaign.stages.map((stage, index) => {
            const due = stage.dueDate === "0" ? "On approval" : new Date(Number(BigInt(stage.dueDate)) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
            const stageStatus = stage.released ? "Paid" : stage.proofHash ? `${stage.ratingsCount}/3 ratings` : "Waiting";
            return <li key={`${stage.title}-${index}`} className={styles.stageRow} data-current={index === campaign.currentStage}>
              <span className={styles.stageNumber}>{index + 1}</span>
              <span className={styles.stageCopy}>
                <span className={styles.stageTop}><strong>{stage.title}</strong><em data-status={stage.released ? "paid" : stage.proofHash ? "in-review" : "waiting"}>{stageStatus}</em></span>
                <small>{`Net goal ${usd(stage.amount, xlmPriceUsd) ?? (dollarsOnly ? NO_VALUE : xlm(stage.amount))} · due ${due}`}</small>
                {stage.proofUri && <a className={styles.proofLink} href={stage.proofUri} target="_blank" rel="noreferrer">Open payout proof</a>}
              </span>
            </li>;
          })}</ol>
        </section>}

        {!campaign.config.recurring && <section className={`${styles.card} ${styles.activity}`}>
          <h2 className={styles.cardHeading}>Payout steps</h2>
          <p className={styles.stageIntro}>Funds stay in escrow until the proof is rated by three distinct donors.</p>
          <ol className={styles.payoutSteps}>
            {(() => {
              const proofSubmitted = !!currentStage?.proofHash;
              const released = currentStage?.released === true;
              const proofRatingStatus = campaign.state === "InReview" ? `${campaign.ratingsCount}/3` : ["Approved", "Released"].includes(campaign.state) ? "Done" : "Waiting";
              const items = [
                { title: "Funding", detail: "Donations confirmed on Stellar", state: fundingPhase ? (campaign.paused ? "Paused" : "Ongoing") : "Closed", tone: fundingPhase ? "active" : "success" },
                { title: "Proof uploaded", detail: "The organizer shares delivery evidence", state: proofSubmitted ? "Done" : "Waiting", tone: proofSubmitted ? "success" : "waiting" },
                { title: "Donor ratings", detail: "Three eligible donors rate the proof", state: proofRatingStatus, tone: proofRatingStatus === "Done" ? "success" : campaign.state === "InReview" ? "active" : "waiting" },
                { title: "Funds released", detail: "The approved payout leaves escrow", state: released ? "Done" : campaign.state === "Approved" ? "Ready" : "Waiting", tone: released ? "success" : campaign.state === "Approved" ? "active" : "waiting" },
              ];
              return items.map(item => <li key={item.title} className={styles.payoutStep}>
                <span><strong>{item.title}</strong><small>{item.detail}</small></span><em data-tone={item.tone}>{item.state}</em>
              </li>);
            })()}
          </ol>
        </section>}

        <section className={`${styles.card} ${styles.activity}`}>
          <header className={styles.proofHeading}><h2 className={styles.cardHeading}>Proof of delivery</h2>
            {campaign.ratingsCount > 0 && <span><Star size={16} weight="fill" />{(campaign.ratingsSum / campaign.ratingsCount).toFixed(1)}</span>}
          </header>
          {campaign.stages.some(stage => stage.proofUri) ? <ol className={styles.timeline}>
            {campaign.stages.flatMap((stage, index) => stage.proofUri ? [<li key={`${stage.title}-${index}`}>
              <strong>{stage.title}{stage.released ? " · Paid" : " · Proof submitted"}</strong>
              <p>{`${stage.ratingsCount} of 3 eligible donors have rated this proof.`}</p>
              <a className={styles.proofLink} href={stage.proofUri} target="_blank" rel="noreferrer">View submitted proof</a>
            </li>] : [])}
          </ol> : <p className={styles.emptyState}>{campaign.config.recurring
            ? "No proof yet. The organizer sends proof for each stage, starting after the goal is reached or the deadline passes."
            : "No proof yet. The organizer sends it after the goal is reached or the deadline passes."}</p>}
          {viewer?.canRate && <button type="button" className={styles.rateButton} onClick={beginRating}><Star size={18} weight="fill" />Rate this payout</button>}
        </section>
      </>}

      {tab === "Reviews" && isFinished && <section className={`${styles.card} ${styles.activity}`}>
        <header className={styles.reviewsSummary}><strong>{`Donor reviews${ratingTotals.count ? ` · ${ratingTotals.count}` : ""}`}</strong>
          {averageRating && <span><Star size={16} weight="fill" />{averageRating}</span>}
        </header>
        {ratingReviewsState === "loading" && <p className={styles.emptyState}>Loading donor reviews…</p>}
        {ratingReviewsState === "error" && <div className={styles.unavailable} role="alert">
          <p>Donor reviews are temporarily unavailable. On-chain totals are still shown below.</p>
          <button type="button" className={styles.linkButton} onClick={() => setRatingReviewsAttempt(value => value + 1)}>Retry</button>
        </div>}
        {ratingReviewsState === "ready" && confirmedReviews.length > 0 && confirmedReviews.map(review => <div className={styles.reviewRow} key={review.id}>
            <strong>{review.by}</strong>
            <span className={styles.reviewStars} aria-label={`${review.stars} of 5 stars`}>{Array.from({ length: review.stars }, (_, star) => <Star key={star} size={15} weight="fill" />)}</span>
            {review.text && <p>{review.text}</p>}
            <small>{campaign.stages[review.stage - 1]?.title ?? `Payout stage ${review.stage}`}</small>
          </div>)}
        {ratingReviewsState === "ready" && confirmedReviews.length === 0 && (ratingTotals.count === 0
          ? <p className={styles.emptyState}>No donor ratings are recorded on chain yet.</p>
          : <p className={styles.emptyState}>Individual donor reviews aren’t available in the public feed yet.</p>)}
        {stagedRatings.map(item => <div className={styles.reviewRow} key={`${item.title}-${item.index}`}>
            <strong>{item.title}</strong>
            <p>{`${item.count} on-chain donor ${item.count === 1 ? "rating" : "ratings"}${causeV1RatingAverage(item.count, item.sum) ? ` · average ${causeV1RatingAverage(item.count, item.sum)} out of 5` : ""}`}</p>
          </div>)}
        {viewer?.canRate && <button type="button" className={styles.rateButton} onClick={beginRating}><Star size={18} weight="fill" />Rate this payout</button>}
      </section>}

      <p className={styles.powered}>Powered by <Image src="/stellar.png" width={63} height={18} alt="Stellar" unoptimized /></p>
    </div>

    {layer && createPortal(<div className={styles.actionBar} data-closed={!fundingPhase || undefined}>
      <button type="button" className={styles.actionButton} aria-label={saved ? "Remove from saved causes" : "Save this cause"}
        aria-pressed={saved} onClick={toggleSaved}><BookmarkSimple size={20} weight={saved ? "fill" : "regular"} /></button>
      <button type="button" className={styles.actionButton} onClick={openShare}>Share</button>
      {fundingPhase && <button type="button" className={`${styles.actionButton} ${styles.actionPrimary}`}
        onClick={() => router.push("/causes")}>Browse current Causes<span aria-hidden="true">›</span></button>}
      {campaign.paused && fundingPhase && <p className={styles.actionHint}>Donations are paused.</p>}
    </div>, layer)}

    <CauseV1Gallery layer={layer} photos={photos} initialIndex={image} onClose={() => setImage(null)} />

    <CauseV1Sheet layer={layer} open={optionsOpen} id="cause-v1-options" title="Cause options" onClose={() => setOptionsOpen(false)}>
      <section className={styles.optionList}>
        {viewer?.isOrganizer && <button type="button" className={styles.optionRow} onClick={() => router.push(`/manage/v1-${campaign.id}`)}>
          <GearSix size={20} /><span>Manage cause<small>Open your organizer controls.</small></span>
        </button>}
        <button type="button" className={styles.optionRow} onClick={openShare}><ShareNetwork size={20} /><span>Share</span></button>
        <button type="button" className={styles.optionRow} onClick={() => { setOptionsOpen(false); toggleSaved(); }}>
          <BookmarkSimple size={20} weight={saved ? "fill" : "regular"} /><span>{saved ? "Remove from saved" : "Save this cause"}</span>
        </button>
        {viewer?.canRate && <button type="button" className={styles.optionRow} onClick={beginRating}><Star size={20} /><span>Rate this payout</span></button>}
        {!viewer?.isOrganizer && <button type="button" className={styles.optionRow} onClick={openReport}><Flag size={20} /><span>Report this cause</span></button>}
      </section>
      {reportAccessError && <p role="status">{reportAccessError}</p>}
    </CauseV1Sheet>

    <CauseV1Sheet layer={layer} open={shareOpen} id="cause-v1-share" title="Share" onClose={() => setShareOpen(false)}>
      <div className={styles.sharePoster}>
        <div className={styles.shareCover}>{hero && <MediaImage src={hero} fill sizes="100vw" alt="" />}</div>
        <div className={styles.shareContent}>
          <small>{metadata.beneficiary?.wallet === campaign.config.creator && metadata.beneficiary.username
            ? `Organized by @${metadata.beneficiary.username}` : `Organized by ${shortened(campaign.config.creator)}`}</small>
          <strong className="sl-cause-title">{campaign.title}</strong>
          <p>{metadata.summary || campaign.summary}</p>
        </div>
      </div>
      <div className={styles.sheetActions}>
        <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary}`} onClick={() => void shareCause()}><ShareNetwork size={18} />Share</button>
        <button type="button" className={styles.sheetButton} onClick={() => void copyCauseLink()}><Copy size={18} />Copy link</button>
      </div>
      <p className={styles.toastLine} aria-live="polite">{copyState}</p>
    </CauseV1Sheet>

    <CauseV1ReportSheet layer={layer} open={reportOpen} causeId={campaign.id} name={campaign.title}
      onClose={() => setReportOpen(false)} onNotifications={() => router.push("/notifications")}
      onSubmit={onSubmitReport ?? submitCauseV1Report} />

    <CauseV1Sheet layer={layer} open={ratingOpen} id="cause-v1-rating" title={ratingReceipt ? "Rating confirmed" : pendingRatingHash ? "Checking rating" : ratingIntent ? "Review your rating" : "How did this payout do?"}
      onClose={() => void closeRating()} closeDisabled={!!pendingRatingHash}>
      {ratingReceipt ? <>
        <p>{`Your ${String(ratingReceipt.stars)}-star rating was confirmed on Stellar Testnet.`}</p>
        <a className={styles.proofLink} href={String(ratingReceipt.link ?? ratingReceipt.transactionLink ?? "#")} target="_blank" rel="noreferrer">View transaction</a>
        <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} onClick={() => void closeRating()}>Done</button>
      </> : pendingRatingHash ? <>
        <p>The transaction may still be settling. Check its status before rating again.</p>
        {ratingError && <p role="alert">{balanceMessage(locale, ratingError)}</p>}
        <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} disabled={ratingBusy} onClick={() => void checkRating()}>{ratingBusy ? "Checking…" : "Check status"}</button>
        <a className={styles.proofLink} href={`https://stellar.expert/explorer/testnet/tx/${pendingRatingHash}`} target="_blank" rel="noreferrer">View transaction</a>
      </> : ratingUnavailable ? <>
        <p>{balanceMessage(locale, ratingError) || "This wallet isn’t eligible to rate the current payout. Only donors who contributed to this stage can rate its proof."}</p>
        <button type="button" className={`${styles.sheetButton} ${styles.sheetWide}`} onClick={() => void closeRating()}>Close</button>
      </> : ratingPreview && ratingIntent ? <>
        <p>{`Payout stage ${ratingPreview.stage} · ${ratingStars} of 5 stars`}</p>
        <p>{`Network fee · ${ratingPreview.feeStroops} stroops`}</p>
        {ratingPreview.comment && <p>{ratingPreview.comment}</p>}
        {ratingError && <p role="alert">{balanceMessage(locale, ratingError)}</p>}
        <Guarded className={styles.sheetActions}>
          <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} disabled={ratingBusy} onClick={() => void confirmRating()}>{ratingBusy ? "Confirming…" : "Confirm rating"}</button>
          <button type="button" className={`${styles.sheetButton} ${styles.sheetWide}`} onClick={() => void closeRating()}>Go back</button>
        </Guarded>
      </> : <>
        <div className={styles.ratingContext}>
          <strong className="sl-cause-title">{campaign.title}</strong>
          <span>{dollarsOnly ? raisedUsd ? `${shortened(campaign.config.creator)} · ≈${raisedUsd} raised` : shortened(campaign.config.creator)
            : `${shortened(campaign.config.creator)} · ${xlm(causeRaisedUnits(campaign))} raised`}</span>
          <p>{currentStage?.title || "Current payout"} · Your rating is recorded on chain and helps approve this proof.</p>
          {currentStage?.proofUri && <a className={styles.proofLink} href={currentStage.proofUri} target="_blank" rel="noreferrer">View submitted proof</a>}
        </div>
        <div className={styles.ratingStars} role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map(stars => <button type="button" key={stars} role="radio" aria-checked={ratingStars === stars}
            aria-label={`${stars} of 5`} data-on={stars <= ratingStars} onClick={() => setRatingStars(stars)}><Star size={30} weight="fill" /></button>)}
        </div>
        <p className={styles.ratingWord} aria-live="polite">{ratingWords[ratingStars]}</p>
        <label className={styles.fileLabel} htmlFor="cause-v1-rating-comment">Tell other donors more · optional</label>
        <textarea id="cause-v1-rating-comment" className={styles.reportTextarea} value={ratingComment} maxLength={280}
          placeholder="Tell other donors more (optional)" onChange={event => setRatingComment(event.target.value)} />
        {ratingError && <p role="alert">{balanceMessage(locale, ratingError)}</p>}
        <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} disabled={ratingBusy || !viewer?.canRate}
          onClick={() => void reviewRating()}>{ratingBusy ? "Preparing…" : viewer ? "Review rating" : "Sign in to rate"}</button>
        <button type="button" className={`${styles.sheetButton} ${styles.sheetWide}`} onClick={() => void closeRating()}>Not now</button>
      </>}
    </CauseV1Sheet>

    <CauseV1Sheet layer={layer} open={infoType !== null} id="cause-v1-proof-info" title={infoType === "escrow" ? "Held in escrow" : "Confirmed contributions"}
      onClose={() => setInfoType(null)}>
      {infoType === "escrow" ? <p>Donations aren’t paid to the organizer at once. They wait in escrow on Stellar until the organizer uploads payout proof and eligible donors rate it. The percentage shows how much of gross donations is still held.</p>
        : <p>Confirmed contributions are donations that have settled on Stellar. A donation still on its way isn’t counted yet. The organizer fee is the part the organizer keeps for running the cause.</p>}
      <button type="button" className={`${styles.sheetButton} ${styles.sheetPrimary} ${styles.sheetWide}`} onClick={() => setInfoType(null)}>Got it</button>
    </CauseV1Sheet>

  </>;
}
