"use client";

// The organizer's page of one Cause v5 (canvas F0, F1, F2, U3, U8): withdraw, show what it bought, take your fee and tips. The
// steps sit in the same places in every state; only what each card says changes. Every amount is the server's.
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine, RiErrorWarningLine, RiHeart3Line, RiInformationLine, RiLock2Line, RiTimeLine } from "@remixicon/react";
import MediaImage from "@/components/ui/MediaImage";
import { useWebView } from "@/components/WebView";
import { Chip, WalletButton, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { arrivedSince, problemText, readBack, shownSteps, unknownYet, withdrawalMark, withdrawalTold, type ScreenProblem } from "@/lib/cause-v5-form";
import { withdrawSplit } from "@/lib/cause-v5-money";
import { donationsOpen } from "@/lib/cause-v5-settings";
import type { CauseV5BlockReason, CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5StepState, CauseV5ViewResult, CauseV5Withdrawal } from "@/lib/cause-v5-view";
import { FIRST_WITHDRAWAL_NOTE } from "@/lib/cause-v5-withdrawal";
import { exchangeName } from "@/lib/i18n/cause-v5";
import { causeV5ReturnsCopy } from "@/lib/i18n/cause-v5-returns";
import { formatUsdcFees, formatUsdcList } from "@/lib/usdc-money";
import { droppingMoneyReads, invalidateMoneyReads } from "@/lib/ui/private-cache";
import { useGoBack } from "@/lib/ui/useGoBack";
import CauseSettings from "./CauseSettings";
import IncomeSend, { incomeWaits, IncomeStatus, type IncomeTask } from "./IncomeSend";
import { cx, ends, lastFour, receiptHref, useCauseV5 } from "./parts";
import ProofSheet from "./ProofSheet";
import SendAgain, { type Answer } from "./SendAgain";
import WithdrawSheet, { type WithdrawStart } from "./WithdrawSheet";
import styles from "./CauseV5.module.css";

/** How often an unknown outcome is read again, and for how long (a payment to the exchange lives at most 5 minutes). */
const RECONCILE_MS = 5_000;
const RECONCILE_TRIES = 72;
const PAYMENT_LIFE_MS = 5 * 60_000;
/** The actions that move no money: an address check, a review, another look at Stellar, "Yes, I see it". */
const QUIET = /^(?:check|prepare|reconcile|markSeen)/;

type Sheet = "history" | "help" | "proof" | "share" | "send" | "resend" | "again" | "how" | null;

/** The last withdrawal waits in the cause's own wallet and may still go on from there. */
const withdrawalWaits = ({ withdrawals: [last], can }: CauseV5OrganizerView): boolean => last?.state === "not_sent" && can.send.allowed;

export default function ManageScreen({ view: served, actions: given, withdraw }: {
  view: CauseV5OrganizerView; actions: CauseV5OrganizerActions;
  /** This is the withdraw address (`/manage/v5-1/withdraw`): the sheet is open, on the camera when `scan`. */
  withdraw?: { scan: boolean };
}) {
  const { t, moment, clock, day, locale } = useCauseV5();
  const b = causeV5ReturnsCopy(locale);
  // Home keeps what each cause still holds: here and in the sheets below, a write drops it.
  const actions = useMemo(() => droppingMoneyReads(given, QUIET), [given]);
  const router = useRouter();
  const goBack = useGoBack("/app");
  const web = useWebView();
  const [view, setView] = useState(served);
  const [from, setFrom] = useState(served);
  // A fresh read from the server replaces what an action answered before it.
  if (from !== served) { setFrom(served); setView(served); }
  const canStart = view.can.withdraw.allowed && view.recordsAvailable;
  // The camera loads the withdraw address anew, also while naming another address for money that waits in the cause wallet.
  const waits = withdraw?.scan && withdrawalWaits(view) ? view.withdrawals[0] : undefined;
  const [flow, setFlow] = useState<{ open: boolean; id: number; start: WithdrawStart }>({ open: !!withdraw && canStart || !!waits, id: 0, start: { scan: withdraw?.scan, held: waits } });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState<"send" | "seen" | "share" | "read" | IncomeTask | null>(null);
  const [problem, setProblem] = useState<ScreenProblem | null>(null);
  // A payment whose answer never came. It is over when its row changes, or when it can no longer arrive (`until`): a
  // read that shows nothing new before that is not an answer, and no second payment may start.
  const [lost, setLost] = useState<{ mark: string; until: number } | null>(null);
  const unanswered = lost !== null && withdrawalMark(view) === lost.mark;

  const last = view.withdrawals[0] ?? null;
  const practice = view.network === "testnet";
  const ex = exchangeName(t, last?.exchange ?? view.destination?.exchange ?? "binance", practice);
  const percent = view.organizerFeeBps / 100;
  // Nothing here is a limit someone types against: the contract moves each of these amounts whole.
  const money = formatUsdcList;
  const pool = BigInt(view.poolUnits), withdrawn = BigInt(view.withdrawnUnits), claimable = BigInt(view.share.claimableUnits), held = BigInt(view.share.heldUnits);
  const steps = shownSteps(view);
  // A review of money that is no longer there to send is over: it closes, and what came of it is told on the page.
  if (sheet === "again" ? !incomeWaits(view) : sheet === "resend" ? !withdrawalWaits(view) || unanswered : sheet === "send" && (claimable === 0n || !view.income.destination)) setSheet(null);
  // Frozen is for good: the contract has no way back, and what is left is the donors' again (contracts/cause-campaign-v5).
  // It reads as closed a year later, and then `can.send` still says it.
  const stop = view.can.send.allowed ? null : view.can.send.reason;
  const frozen = view.state === "Frozen" || stop === "frozen" || problem === "frozen", over = steps.withdraw === "locked";
  const checking = last?.state === "checking" || unanswered;
  const reading = unanswered || unknownYet(view);
  const loseTrack = (until: number) => setLost({ mark: withdrawalMark(view), until });
  // A review that took a while to come opens over nothing the organizer opened meanwhile, and closes only its own sheet.
  const sheetFor = (kind: "send" | "resend" | "again") => ({ problem, open: sheet === kind, setOpen: (open: boolean) => { setProblem(null); setSheet(now => open ? now ?? kind : now === kind ? null : now); } });

  async function act(kind: NonNullable<typeof busy>, work: () => Promise<Answer>): Promise<boolean> {
    setBusy(kind); setProblem(null);
    try {
      const result = await work();
      if (result.view) setView(result.view);
      if (result.ok) return true;
      if (result.code === "checking" && kind === "send") loseTrack(Date.now() + PAYMENT_LIFE_MS);
      else setProblem(result.code === "checking" && (kind === "share" || kind === "income" || kind === "again") ? "unknown" : result.code);
    } catch { if (kind === "send") loseTrack(Date.now() + PAYMENT_LIFE_MS); else setProblem("unavailable"); } finally { setBusy(null); }
    return false;
  }

  // An unknown outcome is read until it is known, and never sent again from here.
  const reconcile = useRef(actions.reconcile);
  useEffect(() => { reconcile.current = actions.reconcile; });
  useEffect(() => {
    if (!reading) return;
    let left = RECONCILE_TRIES, active = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (--left < 0) { window.clearInterval(timer); return; }
      const asked = Date.now();
      void reconcile.current(view.routeId).then(result => {
        if (!active || !result.ok) return;
        setView(result.view);
        setLost(now => now && asked > now.until + RECONCILE_MS ? null : now);
      }).catch(() => { /* Read again on the next turn. */ });
    }, RECONCILE_MS);
    // Settled, or left before it was: what Home read meanwhile may be from before the payment landed.
    return () => { active = false; window.clearInterval(timer); invalidateMoneyReads(); };
  }, [reading, view.routeId]);

  const openWithdraw = (start: WithdrawStart = {}) => { setSheet(null); setProblem(null); setFlow(now => ({ open: true, id: now.id + 1, start })); };
  const closeWithdraw = () => { setFlow(now => ({ ...now, open: false })); if (withdraw) router.replace(`/manage/${view.routeId}`, { scroll: false }); };

  const blockLine = (reason: CauseV5BlockReason) =>
    reason === "withdrawals_closed" ? t("Withdrawals closed on {date}.", { date: day(view.withdrawClosesAt) })
      : problemText(t, reason, ex);
  /** Reasons the page already says in another way (the step is locked, a card asks, the amount is $0.00). */
  const saidElsewhere: CauseV5BlockReason[] = ["nothing_to_withdraw", "withdrawal_in_flight", "arrival_not_confirmed", "nothing_withdrawn", "nothing_new_to_prove", "proof_needed", "nothing_to_claim"];
  const blocked = (step: "withdraw" | "proof" | "claim") => { const can = view.can[step]; return can.allowed || saidElsewhere.includes(can.reason) ? null : <p className={cx(styles.small, styles.warn)}>{blockLine(can.reason)}</p>; };

  const amountOf = (row: CauseV5Withdrawal) => money(row.arriveUnits);
  const receipt = (row: CauseV5Withdrawal) => row.hash ? <Link className={styles.link} href={receiptHref(row.hash)}>{t("See receipt")}</Link> : null;

  /** U3, U8's way in, and the states where the money is between the cause and the exchange. */
  const standing = checking ? <Standing tone="wait" icon={<RiTimeLine size={20} aria-hidden />} title={t("Checking with Stellar")}>
      <p role="status">{unanswered ? t("We lost the connection. Salapi is checking what happened. Don't send it again.") : t("This can take up to 5 minutes. Nothing is sent twice.")}</p>
    </Standing>
    : last?.state === "not_sent" && frozen ? <Standing tone="warning" icon={<RiErrorWarningLine size={20} aria-hidden />} title={b("{amount} goes back to donors", { amount: amountOf(last) })}>
      <p>{b("Salapi stopped this cause before this money reached {ex}. It is still in this cause's own wallet, and each donor takes back their part.", { ex })}</p>
      <Link className={cx(kit.btn, kit.btnFull, kit.btnSecondary, styles.linkButton)} data-kind="secondary" href="/you/feedback">{t("Ask Salapi for help")}</Link>
    </Standing>
    : last?.state === "not_sent" && (stop === "under_review" || stop === "held") ? <Standing tone="warning" icon={<RiErrorWarningLine size={20} aria-hidden />} title={t("{amount} is on hold", { amount: amountOf(last) })}>
      <p>{t("It is not lost. It is still in this cause's own wallet.")}</p>
      <p>{stop === "held" ? blockLine(stop) : t("Salapi is checking a report on this cause. Nothing can be sent to {ex} until this is done.", { ex })}</p>
      <Link className={cx(kit.btn, kit.btnFull, kit.btnSecondary, styles.linkButton)} data-kind="secondary" href="/you/feedback">{t("Ask Salapi for help")}</Link>
    </Standing>
    : last?.state === "not_sent" ? <Standing tone="warning" icon={<RiErrorWarningLine size={20} aria-hidden />} title={t("Not sent to {ex} yet", { ex })}>
      <p>{t("{amount} left the cause's donations but has not reached {ex}. It is safe in this cause's wallet.", { amount: amountOf(last), ex })}</p>
      {last.refused ? <p role="status">{problemText(t, last.refused, ex)}</p> : null}
      <SendAgain title={t("Check before you send")} labelledBy="v5-resend" note={t("This repeats only the last payment, to the same address.")} busy={busy} task="send" act={act} cardTells={withdrawalTold}
        prepare={() => actions.prepareSendAgain(last.id)} confirm={actions.confirmSendAgain} {...sheetFor("resend")} />
      <p>{t("This repeats only the last payment, to the same address.")}</p>
      <WalletButton kind="secondary" disabled={busy !== null} onClick={() => openWithdraw({ held: last })}>{t("Use a different address")}</WalletButton>
    </Standing>
      : last?.state === "sent" && practice ? <Standing tone="done" icon={<RiCheckLine size={20} aria-hidden />} title={t("{amount} reached the practice exchange", { amount: amountOf(last) })}>
        <p>{t("Checked on Stellar. On Mainnet we will ask if you see it in your own exchange.")}</p>
        <WalletButton busy={busy === "seen"} onClick={() => void act("seen", () => actions.markSeen(last.id))}>{pool > 0n ? t("Open the rest") : t("Got it")}</WalletButton>
        {receipt(last)}
      </Standing>
        : last?.state === "sent" ? <Standing tone="ask" icon={<RiTimeLine size={20} aria-hidden />} title={t("{amount} sent to {ex}", { amount: amountOf(last), ex })}>
          <p>{t("{time} · usually 5 minutes, sometimes 10", { time: moment(last.at) })}</p>
          <b className={styles.question}>{t("Do you see {amount} in {ex}?", { amount: amountOf(last), ex })}</b>
          <div className={styles.pair}>
            <WalletButton busy={busy === "seen"} onClick={() => void act("seen", () => actions.markSeen(last.id))}>{t("Yes, I see it")}</WalletButton>
            <WalletButton kind="secondary" disabled={busy !== null} onClick={() => setSheet("help")}>{t("Not yet")}</WalletButton>
          </div>
          {pool > 0n ? <p>{t("You can withdraw the rest after you confirm.")}</p> : null}
        </Standing>
          : last?.state === "failed" ? <p className={cx(styles.small, styles.warn)} role="status">{t("That withdrawal didn't go through. Nothing left the cause.")}</p> : null;
  const waiting = checking || last?.state === "not_sent" || last?.state === "sent";

  const ready = claimable > 0n;
  // On Mainnet a sent withdrawal has not "reached" the exchange until the organizer sees it there.
  const reached = arrivedSince(practice ? view.withdrawals : view.withdrawals.filter(row => row.state !== "sent"), null);
  const all = pool > 0n && !over ? withdrawSplit(pool, view.organizerFeeBps) : null;
  // The big figure is what reaches the exchange (Ariq, 22 December 2026); the line under it says what donors gave.
  const [fees, share] = all ? formatUsdcFees(all.toCause, [all.vault + all.salapi, all.organizer]) : [];
  const reaches = all ? percent > 0
    ? t("From {donations} in donations. {fees} is fees and {share} is your own {percent}% fee, kept for you.", { donations: money(pool), fees, share, percent })
    : t("From {donations} in donations. {fees} is fees.", { donations: money(pool), fees }) : null;
  // Not the pool: donors can have taken every donation back.
  const empty = view.donatedUnits === "0";
  const figure = <div className={styles.figure}><small>{over ? t("Donations left") : t("Still to withdraw")}</small><b>{money(over ? pool : all?.toCause ?? 0n)}</b></div>;

  const step1 = <section className={styles.card} aria-label={t("This cause's donations")} data-next={(steps.withdraw === "open" && !empty) || undefined} data-done={steps.withdraw === "done" || undefined}>
    <div className={styles.cardHead}><span className={styles.badge} aria-hidden><RiHeart3Line size={20} /></span>
      <span className={styles.text}><b>{t("This cause's donations")}</b><small>{t("From donors. Kept safe until you withdraw it.")}</small></span></div>
    {standing}
    {empty ? donationsOpen(view.state) ? <div className={styles.stackTight}><b className={kit.labelMd}>{t("No donations yet")}</b><p className={styles.small}>{t("When someone donates, the money waits here until you withdraw it.")}</p>
      <ShareCause routeId={view.routeId} title={view.title} label={t("Share your cause")} /></div>
      : <p className={styles.small}>{t("This cause closed without any donations.")}</p> : <>
      <div className={styles.phoneOnly}>{figure}{reaches ? <p className={cx(styles.small, styles.calm)}>{reaches}</p> : null}</div>
      {!view.recordsAvailable ? <div className={styles.stackTight}><p className={cx(styles.small, styles.warn)} role="alert">{t("Your withdrawals can't be loaded right now. Your money is safe. Try again in a moment.")}</p>
        <WalletButton kind="secondary" busy={busy === "read"} onClick={() => void act("read", () => actions.reconcile(view.routeId))}>{t("Try again")}</WalletButton></div>
        : pool > 0n && !waiting ? <>
          {over ? null : <WalletButton disabled={!canStart || busy !== null} kind={steps.proof === "open" || ready ? "secondary" : "primary"} onClick={() => openWithdraw()}>{t("Withdraw to your exchange")}</WalletButton>}
          {blocked("withdraw") ?? <p className={cx(styles.small, styles.calm)}>{t("Goes straight to your exchange. It never mixes with your Personal money.")}</p>}
        </> : null}
      {reached > 0n ? <button type="button" className={cx(styles.more, styles.phoneOnly)} onClick={() => setSheet("history")}><span>{t("Reached your exchange")} <b>{money(reached)}</b></span><RiArrowRightSLine size={20} aria-hidden /></button> : null}
    </>}
  </section>;

  const since = arrivedSince(view.withdrawals, view.lastProofAt);
  const again = view.proofCount > 0 && steps.proof === "open";
  const proofTitle = practice ? t("Add photos of what you bought") : t("Add your P2P receipt and photos of what you bought");
  const proofNext = steps.proof === "open" && !waiting && view.can.proof.allowed;
  const step2 = <section className={styles.card} data-next={proofNext || undefined} data-locked={steps.proof === "locked" || undefined}>
    {proofNext ? <Chip>{t("Do this next")}</Chip> : null}
    <b className={styles.stepTitle}>2 · {proofTitle}</b>
    {steps.proof === "locked" ? <Lock>{over ? t("No longer open for this cause") : t("Opens after step 1")}</Lock>
      : steps.proof === "done" ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{practice ? t("Photos added") : t("Receipt and photos added")} <Link className={styles.link} href={`/cause/${view.routeId}`}>{t("See")}</Link></p>
        : <>
          <p className={styles.small}>{again && held > 0n ? t("You withdrew {amount} more. Add its photos to open {share}.", { amount: money(since), share: money(held) }) : t("Show donors what their {amount} bought.", { amount: money(since) })}</p>
          <WalletButton kind={waiting ? "secondary" : "primary"} disabled={!view.can.proof.allowed || busy !== null} onClick={() => setSheet("proof")}>
            <span className={styles.twoLines}>{practice ? t("Add photos") : t("Add receipt and photos")}{held > 0n ? <small>{t("This opens {amount} of fee and tips", { amount: money(held) })}</small> : null}</span></WalletButton>
          {blocked("proof")}
        </>}
  </section>;

  const tips = held - BigInt(view.share.feeHeldUnits);
  const mine = ready ? claimable : frozen ? 0n : held;
  const shareLine = frozen && !ready ? held > 0n ? t("What was still locked goes back to donors.") : null : ready ? held > 0n ? frozen ? t("What was still locked goes back to donors.") : t("Another {amount} opens after your next photos.", { amount: money(held) }) : null
    : steps.share === "done" && held === 0n ? null
      : percent > 0 && withdrawn > 0n ? t("Your fee {fee} + tips from donors {tips}", { fee: money(view.share.feeHeldUnits), tips: money(tips) })
        : percent > 0 ? t("Your {percent}% fee is added each time you withdraw.", { percent })
          : tips > 0n ? t("Tips from donors {tips}", { tips: money(tips) }) : t("Tips from donors collect here.");
  const moved = BigInt(view.income.movedUnits);
  const income = (kind: "send" | "again") => ({ view, actions, busy, act, ...sheetFor(kind) });
  // "So far" only while it is still growing: open or already moved, it is simply the fee and tips.
  const shareName = ready || mine === 0n ? t("Fee and tips") : t("Fee and tips so far");
  const step3 = <section className={styles.card} data-next={ready || undefined} data-locked={(!ready && steps.share === "locked") || undefined} aria-label={t("Fee and tips")}>
    <div className={styles.cardHead}>
      <span className={styles.text}><b>{shareName}{mine > 0n ? ` · ${money(mine)}` : ""}</b></span>
      {ready ? <Chip tone="success">{t("Open now")}</Chip> : null}
      <button type="button" className={styles.round} aria-label={t("How your fee and tips open")} onClick={() => setSheet("how")}><RiInformationLine size={20} aria-hidden /></button>
    </div>
    {moved > 0n ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{t("Moved to Personal · {amount}", { amount: money(moved) })}</p> : null}
    {!view.income.recordsAvailable && BigInt(view.share.claimedUnits) > 0n ? <p className={cx(styles.small, styles.warn)} role="status">{t("We can't load where your fee and tips went right now. Salapi keeps checking.")}</p> : null}
    <IncomeStatus {...income("again")} />
    {shareLine ? <p className={styles.small}>{shareLine}</p> : null}
    {ready ? <>
      <WalletButton disabled={!view.can.claim.allowed || busy !== null} onClick={() => setSheet("share")}>{t("Move {amount} to Personal", { amount: money(claimable) })}</WalletButton>
      <IncomeSend {...income("send")} />
      {blocked("claim") ?? <p className={styles.small}>{view.income.can.allowed ? t("This is your own money, not the cause's.") : t("This is your own money, not the cause's. Withdraw it from Home like your other money.")}</p>}
    </> : steps.share === "done" && held === 0n ? null : <Lock>{over && steps.proof === "locked" ? t("No longer open for this cause") : t("Opens after step 2")}</Lock>}
  </section>;

  const history = view.withdrawals.length ? <ul className={styles.history}>{view.withdrawals.map(row => <li key={row.id}>
      <span className={styles.text}><b>{amountOf(row)} · {moment(row.at)}</b><small>{row.note === FIRST_WITHDRAWAL_NOTE ? t("First withdrawal, to check the address") : row.note}</small></span>
      {row.state === "arrived" || row.state === "sent" ? receipt(row) : <span className={styles.small}>{row.state === "checking" ? t("Checking with Stellar") : row.state === "not_sent" ? frozen ? b("Goes back to donors") : t("Not yet") : null}</span>}
    </li>)}</ul> : <p className={styles.small}>{t("No withdrawals yet")}</p>;

  async function moveShare() {
    const done = await act("share", async () => {
      const prepared = await actions.prepareShare(view.routeId);
      if (!prepared.ok) return prepared;
      const moved = view.share.claimedUnits;
      return actions.confirmShare(prepared.intentId).catch(() => readBack(actions, view.routeId, now => now.share.claimedUnits !== moved));
    });
    if (done) setSheet(null);
  }

  return <div className={cx(kit.screen, styles.screen)} data-web-wide={web ? "" : undefined} data-web-cause-v5={web ? "" : undefined}>
    <header className={styles.top}>
      <button type="button" className={kit.iconBtn} aria-label={t("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden /></button>
      <Thumb src={view.photoUrl} size={44} />
      <h1>{view.title}</h1>
      <CauseSettings view={view} actions={actions} onView={setView} />
    </header>
    <ol className={styles.rail} aria-label={t("Steps")}>
      <Step n={1} state={steps.withdraw} busy={waiting} done={t("Done")} locked={t("Locked")}>{step1}</Step>
      <Step n={2} state={steps.proof} done={t("Done")} locked={t("Locked")}>{step2}</Step>
      <Step n={3} state={ready ? "open" : steps.share} done={t("Done")} locked={t("Locked")}>{step3}</Step>
    </ol>
    {problem && sheet === null ? <p className={cx(styles.small, styles.warn, styles.pageProblem)} role="alert">{problemText(t, problem, ex)}</p> : null}
    {web ? <aside className={styles.aside} data-web-only="">
      <section className={styles.card}>{figure}{reaches ? <p className={styles.small}>{reaches}</p> : null}
        <div className={styles.asideRow}><span>{t("Reached your exchange")}</span><b>{money(reached)}</b></div>
        <div className={styles.asideRow}><span>{shareName}</span><b>{money(mine)}</b></div></section>
      <section className={styles.card}><b className={styles.stepTitle}>{t("Withdrawn so far")}</b>{history}</section>
    </aside> : null}

    <WithdrawSheet open={flow.open} startId={flow.id} view={view} actions={actions} start={flow.start} onClose={closeWithdraw}
      onSent={(next, lostUntil) => { if (lostUntil) loseTrack(lostUntil); if (next) setView(next); setProblem(null); closeWithdraw(); }} />
    <ProofSheet open={sheet === "proof"} view={view} actions={actions} onClose={() => setSheet(null)} onDone={next => { setView(next); setSheet(null); }} />
    <WalletSheet open={sheet === "history"} title={t("Withdrawn so far")} labelledBy="v5-history" closeLabel={t("Close")} onClose={() => setSheet(null)}>{history}</WalletSheet>
    <WalletSheet open={sheet === "how"} title={t("How your fee and tips open")} labelledBy="v5-how" closeLabel={t("Close")} onClose={() => setSheet(null)} footer={<WalletButton onClick={() => setSheet(null)}>{t("Got it")}</WalletButton>}>
      <p className={cx(kit.paraSm, kit.sub, styles.intro)}>{t("Your fee and the tips stay locked until donors can see what the money bought.")}</p>
      <ol className={kit.stepsList}><li>{t("Withdraw what you need now")}</li><li>{t("Add photos of what it bought")}</li><li>{view.income.can.allowed || view.income.can.reason !== "unavailable" ? t("Move your fee and tips to your Personal wallet or your exchange") : t("Move your fee and tips to your Personal wallet")}</li></ol>
    </WalletSheet>
    <WalletSheet open={sheet === "share"} title={t("Move fee and tips to Personal")} labelledBy="v5-share" closeLabel={t("Close")} closeDisabled={busy === "share"} onClose={() => setSheet(null)}
      footer={<WalletButton busy={busy === "share"} disabled={!ready} onClick={() => void moveShare()}>{t("Move {amount} to Personal", { amount: money(claimable) })}</WalletButton>}>
      <p className={kit.paraSm}>{t("{amount} moves from this cause to your Personal wallet.", { amount: money(claimable) })}</p>
      {problem ? <p className={cx(styles.small, styles.warn)} role="alert">{problemText(t, problem, ex)}</p> : null}
    </WalletSheet>
    {last ? <WalletSheet open={sheet === "help"} title={t("Not in {ex} yet?", { ex })} labelledBy="v5-help" closeLabel={t("Close")} onClose={() => setSheet(null)} footer={<>
      <Link className={cx(kit.btn, kit.btnFull, kit.btnPrimary, styles.linkButton)} href={last.hash ? `/you/feedback?about=payment:${last.hash}` : "/you/feedback"}>{t("Ask Salapi for help")}</Link>
      <WalletButton kind="secondary" onClick={() => openWithdraw({ fresh: true })}>{t("Use a different address")}</WalletButton></>}>
      <div className={styles.receiptRow}><span className={styles.text}><b>{t("{amount} · sent {time}", { amount: amountOf(last), time: clock(last.at) })}</b><small>{ends(last.address)} · {last.memo ? t("memo {memo}", { memo: last.memo }) : t("no memo")}</small></span>{receipt(last)}</div>
      <ol className={styles.numbered}>
        <li><div>{last.memo ? <><b>{t("Compare the memo: {memo}", { memo: last.memo })}</b><small>{t("{ex} needs this exact number to put it in your account.", { ex })}</small></>
          : <><b>{t("Compare the address: it ends in {end}", { end: lastFour(last.address) })}</b><small>{t("It should be the same as on the USDC deposit page.")}</small></>}</div></li>
        <li><div><b>{t("Wait up to 10 minutes")}</b><small>{t("Then check the deposit history in {ex}.", { ex })}</small></div></li>
        <li><div><b>{t("The network was Stellar")}</b><small>{t("The USDC deposit page in {ex} should say Stellar.", { ex })}</small></div></li>
      </ol>
      {view.firstRule.kind === "first" ? <p className={styles.small}>{t("The first {amount} already went to {address} and Salapi can't bring it back. A new address starts with another {next} from this cause.", { amount: amountOf(last), address: ends(last.address), next: money(view.firstRule.arriveUnits) })}</p> : null}
    </WalletSheet> : null}
  </div>;
}

function Step({ n, state, busy, done, locked, children }: { n: number; state: CauseV5StepState; busy?: boolean; done: string; locked: string; children: ReactNode }) {
  const kind = state === "done" && !busy ? "done" : state === "locked" ? "locked" : "open";
  return <li className={styles.step}><span className={styles.track}><span className={styles.num} data-state={kind}>
    {kind === "done" ? <RiCheckLine size={18} role="img" aria-label={done} /> : kind === "locked" ? <RiLock2Line size={16} role="img" aria-label={locked} /> : n}
  </span></span>{children}</li>;
}

function Standing({ tone, icon, title, children }: { tone: "wait" | "warning" | "done" | "ask"; icon: ReactNode; title: string; children: ReactNode }) {
  return <div className={styles.standing} data-tone={tone}><div className={styles.standingHead}>{icon}<b>{title}</b></div>{children}</div>;
}

const Lock = ({ children }: { children: ReactNode }) => <p className={styles.lock}><RiLock2Line size={16} aria-hidden />{children}</p>;

export function Thumb({ src, size }: { src: string | null; size: number }) {
  return src ? <MediaImage className={styles.thumb} src={src} alt="" width={size} height={size} style={{ width: size, height: size }} sizes={`${size * 2}px`} />
    : <Image className={styles.thumb} src="/prototype-ui/empty-causes.png" alt="" width={size} height={size} style={{ width: size, height: size }} />;
}

function ShareCause({ routeId, title, label }: { routeId: string; title: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const { t } = useCauseV5();
  return <WalletButton onClick={async () => {
    const url = `${window.location.origin}/cause/${routeId}`;
    try { if (navigator.share) { await navigator.share({ title, url }); return; } await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* Closed the share sheet. */ }
  }}>{copied ? t("Link copied") : label}</WalletButton>;
}
