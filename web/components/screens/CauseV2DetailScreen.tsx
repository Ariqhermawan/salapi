"use client";

import Image from "next/image";
import CauseOrganizerRow from "@/components/ui/CauseOrganizerRow";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeV2ConfirmDonation, causeV2ConfirmRating, causeV2IsOrganizer, causeV2PrepareDonation,
  causeV2PrepareRating, causeV2ReadPendingOperation, causeV2ReadRatingStatus, causeV2CheckOperation } from "@/app/cause-v2-actions";
import { AppBar, Btn, Ico, IconButton, PoweredByStellar } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./CauseV2Screens.module.css";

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

export default function CauseV2DetailScreen({ contractId, campaign, place, initialTab = "Story" }: {
  contractId: string; campaign: CauseV2Campaign; place?: string; initialTab?: Tab;
}) {
  const router = useRouter();
  const back = useGoBack("/campaigns?mode=testnet");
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

  useEffect(() => {
    let cancelled = false;
    void causeV2IsOrganizer(campaign.id).then(result => { if (!cancelled) setIsOwner(result.ok && result.owner); });
    return () => { cancelled = true; };
  }, [campaign.id]);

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

  const released = campaign.stages.reduce((sum, stage) => sum + (stage.released ? BigInt(stage.grossFunded) : 0n), 0n);
  const beneficiaryLabel = `${campaign.config.beneficiary.slice(0, 7)}…${campaign.config.beneficiary.slice(-5)}`;
  const selectedStage = campaign.stages[selectedProofStage];

  return <>
    <AppBar title="Cause" leading={<IconButton ariaLabel="Back" onClick={back}>{Ico.back({ size: 19 })}</IconButton>}
      trailing={isOwner ? <Btn size="sm" kind="quiet" full={false} onClick={() => router.push(`/manage/v2-${campaign.id}/payout`)}>Manage</Btn> : undefined} />
    <main className={styles.screen}>
      <section className={styles.card}>
        <div className={styles.toolbar}><h1 className="sl-cause-title">{campaign.title}</h1><span className={styles.chip} data-tone={campaign.state === "Released" ? "success" : "active"}>{stateLabel(campaign.state)}</span></div>
        <p className={styles.intro}>{campaign.summary}</p>
        <div className={styles.stats}>
          <div className={styles.stat}><span>Raised</span><strong>{xlm(campaign.total)}</strong></div>
          <div className={styles.stat}><span>In escrow</span><strong>{xlm(campaign.escrow)}</strong><small>{xlm(released.toString())} released so far</small></div>
        </div>
        <p className={styles.balanceNote}>Payout wallet · {beneficiaryLabel}</p>
      </section>

      <CauseOrganizerRow wallet={campaign.config.creator} place={place} />

      <nav className={styles.tabs} aria-label="Cause details">
        {(["Story", "Proof"] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{value}</button>)}
      </nav>

      {tab === "Story" ? <>
        <section className={styles.card}>
          <h2>About this cause</h2>
          <p className={styles.intro}>{campaign.summary}</p>
          <p className={styles.hint}>Created {new Date(Number(BigInt(campaign.createdAt) * 1000n)).toLocaleDateString()} · {campaign.donorCount} donors</p>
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
      {campaign.state === "Funding" && <section className={styles.card}>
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
      </section>}
      {campaign.state === "Refundable" && <section className={styles.card}>
        <h2>Refunds are open</h2>
        <p className={styles.intro}>Eligible donors can claim their unreleased gross allocations, including fees. Payouts already made remain final.</p>
        <Btn kind="secondary" onClick={() => router.push(`/manage/v2-${campaign.id}/refund`)}>Review your refund</Btn>
      </section>}
      <div className={styles.powered}><PoweredByStellar /></div>
    </main>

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
        <p>Maximum network fee · {donationReview.feeStroops} stroops. Your wallet signs the Testnet donation.</p>
        {donationError && <p className={styles.error} role="alert">{donationError}</p>}
        <div className={styles.dialogActions}><Btn onClick={confirmDonation} loading={busy}>Confirm donation</Btn>
          <Btn kind="secondary" onClick={() => setDonationReview(null)} disabled={busy}>Cancel</Btn></div>
      </section>
    </div>}
  </>;
}
