"use client";

// "Send again" for money that stopped on its way to the exchange: a withdrawal in the cause's own wallet, or the fee and tips
// in the Personal wallet. The server reviews the saved payment first; the sheet shows that review and nothing of its own.
import { useEffect, useState } from "react";
import { ListRow, Rows, WalletButton, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { problemText, type ScreenProblem } from "@/lib/cause-v5-form";
import type { CauseV5AgainReview, CauseV5Failure, CauseV5IncomeSend, CauseV5OrganizerView } from "@/lib/cause-v5-view";
import { exchangeName } from "@/lib/i18n/cause-v5";
import { REVIEW_TTL_MS } from "@/lib/ui/useReviewRefresh";
import { formatUsdcList as money } from "@/lib/usdc-money";
import { cx, ends, ExchangeMark, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

/** What an action answers, and the page's own `act`: it runs one, shows what came of it, and says whether it worked. */
export type Answer = { ok: true; view?: CauseV5OrganizerView } | CauseV5Failure;
export type Act<Kind extends string> = (kind: Kind, work: () => Promise<Answer>) => Promise<boolean>;

/** Where the money goes and how much, the same in every review of a payment that goes out again or on. */
export function ReviewRows({ to, amount, ex }: { to: Pick<CauseV5IncomeSend, "exchange" | "practice" | "address" | "memo">; amount: string; ex: string }) {
  const { t } = useCauseV5();
  return <Rows label={t("Check before you send")}>
    <ListRow label={t("To")} value={<span className={styles.toRow}><ExchangeMark exchange={to.exchange} practice={to.practice} size={24} />{to.practice ? t("Practice exchange") : to.exchange === "binance" ? "Binance" : t("Another exchange")}</span>} />
    <div className={kit.row}><span className={styles.rowLabel}>{t("Address")}</span><b className={styles.code}><span className="sr-only">{to.address}</span><span aria-hidden>{ends(to.address)}</span></b></div>
    <div className={kit.row}><span className={styles.rowLabel}>{t("Memo")}</span><b className={styles.code}>{to.memo || t("No memo")}</b></div>
    <div className={kit.row}><span className={cx(styles.rowLabel, styles.total)}>{t("{ex} receives", { ex })}</span><b className={cx(styles.code, styles.total)}>{amount}</b></div>
  </Rows>;
}

type Props<Task extends string> = {
  title: string; note: string; labelledBy: string;
  /** Whether this payment's card says by itself, from a view, what became of it (lib/cause-v5-form.ts). */
  cardTells: (view: CauseV5OrganizerView) => boolean;
  /** What the page is doing now, and its name for paying this. */
  busy: string | null; task: Task; act: Act<"review" | Task>;
  prepare: () => Promise<CauseV5AgainReview | CauseV5Failure>; confirm: (intentId: string) => Promise<Answer>;
  problem: ScreenProblem | null; open: boolean; setOpen: (open: boolean) => void;
};

export default function SendAgain<Task extends string>({ title, note, labelledBy, cardTells, busy, task, act, prepare, confirm, problem, open, setOpen }: Props<Task>) {
  const { t, clock } = useCauseV5();
  const [review, setReview] = useState<CauseV5AgainReview | null>(null);
  /** The review can't be sent any more: its 2 minutes ran out, or a Confirm used it. The next one is asked for first. */
  const [over, setOver] = useState<"late" | "used" | null>(null);
  const [asking, setAsking] = useState(false);
  const sending = busy === task;
  const ex = exchangeName(t, review?.exchange ?? "other", review?.practice ?? false), amount = money(review?.amountUnits ?? "0");
  const told = (answer: Answer): Answer => !answer.ok && answer.view && cardTells(answer.view) ? { ok: true, view: answer.view } : answer;

  async function ask() {
    let next: CauseV5AgainReview | null = null;
    setAsking(true);
    const done = await act("review", async () => {
      const answer = await prepare();
      if (!answer.ok) return told(answer);
      next = answer;
      return { ok: true };
    });
    setAsking(false);
    if (next) { setReview(next); setOver(null); }
    if (done) setOpen(next !== null);
  }

  async function send(intentId: string) {
    if (await act(task, async () => told(await confirm(intentId)))) setOpen(false); else setOver("used");
  }

  // Counted from when it came, so a phone whose clock is wrong still has the 2 minutes. The server decides anyway.
  useEffect(() => {
    if (!review) return;
    const timer = window.setTimeout(() => setOver(now => now ?? "late"), REVIEW_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [review]);

  const wrong = sending ? null : problem ?? (over === "late" ? "expired" : null);
  return <>
    <WalletButton busy={asking && !open} disabled={busy !== null} onClick={() => void ask()}>{t("Send again")}</WalletButton>
    <WalletSheet open={open && review !== null} title={title} labelledBy={labelledBy} step={review?.intentId} closeLabel={t("Close")} closeDisabled={sending || asking} onClose={() => setOpen(false)}
      footer={review && (sending || !over) ? <WalletButton busy={sending} onClick={() => void send(review.intentId)}>{sending ? t("Sending…") : t("Send {amount} to {ex}", { amount, ex })}</WalletButton>
        : <WalletButton busy={asking} onClick={() => void ask()}>{t("Try again")}</WalletButton>}>
      {review ? <div className={styles.sheet}>
        <ReviewRows to={review} amount={amount} ex={ex} />
        <p className={kit.paraSm}>{note}</p>
        <p className={styles.small}>{t("It can't be reversed.")}{over ? null : <> {t("You can send this until {time}. After that, check it again.", { time: clock(review.expiresAt) })}</>}</p>
        {wrong ? <p className={cx(styles.small, styles.warn)} role="alert">{problemText(t, wrong, ex)}</p> : null}
      </div> : null}
    </WalletSheet>
  </>;
}
