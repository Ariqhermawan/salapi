"use client";

// wallet.salapi.app "/sign#<review id>": the owner approves one payment they reviewed in Salapi. What it does is read from
// the transaction on this page (lib/passkey-review.ts); the passkey signs its hash, the server checks that signature
// against the review and saves it, and the Salapi screen that opened this window confirms. One tap, one prompt.
import { Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk/base";
import { RiAlarmWarningLine, RiCheckLine } from "@remixicon/react";
import { useCallback, useEffect, useState } from "react";
import type { Locale } from "@/lib/i18n/config";
import { passkeyCopy, type PasskeyIssue } from "@/lib/i18n/passkey-wallet";
import { passkeyStep } from "@/lib/passkey-page";
import { describeTransaction, shortAddress, type PasskeyContracts, type ReviewWords } from "@/lib/passkey-review";
import { PasskeyProblem, hexOf, signWithPasskey } from "@/lib/passkey-sign";
import { Action, LinkAction, Loading, Problem, TextAction, WalletPage, kit, salapi } from "./WalletPage";
import styles from "./PasskeyWallet.module.css";

type Review = { id: string; walletAddress: string; transactionXdr: string; secondsLeft: number; signer: string; subOrgId: string; signed: boolean };
type Open = { review: Review; transaction: Transaction; until: number };

/** Salapi opened this window, so it can close it. Where it can't (a tab of its own), Salapi opens here instead. */
function leave() {
  window.close();
  window.setTimeout(() => { window.location.href = `${salapi}/app`; }, 500);
}

export default function ApprovePayment({ locale, contracts }: { locale: Locale; contracts: PasskeyContracts }) {
  const t = passkeyCopy(locale);
  const say = (words: string | ReviewWords) => typeof words === "string" ? words : t(words.key, words.vars);
  const [open, setOpen] = useState<Open | null>(null);
  const [issue, setIssue] = useState<PasskeyIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [left, setLeft] = useState(0);

  const load = useCallback(async () => {
    setIssue(null);
    try {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) throw new PasskeyProblem("no_review");
      const { review } = await passkeyStep<{ review: Review }>("review", { id });
      const transaction = TransactionBuilder.fromXDR(review.transactionXdr, Networks.TESTNET) as Transaction;
      if (transaction.source !== review.walletAddress) throw new PasskeyProblem("mismatch");
      setLeft(review.secondsLeft); setDone(review.signed);
      setOpen({ review, transaction, until: performance.now() + review.secondsLeft * 1000 });
    } catch (error) { setIssue(error instanceof PasskeyProblem ? error.issue : "unavailable"); }
  }, []);
  useEffect(() => { const first = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(first); }, [load]);
  // Salapi sends a window that is still open on to the next review, and only its #id changes: read that one from the start.
  useEffect(() => {
    const next = () => window.location.reload();
    window.addEventListener("hashchange", next);
    return () => window.removeEventListener("hashchange", next);
  }, []);
  useEffect(() => {
    if (!open || done) return;
    const tick = window.setInterval(() => setLeft(Math.max(0, Math.ceil((open.until - performance.now()) / 1000))), 1_000);
    return () => window.clearInterval(tick);
  }, [open, done]);

  async function approve() {
    if (!open || busy) return;
    setBusy(true); setIssue(null);
    try {
      const { review, transaction } = open;
      const signature = await signWithPasskey({ key: review.signer, subOrgId: review.subOrgId, hex: hexOf(transaction.hash()) });
      await passkeyStep("review", { body: { id: review.id, signature } });
      setDone(true);
      window.setTimeout(() => window.close(), 900);
    } catch (error) { setIssue(error instanceof PasskeyProblem ? error.issue : "unavailable"); }
    finally { setBusy(false); }
  }

  if (done) return <WalletPage t={t} actions={<Action onClick={leave}>{t("back")}</Action>}>
    <div className={styles.finished} role="status">
      <div className={kit.check} aria-hidden><RiCheckLine size={32} /></div>
      <h1>{t("approvedTitle")}</h1><p>{t("approvedText")}</p>
    </div>
  </WalletPage>;
  if (!open && !issue) return <Loading t={t} />;
  const problem = issue ?? (left <= 0 && !busy ? "review_gone" : null);
  if (!open || problem === "review_gone" || problem === "signin") return <WalletPage t={t} title={t("signTitle")} actions={<>
    {problem === "signin" ? <LinkAction href={`${salapi}/signin`}>{t("signIn")}</LinkAction>
      : problem === "unavailable" ? <Action onClick={() => void load()}>{t("again")}</Action> : <Action onClick={leave}>{t("back")}</Action>}
    {problem === "unavailable" ? <TextAction onClick={leave}>{t("back")}</TextAction> : null}
  </>}><Problem t={t} issue={problem} /></WalletPage>;

  const text = describeTransaction(open.transaction, contracts);
  const row = (label: string, value: string) => <div className={kit.row} key={label}><span className={kit.rowLabel}>{label}</span><span className={kit.rowValue}>{value}</span></div>;
  return <WalletPage t={t} title={t("signTitle")} actions={<>
    <Action busy={busy} busyLabel={t("working")} onClick={() => void approve()}>{t("approve")}</Action>
    <TextAction disabled={busy} onClick={leave}>{t("cancel")}</TextAction>
  </>}>
    {"raw" in text ? <section className={kit.card}>
      <p className={styles.problem}><RiAlarmWarningLine size={20} aria-hidden /><span><strong>{t("rawTitle")}</strong><br />{t("rawText")}</span></p>
      <ul className={styles.raw}>{text.raw.map((line, index) => <li key={index}>{line}</li>)}</ul>
    </section> : <p className={styles.amount}>{say(text.title)}</p>}
    <section className={kit.rows}>
      {"raw" in text ? null : text.rows.map(item => row(t(item.label), say(item.value)))}
      {row(t("from"), shortAddress(open.review.walletAddress))}
      {row(t("fee"), t("feePaid"))}
      {row(t("timeLeft"), `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`)}
    </section>
    <Problem t={t} issue={problem} />
    <p className={styles.note}>{t("testnet")}</p>
  </WalletPage>;
}
