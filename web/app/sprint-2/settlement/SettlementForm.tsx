"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  RiAddLine, RiArrowDownSLine, RiArrowGoBackLine, RiCheckDoubleLine, RiFileTextLine, RiHandHeartLine, RiSendPlaneLine, RiShieldUserLine, RiTimeLine,
} from "@remixicon/react";
import { accountKitStyles as kit, BottomSheet, ScreenHeader } from "@/components/screens/AccountKit";
import { SETTLEMENT_PATH, settlementWhen, type SettlementAction } from "@/lib/sprint2-settlement";
import { useGoBack } from "@/lib/ui/useGoBack";
import type { cancelSettlement, checkSettlementReceipt, confirmSettlement, listSettlementReceipts, prepareSettlement } from "./actions";
import styles from "./settlement.module.css";
import { Guarded } from "@/components/PressGuard";

export type SettlementActions = {
  prepare: typeof prepareSettlement; confirm: typeof confirmSettlement; cancel: typeof cancelSettlement;
  check: typeof checkSettlementReceipt; list: typeof listSettlementReceipts;
};
type Ok<T extends (...args: never[]) => Promise<unknown>> = Extract<Awaited<ReturnType<T>>, { ok: true }>;
type Review = Ok<typeof prepareSettlement> & { action: SettlementAction };
type Outcome = Ok<typeof confirmSettlement> & { id: string; action: SettlementAction };
type Receipt = Ok<typeof listSettlementReceipts>["receipts"][number];

const campaignLink = (id: string) => `${SETTLEMENT_PATH}?id=${encodeURIComponent(id)}`;
/** A dropped connection rejects the call itself. The action may still have gone through, so nobody is told to repeat it. */
const lost = () => ({ ok: false as const, error: "No answer arrived. Open Your receipts and check there before you try again." });
/** What each action is called on its button, on its review and on its receipt. */
const WORDS: Record<SettlementAction, { review: string; go: string; receipt: string; icon: ReactNode }> = {
  create: { review: "Review campaign", go: "Make campaign", receipt: "Campaign made", icon: <RiAddLine size={24} /> },
  donate: { review: "Review donation", go: "Donate", receipt: "Donation", icon: <RiHandHeartLine size={24} /> },
  submit_proof: { review: "Review proof", go: "Add proof", receipt: "Proof", icon: <RiFileTextLine size={24} /> },
  approve: { review: "Review approval", go: "Approve", receipt: "Approval", icon: <RiShieldUserLine size={24} /> },
  release: { review: "Review release", go: "Release", receipt: "Release", icon: <RiSendPlaneLine size={24} /> },
  refund: { review: "Review refund", go: "Claim refund", receipt: "Refund", icon: <RiArrowGoBackLine size={24} /> },
};
const STATUS: Record<string, [word: string, tone: "success" | "warning" | "faded"]> = {
  confirmed: ["Confirmed", "success"], pending: ["No result yet", "warning"], submitting: ["No result yet", "warning"], failed: ["Failed", "faded"], expired: ["Never sent", "faded"],
};
/** Says to an open "Your receipts" that this wallet has just sent, or tried to send, something. */
const SENT = "salapi:settlement-sent";
const sent = () => { window.dispatchEvent(new Event(SENT)); };

export function SettlementHeader({ sub }: { sub: string }) {
  const back = useGoBack("/app");
  return <ScreenHeader title="USDC settlement" sub={sub} backLabel="Back" onBack={back} />;
}

function formRequest(form: FormData, action: SettlementAction, campaignId?: string) {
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

/** What this wallet can do now. `panel.action` is null when it has nothing to do; `maxShare` is the deployment's limit in percent. */
export function MemberPanel({ campaignId, panel, proofUrl, wallet, maxShare, actions }: {
  campaignId?: string; panel: { action: SettlementAction | null; title: string; text: string; finished?: boolean };
  proofUrl?: string | null; wallet: string; maxShare: number; actions: SettlementActions;
}) {
  const { action } = panel;
  const [review, setReview] = useState<Review | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter(), result = useRef<HTMLDivElement>(null);
  // What was pressed may be gone with the campaign's next step: the reader goes on from the answer.
  useEffect(() => { if (outcome) result.current?.focus(); }, [outcome]);

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || busy) return;
    const request = formRequest(new FormData(event.currentTarget), action, campaignId);
    setError(null); setOutcome(null);
    start(async () => {
      const result = await actions.prepare(request).catch(lost);
      if (result.ok) return setReview({ ...result, action });
      setError(result.error);
      // The campaign may have moved on since this page was read.
      router.refresh();
    });
  }
  function confirm({ id, action: kind }: Review) {
    start(async () => {
      setError(null);
      const result = await actions.confirm(id).catch(lost);
      setReview(null);
      if (result.ok) setOutcome({ ...result, id, action: kind });
      else setError(result.error);
      sent();
      router.refresh();
    });
  }
  function check({ id, action: kind }: Outcome) {
    start(async () => {
      setError(null);
      const result = await actions.check(id).catch(lost);
      if (!result.ok) return setError(result.error);
      setOutcome({ ...result, id, action: kind });
      sent();
      router.refresh();
    });
  }
  function close() {
    if (busy || !review) return;
    // A review that could not be cancelled was never signed, and expires by itself within two minutes.
    void actions.cancel(review.id).catch(() => {});
    setReview(null);
  }

  return <section className={`${styles.card} ${styles.next}`} data-act={action ?? undefined}>
    <span className={styles.big} data-tone={panel.finished ? "done" : undefined} aria-hidden="true">{action ? WORDS[action].icon : panel.finished ? <RiCheckDoubleLine size={24} /> : <RiTimeLine size={24} />}</span>
    <h2>{panel.title}</h2><p>{panel.text}</p>
    <div role="status" className={styles.live} ref={result} tabIndex={-1}>
      {outcome ? <Result outcome={outcome} busy={busy} onCheck={() => check(outcome)} /> : null}
      {busy && !review ? <p>Waiting for Stellar Testnet. This can take up to a minute.</p> : null}
    </div>
    {error && !review ? <p role="alert" className={styles.error}>{error}</p> : null}
    {action ? <form onSubmit={prepare} className={styles.form}>
      {action === "create" ? <>
        <Field label="Title" name="title" maxLength={120} />
        <Field label="Beneficiary wallet" name="beneficiary" maxLength={56} code />
        <Field label={`Organizer share, 0% to ${maxShare}%`} name="creatorCut" type="number" min="0" max={maxShare} step="0.01" defaultValue="0" />
        <Field label="Donations close, your local time" name="fundingDeadline" type="datetime-local" step="1" />
        <Field label="Review ends, your local time" name="reviewDeadline" type="datetime-local" step="1" />
        {[1, 2, 3].map(index => <Field key={index} label={`Approver ${index} wallet`} name="approver" maxLength={56} code />)}
      </> : null}
      {action === "donate" ? <Field label="Amount in USDC" name="amount" inputMode="decimal" placeholder="0.00" /> : null}
      {action === "submit_proof" ? <>
        <Field label="Public proof link" name="url" type="url" maxLength={512} placeholder="https://" />
        <Field label="SHA-256 fingerprint" name="hash" maxLength={64} code />
      </> : null}
      {/* Busy, it keeps the keyboard's focus: the sheet it opens hands the focus back to it. */}
      <button className={`${kit.btn} ${kit.btnFull} ${kit.btnPrimary}`} aria-busy={busy || undefined} aria-disabled={busy || undefined}>{WORDS[action].review}</button>
    </form> : null}
    {action === "approve" && proofUrl ? <a className={`${kit.btn} ${kit.btnFull} ${kit.btnSecondary}`} href={proofUrl} target="_blank" rel="noopener noreferrer">Open the proof</a> : null}
    {panel.finished ? <Link className={`${kit.btn} ${kit.btnFull} ${kit.btnSecondary}`} href={`${SETTLEMENT_PATH}?new=1`}>Make a new campaign</Link> : null}
    <p className={styles.note}>Your wallet · {wallet.slice(0, 4)}…{wallet.slice(-4)}</p>
    <BottomSheet open={!!review} onClose={close} title={review ? WORDS[review.action].review : ""} closeLabel="Cancel">
      {review ? <ReviewBody key={review.id} review={review} busy={busy} onConfirm={() => confirm(review)} onCancel={close} /> : null}
    </BottomSheet>
  </section>;
}

function Field({ label, code, ...input }: { label: string; code?: boolean } & React.ComponentProps<"input">) {
  return <label><span>{label}</span><input {...input} required autoComplete="off" spellCheck={code ? false : undefined} data-code={code || undefined} /></label>;
}

function ReviewBody({ review, busy, onConfirm, onCancel }: { review: Review; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const [end] = useState(() => performance.now() + review.seconds * 1000), [seconds, setSeconds] = useState(review.seconds);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((end - performance.now()) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [end]);
  const expired = !busy && !seconds;
  const [zone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  return <div lang="en">
    <dl className={styles.review}>
      {[...review.rows, { label: "Network fee", value: review.fee }].map(({ label, value, full, at }: Review["rows"][number]) => <div key={label}>
        <dt>{label}</dt><dd>{at ? settlementWhen(at, zone, true) : value}{full ? <small>{full}</small> : null}</dd></div>)}
    </dl>
    <Guarded className={kit.sheetActions}>
      {/* Never `disabled`: the focus would fall out of the sheet as it expires. */}
      <button type="button" className={`${kit.btn} ${kit.btnFull} ${kit.btnPrimary} ${expired ? styles.expired : ""}`} aria-busy={busy || undefined} aria-disabled={busy || expired || undefined}
        onClick={() => { if (!busy && !expired) onConfirm(); }}>{busy ? "Waiting for Stellar…" : WORDS[review.action].go}</button>
      <button type="button" className={`${kit.btn} ${kit.btnFull} ${kit.btnSecondary}`} disabled={busy} onClick={onCancel}>Cancel</button>
    </Guarded>
    {busy || expired ? null : <p className={styles.expires} role="timer">Expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</p>}
    <p className={styles.expires} role="status">{busy ? "This can take up to a minute. Keep this page open." : expired ? "This review expired. Cancel it and review again." : null}</p>
  </div>;
}

function Result({ outcome, busy, onCheck }: { outcome: Outcome; busy: boolean; onCheck: () => void }) {
  const [word, tone] = STATUS[outcome.status] ?? [outcome.status, "faded"];
  return <div className={styles.result}>
    <p><b>{WORDS[outcome.action].receipt}</b> <span className={kit.chip} data-tone={tone}>{word}</span></p>
    {outcome.reason ? <p>{outcome.reason}</p> : outcome.status === "pending" ? <p>It was sent, but Stellar has not answered yet. Do not send it again.</p> : null}
    <p className={styles.links}>
      {outcome.link ? <a href={outcome.link} target="_blank" rel="noopener noreferrer">View on Stellar</a> : null}
      {outcome.campaignId ? <Link href={campaignLink(outcome.campaignId)}>Open campaign #{outcome.campaignId}</Link> : null}
      {outcome.status === "pending" ? <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) onCheck(); }}>Check status</button> : null}
    </p>
  </div>;
}

/** This wallet's own sent actions, read when the card is opened. One without a result keeps the wallet from sending more. */
export function SettlementReceipts({ actions }: { actions: SettlementActions }) {
  const [rows, setRows] = useState<Receipt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter(), card = useRef<HTMLDetailsElement>(null);
  async function refresh() {
    const result = await actions.list().catch(() => ({ ok: false as const, error: "No answer arrived. Close this and open it again." }));
    if (result.ok) { setRows(result.receipts); setError(null); }
    else setError(result.error);
  }
  useEffect(() => {
    const again = () => { if (card.current?.open) start(refresh); };
    window.addEventListener(SENT, again);
    return () => window.removeEventListener(SENT, again);
  });
  return <details ref={card} className={`${styles.card} ${styles.fold}`} onToggle={event => { if (event.currentTarget.open) start(refresh); }}>
    <summary><h2>Your receipts</h2><RiArrowDownSLine size={22} aria-hidden="true" /></summary>
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    {!rows && !error ? <p className={styles.note} role="status">Reading your receipts…</p> : null}
    {rows?.length === 0 ? <p className={styles.note}>This wallet has sent nothing here yet.</p> : null}
    {rows?.length ? <ul>{rows.map(row => {
      const [word, tone] = STATUS[row.status] ?? [row.status, "faded"], open = row.status === "pending" || row.status === "submitting";
      return <li key={row.id} className={styles.receipt}>
        <p><b>{WORDS[row.action as SettlementAction]?.receipt ?? row.action}</b> <span className={kit.chip} data-tone={tone}>{row.link ? word : "Never sent"}</span></p>
        <p className={styles.links}>
          {row.link ? <a href={row.link} target="_blank" rel="noopener noreferrer">View on Stellar</a> : null}
          {row.campaignId ? <Link href={campaignLink(row.campaignId)}>Campaign #{row.campaignId}</Link> : null}
          {open ? <button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) start(async () => {
            const result = await actions.check(row.id).catch(lost);
            if (!result.ok) return setError(result.error);
            await refresh();
            // This button goes with a final answer.
            if (result.status !== "pending") card.current?.querySelector("summary")?.focus();
            router.refresh();
          }); }}>Check status</button> : null}
        </p>
      </li>;
    })}</ul> : null}
  </details>;
}
