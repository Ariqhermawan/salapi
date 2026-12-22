"use client";

// A donor's way to take money back from a Cause v5, on its page once refunds are open: what is theirs, a review with every
// figure the contract gave, and what became of it. The contract knows the amount and pays each part once.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { RiCheckboxCircleFill, RiTimeLine } from "@remixicon/react";
import { CauseSheet, LocalDate } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { ListRow, Rows, WalletButton } from "@/components/wallet/WalletKit";
import source from "@/components/cause/CauseSource.module.css";
import { CAUSE_USDC_LINE_MESSAGES, CAUSE_USDC_NOTES, causeUsdcLineText, ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import type { CauseV5RefundActions, CauseV5RefundCode, CauseV5RefundFailure, CauseV5RefundReview, CauseV5RefundStatus } from "@/lib/cause-v5-view";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "@/lib/i18n/cause-v5-refund";
import { openPasskeyApproval, passkeyApprovalMessage, usePasskeyCustody } from "@/lib/passkey-approval";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { keepActivityAfterWrite } from "@/lib/ui/private-read";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { cx, receiptHref } from "./parts";
import styles from "./CauseV5.module.css";

export type RefundStatus = CauseV5RefundStatus | CauseV5RefundFailure;
/** `status`: what the page already read. `stopped`: Salapi stopped the cause. `quiet`: say nothing to a reader with nothing here. */
type Props = { routeId: string; stopped: boolean; quiet: boolean; status: RefundStatus; actions: CauseV5RefundActions; onToast: (message: string) => void };

export default function RefundCard({ routeId, stopped, quiet, status: initial, actions, onToast }: Props) {
  const router = useRouter();
  const path = usePathname();
  const t = useCauseCopy(), locale = useCauseLocale();
  const r = causeV5RefundCopy(locale), v = causeV5GiveCopy(locale);
  const [status, setStatus] = useState(initial);
  const [review, setReview] = useState<CauseV5RefundReview | null>(null);
  const [busy, setBusy] = useState<"reading" | "sending" | null>(null);
  const [problem, setProblem] = useState<CauseV5RefundCode | { text: string } | null>(null);
  usePasskeyCustody();

  const read = async () => {
    const next = await actions.refundStatus(routeId).catch((): RefundStatus => ({ ok: false, code: "unavailable" }));
    setStatus(next);
    return next;
  };
  const reload = async () => { setBusy("reading"); setProblem(null); await read(); setBusy(null); };
  /** Said beside the button. What only the figures can answer is read again instead. */
  const refuse = async (code: CauseV5RefundCode) => {
    if (code === "signed_out") { router.push(`/signin?next=${encodeURIComponent(path ?? `/cause/${routeId}`)}`); return; }
    if (code !== "refund_checking" && code !== "nothing_to_refund" && code !== "not_open") setProblem(code);
    if (code !== "no_trustline" && code !== "unauthorized" && code !== "network_fee") await read();
  };

  const open = async () => {
    setBusy("reading"); setProblem(null);
    const prepared = await actions.prepareRefund(routeId).catch((): CauseV5RefundFailure => ({ ok: false, code: "unavailable" }));
    if (prepared.ok) setReview(prepared); else await refuse(prepared.code);
    setBusy(null);
  };
  const close = () => {
    if (busy || !review) return;
    void actions.cancelRefund(review.intentId).catch(() => undefined);
    setReview(null);
  };
  const confirm = async () => {
    if (busy || !review) return;
    // Opened in this tap, before any await: a window opened later is blocked (lib/passkey-approval.ts).
    const passkey = openPasskeyApproval();
    setBusy("sending"); setProblem(null);
    try {
      const outcome = passkey ? await passkey.approve(review.intentId).wait() : "signed";
      if (outcome !== "signed") { setProblem({ text: t.text(passkeyApprovalMessage(outcome)) }); return; }
      const result = await actions.confirmRefund(review.intentId).finally(invalidateMoneyReads);
      if (!result.ok) { await refuse(result.code); return; }
      if (result.refund.state === "failed") setProblem("unavailable");
      await read();
      if (result.refund.state === "confirmed") {
        onToast(r("Refund confirmed"));
        void keepActivityAfterWrite(result.refund.receipt.hash);
        router.refresh();
      }
    } catch {
      // The answer never came. A review that can still be cancelled was never sent; otherwise the cause's own record says.
      const unsent = await actions.cancelRefund(review.intentId).catch(() => null);
      if (unsent?.ok) setProblem("unavailable");
      await read();
    } finally { setReview(null); setBusy(null); }
  };

  const message = problem === null ? null : typeof problem === "object" ? problem.text
    : problem === "no_trustline" || problem === "unauthorized" ? causeUsdcLineText(locale, CAUSE_USDC_LINE_MESSAGES.donor[problem])
      : problem === "expired" ? r("Nothing was sent: the amount changed, or this took too long. Review it again.")
        : problem === "network_fee" ? v("Salapi can't cover the network fee right now. Nothing was sent. Try again later.")
          : problem === "too_many_reviews" ? v("You've already reviewed many transactions this hour. Nothing was sent. Try again later.")
          : problem === "no_wallet" ? v("Your wallet could not be opened, and nothing was sent.")
            : v("That didn't work, and nothing was sent. Try again in a moment.");
  const trouble = message && <p className={styles.problem} role="alert"><span>{message}{problem === "no_trustline" && <> <Link className={styles.linkText} href={ENABLE_USDC_HREF}>
    {causeUsdcLineText(locale, CAUSE_USDC_NOTES.enableUsdc)}</Link></>}</span></p>;
  const card = (title: string, children: React.ReactNode) => <section className={cx(source.card, styles.refund)} aria-labelledby="cause-v5-refund" data-testid="cause-v5-refund">
    <h2 id="cause-v5-refund" className={source.cardTitle}>{title}</h2><div className={styles.stackTight}>{children}</div>
  </section>;

  if (!status.ok) {
    if (status.code === "signed_out") return card(r("Did you donate here?"), <>
      <p className={styles.small}>{r("Sign in to see what you can take back.")}</p>
      <WalletButton kind="secondary" onClick={() => void refuse("signed_out")}>{r("Sign in")}</WalletButton></>);
    if (status.code === "unavailable") return card(r("Your refund can't be read right now."), <>
      {trouble}<WalletButton kind="secondary" busy={busy !== null} onClick={() => void reload()}>{t("Try again")}</WalletButton></>);
    return null;
  }
  const { offer, last } = status;
  if (last?.state === "checking") return card(r("Your refund is confirming"), <>
    <p className={styles.lock} role="status"><RiTimeLine size={16} aria-hidden="true" /><span>{r("This can take a minute. Nothing more to do, and it is never paid twice.")}</span></p>
    <WalletButton kind="secondary" busy={busy !== null} onClick={() => void reload()}>{busy ? t("Checking…") : t("Check status")}</WalletButton></>);
  const paid = last?.state === "confirmed" && <p className={styles.good} role="status"><RiCheckboxCircleFill size={16} aria-hidden="true" />
    <span>{r("{amount} is back in your wallet", { amount: formatUsdcExact(last.receipt.payoutUnits) })}</span>
    <Link className={styles.link} href={receiptHref(last.receipt.hash)}>{r("See receipt")}</Link></p>;
  if (!offer) return paid ? card(r("Refund confirmed"), paid)
    : quiet ? null : <p className={cx(styles.small, styles.refund)}>{r("This account has nothing to take back here.")}</p>;

  const [before, after] = r("Take it by {date}. After that, it goes to the Disaster Vault.").split("{date}");
  const shown = review ?? offer, minus = (units: string) => `-${formatUsdcExact(units)}`;
  return <>
    {card(r("You can take money back"), <>
      {paid}
      <p className={styles.figure}><b>{formatUsdcList(offer.payoutUnits)}</b></p>
      <p className={styles.small}>{offer.shareUnits === "0" ? r("Your tips and the organizer's fee that were still held. No fee is taken, because Salapi stopped this cause.")
        : stopped ? r("Your part of what was never withdrawn. No fee is taken, because Salapi stopped this cause.")
          : r("Your part of what was never withdrawn, after 1% to the Disaster Vault and 1% to Salapi.")}</p>
      <p className={styles.small}>{before}<LocalDate seconds={Math.floor(status.closesAt / 1000)} locale={locale} />{after}</p>
      {!review && trouble}
      <WalletButton busy={busy === "reading"} onClick={() => void open()}>{r("Review refund")}</WalletButton>
    </>)}
    <CauseSheet open={review !== null} onClose={close} title={r("Review your refund")} closeLabel={t("Close")}>
      <div className={styles.sheet}>
        <Rows label={r("Review your refund")}>
          {shown.shareUnits !== "0" && <ListRow label={r("Your part")} value={formatUsdcExact(shown.shareUnits)} />}
          {shown.vaultUnits !== "0" && <ListRow label={r("Disaster Vault (1%)")} value={minus(shown.vaultUnits)} />}
          {shown.salapiUnits !== "0" && <ListRow label={r("Salapi (1%)")} value={minus(shown.salapiUnits)} />}
          {shown.incomeUnits !== "0" && <ListRow label={r("Tips and organizer fee")} value={formatUsdcExact(shown.incomeUnits)} />}
          <ListRow total label={r("You get")} value={formatUsdcExact(shown.payoutUnits)} />
        </Rows>
        <p className={styles.small}>{r("It arrives in your Salapi wallet in USDC, in one payment.")}</p>
        <WalletButton busy={busy === "sending"} onClick={() => void confirm()}>{busy === "sending" ? t("Sending…")
          : r("Take back {amount}", { amount: formatUsdcList(shown.payoutUnits) })}</WalletButton>
      </div>
    </CauseSheet>
  </>;
}
