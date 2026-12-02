"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck, SlidersHorizontal } from "@phosphor-icons/react";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { AppBar, Btn, Ico, IconButton, PoweredByStellar } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import { causeV1ProgressPercent } from "@/lib/cause-v1-detail";
import { causeV2CheckManageAction, causeV2CheckOperation, causeV2ConfirmManageAction, causeV2ConfirmProof,
  causeV2ConfirmRefund, causeV2ConfirmRelease, causeV2PendingManageAction, causeV2PrepareManageAction,
  causeV2PrepareProof, causeV2PrepareRefund, causeV2PrepareRelease, causeV2ReadPendingOperation, causeV2ReadPayout } from "@/app/cause-v2-actions";
import styles from "./CauseV2Screens.module.css";
import manage from "./PrototypeManageScreen.module.css";

export type Section = "hub" | "payout" | "proof" | "claim" | "refund" | "settings";
type ManageAction = "pause" | "unlist" | "end";
type PayoutView = Extract<Awaited<ReturnType<typeof causeV2ReadPayout>>, { ok: true }>;
type ProofReview = Extract<Awaited<ReturnType<typeof causeV2PrepareProof>>, { ok: true }>;
type ReleaseReview = Extract<Awaited<ReturnType<typeof causeV2PrepareRelease>>, { ok: true }>;
type RefundReview = Extract<Awaited<ReturnType<typeof causeV2PrepareRefund>>, { ok: true }>;
type Review = { kind: "proof"; value: ProofReview } | { kind: "release"; value: ReleaseReview } | { kind: "refund"; value: RefundReview };
type Receipt = { hash: string; link: string; pending?: boolean; message: string };
type Proof = { stageIndex: number; note: string; imageUrl: string; transactionHash: string; proofHash: string };

function xlm(stroops: string) {
  const amount = BigInt(stroops);
  const whole = amount / 10_000_000n;
  const cents = (amount % 10_000_000n) / 100_000n;
  return `${whole.toLocaleString("en-US")}.${String(cents).padStart(2, "0")} XLM`;
}

function dateLabel(seconds: string | null | undefined) {
  if (!seconds) return "Not set";
  const date = new Date(Number(BigInt(seconds) * 1000n));
  return Number.isNaN(date.valueOf()) ? "Not set" : date.toLocaleString();
}

function label(campaign: CauseV2Campaign, index: number) {
  const stage = campaign.stages[index];
  if (stage.released) return "Paid";
  if (campaign.currentStage === index && campaign.state === "Refundable") return "Refunds open";
  if (campaign.currentStage === index && stage.approved) return "Rated";
  if (campaign.currentStage === index && stage.proofHash) return "In review";
  if (campaign.currentStage === index && campaign.state === "AwaitingProof") return "Awaiting proof";
  if (BigInt(stage.grossFunded) > 0n) return "Waiting";
  return "Not funded";
}

/** Where the cause stands, in one phrase, as the prototype's Manage hub shows it. */
function standing(campaign: CauseV2Campaign) {
  if (campaign.state === "TestnetWaived") return "Released";
  if (campaign.state === "AwaitingProof") return "Awaiting proof";
  if (campaign.state === "InReview") return "In review";
  if (campaign.state === "Approved") return "Proof approved";
  if (campaign.state !== "Funding") return campaign.state;
  if (campaign.paused) return "Paused";
  return campaign.unlisted ? "Hidden from search" : "Live";
}

export default function CauseV2ManageScreen({ campaign: initialCampaign, section = "payout" }: {
  campaign: CauseV2Campaign; section?: Section;
}) {
  const router = useRouter();
  const hubPath = `/manage/v2-${initialCampaign.id}`;
  const back = useGoBack(section === "hub" ? "/manage" : section === "payout" || section === "settings"
    ? hubPath : `${hubPath}/payout`);
  const fileRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<PayoutView | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [testnetWaiverOptIn, setTestnetWaiverOptIn] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<ManageAction | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [notice, setNotice] = useState("");
  const [pendingHash, setPendingHash] = useState("");
  const [pendingLink, setPendingLink] = useState("");
  const [pendingError, setPendingError] = useState("");

  const campaign = view?.campaign ?? initialCampaign;
  const currentStage = campaign.stages[campaign.currentStage];
  const stageName = currentStage ? `Stage ${campaign.currentStage + 1} of ${campaign.stages.length}` : "Payout complete";

  async function refreshView() {
    const result = await causeV2ReadPayout(campaign.id);
    if (result.ok) setView(result);
    else setError(result.error);
  }

  useEffect(() => {
    let cancelled = false;
    void causeV2ReadPayout(initialCampaign.id).then(result => { if (!cancelled && result.ok) setView(result); });
    return () => { cancelled = true; };
  }, [initialCampaign.id]);
  useEffect(() => {
    const action = section === "proof" ? "submit_proof" : section === "claim" ? "release" : section === "refund" ? "refund" : null;
    if (!action) return;
    let cancelled = false;
    void causeV2ReadPendingOperation(initialCampaign.id, action).then(result => {
      if (!cancelled && result.ok && result.pending) setReceipt({ hash: result.pending.transactionHash,
        link: result.pending.link, pending: true, message: "This transaction may still be confirming. Check its status before trying again." });
    });
    return () => { cancelled = true; };
  }, [initialCampaign.id, section]);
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
      return fetch(`/api/public/cause-campaign-v2/${campaign.id}/proof/${stageIndex}`, { cache: "no-store" });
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
  }, [campaign.id, campaign.stages, campaign.currentStage, section]);

  // A settings transaction left in flight blocks a second submission until its ledger result is read back.
  useEffect(() => {
    if (section !== "settings" || !view?.owner) return;
    let cancelled = false;
    void causeV2PendingManageAction(initialCampaign.id).then(result => {
      if (cancelled) return;
      if (result.ok && result.pending) { setPendingHash(result.pending.transactionHash); setPendingLink(result.link); }
      else if (!result.ok) setPendingError(result.error);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [initialCampaign.id, section, view?.owner]);

  useEffect(() => {
    if (!pendingHash) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const result = await causeV2CheckManageAction(pendingHash).catch(() => null);
      if (cancelled) return;
      if (!result) {
        setPendingError("Transaction status is temporarily unavailable. Do not submit again.");
        timer = setTimeout(() => void check(), 5000);
        return;
      }
      if (result.ok || "failed" in result && result.failed) {
        setPendingHash(""); setPendingLink(""); setPendingError("");
        if (!result.ok) setError(result.error);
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

  const pageTitle = section === "hub" ? "Manage cause" : section === "proof" ? "Upload proof"
    : section === "claim" ? "Claim your benefit" : section === "refund" ? "Claim a refund"
      : section === "settings" ? "Settings" : "Payout";
  const organizerShell = section === "hub" || section === "settings";
  const currentProofOpen = campaign.state === "AwaitingProof" && !currentStage?.proofHash;
  const released = campaign.stages.reduce((sum, stage) => sum + (stage.released ? BigInt(stage.grossFunded) : 0n), 0n);

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!chosen) return;
    if (chosen.size > 10 * 1024 * 1024) { setError("Proof photos must be 10 MB or smaller."); return; }
    if (localPhoto) URL.revokeObjectURL(localPhoto);
    setFile(chosen);
    setLocalPhoto(URL.createObjectURL(chosen));
    setError(null);
  }

  async function prepareProof() {
    if (!file) { setError("Add a receipt photo first."); return; }
    setLoading(true); setError(null); setReceipt(null);
    const result = await causeV2PrepareProof(campaign.id, note, file);
    setLoading(false);
    if (!result.ok) { setError(result.error); return; }
    setReview({ kind: "proof", value: result });
  }

  async function prepareRelease() {
    setLoading(true); setError(null); setReceipt(null);
    const result = await causeV2PrepareRelease(campaign.id, testnetWaiverOptIn);
    setLoading(false);
    if (!result.ok) { setError(result.error); return; }
    setReview({ kind: "release", value: result });
  }

  async function prepareRefund() {
    setLoading(true); setError(null); setReceipt(null);
    const result = await causeV2PrepareRefund(campaign.id);
    setLoading(false);
    if (!result.ok) { setError(result.error); return; }
    setReview({ kind: "refund", value: result });
  }

  /** Prepare -> Confirm -> Reconcile for one organizer setting. A saved hash is never resubmitted. */
  async function perform(action: ManageAction, value: boolean | null) {
    if (busyAction || pendingHash) return;
    setBusyAction(action); setError(null); setNotice(""); setPendingError("");
    try {
      const prepared = await causeV2PrepareManageAction(campaign.id, action, value);
      if (!prepared.ok) { setError(prepared.error); return; }
      const submitted = await causeV2ConfirmManageAction(prepared.intentId, action);
      if (submitted.ok) {
        setNotice(action === "pause" ? value ? "Donations are off" : "Donations are on"
          : action === "unlist" ? value ? "Hidden from search" : "Showing in search" : "Cause ended");
        await refreshView(); router.refresh(); return;
      }
      if ("hash" in submitted && submitted.hash) {
        setPendingHash(submitted.hash); setPendingLink(submitted.link); setPendingError(submitted.error); return;
      }
      setError(submitted.error);
    } catch {
      const unresolved = await causeV2PendingManageAction(campaign.id).catch(() => null);
      if (unresolved?.ok && unresolved.pending) {
        setPendingHash(unresolved.pending.transactionHash); setPendingLink(unresolved.link);
        setPendingError("The confirmation response was interrupted. Checking the saved transaction.");
      } else setError("The cause setting could not be confirmed. Check settings before trying again.");
    } finally { setBusyAction(null); setConfirmEnd(false); }
  }

  async function share() {
    const url = `${window.location.origin}/cause/v2-${campaign.id}`;
    try {
      if (navigator.share) await navigator.share({ title: campaign.title, url });
      else await navigator.clipboard.writeText(url);
    } catch { /* The share sheet can be dismissed. */ }
  }

  async function confirm() {
    if (!review) return;
    setLoading(true); setError(null);
    const result = review.kind === "proof" ? await causeV2ConfirmProof(review.value.intentId)
      : review.kind === "release" ? await causeV2ConfirmRelease(review.value.intentId)
        : await causeV2ConfirmRefund(review.value.intentId);
    setLoading(false);
    if (!result.ok) {
      const hash = "hash" in result && typeof result.hash === "string" ? result.hash : "";
      const link = "link" in result && typeof result.link === "string" ? result.link
        : hash ? `https://stellar.expert/explorer/testnet/tx/${hash}` : "";
      const pending = "pending" in result && result.pending === true;
      setReceipt({ hash, link, pending, message: pending
        ? "The transaction may still be confirming. Check its on-chain status before trying again."
        : result.error });
      return;
    }
    setReceipt({ hash: result.hash, link: result.link, message: "Confirmed on Stellar." });
    if (review.kind === "release") setTestnetWaiverOptIn(false);
    setReview(null);
    await refreshView();
    router.refresh();
  }

  async function checkReceipt() {
    if (!receipt?.hash) return;
    setLoading(true); setError(null);
    const result = await causeV2CheckOperation(receipt.hash);
    setLoading(false);
    if (!result.ok) {
      setReceipt({ ...receipt, pending: "pending" in result && result.pending === true, message: result.error });
      return;
    }
    setReceipt({ hash: result.hash, link: result.link, message: "Confirmed on Stellar." });
    setReview(null);
    await refreshView();
    router.refresh();
  }

  const goalPercent = causeV1ProgressPercent(campaign.netTotal, campaign.goal);
  // Only rows backed by a working Cause v2 screen are listed. Edit, Updates and
  // Donations are deliberately absent until their data path exists.
  const hubRows = [
    { title: "Payout", sub: "Proof, review and release", icon: ShieldCheck, path: "payout" },
    ...(view?.owner ? [{ title: "Settings", sub: "Turn donations off or end the cause", icon: SlidersHorizontal, path: "settings" }] : []),
  ];
  const inEscrow = xlm(campaign.escrow);
  const benefit = xlm(campaign.stages.reduce((sum, stage) => sum + BigInt(stage.organizerFee), 0n).toString());
  const reviewAmount = review?.kind === "release" ? xlm(review.value.amountStroops)
    : review?.kind === "refund" ? xlm(review.value.amountStroops) : null;
  const reviewFee = review?.kind === "proof" ? review.value.feeStroops
    : review?.kind === "release" ? review.value.feeStroops : review?.kind === "refund" ? review.value.feeStroops : "0";

  return <>
    <AppBar title={pageTitle} leading={<IconButton ariaLabel="Back" onClick={back}>{Ico.back({ size: 19 })}</IconButton>} />
    <main className={organizerShell ? manage.screen : styles.screen}>
      {section === "hub" && <>
        <section className={manage.card}>
          <h1 className="sl-cause-title">{campaign.title}</h1>
          <p className={manage.live}>{standing(campaign)}</p>
          <div className={manage.goalLine}><strong>Goal</strong><strong>{xlm(campaign.goal)}</strong></div>
          <div className={manage.progress}><span style={{ width: `${goalPercent}%` }} /></div>
          <p className={manage.progressLabel}>{goalPercent.toFixed(2)}% of goal · {xlm(campaign.netTotal)} raised</p>
        </section>
        <div className={manage.share}><Btn onClick={() => void share()}>Share</Btn></div>
        <section className={manage.rows} aria-label="Cause management">
          {hubRows.map(({ title, sub, icon: Icon, path }) => <button key={path} type="button"
            onClick={() => router.push(`${hubPath}/${path}`)}>
            <span className={manage.rowIcon}><Icon size={19} weight="regular" /></span>
            <span className={manage.rowCopy}><strong>{title}</strong><small>{sub}</small></span>
            <ArrowRight size={18} className={manage.arrow} />
          </button>)}
        </section>
        {error && <p className={manage.reason} role="alert">{error}</p>}
      </>}

      {section === "settings" && <>
        <section className={manage.card}>
          <h2>Cause settings</h2>
          <button type="button" className={manage.settingRow} role="switch" aria-checked={!campaign.paused}
            disabled={!view?.owner || !!busyAction || !!pendingHash || campaign.state !== "Funding"}
            onClick={() => void perform("pause", !campaign.paused)}>
            <span><strong>Accept donations</strong><small>Donors can give to this cause.</small></span>
            <span className={manage.toggle} data-on={!campaign.paused} />
          </button>
          <button type="button" className={manage.settingRow} role="switch" aria-checked={!campaign.unlisted}
            disabled={!view?.owner || !!busyAction || !!pendingHash || campaign.state === "Released" || campaign.state === "Closed"}
            onClick={() => void perform("unlist", !campaign.unlisted)}>
            <span><strong>Appear in search</strong><small>The cause appears in lists and search.</small></span>
            <span className={manage.toggle} data-on={!campaign.unlisted} />
          </button>
          {view && !view.owner && <p className={manage.reason} role="status">Only this cause&apos;s organizer can change these settings.</p>}
          {error && <p className={manage.reason} role="alert">{error}</p>}
          {notice && <p className={manage.reason} role="status">{notice}</p>}
          {!pendingHash && pendingError && <p className={manage.reason} role="alert">{pendingError}</p>}
          {pendingHash && <p className={manage.reason} role="status">{pendingError || "Cause setting is being confirmed."} Do not submit again. {pendingLink && <a href={pendingLink} target="_blank" rel="noreferrer">Check transaction</a>}</p>}
        </section>
        <h2 className={manage.sectionHeading}>End this cause</h2>
        <p className={manage.reason} style={{ margin: "4px 14px 0" }}>{campaign.state === "Funding"
          ? "Ending stops all donations for good. To pause, turn off Accept donations."
          : "This cause is no longer taking donations. Money in escrow still follows the payout steps."}</p>
        {campaign.state === "Funding" && <div className={manage.share} style={{ paddingTop: 12 }}>
          <Btn kind="danger" disabled={!view?.owner || !!busyAction || !!pendingHash} onClick={() => setConfirmEnd(true)}>End this cause</Btn>
        </div>}
      </>}

      {section === "payout" && <>
        <section className={styles.card}>
          <h1 className="sl-cause-title">{campaign.title}</h1>
          <div className={styles.stats}>
            <div className={styles.stat}><span>Raised</span><strong>{xlm(campaign.total)}</strong></div>
            <div className={styles.stat}><span>Your benefit</span><strong>{benefit}</strong><small>{campaign.config.organizerFeeBps / 100}% of eligible donations</small></div>
          </div>
          <p className={styles.balanceNote}>{xlm(released.toString())} released so far · {inEscrow} in escrow</p>
        </section>
        {campaign.config.recurring && <section className={styles.card}>
          <h2>Payout stages</h2>
          <p className={styles.intro}>Funds leave escrow one stage at a time, after three distinct donors rate its proof.</p>
          <ol className={styles.stageList}>{campaign.stages.map((stage, index) => <li key={index} className={styles.stageRow} data-current={campaign.currentStage === index}>
            <span className={styles.number}>{index + 1}</span><span className={styles.stageCopy}><strong>{stage.title}</strong>
              <small>{xlm(stage.grossFunded)} · {stage.ratingsCount} of 3 ratings</small></span>
            <span className={styles.chip} data-tone={stage.released ? "success" : campaign.currentStage === index ? "active" : undefined}>{label(campaign,index)}</span>
          </li>)}</ol>
        </section>}
        <section className={styles.card}>
          <h2>{currentStage ? `${stageName} · ${currentStage.title}` : "Payout steps"}</h2>
          <p className={styles.intro}>{currentStage ? `${xlm(currentStage.grossFunded)} remains in escrow for this stage.` : "No payout stage remains."}</p>
          <ol className={styles.steps}>
            <li className={styles.step}><span className={styles.stepCopy}><strong>Proof uploaded</strong><small>Organizer uploads a receipt within 7 days of stage eligibility.</small></span>
              <span className={styles.chip} data-tone={currentStage?.proofHash ? "success" : "undefined"}>{currentStage?.proofHash ? "Done" : "Waiting"}</span></li>
            <li className={styles.step}><span className={styles.stepCopy}><strong>Donor ratings</strong><small>Three distinct donors have 7 days from upload.</small></span>
              <span className={styles.chip} data-tone={currentStage?.approved ? "success" : campaign.state === "InReview" ? "active" : undefined}>{currentStage?.approved ? "3 of 3" : `${currentStage?.ratingsCount ?? 0} of 3`}</span></li>
            <li className={styles.step}><span className={styles.stepCopy}><strong>Benefit claimed</strong><small>Claim after approval and Sumsub verification, or an explicit Testnet-only waiver.</small></span>
              <span className={styles.chip} data-tone={currentStage?.released ? "success" : undefined}>{currentStage?.released ? "Paid" : "Waiting"}</span></li>
          </ol>
          {view?.owner && currentStage && campaign.state !== "Released" && <section className={styles.identity}>
            <div className={styles.identityHead}>Identity check (KYC)
              <span className={styles.chip} data-tone={view.kycApproved || view.testnetKycWaivedAt ? "success" : undefined}>
                {view.kycApproved ? "Sumsub approved" : view.testnetKycWaivedAt ? "Testnet waiver" : "Not verified"}</span>
            </div>
            <p className={styles.hint}>{view.kycApproved
              ? view.kycMarkedAt ? `Sumsub Sandbox pass recorded on Stellar at ${dateLabel(view.kycMarkedAt)}.`
                : "Sumsub Sandbox approved this payout wallet. Its pass will be recorded on Stellar before claim."
              : view.testnetKycWaivedAt ? `Testnet-only waiver recorded on Stellar at ${dateLabel(view.testnetKycWaivedAt)}. This is not a Sumsub approval.`
                : "Pass Sumsub verification before claiming. Without an on-time pass or Testnet waiver, donors can refund after 30 days from approval."}</p>
            {!view.kycApproved && <Btn kind="secondary" size="md" onClick={() => router.push(`/you/kyc-tier?returnTo=${encodeURIComponent(`/manage/v2-${campaign.id}/claim`)}`)}>Verify identity</Btn>}
          </section>}
          <div className={styles.buttonStack}>
            {view?.owner && currentProofOpen && <Btn kind="secondary" onClick={() => router.push(`/manage/v2-${campaign.id}/proof`)}>Upload proof</Btn>}
            {view?.owner && (campaign.state === "Approved" || campaign.state === "TestnetWaived") && <Btn onClick={() => router.push(`/manage/v2-${campaign.id}/claim`)}>Claim {currentStage?.title ?? "payout"}</Btn>}
            {campaign.state === "Refundable" && <Btn kind="secondary" onClick={() => router.push(`/manage/v2-${campaign.id}/refund`)}>Claim a refund</Btn>}
            {campaign.state === "InReview" && <p className={styles.notice}>Waiting for donor ratings · {currentStage?.ratingsCount ?? 0} of 3. Donors have 7 days after proof upload.</p>}
          </div>
        </section>
        {currentStage?.proofHash && <section className={styles.card}>
          <div className={styles.toolbar}><h2>Proof of delivery</h2><span className={styles.chip} data-tone={currentStage.approved ? "success" : "active"}>{currentStage.approved ? "Rated" : "In review"}</span></div>
          {proofLoading ? <p className={styles.hint}>Loading proof…</p> : proof?.stageIndex === campaign.currentStage ? <div className={styles.proof}>
            <Image src={proof.imageUrl} width={760} height={520} unoptimized alt="Organizer's receipt proof" />
            <p className={styles.proofNote}>{proof.note}</p><span className={styles.hash}>Ledger proof · {proof.proofHash}</span>
            <span className={styles.hash}>Transaction · {proof.transactionHash}</span>
          </div> : <p className={styles.hint}>Proof is anchored on Stellar and its public evidence is syncing.</p>}
        </section>}
      </>}

      {section === "proof" && <section className={styles.card}>
        {currentStage && <div className={styles.notice}><strong>{stageName} · {currentStage.title}</strong><br />{xlm(currentStage.grossFunded)} · due {dateLabel(currentStage.dueDate)}</div>}
        <label className={styles.fieldLabel} htmlFor="cause-v2-receipt">Receipt photo</label>
        <input ref={fileRef} id="cause-v2-receipt" className={styles.fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
        <button type="button" className={styles.photo} onClick={() => fileRef.current?.click()}>
          {localPhoto ? <Image src={localPhoto} width={760} height={520} unoptimized alt="Receipt photo preview" /> : "Add a receipt photo"}
        </button>
        {file && <p className={styles.hint}>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
        <label className={styles.fieldLabel} htmlFor="cause-v2-note">What the money paid for</label>
        <textarea id="cause-v2-note" className={styles.textarea} maxLength={200} value={note} onChange={event => setNote(event.target.value)}
          placeholder="Clinic receipts for sessions 1 to 4" />
        <p className={styles.hint}>Donors can see the photo and note after the proof hash is confirmed on Stellar.</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.buttonStack}><Btn onClick={prepareProof} loading={loading} disabled={!file || !note.trim() || !view?.owner || !currentProofOpen}>Review proof submission</Btn>
          {!view?.owner && <p className={styles.hint}>Only this cause&apos;s organizer can upload proof.</p>}
          {view?.owner && !currentProofOpen && <p className={styles.hint}>Proof upload is not open for this payout stage.</p>}
          <p className={styles.hint}>{xlm(campaign.escrow)} stays in escrow until the proof is rated and claimed.</p></div>
      </section>}

      {section === "claim" && <section className={styles.card}>
        <h2>Claim stage payout</h2>
        {currentStage ? <>
          <p className={styles.intro}>Review the current stage&apos;s approved proof and the destination before signing.</p>
          <dl className={styles.steps}>
            <div className={styles.step}><dt>Cause</dt><dd>{campaign.title}</dd></div>
            <div className={styles.step}><dt>Stage</dt><dd>{stageName} · {currentStage.title}</dd></div>
            <div className={styles.step}><dt>Raised</dt><dd>{xlm(campaign.total)}</dd></div>
            <div className={styles.step}><dt>In escrow</dt><dd>{xlm(campaign.escrow)}</dd></div>
            <div className={styles.step}><dt>Stage allocation · gross</dt><dd>{xlm(currentStage.grossFunded)}</dd></div>
            <div className={styles.step}><dt>Donor ratings</dt><dd>{currentStage.ratingsCount} of 3</dd></div>
            <div className={styles.step}><dt>Goes to</dt><dd>{campaign.config.beneficiary.slice(0, 7)}…{campaign.config.beneficiary.slice(-5)}</dd></div>
          </dl>
          <p className={styles.notice}>Gross allocation includes the organizer and service fee shares. The contract transfers the beneficiary amount and the fixed fee destinations atomically.</p>
          {!view?.kycApproved && <p className={styles.notice}>Sumsub Sandbox approval keeps claims open after 30 days when recorded by the cutoff. Without an on-time pass or waiver, donors can refund unreleased funds at day 30.</p>}
          {view?.owner && view.testnetKycWaiverEnabled && !view.kycApproved && <label className={styles.waiverOption}>
            <input type="checkbox" checked={testnetWaiverOptIn} onChange={event => setTestnetWaiverOptIn(event.target.checked)} />
            <span><strong>Use Testnet-only KYC waiver for this claim</strong><small>Confirming records the waiver on Testnet and sends this stage payout. This is not identity verification.</small></span>
          </label>}
          {view?.owner && !view.kycApproved && !view.testnetKycWaiverEnabled && <p className={styles.hint}>The Testnet-only waiver is disabled. Complete Sumsub verification to claim.</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.buttonStack}><Btn onClick={prepareRelease} loading={loading}
            disabled={!view?.owner || (campaign.state !== "Approved" && campaign.state !== "TestnetWaived")
              || (!view.kycApproved && !(view.testnetKycWaiverEnabled && testnetWaiverOptIn))}>Review claim</Btn>
            {!view?.owner && <p className={styles.hint}>Only this cause&apos;s organizer can claim the payout.</p>}
            {view?.owner && !view.kycApproved && <Btn kind="secondary" onClick={() => router.push(`/you/kyc-tier?returnTo=${encodeURIComponent(`/manage/v2-${campaign.id}/claim`)}`)}>Verify identity</Btn>}
          </div>
        </> : <p className={styles.empty}>All payout stages are complete.</p>}
      </section>}

      {section === "refund" && <section className={styles.card}>
        <h2>Refund your cause allocation</h2>
        <p className={styles.intro}>After a stage&apos;s deadline, eligible donors can return unreleased gross allocations, including fees. Any stage already paid stays final.</p>
        <p className={styles.notice}>The first confirmed refund closes the organizer&apos;s payout path. A late KYC result cannot reopen released funds.</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.buttonStack}><Btn onClick={prepareRefund} loading={loading} disabled={campaign.state !== "Refundable"}>Review refund</Btn>
          {campaign.state !== "Refundable" && <p className={styles.hint}>Refunds are not open yet for this cause.</p>}
        </div>
      </section>}

      {receipt && <section className={styles.card} role="status">
        <h2>{receipt.pending ? "Transaction is confirming" : receipt.hash ? "Transaction status" : "Action could not be completed"}</h2>
        <p>{receipt.message}</p>
        {receipt.hash && <p className={styles.hash}>{receipt.hash}</p>}
        {receipt.pending && <Btn kind="secondary" loading={loading} onClick={checkReceipt}>Check transaction status</Btn>}
        {receipt.link && <a href={receipt.link} className={styles.hash} target="_blank" rel="noreferrer">View Stellar transaction</a>}
      </section>}
      <div className={organizerShell ? manage.powered : styles.powered}><PoweredByStellar /></div>
    </main>

    {confirmEnd && <div className={manage.proofBackdrop} role="presentation"
      onClick={event => { if (event.target === event.currentTarget && !busyAction) setConfirmEnd(false); }}>
      <section className={manage.proofSheet} role="dialog" aria-modal="true" aria-labelledby="cause-v2-end-title">
        <span className={manage.proofHandle} />
        <header><h2 id="cause-v2-end-title">End this cause?</h2></header>
        <p>Donors can no longer give, and the cause can&apos;t be reopened. The page and its receipts stay public.
          {BigInt(campaign.escrow) > 0n ? ` ${inEscrow} in escrow still follows the payout steps.` : ""}</p>
        <Btn kind="danger" disabled={!!busyAction} loading={busyAction === "end"} onClick={() => void perform("end", null)}>End cause</Btn>
        <button className={manage.secondaryAction} type="button" disabled={!!busyAction} onClick={() => setConfirmEnd(false)}>Keep it live</button>
      </section>
    </div>}

    {review && <div className={styles.overlay} role="presentation">
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="cause-v2-review-title">
        <h2 id="cause-v2-review-title">{review.kind === "proof" ? "Review proof submission" : review.kind === "release" ? "Review claim" : "Review refund"}</h2>
        {review.kind === "proof" ? <p>{review.value.title} · stage {review.value.stageIndex + 1}. The photo hash and note will be anchored on Stellar.</p>
          : <p>{reviewAmount} {review.kind === "release" ? `to ${review.value.beneficiary.slice(0,7)}…${review.value.beneficiary.slice(-5)}` : "to your donor wallet"}.</p>}
        {review.kind === "release" && review.value.kycMode === "testnet_waiver" &&
          <p className={styles.notice}>Testnet-only KYC waiver selected. Confirming records it on Testnet and releases this stage. It is not Sumsub approval or identity verification.</p>}
        <p>Maximum network fee · {xlm(reviewFee)}</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {receipt?.pending && <p className={styles.notice}>{receipt.message}</p>}
        <div className={styles.dialogActions}>
          {!receipt?.pending && !receipt?.hash && <Btn onClick={confirm} loading={loading}>Confirm Testnet transaction</Btn>}
          {receipt?.pending && <Btn onClick={checkReceipt} loading={loading}>Check transaction status</Btn>}
          <Btn kind="secondary" onClick={() => { setReview(null); setReceipt(null); }} disabled={loading}>Cancel</Btn>
        </div>
      </section>
    </div>}
  </>;
}
