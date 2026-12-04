"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { donateCircleTestnet } from "@/app/circle-donation-actions";
import { campaignDonorRecord } from "@/app/campaign-donor-actions";
import { circleDonationTerms, circleUsdDonationAmount } from "@/lib/circles/donation";
import { campaignDonorComment, type CampaignDonorInput } from "@/lib/campaign-donor";
import type { Circle } from "@/lib/circles/types";
import type { CircleTestnetCampaignResult } from "@/lib/circles/testnet";
import { useCircleTestnet } from "@/lib/ui/useCircleTestnet";
import { useCirclesSignupIdentity } from "@/lib/ui/useCirclesSignupIdentity";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import { useGoBack } from "@/lib/ui/useGoBack";
import { formatStroops } from "@/lib/format-stroops";
import { formatIllustrativeUsd } from "@/lib/money";
import { campaignSplit } from "@/lib/campaign-money";
import CircleTestnetSummary from "@/components/CircleTestnetSummary";
import CampaignDonorActivity from "@/components/CampaignDonorActivity";
import CampaignUpdateSubscription from "@/components/CampaignUpdateSubscription";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import SuccessMotion from "@/components/ui/SuccessMotion";
import { useT } from "@/components/I18nProvider";
import { circleTestnetDonateCopy } from "@/lib/i18n/circle-testnet-donate";
import { circleDisplayContent } from "@/lib/i18n/circles-content";
import styles from "./CircleTestnetDonate.module.css";
import AvailableWalletBalance from "@/components/AvailableWalletBalance";

type Receipt = { campaignId: string; ownerId: string; ownerRevision: number; hash: string; amountStroops?: bigint; comment: string; anonymous: boolean; publicProfileOk: boolean };
type Review = { terms: Extract<CircleTestnetCampaignResult, { ok: true }>; amount: string; amountStroops: bigint; ownerId: string; ownerRevision: number; comment: string; anonymous: boolean; publicProfileOk: boolean };

function focusReviewHeading(node: HTMLHeadingElement | null) {
  if (!node) return;
  node.focus({ preventScroll: true });
  // This app scrolls inside its phone frame, not the browser document.
  // Enter the next stage at the top instead of retaining expanded details' scroll.
  node.closest("main")?.scrollTo({ top: 0, behavior: "instant" });
}

export default function CircleTestnetDonate({ circle }: { circle: Circle }) {
  const { locale } = useT();
  const text = circleTestnetDonateCopy(locale);
  const display = circleDisplayContent(circle, locale);
  const goBack = useGoBack(`/circles/${circle.id}`);
  const mapping = useCircleTestnet(circle.id);
  const guard = useUnresolvedSubmission(`circle-donate:${circle.id}`, { keepSuccessLocked: true });
  const [amount, setAmount] = useState("1");
  const [comment, setComment] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  // Remember the public-profile preference while anonymous is selected. The
  // reviewed donation below always masks this permission for anonymous entries.
  const [publicProfileOk, setPublicProfileOk] = useState(true);
  const [review, setReview] = useState<Review | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [recorded, setRecorded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [metadataRetry, setMetadataRetry] = useState(true);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const [feedRevision, setFeedRevision] = useState(0);
  const { identity, refresh: refreshIdentity, captureOwnerRevision, isCurrentOwner } = useCirclesSignupIdentity(() => {
    setReview(null); setReceipt(null); setConfirmed(false); setRecorded(false); setMetadataRetry(true); setError("");
    setComment(""); setAnonymous(false); setPublicProfileOk(true);
  });
  const native = circleUsdDonationAmount(amount);
  const commentValid = campaignDonorComment(comment) !== null;
  const available = mapping.result?.ok && mapping.result.donationOpen;
  const busy = pending;
  const reviewing = !!review && !receipt;
  const reviewedAmount = review?.amountStroops ?? null;
  const reviewedSplit = review && reviewedAmount !== null ? campaignSplit(reviewedAmount, BigInt(review.terms.mapping.creatorCutBps)) : null;
  const amountSplit = native !== null && mapping.result?.ok ? campaignSplit(native, BigInt(mapping.result.mapping.creatorCutBps)) : null;
  const signIn = `/signin?next=${encodeURIComponent(`/circles/${circle.id}/donate`)}`;

  async function attach(entry: Receipt, revision: number) {
    const input: CampaignDonorInput = { hash: entry.hash, expectedOwnerId: entry.ownerId,
      comment: entry.comment, anonymous: entry.anonymous, publicProfileOk: entry.publicProfileOk };
    try {
      const result = await campaignDonorRecord(entry.campaignId, input);
      if (!isCurrentOwner(revision)) return;
      if (result.ok) {
        guard.clearVerified(entry.hash);
        setConfirmed(true); setRecorded(true); setError(""); setFeedRevision(value => value + 1);
      } else {
        if (result.code === "failed_receipt") {
          setConfirmed(false); setReceipt(null); setReview(null); setMetadataRetry(false);
          setError(text("Testnet reports a failed transaction. No donor badge was created. Check submission status before another attempt."));
          return;
        }
        if (result.donationConfirmed) setConfirmed(true);
        setMetadataRetry(result.retryMetadataOnly);
        setError(result.retryMetadataOnly
          ? text("The donor record is not saved yet. Check the receipt, then retry metadata only. Do not send again.")
          : text("This receipt or account could not be verified. Inspect Activity and check your account. Do not send again."));
      }
    } catch {
      if (isCurrentOwner(revision)) setError(text("Donor metadata could not be confirmed. No extra donation was sent."));
    }
  }

  function send() {
    if (!review || !isCurrentOwner(review.ownerRevision) || inFlight.current || guard.locked || identity.status !== "verified" || identity.ownerId !== review.ownerId) return;
    const entry = review;
    const revision = entry.ownerRevision;
    const termsKey = circleDonationTerms(entry.terms);
    if (!termsKey) return;
    inFlight.current = true; setError(""); setMetadataRetry(true);
    startTransition(async () => {
      try {
        const result = await guard.run(() => donateCircleTestnet({ circleId: circle.id, expectedOwnerId: entry.ownerId, termsKey, amount: formatStroops(entry.amountStroops) }));
        if (!isCurrentOwner(revision)) return;
        if (!result) { setError(text("Submission status is unknown. Inspect Activity without sending again.")); return; }
        if (!result.ok) {
          setError(result.error);
          if (result.pending && result.hash) setReceipt({ campaignId: entry.terms.mapping.campaignId, ownerId: entry.ownerId,
            ownerRevision: revision, hash: result.hash, amountStroops: entry.amountStroops, comment: entry.comment, anonymous: entry.anonymous, publicProfileOk: entry.publicProfileOk });
          return;
        }
        const saved = { campaignId: result.campaignId, ownerId: result.ownerId, ownerRevision: revision, hash: result.hash,
          amountStroops: entry.amountStroops, comment: entry.comment, anonymous: entry.anonymous, publicProfileOk: entry.publicProfileOk };
        setReceipt(saved); setConfirmed(true); setReview(null);
        await attach(saved, revision);
        if (isCurrentOwner(revision)) await mapping.refresh();
      } finally { inFlight.current = false; }
    });
  }

  function retryMetadata() {
    if (!receipt || !isCurrentOwner(receipt.ownerRevision) || !metadataRetry || inFlight.current || identity.status !== "verified" || receipt.ownerId !== identity.ownerId) return;
    const entry = receipt, revision = receipt.ownerRevision;
    inFlight.current = true;
    startTransition(async () => { try { await attach(entry, revision); } finally { inFlight.current = false; } });
  }

  async function refreshSubmission() {
    // Capture the safeguard hash before a status check clears session storage.
    // It is only a recovery hint. The server must independently prove ownership,
    // the campaign invocation and the committed donation event before recording.
    const hash = guard.state.kind === "locked" ? guard.state.record.hash : null;
    const ownerId = identity.status === "verified" ? identity.ownerId : null;
    const revision = receipt?.ownerRevision ?? captureOwnerRevision();
    const refreshed = await mapping.refresh();
    if (!ownerId || !isCurrentOwner(revision)) return;
    const entry = receipt ?? (hash && refreshed?.ok ? {
      campaignId: refreshed.mapping.campaignId, ownerId, ownerRevision: revision, hash,
      // Reload loses unsaved consent and comments. Never infer permission to
      // expose a profile from a public transaction or the current form values.
      comment: "", anonymous: true, publicProfileOk: false,
    } : null);
    if (!entry || entry.ownerId !== ownerId || !isCurrentOwner(entry.ownerRevision)) return;
    setReceipt(entry);
    await attach(entry, entry.ownerRevision);
  }

  return <div className={`${styles.screen} ${reviewing ? styles.reviewScreen : receipt ? styles.receiptScreen : styles.amountScreen}`}>
    <header className={styles.header}><button type="button" onClick={() => review && !receipt ? setReview(null) : goBack()} disabled={busy}>{text("Back")}</button>
      <span>Stellar Testnet</span></header>
    {!reviewing && <><div className={styles.intro}>
      <div><h1 ref={receipt ? focusReviewHeading : undefined} tabIndex={receipt ? -1 : undefined}>{text("Test a donation")}</h1><p className={styles.steps} aria-live="polite">{receipt ? text("3 · Receipt") : text("1 · Amount")}</p></div>
      <h2>{display.title}</h2>
    </div>
    <aside className={styles.compactBoundary}>{text("Test tokens go to a Testnet demo wallet. Fictional cause, no real money.")}</aside></>}
    <SubmissionStatusPanel guard={guard} onRefresh={refreshSubmission} confirmedHash={confirmed ? receipt?.hash : undefined} />
    {guard.state.kind === "locked" && !receipt && <p className={styles.hint}>{text("After reload, a recovered donor record defaults to anonymous with no comment or profile permission. Existing saved records are not changed. Recovery never resends funds.")}</p>}
    {identity.status === "guest" ? <Link className={styles.primary} href={signIn}>{text("Sign in with Google")}</Link>
      : identity.status !== "verified" ? <p role="status">{text("Your account must be verified before donating.")} <button type="button" onClick={refreshIdentity} disabled={busy}>{text("Check account")}</button></p> : null}
    {receipt ? <section className={`${styles.card} ${styles.receiptCard}`}>
      {confirmed ? <SuccessMotion title={text("Testnet donation confirmed")}><p>{text("Confirmed Testnet donor. Not a fiat donation or proof of delivery.")}</p></SuccessMotion>
        : <p role="status">{text("A hash was returned. Confirmation is not established yet.")}</p>}
      {confirmed && receipt.amountStroops && <div><strong className={styles.amount}>≈ {formatIllustrativeUsd(receipt.amountStroops)}</strong><p className={styles.hint}>{formatStroops(receipt.amountStroops)} Testnet XLM sent</p></div>}
      <a className={styles.address} href={`https://stellar.expert/explorer/testnet/tx/${receipt.hash}`} target="_blank" rel="noopener noreferrer">{text("View Testnet receipt")}: {receipt.hash}</a>
      {recorded ? <p role="status">{text("Your donor record is saved.")}</p> : <button type="button" className={styles.secondary} disabled={busy || !metadataRetry || identity.status !== "verified" || identity.ownerId !== receipt.ownerId} onClick={retryMetadata}>{text("Verify and retry donor record only")}</button>}
      <div className={styles.receiptActions} data-testid="donation-receipt-actions">
        <Link className={styles.primary} href="/app">{text("Go to Home")}</Link>
        <button type="button" className={styles.secondary} onClick={goBack} disabled={busy}>{text("Back to cause")}</button>
      </div>
    </section> : review ? <section className={`${styles.card} ${styles.reviewCard}`} aria-label={text("Review Testnet donation")}>
      <h1 ref={focusReviewHeading} tabIndex={-1}>{text("Review before sending")}</h1>
      <p className={styles.reviewTitle} title={display.title}>{display.title}</p>
      <div className={styles.reviewAmount}><div><strong className={styles.amount}>${review.amount.trim()}</strong><p className={styles.hint}>{formatStroops(reviewedAmount!)} Testnet XLM to send</p></div><span className={styles.steps}>{text("2 · Review")}</span></div>
      {reviewedSplit && <dl className={styles.reviewSplit}>
        <div><dt>{text("Beneficiary share")}</dt><dd>≈ {formatIllustrativeUsd(reviewedSplit.beneficiary)}<small>{formatStroops(reviewedSplit.beneficiary)} XLM</small></dd></div>
        <div><dt>{text("Creator share")}</dt><dd>≈ {formatIllustrativeUsd(reviewedSplit.creator)}<small>{formatStroops(reviewedSplit.creator)} XLM · {review.terms.mapping.creatorCutBps / 100}%</small></dd></div>
      </dl>}
      <p className={styles.reviewFee}>{text("Your wallet also pays a Stellar network fee in XLM. The actual fee is on the receipt.")}</p>
      <AvailableWalletBalance amountStroops={reviewedAmount} />
      <dl className={styles.reviewPrivacy}><div><dt>{text("Public display")}</dt><dd>{review.anonymous ? text("Anonymous") : review.publicProfileOk ? text("Wallet, @username and permitted photo") : text("Wallet only")}</dd></div></dl>
      <p className={styles.reviewBoundary}>{text("Test tokens go to a Testnet demo wallet. Fictional cause, no real money.")}</p>
      <details className={styles.options}><summary>{text("Transaction details")}</summary><div className={styles.optionFields}>
      <dl><div><dt>{text("Cause")}</dt><dd>#{review.terms.mapping.campaignId}</dd></div>
        <div><dt>{text("Beneficiary wallet")}</dt><dd className={styles.address}>{review.terms.mapping.beneficiaryWallet}</dd></div>
      </dl>
      <p>{text("Testnet demo wallets receive test tokens, not the pictured organizer or NGO. Testnet XLM has no monetary value. This D4 contract does not send USDC.")}</p>
      <p>{text("Native Testnet XLM moves into this cause's escrow. Your wallet also pays the Stellar network fee in XLM; the actual fee is on the receipt.")}</p>
      <p>{text("Two configured reviewers must approve the exact proof before release. No timely approval means the contract's refund rules apply. No real-world delivery is guaranteed.")}</p>
      {review.comment && <blockquote>{review.comment}</blockquote>}
      </div></details>
      <div className={styles.reviewActions} data-testid="donation-review-actions" data-dock>
      <button type="button" className={styles.primary} disabled={busy || guard.locked || identity.status !== "verified" || identity.ownerId !== review.ownerId} aria-busy={busy} onClick={send}>{busy ? text("Waiting for Testnet…") : text("Confirm Testnet donation")}</button>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => setReview(null)}>{text("Change amount")}</button>
      </div>
    </section> : available ? <section className={`${styles.card} ${styles.amountCard}`} data-testid="donation-amount-form">
      <label htmlFor="circle-testnet-amount">{text("Donation amount in USD")}</label>
      <div className={styles.amountInput}><input id="circle-testnet-amount" inputMode="decimal" autoComplete="off" maxLength={64} value={amount} disabled={busy || guard.locked}
        onChange={event => { setAmount(event.target.value); setError(""); }} aria-invalid={native === null} /><strong>USD</strong></div>
      {native !== null && <p className={styles.hint}>{text("Token amount")}: {formatStroops(native)} Testnet XLM</p>}
      <AvailableWalletBalance amountStroops={native} compact />
      <div className={styles.presets}>{[2, 5, 10, 20].map(value => <button key={value} type="button" aria-pressed={amount === String(value)} disabled={busy || guard.locked} onClick={() => { setAmount(String(value)); setError(""); }}>${value}</button>)}</div>
      {native === null ? <p className={styles.hint} role="alert">{text("Enter a positive USD amount. The fixed Testnet conversion must produce at least one stroop.")}</p> : null}
      {amountSplit && mapping.result?.ok ? <dl className={styles.reviewSplit}>
        <div><dt>{text("Beneficiary share")}</dt><dd>≈ {formatIllustrativeUsd(amountSplit.beneficiary)}<small>{formatStroops(amountSplit.beneficiary)} XLM</small></dd></div>
        <div><dt>{text("Creator share")}</dt><dd>≈ {formatIllustrativeUsd(amountSplit.creator)}<small>{formatStroops(amountSplit.creator)} XLM · {mapping.result.mapping.creatorCutBps / 100}%</small></dd></div>
      </dl> : null}
      <p className={styles.hint}>{text("Fixed Testnet conversion, not a live price. Only valueless XLM moves; no USD or USDC payment occurs.")}</p>
      <p className={styles.privacyNotice} data-testid="donor-privacy-notice" aria-live="polite">{anonymous
        ? text("Your donor entry will be anonymous. Stellar transactions remain public.")
        : publicProfileOk
          ? text("Public: wallet, @username and permitted photo. You can choose anonymous below.")
          : text("Public: wallet and receipt only. Name and photo stay hidden.")}</p>
      <details className={styles.options}><summary>{text("Privacy and comment (optional)")}</summary><div className={styles.optionFields}>
      <label className={styles.check}><input type="checkbox" checked={anonymous} disabled={busy} onChange={event => setAnonymous(event.target.checked)} />{text("Display anonymously in the donor feed")}</label>
      <p className={styles.hint}>{text("Anonymous hides your wallet, name, photo and receipt link here. Transactions remain public on Stellar and timing or amounts can still identify you.")}</p>
      {!anonymous && <label className={styles.check}><input type="checkbox" checked={publicProfileOk} disabled={busy} onChange={event => setPublicProfileOk(event.target.checked)} />{text("Also publish my available @username and permitted profile photo for this donation")}</label>}
      <label htmlFor="circle-testnet-comment">{text("Optional public comment")}</label><textarea id="circle-testnet-comment" rows={3} maxLength={500} value={comment} disabled={busy} onChange={event => setComment(event.target.value)} aria-invalid={!commentValid} />
      <p className={styles.hint}>{text("Maximum 500 UTF-8 bytes. Do not include private information; anonymous comments are still public.")}</p>
      <p className={styles.hint}>{text("Fixed Testnet conversion, not a live price. Only valueless XLM moves; no USD or USDC payment occurs.")}</p>
      <p className={styles.hint}>{anonymous ? text("Your donor entry will be anonymous. Stellar transactions remain public.") : publicProfileOk ? text("Your wallet, available @username and permitted profile photo will be public. Choose anonymous below to hide them from this feed.") : text("Only your wallet and receipt link will appear in this feed. Your name and photo will not be published.")}</p>
      </div></details>
      <div className={styles.amountActions} data-testid="donation-amount-actions" data-dock>
      <button type="button" className={styles.primary} disabled={!native || !commentValid || busy || guard.locked || identity.status !== "verified"} onClick={() => {
        if (identity.status !== "verified" || !mapping.result?.ok || !mapping.result.donationOpen || !native || !commentValid) return;
        setError(""); setReview({ terms: mapping.result, amount, amountStroops: native, ownerId: identity.ownerId, ownerRevision: captureOwnerRevision(), comment: campaignDonorComment(comment)!, anonymous, publicProfileOk: !anonymous && publicProfileOk });
      }}>{text("Review Testnet donation")}</button>
      </div>
    </section> : !mapping.loading ? <button type="button" className={styles.secondary} disabled={busy} onClick={() => void mapping.refresh()}>{text("Check cause availability")}</button> : null}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <details className={styles.options} open={!available && !receipt && !review}><summary>{text("Cause details")}</summary>
      <div className={styles.optionFields}><h2>{display.title}</h2><strong>{text("Fictional cause, real Testnet transaction")}</strong>
        <p>{text("Testnet demo wallets receive test tokens, not the pictured organizer or NGO. Testnet XLM has no monetary value. This D4 contract does not send USDC.")}</p></div>
      <CircleTestnetSummary circleId={circle.id} result={mapping.result} loading={mapping.loading} onRefresh={mapping.refresh} hideDonate hideDetailsLink />
    </details>
    {receipt && mapping.result?.ok && <><CampaignDonorActivity campaignId={mapping.result.mapping.campaignId} refreshKey={feedRevision} /><CampaignUpdateSubscription campaignId={mapping.result.mapping.campaignId} /></>}
  </div>;
}
