"use client";

// The fee and tips of one cause on their way to the exchange (step 3 of ManageScreen): the button and its one review, and
// where the last send stands. The contract pays the Personal wallet first, so money that stops halfway is safe there, and
// the page says so. Every amount and address is the server's.
import Link from "next/link";
import { RiCheckLine, RiErrorWarningLine, RiTimeLine } from "@remixicon/react";
import { ListRow, Rows, WalletButton, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { problemText, readBack, type ScreenProblem } from "@/lib/cause-v5-form";
import type { CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5ViewResult } from "@/lib/cause-v5-view";
import { exchangeName } from "@/lib/i18n/cause-v5";
import { formatUsdcList as money } from "@/lib/usdc-money";
import { cx, ends, ExchangeMark, receiptHref, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

export type IncomeTask = "income" | "again" | "keep";
type Props = {
  view: CauseV5OrganizerView; actions: CauseV5OrganizerActions;
  /** What the page is doing now, and `act`, which does it and shows what came of it. */
  busy: string | null; act: (kind: IncomeTask, work: () => Promise<CauseV5ViewResult>) => Promise<boolean>;
};

/** An outcome nobody knows yet is told by the card itself, which then reads it until it is known. */
const told = (result: CauseV5ViewResult): CauseV5ViewResult =>
  !result.ok && result.code === "checking" && result.view?.income.last?.state === "checking" ? { ok: true, view: result.view } : result;

/** Where the fee and tips sent to the exchange stand. */
export function IncomeStatus({ view, actions, busy, act }: Props) {
  const { t } = useCauseV5();
  const { last, sentUnits } = view.income, ex = exchangeName(t, last?.exchange ?? "other", view.network === "testnet");
  const stop = view.can.send.allowed ? null : view.can.send.reason;
  return <>
    {BigInt(sentUnits) > 0n ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{t("Sent to {ex} · {amount}", { ex, amount: money(sentUnits) })}
      {last?.hash ? <> <Link className={styles.link} href={receiptHref(last.hash)}>{t("See receipt")}</Link></> : null}</p> : null}
    {last?.state === "checking" ? <div className={styles.standing} data-tone="wait">
      <div className={styles.standingHead}><RiTimeLine size={20} aria-hidden /><b>{t("Checking with Stellar")}</b></div>
      <p role="status">{t("This can take up to 5 minutes. Nothing is sent twice.")}</p>
    </div> : last?.state === "not_sent" ? <div className={styles.standing} data-tone="warning">
      <div className={styles.standingHead}><RiErrorWarningLine size={20} aria-hidden /><b>{t("Not sent to {ex} yet", { ex })}</b></div>
      <p>{t("{amount} is safe in your Personal wallet. It has not reached {ex}.", { amount: money(last.amountUnits ?? "0"), ex })}</p>
      {stop === "frozen" ? <p>{t("Salapi stopped this cause and is checking it. For now, nothing can be sent to {ex}.", { ex })}</p>
        : stop === "under_review" ? <p>{t("Salapi is checking a report on this cause. Nothing can be sent to {ex} until this is done.", { ex })}</p> : <>
        <WalletButton busy={busy === "again"} disabled={busy !== null} onClick={() => void act("again", async () => told(await actions.sendIncomeAgain(last.id)
          .catch(() => readBack(actions, view.routeId, now => now.income.last?.state !== "not_sent"))))}>{t("Send again")}</WalletButton>
        <p>{t("This repeats only the last payment, to the same address.")}</p></>}
      <WalletButton kind="secondary" busy={busy === "keep"} disabled={busy !== null} onClick={() => void act("keep", () => actions.keepIncome(last.id))}>{t("Keep it in Personal")}</WalletButton>
    </div> : last?.state === "failed" ? <p className={cx(styles.small, styles.warn)} role="status">{t("That didn't go through. Your fee and tips are still here.")}</p> : null}
  </>;
}

/** "Send to exchange" with its review, or why it can't be sent there now. */
export default function IncomeSend({ view, actions, busy, act, problem, open, setOpen }: Props & { problem: ScreenProblem | null; open: boolean; setOpen: (open: boolean) => void }) {
  const { t } = useCauseV5();
  const { can, destination: to } = view.income, practice = view.network === "testnet";
  const ex = exchangeName(t, to?.exchange ?? view.destination?.exchange ?? "other", practice), amount = money(view.share.claimableUnits);

  async function send() {
    const before = view.income.last?.id;
    const done = await act("income", async () => {
      const prepared = await actions.prepareIncomeSend(view.routeId);
      if (!prepared.ok) return prepared;
      // Tips or another address since this page was read: what was approved is only what the sheet shows.
      if (prepared.amountUnits !== view.share.claimableUnits || prepared.address !== to?.address || prepared.memo !== to.memo) {
        const now = await actions.reconcile(view.routeId);
        return { ok: false, code: "expired", view: now.view };
      }
      return told(await actions.confirmIncomeSend(prepared.intentId).catch(() => readBack(actions, view.routeId, now => !!now.income.last && now.income.last.id !== before)));
    });
    if (done) setOpen(false);
  }

  return <>
    {can.allowed ? <WalletButton kind="secondary" disabled={busy !== null} onClick={() => setOpen(true)}>{t("Send to {ex}", { ex })}</WalletButton>
      : can.reason === "address_not_confirmed" ? <p className={styles.small}>{t("To send this to {ex}, first confirm in step 1 that your last withdrawal arrived.", { ex })}</p>
        : can.reason === "frozen" || can.reason === "under_review" ? <p className={styles.small}>{t("Salapi is checking this cause. For now this can only move to your Personal wallet.")}</p> : null}
    {to ? <WalletSheet open={open} title={t("Send fee and tips to {ex}", { ex })} labelledBy="v5-income" closeLabel={t("Close")} closeDisabled={busy === "income"} onClose={() => setOpen(false)}
      footer={<WalletButton busy={busy === "income"} disabled={!can.allowed} onClick={() => void send()}>{busy === "income" ? t("Sending…") : t("Send {amount} to {ex}", { amount, ex })}</WalletButton>}>
      <div className={styles.sheet}>
        <Rows label={t("Check before you send")}>
          <ListRow label={t("To")} value={<span className={styles.toRow}><ExchangeMark exchange={to.exchange} practice={practice} size={24} />{practice ? t("Practice exchange") : to.exchange === "binance" ? "Binance" : t("Another exchange")}</span>} />
          <div className={kit.row}><span className={styles.rowLabel}>{t("Address")}</span><b className={styles.code}><span className="sr-only">{to.address}</span><span aria-hidden>{ends(to.address)}</span></b></div>
          <div className={kit.row}><span className={styles.rowLabel}>{t("Memo")}</span><b className={styles.code}>{to.memo || t("No memo")}</b></div>
          <div className={kit.row}><span className={cx(styles.rowLabel, styles.total)}>{t("{ex} receives", { ex })}</span><b className={cx(styles.code, styles.total)}>{amount}</b></div>
        </Rows>
        <p className={kit.paraSm}>{t("{amount} goes to your Personal wallet first, then on to {ex}. You approve both now.", { amount, ex })}</p>
        <p className={styles.small}>{t("This is where your last withdrawal arrived, so there is no small first payment this time.")} {t("It can't be reversed.")}</p>
        {problem ? <p className={cx(styles.small, styles.warn)} role="alert">{problemText(t, problem, ex)}</p> : null}
      </div>
    </WalletSheet> : null}
  </>;
}
