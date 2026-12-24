"use client";

// wallet.salapi.app "/" (docs/noncustodial-wallet/DESIGN.md §6.3): the signed-in owner moves their Salapi wallet to a
// passkey in three steps, each with one button and at most one passkey prompt. The server and the chain say which step
// is next (lib/server/passkeyWallet.ts), so a page closed halfway opens again where it was, and a lost answer is read,
// never assumed. Before the last step the owner can still stop and keep the wallet as it was.
import { Networks, TransactionBuilder, hash, type Transaction } from "@stellar/stellar-sdk/base";
import { RiAlarmWarningLine, RiCheckLine, RiShieldCheckLine, RiTimeLine, RiWindowLine } from "@remixicon/react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n/config";
import { passkeyCopy, type PasskeyIssue } from "@/lib/i18n/passkey-wallet";
import { madePasskey, passkeyStep, rememberPasskey, type PasskeyKey as Key } from "@/lib/passkey-page";
import { PasskeyProblem, hexOf, signWithPasskey } from "@/lib/passkey-sign";
import { passkeyLinkMessage } from "@/lib/passkey-wallet";
import type { PasskeyKeyProps } from "./PasskeyKey";
import { Action, LinkAction, Loading, Problem, TextAction, WalletPage, cx, kit, salapi } from "./WalletPage";
import styles from "./PasskeyWallet.module.css";

/** Turnkey's kit, only once the first step is on screen. */
const PasskeyKey = dynamic<PasskeyKeyProps>(() => import("./PasskeyKey"), { ssr: false });

type Status = { allowed: boolean; custody: "server" | "turnkey"; walletAddress: string; stage: "none" | "started" | "linked" | "signer_added" | "done" };
type Challenge = { stage: Status["stage"]; userId: string; walletAddress: string; nonce: string; expiresAt: string; handle: string | null };
type LastStep = { transactionXdr: string; signer: string; subOrgId: string; at: number };

const CONTINUE = `${salapi}/you/security`;
/** The last step lives 120 seconds; asked again when this old, so the passkey never approves one about to expire. */
const LAST_STEP_MS = 45_000;
/** How the phone lists this passkey. Turnkey takes 1 to 64 letters, digits, spaces, dashes, underscores, colons and
 *  slashes: an "@" is refused before any prompt. */
const passkeyName = (handle: string | null) => `Salapi ${handle ?? ""}`.replace(/[^\w :/-]/g, "").trim().slice(0, 64);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The hash K signs in the last step, or a refusal: nothing but "Salapi's key off, on this wallet" is ever signed here. */
function masterOffHash(transactionXdr: string, wallet: string): string {
  const transaction = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET) as Transaction;
  const [only, ...rest] = transaction.operations;
  if (transaction.source !== wallet || rest.length || only?.type !== "setOptions" || only.masterWeight !== 0 || only.source !== undefined
    || (["signer", "lowThreshold", "medThreshold", "highThreshold", "homeDomain", "setFlags", "clearFlags", "inflationDest"] as const).some(field => only[field] !== undefined))
    throw new PasskeyProblem("mismatch");
  return hexOf(transaction.hash());
}

export default function MoveWallet({ locale, organizationId, authProxyConfigId }: { locale: Locale; organizationId: string; authProxyConfigId: string }) {
  const t = passkeyCopy(locale);
  const [status, setStatus] = useState<Status | PasskeyIssue | null>(null);
  const [made, setMade] = useState<Key | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<PasskeyIssue | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [undone, setUndone] = useState(false);
  const challenge = useRef<Challenge | null>(null), lastStep = useRef<LastStep | null>(null);
  const heading = useRef<HTMLSpanElement>(null), shownStep = useRef(0);

  const load = useCallback(async (): Promise<Status["stage"] | null> => {
    try {
      const next = await passkeyStep<Status>("status");
      setMade(next.stage === "none" || next.stage === "started" ? madePasskey(next.walletAddress) : null);
      setStatus(next);
      return next.stage;
    } catch (error) {
      setStatus(current => current && typeof current === "object" ? current : error instanceof PasskeyProblem ? error.issue : "unavailable");
      return null;
    }
  }, []);
  useEffect(() => { const first = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(first); }, [load]);

  const read = status && typeof status === "object" ? status : null;
  const step = !read || read.stage === "done" ? 0 : read.stage === "signer_added" ? 3 : read.stage === "linked" || made ? 2 : 1;
  const allowed = read?.allowed === true;

  const readChallenge = useCallback(async () => {
    const saved = challenge.current;
    if (saved && Date.parse(saved.expiresAt) - Date.now() > 60_000) return saved;
    const fresh = await passkeyStep<Challenge>("start", { body: {} });
    setHandle(fresh.handle);
    return challenge.current = fresh;
  }, []);
  const readLastStep = useCallback(async () => {
    if (lastStep.current && Date.now() - lastStep.current.at < LAST_STEP_MS) return lastStep.current;
    return lastStep.current = { ...await passkeyStep<Omit<LastStep, "at">>("master-prepare", { body: {} }), at: Date.now() };
  }, []);

  // What a tap signs is read before the tap, so the passkey prompt opens in it. It also says early why a wallet can't move.
  useEffect(() => {
    if (!allowed || (step !== 1 && step !== 2)) return;
    let live = true;
    readChallenge().catch(error => { if (live && error instanceof PasskeyProblem) setIssue(error.issue); });
    return () => { live = false; };
  }, [allowed, step, readChallenge]);
  useEffect(() => {
    if (!allowed || step !== 3 || !agreed) return;
    let live = true;
    readLastStep().catch(error => { if (live && error instanceof PasskeyProblem) setIssue(error.issue); });
    return () => { live = false; };
  }, [allowed, step, agreed, readLastStep]);
  // A step that just finished hands the reader to the next one.
  useEffect(() => {
    if (step && shownStep.current && shownStep.current !== step) heading.current?.focus();
    shownStep.current = step;
  }, [step]);

  /** One tap: its work, then where the wallet is now, whatever became of it. */
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setIssue(null); setUndone(false);
    let problem: PasskeyIssue | null = null;
    try { await work(); } catch (error) { problem = error instanceof PasskeyProblem ? error.issue : "unavailable"; }
    let stage = await load();
    // Sent, but Stellar's public record is a moment behind: looked at once more before anything is said.
    if (problem === "pending") { await wait(4_000); const later = await load(); if (later !== stage) problem = null; stage = later; }
    if (stage === "done") problem = null;
    setIssue(problem); setBusy(false);
  }
  const link = () => run(async () => {
    const start = await readChallenge();
    if (start.stage === "none" || start.stage === "started") {
      if (!made) throw new PasskeyProblem("changed");
      const signature = await signWithPasskey({ ...made, hex: hexOf(hash(passkeyLinkMessage(start))) });
      challenge.current = null;
      await passkeyStep("link", { body: { signer: made.key, subOrgId: made.subOrgId, signature } });
    }
    challenge.current = null;
    await passkeyStep("signer", { body: {} });
    rememberPasskey(start.walletAddress, null);
  });
  const finish = () => run(async () => {
    if (!read) return;
    const last = await readLastStep();
    const signature = await signWithPasskey({ key: last.signer, subOrgId: last.subOrgId, hex: masterOffHash(last.transactionXdr, read.walletAddress) });
    lastStep.current = null;
    await passkeyStep("master-submit", { body: { transactionXdr: last.transactionXdr, signature } });
  });
  const undo = () => run(async () => {
    await passkeyStep("undo", { body: {} });
    challenge.current = lastStep.current = null;
    setAgreed(false); setUndone(true);
  });

  if (!status) return <Loading t={t} />;
  if (!read) return <WalletPage t={t} back={`${salapi}/app`} title={t("setupTitle")}
    actions={status === "signin" ? <LinkAction href={`${salapi}/signin?next=%2Fyou%2Fsecurity`}>{t("signIn")}</LinkAction>
      : <Action busy={busy} busyLabel={t("loading")} onClick={() => { setBusy(true); setStatus(null); void load().then(() => setBusy(false)); }}>{t("again")}</Action>}>
    <Problem t={t} issue={status as PasskeyIssue} />
  </WalletPage>;
  if (!step) return <WalletPage t={t} actions={<LinkAction href={`${salapi}/app`}>{t("back")}</LinkAction>}>
    <div className={styles.finished}>
      <div className={kit.check} aria-hidden><RiCheckLine size={32} /></div>
      <h1>{t("movedTitle")}</h1><p>{t("movedText")}</p>
      <p className={styles.address}>{read.walletAddress}</p>
    </div>
  </WalletPage>;
  // Off the list, or an instance without Turnkey: nothing to start. A move already begun can still be undone.
  const begun = read.stage === "linked" || read.stage === "signer_added";
  const stop = begun ? <TextAction disabled={busy} onClick={() => void undo()}>{t("undo")}</TextAction> : null;
  if (!allowed || !organizationId || !authProxyConfigId) return <WalletPage t={t} back={CONTINUE} title={t("setupTitle")}
    actions={<><LinkAction href={CONTINUE}>{t("back")}</LinkAction>{stop}</>}>
    <Problem t={t} issue={issue ?? "not_allowed"} />
  </WalletPage>;

  const blocked = issue !== null && ["organizer", "savings", "arisan", "old_campaign", "usdc_off", "other_signer"].includes(issue);
  const steps = [["step1", "step1Text"], ["step2", "step2Text"], ["step3", "step3Text"]] as const;
  return <WalletPage t={t} back={CONTINUE} title={t("setupTitle")} actions={<>
    {step === 1 ? <PasskeyKey t={t} name={passkeyName(handle)} organizationId={organizationId} authProxyConfigId={authProxyConfigId}
      disabled={blocked} onProblem={next => { setIssue(next); setUndone(false); }} onKey={key => { rememberPasskey(read.walletAddress, key); setMade(key); }} />
      : step === 2 ? <Action busy={busy} busyLabel={t("working")} disabled={blocked} onClick={() => void link()}>{t(read.stage === "linked" ? "linkContinue" : "link")}</Action>
        : <Action busy={busy} busyLabel={t("working")} disabled={blocked || !agreed} onClick={() => void finish()}>{t("finish")}</Action>}
    {step === 2 && !begun ? <TextAction disabled={busy} onClick={() => { rememberPasskey(read.walletAddress, null); setMade(null); setIssue(null); }}>{t("otherPasskey")}</TextAction> : stop}
  </>}>
    {step === 1 ? <p className={styles.lead}>{t("setupLead")}</p> : null}
    <ol className={cx(kit.rows, styles.steps)} aria-label={t("stepsLabel")}>
      {steps.map(([name, text], index) => {
        const state = index + 1 < step ? "done" : index + 1 === step ? "now" : "next";
        return <li key={name} className={styles.step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
          <span className={styles.number} aria-hidden>{state === "done" ? <RiCheckLine size={18} /> : index + 1}</span>
          <div>
            <span className={styles.stepName} ref={state === "now" ? heading : undefined} tabIndex={state === "now" ? -1 : undefined}>
              {t(name)}{state === "done" ? <span className={kit.srOnly}> ({t("stepDone")})</span> : null}
            </span>
            {state === "now" ? <span className={styles.stepText}>{t(text)}</span> : null}
          </div>
        </li>;
      })}
    </ol>
    {step === 3 ? <label className={styles.understand}><input type="checkbox" checked={agreed} disabled={busy} onChange={event => { setAgreed(event.target.checked); setIssue(null); }} /><span>{t("understand")}</span></label> : null}
    <Problem t={t} issue={issue} />
    {undone && !issue ? <p className={styles.note} role="status">{t("undone")}</p> : null}
    <dl className={cx(kit.rows, styles.facts)}>
      {step === 1 ? <>
        <div className={styles.fact}><RiShieldCheckLine size={24} aria-hidden /><dt>{t("sameTitle")}</dt><dd>{t("sameText")}</dd></div>
        <div className={styles.fact}><RiWindowLine size={24} aria-hidden /><dt>{t("changesTitle")}</dt><dd>{t("changesText")}</dd></div>
      </> : null}
      <div className={styles.fact}><RiTimeLine size={24} aria-hidden /><dt>{t("notYetTitle")}</dt><dd>{t("notYetText")}</dd></div>
      <div className={styles.fact} data-tone="warning"><RiAlarmWarningLine size={24} aria-hidden /><dt>{t("riskTitle")}</dt><dd>{t("riskText")}</dd></div>
    </dl>
    <p className={styles.note}>{t("walletIs")}: <span className={styles.address}>{read.walletAddress}</span><br />{t("testnet")}</p>
  </WalletPage>;
}
