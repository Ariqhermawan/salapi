"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import type { SettlementAction } from "@/lib/sprint2-settlement";
import { cancelSettlement, checkSettlementReceipt, confirmSettlement, listSettlementReceipts, prepareSettlement } from "./actions";
import styles from "./settlement.module.css";

type Review = Extract<Awaited<ReturnType<typeof prepareSettlement>>, { ok: true }>;
type Outcome = Extract<Awaited<ReturnType<typeof confirmSettlement>>, { ok: true }>;
type Receipt = Extract<Awaited<ReturnType<typeof listSettlementReceipts>>, { ok: true }>["receipts"][number];
const campaignLink = (id: string) => `/sprint-2/settlement?id=${encodeURIComponent(id)}`;
/** A dropped connection rejects the call itself. The action may still have gone through, so nobody is told to repeat it. */
const lost = () => ({ ok: false as const, error: "No answer arrived. Load your receipts below before you try again." });
const labels: Record<string, string> = {
  create: "Create campaign", donate: "Donate", submit_proof: "Submit proof", approve: "Approve proof",
  release: "Release funds", refund: "Claim refund",
};

function formRequest(form: FormData, action: string, campaignId?: string) {
  if (action === "create") {
    const date = (field: string) => String(Math.floor(new Date(String(form.get(field))).getTime() / 1000));
    return { kind: action, title: form.get("title"), beneficiary: form.get("beneficiary"),
      creatorCut: form.get("creatorCut"), approvers: form.getAll("approver"),
      fundingDeadline: date("fundingDeadline"), reviewDeadline: date("reviewDeadline") };
  }
  if (action === "donate") return { kind: action, campaignId, amount: form.get("amount") };
  if (action === "submit_proof") return { kind: action, campaignId, hash: form.get("hash"), url: form.get("url") };
  return { kind: action, campaignId };
}

/** `next` is the action that moves the campaign on; null when none is left. `maxShare` is this deployment's limit in percent. */
export function SettlementForm({ campaignId, next, maxShare }: { campaignId?: string; next: SettlementAction | null; maxShare: number }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const action = chosen ?? next;
  const [review, setReview] = useState<Review | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const request = formRequest(new FormData(event.currentTarget), action, campaignId);
    setError(null);
    setOutcome(null);
    start(async () => {
      const result = await prepareSettlement(request).catch(lost);
      if (result.ok) setReview(result);
      else setError(result.error);
    });
  }

  return <section className={styles.card}>
    <h2>{review ? "Review transaction" : "Campaign action"}</h2>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Waiting for Stellar Testnet. This can take up to a minute.</p>}
    {review && <>
      <ul>{review.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      <p>Network fee estimate · {review.fee}</p>
      <p>Review expires {new Date(review.expiresAt).toLocaleTimeString()}.</p>
      <div className={styles.buttons}>
        <button disabled={busy} onClick={() => start(async () => {
          setError(null);
          const result = await confirmSettlement(review.id).catch(lost);
          setReview(null);
          if (result.ok) { setOutcome(result); setChosen(null); }
          else setError(result.error);
          router.refresh();
        })}>Confirm</button>
        <button disabled={busy} onClick={() => start(async () => {
          const result = await cancelSettlement(review.id).catch(lost);
          if (result.ok) { setReview(null); setError(null); }
          else setError(result.error);
        })}>Cancel</button>
      </div>
    </>}
    {!action ? <p>No action is left on this campaign.</p> : <form onSubmit={prepare} hidden={!!review}>
      <fieldset disabled={busy}>
        {campaignId ? <label>Action <select value={action} onChange={event => setChosen(event.target.value)}>
          {Object.entries(labels).filter(([key]) => key !== "create").map(([key, label]) =>
            <option key={key} value={key}>{label}</option>)}
        </select></label> : <>
          <label>Title <input name="title" maxLength={120} required /></label>
          <label>Beneficiary wallet <input name="beneficiary" maxLength={56} required /></label>
          <label>Organizer share (0% to {maxShare}%) <input name="creatorCut" type="number" min="0" max={maxShare} step="0.01" defaultValue="0" required /></label>
          <label>Funding ends (local time) <input name="fundingDeadline" type="datetime-local" step="1" required /></label>
          <label>Review ends (local time) <input name="reviewDeadline" type="datetime-local" step="1" required /></label>
          {[1, 2, 3].map(index => <label key={index}>Approver {index} wallet <input name="approver" maxLength={56} required /></label>)}
        </>}
        {action === "donate" && <label>Amount (USDC) <input name="amount" inputMode="decimal" required /></label>}
        {action === "submit_proof" && <>
          <label>SHA-256 proof hash <input name="hash" maxLength={64} required /></label>
          <label>Public proof URL <input name="url" type="url" maxLength={512} required /></label>
        </>}
        <button>Review {labels[action].toLowerCase()}</button>
      </fieldset>
    </form>}
    {outcome && <p role="status">{outcome.status}{outcome.reason && <> · {outcome.reason}</>}
      {outcome.link && <> · <a href={outcome.link}>View transaction</a></>}
      {outcome.status === "pending" && " · Load your receipts below and press Check status."}
      {outcome.campaignId && <> · <Link href={campaignLink(outcome.campaignId)}>Open campaign #{outcome.campaignId}</Link></>}</p>}
  </section>;
}

export function SettlementReceipts() {
  const [rows, setRows] = useState<Receipt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  async function refresh() {
    const result = await listSettlementReceipts().catch(lost);
    if (result.ok) { setRows(result.receipts); setError(null); }
    else setError(result.error);
  }
  return <section className={styles.card}>
    <h2>Your settlement receipts</h2>
    <button disabled={busy} onClick={() => start(refresh)}>Load receipts</button>
    {error && <p role="alert">{error}</p>}
    {rows?.length === 0 && <p>No submitted actions yet.</p>}
    {rows && rows.length > 0 && <ul>{rows.map(row => <li key={row.id}>
      {labels[row.action]} · {row.status}{row.link ? <> · <a href={row.link}>View transaction</a></> : " · never sent"}
      {row.campaignId && <> · <Link href={campaignLink(row.campaignId)}>Campaign #{row.campaignId}</Link></>}
      {(row.status === "pending" || row.status === "submitting") && <> · <button disabled={busy}
        onClick={() => start(async () => {
          const result = await checkSettlementReceipt(row.id).catch(lost);
          if (result.ok) await refresh();
          else setError(result.error);
        })}>Check status</button></>}
    </li>)}</ul>}
  </section>;
}
