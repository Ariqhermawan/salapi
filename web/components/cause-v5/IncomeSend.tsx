"use client";

// The fee and tips of one cause on their way to the exchange (step 3 of ManageScreen): the button and its one review, and
// where the last send stands. The contract pays the Personal wallet first, so money that stops halfway is safe there, and
// the page says so. Every amount and address is the server's.
import Link from "next/link";
import { RiCheckLine, RiErrorWarningLine, RiTimeLine } from "@remixicon/react";
import { ListRow, Rows, WalletButton, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { problemText, readBack, type ScreenProblem } from "@/lib/cause-v5-form";
import type { CauseV5IncomeSend, CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5ViewResult } from "@/lib/cause-v5-view";
import { exchangeName } from "@/lib/i18n/cause-v5";
import { formatUsdcList as money } from "@/lib/usdc-money";
import { cx, ends, ExchangeMark, receiptHref, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

export type IncomeTask = "income" | "again" | "keep";
type Props = {
  view: CauseV5OrganizerView; actions: CauseV5OrganizerActions;
  /** What the page is doing now, and `act`, which does it and shows what came of it. */
  busy: string | null; act: (kind: IncomeTask, work: () => Promise<CauseV5ViewResult>) => Promise<boolean>;
  /** The review of this payment: nothing is sent before it. */
  problem: ScreenProblem | null; open: boolean; setOpen: (open: boolean) => void;
};

/** An outcome nobody knows yet is told by the card itself, which then reads it until it is known. */
const told = (result: CauseV5ViewResult): CauseV5ViewResult =>
  !result.ok && result.code === "checking" && result.view?.income.last?.state === "checking" ? { ok: true, view: result.view } : result;

/** Where the money goes and how much, the same in both reviews. */
function ReviewRows({ to, amount, ex }: { to: Pick<CauseV5IncomeSend, "exchange" | "practice" | "address" | "memo">; amount: string; ex: string }) {
  const { t } = useCauseV5();
  return <Rows label={t("Check before you send")}>
    <ListRow label={t("To")} value={<span className={styles.toRow}><ExchangeMark exchange={to.exchange} practice={to.practice} size={24} />{to.practice ? t("Practice exchange") : to.exchange === "binance" ? "Binance" : t("Another exchange")}</span>} />
    <div className={kit.row}><span className={styles.rowLabel}>{t("Address")}</span><b className={styles.code}><span className="sr-only">{to.address}</span><span aria-hidden>{ends(to.address)}</span></b></div>
    <div className={kit.row}><span className={styles.rowLabel}>{t("Memo")}</span><b className={styles.code}>{to.memo || t("No memo")}</b></div>
    <div className={kit.row}><span className={cx(styles.rowLabel, styles.total)}>{t("{ex} receives", { ex })}</span><b className={cx(styles.code, styles.total)}>{amount}</b></div>
  </Rows>;
}

/** Where the fee and tips sent to the exchange stand. What waits in Personal may be spent or sent from there meanwhile, and
 *  nobody can tell one dollar from another: so the card says only what Salapi did, and "Send again" is reviewed first. */
export function IncomeStatus({ view, actions, busy, act, problem, open, setOpen }: Props) {
  const { t } = useCauseV5();
  const { last, sentUnits } = view.income, ex = exchangeName(t, last?.exchange ?? "other", view.network === "testnet"), amount = money(last?.amountUnits ?? "0");
  const reason = !last || last.again.allowed ? null : last.again.reason;
  const why = reason === "frozen" ? t("Salapi stopped this cause, so it can't send this to {ex}. It stays in your Personal wallet.", { ex })
    : reason === "under_review" ? t("Salapi is checking a report on this cause. Nothing can be sent to {ex} until this is done.", { ex })
      : reason === "address_not_confirmed" ? t("You withdraw to a different address now, so Salapi won't send this to the old one.")
        : reason === "passkey_wallet" ? t("Your wallet uses a passkey now, so Salapi can't send this for you.")
          : reason === "withdrawal_in_flight" ? t("You can send this to {ex} once your last withdrawal has arrived.", { ex }) : null;

  async function again(id: string) {
    const done = await act("again", async () => told(await actions.sendIncomeAgain(id)
      .catch(() => readBack(actions, view.routeId, now => now.income.recordsAvailable && now.income.last?.state !== "not_sent"))));
    if (done) setOpen(false);
  }

  return <>
    {BigInt(sentUnits) > 0n ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{t("Sent to {ex} · {amount}", { ex, amount: money(sentUnits) })}
      {last?.hash ? <> <Link className={styles.link} href={receiptHref(last.hash)}>{t("See receipt")}</Link></> : null}</p> : null}
    {last?.state === "checking" ? <div className={styles.standing} data-tone="wait">
      <div className={styles.standingHead}><RiTimeLine size={20} aria-hidden /><b>{t("Checking with Stellar")}</b></div>
      <p role="status">{t("This can take up to 5 minutes. Nothing is sent twice.")}</p>
    </div> : last?.state === "not_sent" ? <div className={styles.standing} data-tone="warning">
      <div className={styles.standingHead}><RiErrorWarningLine size={20} aria-hidden /><b>{t("Not sent to {ex} yet", { ex })}</b></div>
      <p>{t("{amount} went to your Personal wallet. Salapi has not sent it on to {ex}.", { amount, ex })} {t("If you already sent it yourself, choose Keep it in Personal.")}</p>
      <p>{t("Address")} {ends(last.address)} · {last.memo ? t("memo {memo}", { memo: last.memo }) : t("no memo")}</p>
      {why ? <p>{why}</p> : <WalletButton disabled={busy !== null} onClick={() => setOpen(true)}>{t("Send again")}</WalletButton>}
      <WalletSheet open={open} title={t("Send fee and tips to {ex}", { ex })} labelledBy="v5-income-again" closeLabel={t("Close")} closeDisabled={busy === "again"} onClose={() => setOpen(false)}
        footer={<WalletButton busy={busy === "again"} disabled={why !== null} onClick={() => void again(last.id)}>{busy === "again" ? t("Sending…") : t("Send {amount} to {ex}", { amount, ex })}</WalletButton>}>
        <div className={styles.sheet}>
          <ReviewRows to={last} amount={amount} ex={ex} />
          <p className={kit.paraSm}>{t("Salapi sends this from your Personal wallet. If you already sent it to {ex} yourself, this sends it a second time.", { ex })}</p>
          <p className={styles.small}>{t("It can't be reversed.")}</p>
          {why || problem ? <p className={cx(styles.small, styles.warn)} role="alert">{why ?? problemText(t, problem!, ex)}</p> : null}
        </div>
      </WalletSheet>
      <WalletButton kind="secondary" busy={busy === "keep"} disabled={busy !== null} onClick={() => void act("keep", () => actions.keepIncome(last.id))}>{t("Keep it in Personal")}</WalletButton>
    </div> : last?.state === "failed" ? <p className={cx(styles.small, styles.warn)} role="status">{t("That didn't go through. Your fee and tips are still here.")}</p> : null}
  </>;
}

/** "Send to exchange" with its review, or why it can't be sent there now. */
export default function IncomeSend({ view, actions, busy, act, problem, open, setOpen }: Props) {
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
        // An earlier send that is still open is told by its own card.
        : can.reason === "withdrawal_in_flight" && !/^(checking|not_sent)$/.test(view.income.last?.state ?? "") ? <p className={styles.small}>{t("You can send this to {ex} once your last withdrawal has arrived.", { ex })}</p>
        : can.reason === "frozen" ? <p className={styles.small}>{t("Salapi stopped this cause, so this can only move to your Personal wallet.")}</p>
        : can.reason === "under_review" ? <p className={styles.small}>{t("Salapi is checking this cause. For now this can only move to your Personal wallet.")}</p> : null}
    {to ? <WalletSheet open={open} title={t("Send fee and tips to {ex}", { ex })} labelledBy="v5-income" closeLabel={t("Close")} closeDisabled={busy === "income"} onClose={() => setOpen(false)}
      footer={<WalletButton busy={busy === "income"} disabled={!can.allowed} onClick={() => void send()}>{busy === "income" ? t("Sending…") : t("Send {amount} to {ex}", { amount, ex })}</WalletButton>}>
      <div className={styles.sheet}>
        <ReviewRows to={{ ...to, practice }} amount={amount} ex={ex} />
        <p className={kit.paraSm}>{t("{amount} goes to your Personal wallet first, then on to {ex}. You approve both now.", { amount, ex })}</p>
        <p className={styles.small}>{t("This is where your last withdrawal arrived, so there is no small first payment this time.")} {t("It can't be reversed.")}</p>
        {problem ? <p className={cx(styles.small, styles.warn)} role="alert">{problemText(t, problem, ex)}</p> : null}
      </div>
    </WalletSheet> : null}
  </>;
}
