"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { disasterV4AcceptPartner, disasterV4PartnerAssignment, disasterV4ProposeAssignment, disasterV4ProposeRelease } from "@/app/disaster-v4-actions";
import { splitStroopsEqually } from "@/lib/split-stroops";
import { formatStroops } from "@/lib/format-stroops";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import type { disasterV4State } from "@/app/disaster-v4-actions";
import { partnerWalletPath, VAULT_FACTS, type VaultKey } from "@/lib/vault-key";
import { formatUsdcExact } from "@/lib/usdc-money";
import { isVaultUsdcLineRefusal, vaultUsdcLineText } from "@/lib/vault-usdc";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { xlmNowFigure } from "@/lib/xlm-dollars";
import styles from "./DisasterPartnersV4.module.css";
import { Guarded } from "@/components/PressGuard";

type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type Assignment = { first: string; second: string; first_accepted: boolean; second_accepted: boolean };
type Review = { kind: "assign"; releaseId: string; first: string; second: string }
  | { kind: "release"; releaseId: string; first: string; second: string; total: string; firstAmount: string; secondAmount: string; ledger: number }
  | { kind: "accept"; releaseId: string };
const validReference = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(value);

/**
 * Partner assignment and acceptance on the v4 contract. The "Disaster
 * reference" operations field and the guardian staging setup render only for a
 * configured guardian (`guardian`). Everyone else reaches this panel only from
 * a partner acceptance link (`/vault?partner=…`), which shows that one
 * reference read-only so an assigned wallet can accept it.
 * On the USDC vault every figure is exact dollars, and an assigned partner whose wallet cannot receive USDC yet is
 * offered Enable USDC before accepting ([C19]; the server refuses the acceptance and both guardian proposals too).
 */
export default function DisasterPartnersV4({ pool, vaultKey, onRefresh, initialReference, scrollToOnLoad = true, guardian = false,
  partnerPath = "/vault?partner=" }: {
  /** `vaultKey` names the vault every partner read and action targets [C3]. */
  pool: Pool; vaultKey: VaultKey; onRefresh: () => Promise<void>; initialReference?: string | null; scrollToOnLoad?: boolean; guardian?: boolean;
  /** Where a partner opens this vault's acceptance (lib/vault-key.ts `vaultPartnerPath`), ending in `partner=`. */
  partnerPath?: string;
}) {
  const usdc = VAULT_FACTS[vaultKey].asset === "USDC";
  const { locale, currency } = useT();
  // Owner decision (7 Dec 2026): a viewer whose money is USDC reviews the XLM vault's release as what the contract fixes
  // it to (20% of the pool, half to each wallet) with today's "≈" estimate, never an XLM amount.
  const dollarsOnly = useXlmDollarsOnly() && !usdc;
  const { prices } = useMarketPrices();
  const guard = useUnresolvedSubmission("disaster:v4");
  const [releaseId, setReleaseId] = useState(initialReference ?? "");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [released, setReleased] = useState(false);
  /** The viewer's own USDC line, on the USDC vault, when the viewer is one of the assigned partners. */
  const [viewerLine, setViewerLine] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const panel = useRef<HTMLElement>(null);
  const loadedReference = useRef<string | null>(null);
  const busy = guard.locked || loading;
  const member = pool.ok && viewer !== null && pool.config.signers.includes(viewer);
  const releaseTotal = pool.ok ? BigInt(pool.status.cap) : 0n;
  const releaseShares = pool.ok ? splitStroopsEqually(pool.status.cap) : null;
  const canProposeRelease = pool.ok && releaseTotal > 0n && BigInt(pool.status.allowance) >= releaseTotal;
  const validRef = validReference(releaseId);
  const copy = disasterVaultCopy(locale);
  const t = (phrase: string, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), copy(phrase));

  const loadAssignment = useCallback(async (reference: string) => {
    if (!validReference(reference) || busy) return;
    setReleaseId(reference);
    setCopyStatus("");
    setLoading(true); setError(""); setReceipt(null);
    try {
      const result = await disasterV4PartnerAssignment(reference, vaultKey);
      if (!result.ok) { setError(result.error); setAssignment(null); setChecked(false); }
      else {
        setAssignment(result.assignment);
        setViewer(result.viewer);
        setReleased(result.released);
        setViewerLine("viewerLine" in result && typeof result.viewerLine === "string" ? result.viewerLine : null);
        setChecked(true);
      }
    } catch { setError(copy("Partner assignment could not be loaded. Try again.")); setChecked(false); }
    finally { setLoading(false); }
  }, [busy, vaultKey]);

  useEffect(() => {
    const reference = initialReference?.trim() ?? "";
    if (!validReference(reference) || loadedReference.current === reference || busy) return;
    loadedReference.current = reference;
    void loadAssignment(reference);
  }, [initialReference, loadAssignment, busy]);

  useEffect(() => {
    if (scrollToOnLoad && initialReference && checked) panel.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [checked, initialReference, scrollToOnLoad]);

  async function copyAcceptanceLink() {
    const invite = `${window.location.origin}${partnerPath}${encodeURIComponent(releaseId)}`;
    try {
      await navigator.clipboard.writeText(invite);
      setCopyStatus(copy("Acceptance link copied."));
    } catch {
      setCopyStatus(t("Copy this link for the partner wallets: {link}", { link: invite }));
    }
  }

  function reviewRelease(reference: string, partners: Assignment) {
    if (!pool.ok || !canProposeRelease || !releaseShares) return;
    setReview({ kind: "release", releaseId: reference, first: partners.first, second: partners.second,
      total: releaseTotal.toString(), firstAmount: releaseShares[0].toString(), secondAmount: releaseShares[1].toString(), ledger: pool.status.ledger });
  }

  async function confirm() {
    if (!review || busy) return;
    const current = review;
    setLoading(true); setError(""); setReceipt(null);
    try {
      const result = await guard.run(() => current.kind === "assign"
        ? disasterV4ProposeAssignment(current.releaseId, current.first, current.second, vaultKey)
        : current.kind === "release"
          ? disasterV4ProposeRelease(current.releaseId, vaultKey)
          : disasterV4AcceptPartner(current.releaseId, vaultKey));
      if (!result) { setReview(null); return; }
      if (!result.ok) {
        // [C19] A USDC partner line refusal is typed, so it reads in the viewer's language.
        setError(isVaultUsdcLineRefusal(result) ? vaultUsdcLineText(copy, result) : result.error);
        if ("pending" in result && result.pending) setReview(null);
      } else {
        setReceipt(result.link);
        setReview(null);
        await onRefresh();
        if (current.kind === "accept") {
          const refreshed = await disasterV4PartnerAssignment(current.releaseId, vaultKey);
          if (refreshed.ok) {
            setAssignment(refreshed.assignment); setViewer(refreshed.viewer); setReleased(refreshed.released);
            setViewerLine("viewerLine" in refreshed && typeof refreshed.viewerLine === "string" ? refreshed.viewerLine : null);
          }
        }
      }
    } catch { setError(copy("The connection ended without a definitive result. Check the transaction before retrying.")); }
    finally { setLoading(false); }
  }

  function showAddress(wallet: string, accepted: boolean) {
    const isMine = viewer === wallet;
    // The USDC payout reaches this wallet only through an authorized USDC trustline: enable it first.
    const needsUsdc = usdc && isMine && !accepted && viewerLine !== null && viewerLine !== "ok";
    return <article className={styles.partner} key={wallet}>
      <div className={styles.partnerTop}>
      <span className={styles.partnerMark} aria-hidden="true">P</span>
        <span className={styles.partnerState} data-accepted={accepted}>{accepted ? copy("Accepted") : copy("Waiting for acceptance")}</span>
      </div>
      <span className={styles.partnerLabel}>{copy("Partner wallet")}{isMine ? ` · ${copy("your wallet")}` : ""}</span>
      <Link className={styles.wallet} href={partnerWalletPath(wallet, releaseId)}>{wallet}</Link>
      {needsUsdc && <p className={styles.note} role="status" data-testid="vault-partner-enable-usdc">
        {copy(viewerLine === "unauthorized" ? "Circle has not authorized this wallet's USDC, so the payout could not reach it."
          : "This wallet can't receive USDC yet. Enable USDC before you accept, so the payout can reach it.")}
        {viewerLine !== "unauthorized" ? <> <Link href="/receive">{copy("Enable USDC")}</Link></> : null}</p>}
      {!accepted && isMine && <button type="button" className={styles.secondary} disabled={busy || needsUsdc} onClick={() => setReview({ kind: "accept", releaseId })}>{copy("Accept this assignment")}</button>}
    </article>;
  }

  if (!pool.ok) return <section className={styles.panel} aria-label={copy("Disaster response partners")}>
    <h2>{copy("Disaster response partners")}</h2>
    <p className={styles.note}>{copy("Partner assignments appear when the v4 Testnet contract is configured.")}</p>
  </section>;

  return <section ref={panel} id="disaster-partners-v4" className={styles.panel} aria-label={copy("Disaster response partners")}>
    <h2>{copy("Disaster response partners")}</h2>
    <p className={styles.note}>{copy("Two distinct Testnet wallet owners must accept before a release proposal can be created. The ledger records wallet addresses; this view does not identify an organization from its wallet.")}</p>
    {guardian ? <form className={styles.referenceForm} onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void loadAssignment(releaseId); }}>
      <label htmlFor="disaster-reference-v4">{copy("Disaster reference")}</label>
      <div className={styles.referenceRow}>
        <input id="disaster-reference-v4" value={releaseId} onChange={(event) => { setReleaseId(event.target.value); setChecked(false); setAssignment(null); setReleased(false); setViewer(null); setReview(null); }}
          maxLength={64} pattern="[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}" autoCapitalize="off" autoComplete="off" spellCheck={false} required disabled={busy} />
        <button type="submit" className={styles.secondary} disabled={busy || !validRef}>{loading ? copy("Checking…") : copy("Check")}</button>
      </div>
      <small>{copy("Use the same reference for assignment, partner acceptance, and the one release.")}</small>
    </form> : <div className={styles.referenceForm}>
      <label htmlFor="disaster-reference-v4">{copy("Partner acceptance for")}</label>
      <input id="disaster-reference-v4" className={styles.readOnlyReference} value={releaseId} readOnly aria-readonly="true" />
      {loading ? <small role="status">{copy("Checking…")}</small> : null}
    </div>}

    {checked && assignment && <>
      <div className={styles.partners}>
        {showAddress(assignment.first, assignment.first_accepted)}
        {showAddress(assignment.second, assignment.second_accepted)}
      </div>
      {released && <p className={styles.note} role="status">{copy("This disaster reference already has a completed release.")}</p>}
      {!released && !(assignment.first_accepted && assignment.second_accepted) && !(viewer === assignment.first || viewer === assignment.second) && <p className={styles.note}>
        {copy("Sign in with one of the assigned partner wallets to accept.")} <Link href={`/signin?next=${encodeURIComponent(`${partnerPath}${encodeURIComponent(releaseId)}`)}`}>{copy("Sign in for partner access")}</Link>
      </p>}
      {guardian && !released && !(assignment.first_accepted && assignment.second_accepted) && <button type="button" className={styles.secondary} disabled={busy} onClick={() => void copyAcceptanceLink()}>
        {copy("Copy partner acceptance link")}
      </button>}
      {copyStatus && <p className={styles.note} role="status">{copyStatus}</p>}
      {!released && assignment.first_accepted && assignment.second_accepted && member && canProposeRelease && <button type="button" className={styles.primary} disabled={busy}
        onClick={() => reviewRelease(releaseId, assignment)}>{copy("Create the 20% payout proposal")}</button>}
      {!released && assignment.first_accepted && assignment.second_accepted && member && !canProposeRelease && <p className={styles.note} role="status">
        {releaseTotal === 0n ? copy("A positive pool balance is required before a payout can be proposed.") : copy("The full 20% payout is not available under the rolling 24-hour cap yet.")}
      </p>}
      {!released && !(assignment.first_accepted && assignment.second_accepted) && <p className={styles.note}>{copy("Both wallets must accept before guardians can create the release proposal.")}</p>}
    </>}

    {checked && !assignment && <>
      <p className={styles.note}>{copy("No wallet assignment exists for this reference.")}</p>
      {member ? <details id="disaster-partner-staging" className={styles.stagingDetails}>
        <summary id="disaster-partner-staging-toggle">{copy("Guardian setup · assign Testnet wallets")}</summary>
        <p className={styles.note}>{copy("Use only dedicated Testnet partner wallets for review. This setup does not identify or verify an NGO.")}</p>
        <form className={styles.assignForm} onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); setError("");
        if (!validRef || first.trim() === second.trim()) { setError(copy("Enter two distinct Testnet wallet addresses.")); return; }
        setReview({ kind: "assign", releaseId, first: first.trim(), second: second.trim() });
      }}>
        <label htmlFor="disaster-partner-first">{copy("First partner wallet (G…)")}</label>
        <input id="disaster-partner-first" value={first} onChange={(event) => setFirst(event.target.value)} autoCapitalize="off" autoComplete="off" spellCheck={false} required disabled={busy} />
        <label htmlFor="disaster-partner-second">{copy("Second partner wallet (G…)")}</label>
        <input id="disaster-partner-second" value={second} onChange={(event) => setSecond(event.target.value)} autoCapitalize="off" autoComplete="off" spellCheck={false} required disabled={busy} />
        <button type="submit" className={styles.primary} disabled={busy}>{copy("Review partner assignment")}</button>
        </form>
      </details> : null}
    </>}

    {review && <div className={styles.review} role="group" aria-label="Review partner action">
      <strong>{review.kind === "assign" ? copy("Review partner assignment") : review.kind === "release" ? copy("Review payout proposal") : copy("Review partner acceptance")}</strong>
      {review.kind === "assign" ? <>
        <p>{copy("Disaster reference")}: <b>{review.releaseId}</b></p>
        <p>{copy("Both wallets will be stored on-chain after two guardians approve this assignment.")}</p>
        <p><a href={`https://stellar.expert/explorer/testnet/account/${review.first}`} target="_blank" rel="noopener noreferrer">{review.first}</a></p>
        <p><a href={`https://stellar.expert/explorer/testnet/account/${review.second}`} target="_blank" rel="noopener noreferrer">{review.second}</a></p>
      </> : review.kind === "release" && usdc ? <>
        <p>{t("Latest pool estimate at ledger {ledger}: total {total} (20%). The contract fixes the final amount when you submit the proposal.", { ledger: review.ledger, total: formatUsdcExact(review.total) })}</p>
        <p>{copy("First wallet")}: <a href={`https://stellar.expert/explorer/testnet/account/${review.first}`} target="_blank" rel="noopener noreferrer">{review.first}</a> · {formatUsdcExact(review.firstAmount)}<br />
          {copy("Second wallet")}: <a href={`https://stellar.expert/explorer/testnet/account/${review.second}`} target="_blank" rel="noopener noreferrer">{review.second}</a> · {formatUsdcExact(review.secondAmount)}. {copy("Any odd unit (0.0000001 USDC) goes to the second wallet.")}</p>
        <p>{copy("Review the on-chain proposal before either guardian approval.")}</p>
      </> : review.kind === "release" && dollarsOnly ? <>
        <p>{t("Latest pool estimate at ledger {ledger}: 20% of the pool, {total} today. The contract fixes the final amount when you submit the proposal.", { ledger: review.ledger, total: xlmNowFigure(review.total, prices, currency) ?? copy("Value unavailable") })}</p>
        <p>{copy("First wallet")}: <a href={`https://stellar.expert/explorer/testnet/account/${review.first}`} target="_blank" rel="noopener noreferrer">{review.first}</a> · {copy("Half")}<br />
          {copy("Second wallet")}: <a href={`https://stellar.expert/explorer/testnet/account/${review.second}`} target="_blank" rel="noopener noreferrer">{review.second}</a> · {copy("Half")}.</p>
        <p>{copy("Review the on-chain proposal before either guardian approval.")}</p>
      </> : review.kind === "release" ? <>
        <p>{t("Latest pool estimate at ledger {ledger}: total {total} XLM (20%). The contract fixes the final amount when you submit the proposal.", { ledger: review.ledger, total: formatStroops(review.total) })}</p>
        <p>{copy("First wallet")}: <a href={`https://stellar.expert/explorer/testnet/account/${review.first}`} target="_blank" rel="noopener noreferrer">{review.first}</a> · {formatStroops(review.firstAmount)} XLM<br />
          {copy("Second wallet")}: <a href={`https://stellar.expert/explorer/testnet/account/${review.second}`} target="_blank" rel="noopener noreferrer">{review.second}</a> · {formatStroops(review.secondAmount)} XLM. {copy("Any odd stroop goes to the second wallet.")}</p>
        <p>{copy("Review the on-chain proposal before either guardian approval.")}</p>
      </>
        : <p>{copy("Your authenticated Testnet wallet will accept the assignment for")} <b>{review.releaseId}</b>. {copy("The contract checks that this wallet matches one of the two assigned addresses.")}</p>}
      <Guarded className={styles.reviewActions} step={review.kind}>
        <button type="button" className={styles.secondary} disabled={busy} onClick={() => setReview(null)}>{copy("Back")}</button>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void confirm()}>{busy ? copy("Submitting…") : copy("Confirm on Testnet")}</button>
      </Guarded>
    </div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {receipt && <p className={styles.receipt} role="status">{copy("Transaction confirmed.")} <a href={receipt} target="_blank" rel="noopener noreferrer">{copy("View on Stellar Expert")}</a></p>}
    <SubmissionStatusPanel guard={guard} onRefresh={onRefresh} />
  </section>;
}
