"use client";

import Image from "next/image";
import { createPortal } from "react-dom";
import { BookmarkSimple, Copy, DotsThree, Flag, ShareNetwork } from "@phosphor-icons/react";
import FloatingCauseHeader, { CausePageTitle } from "@/components/ui/FloatingCauseHeader";
import CauseOrganizerRow from "@/components/ui/CauseOrganizerRow";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { Locale } from "@/lib/i18n/config";
import { useT } from "@/components/I18nProvider";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { causeV2ConfirmDonation, causeV2ConfirmRating, causeV2IsOrganizer, causeV2PrepareDonation,
  causeV2PrepareRating, causeV2ReadPendingOperation, causeV2ReadRatingStatus, causeV2CheckOperation } from "@/app/cause-v2-actions";
import { Btn, PoweredByStellar } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import { CauseV1ReportSheet, CauseV1Sheet, submitCauseV1Report } from "./CauseV1DetailScreen";
import actionStyles from "./CauseV1DetailSource.module.css";
import styles from "./CauseV2Screens.module.css";

const SAVED_KEY = "salapi.cause-v1.saved.v1";

type Tab = "Story" | "Proof";
type RatingReview = Extract<Awaited<ReturnType<typeof causeV2PrepareRating>>, { ok: true }>;
type DonationReview = Extract<Awaited<ReturnType<typeof causeV2PrepareDonation>>, { ok: true }>;
type Proof = { stageIndex: number; note: string; imageUrl: string; transactionHash: string; proofHash: string };

function xlm(stroops: string) {
  const amount = BigInt(stroops);
  const whole = amount / 10_000_000n;
  const cents = (amount % 10_000_000n) / 100_000n;
  return `${whole.toLocaleString("en-US")}.${String(cents).padStart(2, "0")} XLM`;
}

/** Date and number formats follow the chosen app language instead of the host default. */
const DATE_LOCALES = { en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const;

function createdOn(createdAt: string, locale: Locale) {
  const date = new Date(Number(BigInt(createdAt) * 1000n));
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString(DATE_LOCALES[locale], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "";
}

function donorsLabel(count: number, locale: Locale) {
  return count === 1 ? "1 donor" : `${count.toLocaleString(DATE_LOCALES[locale])} donors`;
}

function stateLabel(state: CauseV2Campaign["state"]) {
  return ({ Funding: "Funding", Scheduled: "Scheduled", AwaitingProof: "Awaiting proof", InReview: "In review",
    Approved: "Ready to claim", Refundable: "Refunds open", Released: "Paid out", Closed: "Closed",
    TestnetWaived: "Testnet waiver" } as const)[state];
}

function stageLabel(campaign: CauseV2Campaign, index: number) {
  const stage = campaign.stages[index];
  if (stage.released) return "Paid";
  if (campaign.currentStage === index && stage.proofHash) return stage.approved ? "Rated" : "In review";
  if (campaign.currentStage === index && campaign.state === "Refundable") return "Refunds open";
  if (campaign.currentStage === index && campaign.state === "AwaitingProof") return "Awaiting proof";
  if (BigInt(stage.grossFunded) === 0n) return "Not funded";
  return "Waiting";
}

export default function CauseV2DetailScreen({ contractId, campaign, display, initialTab = "Story", initialDonate = false, initialReport = false }: {
  contractId: string; campaign: CauseV2Campaign; display?: { place: string; coverSrc: string; story?: string };
  initialTab?: Tab; initialDonate?: boolean; initialReport?: boolean;
}) {
  const router = useRouter();
  const { locale } = useT();
  const back = useGoBack("/causes");
  const donateFirst = initialDonate && campaign.state === "Funding" && !campaign.paused;
  useEffect(() => {
    if (!donateFirst) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("cause-v2-donation-usd")?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [donateFirst]);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [rating, setRating] = useState<{ stageIndex: number; eligible: boolean; error?: string } | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingReview, setRatingReview] = useState<RatingReview | null>(null);
  const [ratingResult, setRatingResult] = useState<string | null>(null);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [pendingRating, setPendingRating] = useState<{ hash: string; link: string } | null>(null);
  const [donationUsd, setDonationUsd] = useState("25.00");
  const [donationReview, setDonationReview] = useState<DonationReview | null>(null);
  const [donationError, setDonationError] = useState<string | null>(null);
  const [donationResult, setDonationResult] = useState<string | null>(null);
  const [pendingDonation, setPendingDonation] = useState<{ hash: string; link: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedProofStage, setSelectedProofStage] = useState(Math.min(campaign.currentStage, campaign.stages.length - 1));
  const [proof, setProof] = useState<Proof | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [saved, setSaved] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportChecking, setReportChecking] = useState(false);
  const [reportAccessError, setReportAccessError] = useState("");
  const [copyState, setCopyState] = useState("");
  const [readMore, setReadMore] = useState(false);
  const handledInitialReport = useRef(false);
  const savedId = `v2-${campaign.id}`;
  const story = display?.story?.trim() || campaign.summary;
  const created = createdOn(campaign.createdAt, locale);
  const storyIsLong = story.length > 360;
  const storyBody = !readMore && storyIsLong ? `${story.slice(0, 360).trimEnd()}…` : story;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setLayer(document.querySelector<HTMLElement>(".sl-app-frame"));
      try {
        const raw: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
        setSaved(Array.isArray(raw) && raw.includes(savedId));
      } catch { setSaved(false); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [savedId]);

  useEffect(() => {
    let cancelled = false;
    void causeV2IsOrganizer(campaign.id).then(result => { if (!cancelled) setIsOwner(result.ok && result.owner); });
    return () => { cancelled = true; };
  }, [campaign.id]);

  const openReport = useCallback(async (returning = false) => {
    setReportChecking(true);
    setReportAccessError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error("Sign-in status could not be verified. Try opening the report again.");
      const next = new URLSearchParams(window.location.search);
      if (!auth.signedIn) {
        next.set("report", "1");
        const destination = `${window.location.pathname}?${next}`;
        const signIn = `/signin?next=${encodeURIComponent(destination)}`;
        if (returning) router.replace(signIn);
        else router.push(signIn);
        return;
      }
      setOptionsOpen(false);
      setReportOpen(true);
      next.delete("report");
      window.history.replaceState(null, "", `${window.location.pathname}${next.size ? `?${next}` : ""}`);
    } catch (error) {
      setReportAccessError(error instanceof Error ? error.message : "The report form could not be opened.");
      setOptionsOpen(true);
    } finally { setReportChecking(false); }
  }, [router]);

  useEffect(() => {
    if (!initialReport || handledInitialReport.current) return;
    handledInitialReport.current = true;
    void openReport(true);
  }, [initialReport, openReport]);

  useEffect(() => {
    let cancelled = false;
    void causeV2ReadPendingOperation(campaign.id, "donate").then(result => {
      if (!cancelled && result.ok && result.pending) setPendingDonation({ hash: result.pending.transactionHash, link: result.pending.link });
    });
    void causeV2ReadPendingOperation(campaign.id, "rate").then(result => {
      if (!cancelled && result.ok && result.pending) setPendingRating({ hash: result.pending.transactionHash, link: result.pending.link });
    });
    return () => { cancelled = true; };
  }, [campaign.id]);

  useEffect(() => {
    if (tab !== "Proof" || campaign.state !== "InReview") return;
    let cancelled = false;
    void causeV2ReadRatingStatus(campaign.id).then(result => {
      if (!cancelled) setRating({ stageIndex: campaign.currentStage, eligible: result.ok && result.eligible, error: result.ok ? undefined : result.error });
    });
    return () => { cancelled = true; };
  }, [tab, campaign.id, campaign.state, campaign.currentStage, contractId]);

  useEffect(() => {
    const stage = campaign.stages[selectedProofStage];
    if (tab !== "Proof" || !stage?.proofHash) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setProofLoading(true);
      return fetch(`/api/public/cause-campaign-v2/${campaign.id}/proof/${selectedProofStage}`, { cache: "no-store" });
    })
      .then(response => response.json()).then((value: unknown) => {
        if (cancelled) return;
        if (value && typeof value === "object" && !Array.isArray(value) && (value as Record<string, unknown>).ok === true) {
          const data = (value as Record<string, unknown>).proof as Record<string, unknown>;
          if (data && typeof data.note === "string" && typeof data.imageUrl === "string"
            && typeof data.transactionHash === "string" && typeof data.proofHash === "string")
            setProof({ stageIndex: selectedProofStage, note: data.note, imageUrl: data.imageUrl, transactionHash: data.transactionHash, proofHash: data.proofHash });
        }
      }).catch(() => undefined)
      .finally(() => { if (!cancelled) setProofLoading(false); });
    return () => { cancelled = true; };
  }, [tab, campaign.id, campaign.stages, selectedProofStage]);

  async function prepareRating() {
    setBusy(true); setRatingError(null); setRatingResult(null);
    const prepared = await causeV2PrepareRating(campaign.id, ratingStars);
    setBusy(false);
    if (!prepared.ok) { setRatingError(prepared.error); return; }
    setRatingReview(prepared);
  }

  async function confirmRating() {
    if (!ratingReview) return;
    setBusy(true); setRatingError(null);
    const result = await causeV2ConfirmRating(ratingReview.intentId);
    setBusy(false);
    if (!result.ok) {
      setRatingReview(null);
      setRatingError(result.error);
      const pending = "pending" in result && result.pending;
      const link = "link" in result && typeof result.link === "string" ? result.link
        : "hash" in result && typeof result.hash === "string" ? result.hash : "";
      if (pending && typeof result.hash === "string" && link) setPendingRating({ hash: result.hash, link });
      setRatingResult(pending ? `Still confirming on Stellar: ${link}` : null);
      return;
    }
    setRatingResult(`Your rating is on Stellar. Transaction ${result.hash.slice(0, 12)}…`);
    setRatingReview(null);
    router.refresh();
  }

  async function prepareDonation() {
    setBusy(true); setDonationError(null); setDonationResult(null);
    const prepared = await causeV2PrepareDonation(campaign.id, donationUsd);
    setBusy(false);
    if (!prepared.ok) { setDonationError(prepared.error); return; }
    setDonationReview(prepared);
  }

  async function confirmDonation() {
    if (!donationReview) return;
    setBusy(true); setDonationError(null);
    const result = await causeV2ConfirmDonation(donationReview.intentId);
    setBusy(false);
    if (!result.ok) {
      setDonationReview(null);
      setDonationError(result.error);
      const pending = "pending" in result && result.pending;
      const link = "link" in result && typeof result.link === "string" ? result.link
        : "hash" in result && typeof result.hash === "string" ? result.hash : "";
      if (pending && typeof result.hash === "string" && link) setPendingDonation({ hash: result.hash, link });
      setDonationResult(pending ? `Still confirming on Stellar: ${link}` : null);
      return;
    }
    setDonationResult(`Donation confirmed on Stellar. Transaction ${result.hash.slice(0, 12)}…`);
    setDonationReview(null);
    router.refresh();
  }

  async function checkPending(action: "donate" | "rate", hash: string) {
    setBusy(true);
    const result = await causeV2CheckOperation(hash);
    setBusy(false);
    if (!result.ok) {
      if (!("pending" in result && result.pending)) {
        if (action === "donate") { setPendingDonation(null); setDonationError(result.error); }
        else { setPendingRating(null); setRatingError(result.error); }
      }
      return;
    }
    if (action === "donate") { setPendingDonation(null); setDonationResult("Donation confirmed on Stellar."); }
    else { setPendingRating(null); setRatingResult("Your rating is on Stellar."); }
    router.refresh();
  }

  function toggleSaved() {
    const raw: unknown = (() => {
      try { return JSON.parse(localStorage.getItem(SAVED_KEY) || "[]"); } catch { return []; }
    })();
    const current = Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : [];
    const next = saved ? current.filter(value => value !== savedId) : [savedId, ...current.filter(value => value !== savedId)];
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)); } catch { /* Saved causes remain available for this visit. */ }
    setSaved(!saved);
  }

  function openShare() {
    setOptionsOpen(false);
    setCopyState("");
    setShareOpen(true);
  }

  async function copyCauseLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/cause/v2-${campaign.id}`);
      setCopyState("Copied");
    } catch { setCopyState("Couldn't copy link"); }
  }

  async function shareCause() {
    const url = `${window.location.origin}/cause/v2-${campaign.id}`;
    try {
      if (navigator.share) await navigator.share({ title: campaign.title, text: campaign.summary, url });
      else await navigator.clipboard.writeText(url);
      setCopyState("Shared");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setCopyState("Couldn't share this cause");
    }
  }

  function goDonate() {
    if (campaign.paused) return;
    document.getElementById("cause-v2-donation-usd")?.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("cause-v2-donation-usd")?.focus({ preventScroll: true });
  }

  const released = campaign.stages.reduce((sum, stage) => sum + (stage.released ? BigInt(stage.grossFunded) : 0n), 0n);
  const beneficiaryLabel = `${campaign.config.beneficiary.slice(0, 7)}…${campaign.config.beneficiary.slice(-5)}`;
  const organizerLabel = `${campaign.config.creator.slice(0, 7)}…${campaign.config.creator.slice(-5)}`;
  const selectedStage = campaign.stages[selectedProofStage];

  const donationForm = campaign.state === "Funding" && <section className={styles.card} id="donate">
    <h2>Support this cause</h2>
    <p className={styles.intro}>Your donation is split between escrow, the platform and the organizer fee shown for this cause.</p>
    <label className={styles.fieldLabel} htmlFor="cause-v2-donation-usd">Donation amount (USD)</label>
    <input id="cause-v2-donation-usd" className={styles.textInput} type="number" min="1" step="0.01"
      inputMode="decimal" value={donationUsd} onChange={event => setDonationUsd(event.target.value)} />
    <div className={styles.buttonStack}><Btn onClick={prepareDonation} loading={busy} disabled={!!pendingDonation}>Review donation</Btn></div>
    {pendingDonation && <p className={styles.notice} role="status">A donation is still confirming. Check its status before submitting another.{" "}
      <button type="button" disabled={busy} onClick={() => void checkPending("donate", pendingDonation.hash)}>Check transaction</button>{" "}
      <a href={pendingDonation.link} target="_blank" rel="noreferrer">View Stellar transaction</a></p>}
    {donationResult && <p className={styles.notice} role="status">{donationResult}</p>}
    {donationError && <p className={styles.error} role="alert">{donationError}</p>}
  </section>;

  return <>
    <main className={styles.screen}>
      <FloatingCauseHeader title={campaign.title} onBack={back} overlay={!donateFirst && Boolean(display?.coverSrc)}
        trailing={isOwner ? <Btn size="sm" kind="quiet" full={false} onClick={() => router.push(`/manage/v2-${campaign.id}/payout`)}>Manage</Btn>
          : <button type="button" className={styles.optionsButton} aria-label="Cause options" aria-haspopup="dialog"
            aria-busy={reportChecking} onClick={() => setOptionsOpen(true)}><DotsThree size={22} aria-hidden="true" /></button>} />
      {donateFirst && <CausePageTitle title={campaign.title} />}
      {donateFirst && donationForm}
      {!donateFirst && display?.coverSrc && <div className={styles.causeCover}>
        <Image src={display.coverSrc} alt="" fill priority unoptimized sizes="100vw" />
      </div>}
      <section className={styles.card}>
        <div className={styles.toolbar}>{!donateFirst && <CausePageTitle title={campaign.title} />}<span className={styles.chip} data-tone={campaign.state === "Released" ? "success" : "active"}>{stateLabel(campaign.state)}</span></div>
        <p className={styles.intro}>{campaign.summary}</p>
        <div className={styles.stats}>
          <div className={styles.stat}><span>Raised</span><strong>{xlm(campaign.total)}</strong></div>
          <div className={styles.stat}><span>In escrow</span><strong>{xlm(campaign.escrow)}</strong><small>{xlm(released.toString())} released so far</small></div>
        </div>
        <p className={styles.balanceNote}>Payout wallet · {beneficiaryLabel}</p>
      </section>

      <CauseOrganizerRow wallet={campaign.config.creator} place={display?.place} />

      <nav className={styles.tabs} aria-label="Cause details">
        {(["Story", "Proof"] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{value}</button>)}
      </nav>

      {tab === "Story" ? <>
        <section className={`${styles.card} ${styles.story}`}>
          <h2>Story</h2>
          {campaign.summary && campaign.summary !== story && <p className={styles.storySummary}>{campaign.summary}</p>}
          <p className={styles.storyBody}>{storyBody}</p>
          {storyIsLong && <button type="button" className={styles.storyLink} onClick={() => setReadMore(value => !value)}>{readMore ? "Read less" : "Read more"}</button>}
          <p className={styles.hint}>{created && `Created ${created} · `}{donorsLabel(campaign.donorCount, locale)}</p>
        </section>
        {campaign.config.recurring && <section className={styles.card}>
          <h2>Payout stages</h2>
          <p className={styles.intro}>Funds leave escrow one stage at a time, after proof is rated by three distinct stage donors.</p>
          <ol className={styles.stageList}>{campaign.stages.map((stage, index) => <li key={index} className={styles.stageRow} data-current={campaign.currentStage === index}>
            <span className={styles.number}>{index + 1}</span><span className={styles.stageCopy}><strong>{stage.title}</strong>
              <small>{xlm(stage.grossFunded)} · {stage.ratingsCount} of 3 ratings</small></span>
            <span className={styles.chip} data-tone={stage.released ? "success" : campaign.currentStage === index ? "active" : undefined}>{stageLabel(campaign, index)}</span>
          </li>)}</ol>
        </section>}
      </> : <>
        <section className={styles.card}>
          <h2>{campaign.config.recurring ? "Payout stages" : "Payout proof"}</h2>
          <p className={styles.intro}>Three distinct donors who contributed to a stage can rate its proof. There is no average score requirement.</p>
          <ol className={styles.stageList}>{campaign.stages.map((stage, index) => <li key={index}>
            <button className={styles.stageRow} type="button" data-current={selectedProofStage === index}
              onClick={() => setSelectedProofStage(index)} aria-label={`View proof for stage ${index + 1}`}>
              <span className={styles.number}>{index + 1}</span><span className={styles.stageCopy}><strong>{stage.title}</strong>
                <small>{xlm(stage.grossFunded)} · {stage.ratingsCount} of 3 ratings</small></span>
              <span className={styles.chip} data-tone={stage.released ? "success" : campaign.currentStage === index ? "active" : undefined}>{stageLabel(campaign, index)}</span>
            </button>
          </li>)}</ol>
          {selectedStage?.proofHash ? <div className={styles.proof}>
            {proofLoading ? <p className={styles.hint}>Loading proof…</p> : proof ? <>
              {proof.stageIndex !== selectedProofStage ? <p className={styles.hint}>Loading proof…</p> : <>
              <Image src={proof.imageUrl} width={760} height={520} unoptimized alt="Organizer's receipt proof" />
              <p className={styles.proofNote}>{proof.note}</p>
              <span className={styles.hash}>Proof hash · {proof.proofHash}</span>
              <span className={styles.hash}>Stellar transaction · {proof.transactionHash}</span>
              </>}
            </> : <p className={styles.hint}>Proof is anchored on Stellar and its public image is syncing.</p>}
          </div> : <p className={styles.empty}>No proof has been submitted for this stage.</p>}
        </section>
        {campaign.state === "InReview" && selectedProofStage === campaign.currentStage && <section className={styles.card}>
          <h2>Rate this proof</h2>
          <p className={styles.intro}>Only donors with an allocation in this stage can rate. Three ratings open the organizer’s claim.</p>
          {rating?.stageIndex === campaign.currentStage && rating.eligible ? <>
            <div className={styles.stars} role="group" aria-label="Rate proof from 1 to 5">
              {[1,2,3,4,5].map(value => <button key={value} type="button" aria-label={`${value} stars`} aria-pressed={ratingStars === value}
                onClick={() => setRatingStars(value)}>{value <= ratingStars ? "★" : "☆"}</button>)}
            </div>
            <Btn onClick={prepareRating} loading={busy} disabled={!!pendingRating}>Review rating</Btn>
          </> : <p className={styles.hint}>{rating?.stageIndex === campaign.currentStage ? rating.error : "Checking whether this wallet gave to this stage…"}</p>}
          {pendingRating && <p className={styles.notice} role="status">Your rating is still confirming. Check its status before rating again.{" "}
            <button type="button" disabled={busy} onClick={() => void checkPending("rate", pendingRating.hash)}>Check transaction</button>{" "}
            <a href={pendingRating.link} target="_blank" rel="noreferrer">View Stellar transaction</a></p>}
          {ratingResult && <p className={styles.notice} role="status">{ratingResult}</p>}
          {ratingError && <p className={styles.error} role="alert">{ratingError}</p>}
        </section>}
      </>}
      {!donateFirst && donationForm}
      {campaign.state === "Refundable" && <section className={styles.card}>
        <h2>Refunds are open</h2>
        <p className={styles.intro}>Eligible donors can claim their unreleased gross allocations, including fees. Payouts already made remain final.</p>
        <Btn kind="secondary" onClick={() => router.push(`/manage/v2-${campaign.id}/refund`)}>Review your refund</Btn>
      </section>}
      <div className={styles.powered}><PoweredByStellar /></div>
    </main>

    {layer && createPortal(<div className={actionStyles.actionBar} data-closed={campaign.state !== "Funding" || undefined}>
      <button type="button" className={actionStyles.actionButton} aria-label={saved ? "Remove from saved causes" : "Save this cause"}
        aria-pressed={saved} onClick={toggleSaved}><BookmarkSimple size={20} weight={saved ? "fill" : "regular"} /></button>
      <button type="button" className={actionStyles.actionButton} onClick={openShare}>Share</button>
      {campaign.state === "Funding" && <button type="button" className={`${actionStyles.actionButton} ${actionStyles.actionPrimary}`}
        disabled={campaign.paused} aria-disabled={campaign.paused || undefined} onClick={goDonate}>Donate<span aria-hidden="true">›</span></button>}
      {campaign.paused && campaign.state === "Funding" && <p className={actionStyles.actionHint}>Donations are paused.</p>}
    </div>, layer)}

    <CauseV1Sheet layer={layer} open={optionsOpen} id="cause-v2-options" title="Cause options" onClose={() => setOptionsOpen(false)}>
      <section className={styles.optionsList}>
        {isOwner && <button type="button" className={styles.optionRow} onClick={() => router.push(`/manage/v2-${campaign.id}/payout`)}>
          <span>Manage cause</span><small>Open your organizer controls.</small>
        </button>}
        <button type="button" className={styles.optionRow} onClick={openShare}><ShareNetwork size={20} aria-hidden="true" /><span>Share</span></button>
        <button type="button" className={styles.optionRow} onClick={() => { setOptionsOpen(false); toggleSaved(); }}>
          <BookmarkSimple size={20} weight={saved ? "fill" : "regular"} aria-hidden="true" /><span>{saved ? "Remove from saved" : "Save this cause"}</span>
        </button>
        {!isOwner && <button type="button" className={styles.optionRow} aria-busy={reportChecking} disabled={reportChecking} onClick={() => void openReport()}>
          <Flag size={20} aria-hidden="true" /><span>Report this cause</span>
        </button>}
      </section>
      {reportAccessError && <p className={styles.reportError} role="status">{reportAccessError}</p>}
    </CauseV1Sheet>

    <CauseV1Sheet layer={layer} open={shareOpen} id="cause-v2-share" title="Share" onClose={() => setShareOpen(false)}>
      <div className={styles.shareCard}>
        <div className={styles.shareCover}>{display?.coverSrc && <Image src={display.coverSrc} fill sizes="100vw" alt="" unoptimized />}</div>
        <div className={styles.shareCopy}><small>Organized by {organizerLabel}</small><strong>{campaign.title}</strong><p>{story}</p></div>
      </div>
      <div className={styles.shareActions}>
        <button type="button" className={styles.shareButton} onClick={() => void shareCause()}><ShareNetwork size={18} aria-hidden="true" />Share</button>
        <button type="button" className={styles.shareButton} onClick={() => void copyCauseLink()}><Copy size={18} aria-hidden="true" />Copy link</button>
      </div>
      <p className={styles.hint} aria-live="polite">{copyState}</p>
    </CauseV1Sheet>

    <CauseV1ReportSheet layer={layer} open={reportOpen} causeId={savedId} name={campaign.title}
      onClose={() => setReportOpen(false)} onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} />

    {ratingReview && <div className={styles.overlay} role="presentation">
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="cause-v2-rate-title">
        <h2 id="cause-v2-rate-title">Review your rating</h2>
        <p>Stage {ratingReview.stageIndex + 1} · {ratingReview.stars} of 5 stars. Your wallet signs this Testnet transaction.</p>
        <p>Maximum network fee · {ratingReview.feeStroops} stroops</p>
        {ratingError && <p className={styles.error} role="alert">{ratingError}</p>}
        <div className={styles.dialogActions}><Btn onClick={confirmRating} loading={busy}>Confirm rating</Btn>
          <Btn kind="secondary" onClick={() => setRatingReview(null)} disabled={busy}>Cancel</Btn></div>
      </section>
    </div>}
    {donationReview && <div className={styles.overlay} role="presentation">
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="cause-v2-donate-title">
        <h2 id="cause-v2-donate-title">Review your donation</h2>
        <p>Donation · ${donationReview.amountUsd} USD · {donationReview.amountStroops} XLM stroops gross.</p>
        <p>Cause receives · {donationReview.netStroops} stroops after fees.</p>
        <p>Vault fee · {donationReview.vaultFeeStroops} · Salapi fee · {donationReview.salapiFeeStroops} · Organizer · {donationReview.organizerFeeStroops}.</p>
        <p>The Vault’s 1% fee is included in the amount entered, not added on top. It remains refundable in Cause escrow until an approved payout stage is released.</p>
        <p>Maximum network fee · {donationReview.feeStroops} stroops. Your wallet signs the Testnet donation.</p>
        {donationError && <p className={styles.error} role="alert">{donationError}</p>}
        <div className={styles.dialogActions}><Btn onClick={confirmDonation} loading={busy}>Confirm donation</Btn>
          <Btn kind="secondary" onClick={() => setDonationReview(null)} disabled={busy}>Cancel</Btn></div>
      </section>
    </div>}
  </>;
}
