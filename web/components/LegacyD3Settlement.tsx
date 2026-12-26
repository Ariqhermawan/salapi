"use client";

import { useState, type FormEvent } from "react";
import { disasterApprove, disasterExecute, disasterLegacyProposals, disasterPropose, disasterState } from "@/app/disaster-actions";
import { useT } from "@/components/I18nProvider";
import { Guarded } from "@/components/PressGuard";
import { CURRENCY } from "@/lib/ui/currency";
import { moneyInputToStroops } from "@/lib/money";
import { formatStroops } from "@/lib/format-stroops";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { VALUE_UNAVAILABLE, xlmNowFigure } from "@/lib/xlm-dollars";

type Pool = Awaited<ReturnType<typeof disasterState>>;
type ProposalRead = Awaited<ReturnType<typeof disasterLegacyProposals>>;
type Proposal = ProposalRead["proposals"][number];
type Review = { method: "propose"; input: unknown; summary: string }
  | { method: "approve" | "execute"; id: string; summary: string };

export default function LegacyD3Settlement({ pool, proposals, viewer, dollarsOnly = false }: { pool: Pool; proposals: Proposal[]; viewer: string | null;
  /** A viewer whose money is USDC (owner decision, 7 Dec 2026): a D3 payout reads today's "≈" estimate, except for the
   *  configured D3 signers, who approve and execute a fixed amount a person chose for one wallet and keep its exact XLM. */
  dollarsOnly?: boolean }) {
  const submission = useUnresolvedSubmission("disaster:d3");
  const [items, setItems] = useState(proposals);
  const [currentPool, setCurrentPool] = useState(pool);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const { currency, locale } = useT();
  const copy = disasterVaultCopy(locale);
  const t = (phrase: string, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), copy(phrase));
  const { prices } = useMarketPrices();
  const member = currentPool.ok && viewer !== null && currentPool.config.signers.includes(viewer);
  const saving = busy || submission.locked;

  async function refresh() {
    setBusy(true); setError("");
    const [freshPool, freshList] = await Promise.allSettled([disasterState(), disasterLegacyProposals()]);
    if (freshPool.status === "fulfilled") setCurrentPool(freshPool.value);
    if (freshList.status === "fulfilled" && !freshList.value.proposalError) setItems(freshList.value.proposals);
    else setError(freshList.status === "fulfilled" ? freshList.value.proposalError || t("D3 proposals could not be refreshed.") : t("D3 proposals could not be refreshed."));
    if (freshPool.status === "rejected" || (freshPool.status === "fulfilled" && !freshPool.value.ok))
      setError(freshPool.status === "rejected" ? t("D3 pool state could not be refreshed.") : freshPool.value.error || t("D3 pool state could not be refreshed."));
    setBusy(false);
  }

  async function confirm() {
    if (!review || busy) return;
    setBusy(true); setError(""); setReceipt(null);
    try {
      const result = await submission.run(() => review.method === "propose"
        ? disasterPropose(review.input)
        : review.method === "approve" ? disasterApprove(review.id) : disasterExecute(review.id));
      if (!result) { setReview(null); return; }
      if (!result.ok) { setError(result.error); if ("pending" in result && result.pending) setReview(null); }
      else { setReceipt(result.link); setReview(null); }
      await refresh();
    } catch { setError(t("The connection ended without a definitive result. Check the D3 proposal before retrying.")); }
    finally { setBusy(false); }
  }

  function reviewPayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const input = { kind: "Disburse", recipient: recipient.trim(), money: { amount, currency } };
    const exact = moneyInputToStroops(input.money);
    if (!exact || exact <= 0n || !recipient.trim()) { setError(t("Enter a valid recipient wallet and positive D3 payout amount.")); return; }
    setReview({ method: "propose", input, summary: t("Propose {amount} Testnet XLM to {recipient} under the original D3 rules.", { amount: formatStroops(exact.toString()), recipient: recipient.trim() }) });
  }

  return <section aria-labelledby="d3-settlement-title" style={{ border: "1px solid var(--sl-line)", borderRadius: 16, padding: 18, background: "var(--sl-surface)", marginTop: 16 }}>
    <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
    <h2 id="d3-settlement-title" style={{ margin: 0, fontSize: 18 }}>{t("Existing D3 guardian settlement")}</h2>
    <p style={{ color: "var(--sl-sub)", fontSize: 14, lineHeight: 1.6 }}>{t("The original D3 controls remain here for the original contract only. Configured D3 signers can propose its legacy single-recipient payments or pause changes, then approve and execute under D3’s own safeguards. This path never writes to v4.")}</p>
    {currentPool.ok && member && <form onSubmit={reviewPayout} style={{ display: "grid", gap: 8, marginTop: 12 }}>
      <label htmlFor="d3-recipient">{t("D3 recipient wallet")}</label>
      <input id="d3-recipient" value={recipient} onChange={event => setRecipient(event.target.value)} autoComplete="off" required disabled={saving} style={{ padding: 10, border: "1px solid var(--sl-field-line)", borderRadius: 10 }} />
      <label htmlFor="d3-amount">{t("D3 payout amount · {code}", { code: CURRENCY[currency].code })}</label>
      <input id="d3-amount" value={amount} onChange={event => setAmount(event.target.value)} inputMode="decimal" required disabled={saving} style={{ padding: 10, border: "1px solid var(--sl-field-line)", borderRadius: 10 }} />
      <button type="submit" disabled={saving}>{t("Review legacy D3 payout")}</button>
      <button type="button" disabled={saving} onClick={() => setReview({ method: "propose", input: { kind: currentPool.status.paused ? "Unpause" : "Pause" }, summary: currentPool.status.paused
        ? t("Unpause payouts on the original D3 contract. Two different D3 signers must approve.")
        : t("Pause payouts on the original D3 contract. Two different D3 signers must approve.") })}>{currentPool.status.paused ? t("Propose D3 unpause") : t("Propose D3 pause")}</button>
    </form>}
    {currentPool.ok && !member && <p style={{ color: "var(--sl-sub)", fontSize: 14 }}>{t("Sign in with a configured D3 signer wallet to settle open proposals or use the original D3 controls.")}</p>}
    {review && <Guarded step={review.summary} role="group" aria-label={t("Review D3 settlement")} style={{ border: "1px solid #b8c8ff", borderRadius: 14, padding: 14, marginTop: 12 }}>
      <strong>{review.method === "propose" ? t("Review new D3 request") : review.method === "approve"
        ? t("Confirm D3 approve · proposal #{id}", { id: review.id }) : t("Confirm D3 execute · proposal #{id}", { id: review.id })}</strong>
      <p style={{ color: "var(--sl-sub)", fontSize: 14 }}>{review.summary} {t("This action is sent to the original D3 contract.")}</p>
      <button type="button" disabled={saving || !member} onClick={() => void confirm()}>{review.method === "propose" ? t("Confirm propose")
        : review.method === "approve" ? t("Confirm approve") : t("Confirm execute")}</button>{" "}
      <button type="button" disabled={saving} onClick={() => setReview(null)}>{t("Cancel")}</button>
    </Guarded>}
    {error && <p role="alert" style={{ color: "var(--sl-danger)" }}>{error}</p>}
    {receipt && <p role="status">{t("Transaction confirmed.")} <a href={receipt} target="_blank" rel="noopener noreferrer">{t("View the D3 receipt ↗")}</a></p>}
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 14 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>{t("Latest proposals")}</h3>
      <button type="button" disabled={saving} onClick={() => void refresh()}>{t("Refresh")}</button>
    </div>
    {!currentPool.ok ? <p role="status" style={{ color: "var(--sl-sub)" }}>{currentPool.error}</p>
      : items.length === 0 ? <p style={{ color: "var(--sl-sub)" }}>{t("No D3 proposals are available to settle.")}</p>
        : <div style={{ display: "grid", gap: 12, marginTop: 12 }}>{items.map(proposal => {
          const remaining = proposal.readyLedger === null ? null : Math.max(0, proposal.readyLedger - currentPool.status.ledger);
          const stale = proposal.kind !== "Disburse" && proposal.epoch !== currentPool.status.epoch;
          const canExecute = !proposal.executed && !stale && proposal.approvals.length >= 2 && remaining === 0
            && (proposal.kind !== "Disburse" || (!currentPool.status.paused && BigInt(proposal.amount!) <= BigInt(currentPool.status.allowance)));
          const status = proposal.executed ? t("Executed") : stale ? t("Stale control proposal")
            : proposal.approvals.length < 2 ? t("Awaiting two approvals")
              : remaining !== null && remaining > 0 ? t("Wait {n} ledgers", { n: remaining })
                : proposal.kind === "Disburse" && currentPool.status.paused ? t("Blocked: D3 payouts paused")
                  : proposal.kind === "Disburse" && BigInt(proposal.amount!) > BigInt(currentPool.status.allowance) ? t("Blocked: exceeds D3 allowance")
                    : t("Ready to execute");
          return <article key={proposal.id} style={{ borderTop: "1px solid var(--sl-line)", paddingTop: 12 }}>
            <strong>#{proposal.id} · {proposal.kind === "Disburse" ? t("D3 payout") : t(proposal.kind)}</strong>
            {proposal.kind === "Disburse" && <p style={{ color: "var(--sl-sub)", fontSize: 13 }}>{t("{amount} to {recipient}", { amount: proposal.amount
              ? dollarsOnly && !member ? xlmNowFigure(proposal.amount, prices, "en") ?? VALUE_UNAVAILABLE[locale] : `${formatStroops(proposal.amount)} XLM` : t("Amount unavailable"),
            recipient: proposal.recipient ?? t("recipient unavailable") })}</p>}
            <p style={{ color: "var(--sl-sub)", fontSize: 13 }}>{t("{n}/3 approvals · {status}", { n: proposal.approvals.length, status })}</p>
            {member && !proposal.executed && !stale && <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" disabled={saving || proposal.approvals.includes(viewer!)} onClick={() => setReview({ method: "approve", id: proposal.id, summary: t("Approve D3 proposal #{id}.", { id: proposal.id }) })}>{t("Approve #{id}", { id: proposal.id })}</button>
              <button type="button" disabled={saving || !canExecute} onClick={() => setReview({ method: "execute", id: proposal.id, summary: t("Execute D3 proposal #{id}.", { id: proposal.id }) })}>{t("Execute #{id}", { id: proposal.id })}</button>
            </div>}
          </article>;
        })}</div>}
  </section>;
}
