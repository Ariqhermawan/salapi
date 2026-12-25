"use client";

// A donor's way to take money back from a Cause v5, on its page once refunds are open: what is theirs, a review with every
// figure the contract gave, and what became of it. The contract knows the amount and pays each part once. From a cause that
// was stopped, the same button also takes their part of a withdrawal that never left the cause's own wallet (`back`).
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { RiCheckboxCircleFill, RiTimeLine } from "@remixicon/react";
import { CauseSheet, LocalDate } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { Guarded, ListRow, Rows, WalletButton } from "@/components/wallet/WalletKit";
import source from "@/components/cause/CauseSource.module.css";
import { CAUSE_USDC_LINE_MESSAGES, CAUSE_USDC_NOTES, causeUsdcLineText, ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import type { CauseV5RefundActions, CauseV5RefundCode, CauseV5RefundFailure, CauseV5RefundReview, CauseV5RefundStatus, CauseV5ReturnResult } from "@/lib/cause-v5-view";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "@/lib/i18n/cause-v5-refund";
import { causeV5ReturnsCopy } from "@/lib/i18n/cause-v5-returns";
import { openPasskeyApproval, passkeyApprovalMessage, usePasskeyCustody } from "@/lib/passkey-approval";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { keepActivityAfterWrite } from "@/lib/ui/private-read";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { cx, receiptHref } from "./parts";
import styles from "./CauseV5.module.css";

export type RefundStatus = CauseV5RefundStatus | CauseV5RefundFailure;
/** Reasons the contract's refund can't be paid now that say nothing about their part of a stopped withdrawal. */
const APART = new Set<CauseV5RefundCode>(["network_fee", "unavailable", "too_many_reviews"]);
/** Their part of a stopped withdrawal that can be taken now. */
const waitingUnits = (status: RefundStatus) => status.ok && status.back !== null && status.back !== "unavailable" && status.back.state === "waiting" ? BigInt(status.back.units) : 0n;
/** What the contract offers now: never while a refund of it is on its way. */
const offerOf = (status: RefundStatus) => status.ok && status.last?.state !== "checking" ? status.offer : null;
/** All this reader can take back now, "0" for nothing: the card's figure, and the button in the page's bar. */
export const refundUnits = (status: RefundStatus) => (BigInt(offerOf(status)?.payoutUnits ?? 0) + waitingUnits(status)).toString();
/** `status`: what the page already read, `onStatus`: told what the card reads after it. `stopped`: Salapi stopped the cause.
 *  `quiet`: say nothing to a reader with nothing here. */
type Props = { routeId: string; stopped: boolean; quiet: boolean; status: RefundStatus; actions: CauseV5RefundActions; onToast: (message: string) => void;
  onStatus?: (status: RefundStatus) => void };

export default function RefundCard({ routeId, stopped, quiet, status: initial, actions, onToast, onStatus }: Props) {
  const router = useRouter();
  const path = usePathname();
  const t = useCauseCopy(), locale = useCauseLocale();
  const r = causeV5RefundCopy(locale), v = causeV5GiveCopy(locale), b = causeV5ReturnsCopy(locale);
  const [status, setStatus] = useState(initial);
  /** `refund`: the contract's reviewed payment, null when only the part from the stopped withdrawal can be paid now. */
  const [review, setReview] = useState<{ refund: CauseV5RefundReview | null } | null>(null);
  const [busy, setBusy] = useState<"reading" | "checking" | "sending" | null>(null);
  const [problem, setProblem] = useState<CauseV5RefundCode | { text: string } | null>(null);
  usePasskeyCustody();
  const offer = offerOf(status), back = status.ok ? status.back : null;
  const returning = waitingUnits(status);

  const read = async () => {
    const next = await actions.refundStatus(routeId).catch((): RefundStatus => ({ ok: false, code: "unavailable" }));
    setStatus(next); onStatus?.(next);
    return next;
  };
  const reload = async () => { setBusy("checking"); setProblem(null); await read(); setBusy(null); };
  /** Said beside the button. What only the figures can answer is read again instead. The answer: the figures as they are now. */
  const refuse = async (code: CauseV5RefundCode): Promise<RefundStatus> => {
    if (code === "signed_out") { router.push(`/signin?next=${encodeURIComponent(path ?? `/cause/${routeId}`)}`); return status; }
    if (code !== "refund_checking" && code !== "nothing_to_refund" && code !== "not_open") setProblem(code);
    return code !== "no_trustline" && code !== "unauthorized" && code !== "network_fee" ? read() : status;
  };

  const open = async () => {
    if (!offer) { setProblem(null); setReview({ refund: null }); return; }
    setBusy("reading"); setProblem(null);
    const prepared = await actions.prepareRefund(routeId).catch((): CauseV5RefundFailure => ({ ok: false, code: "unavailable" }));
    if (prepared.ok) setReview({ refund: prepared }); else {
      const now = await refuse(prepared.code);
      // One sent earlier turns out to be on its way: the card says so, never that nothing was sent.
      if (now.ok && now.last?.state === "checking") setProblem(null);
      // Their part of the stopped withdrawal is a payment of its own: it doesn't wait for one the contract can't make now.
      if (APART.has(prepared.code) && waitingUnits(now) > 0n) setReview({ refund: null });
    }
    setBusy(null);
  };
  const close = () => {
    if (busy || !review) return;
    if (review.refund) void actions.cancelRefund(review.refund.intentId).catch(() => undefined);
    setReview(null);
  };
  /** The contract's refund, as reviewed: the hash of one that landed, null while that is not known, false when it did not,
   *  "stop" when the donor did not approve it, or has something to do or to look at first. */
  const takeRefund = async (refund: CauseV5RefundReview, passkey: ReturnType<typeof openPasskeyApproval>): Promise<string | null | false | "stop"> => {
    try {
      const outcome = passkey ? await passkey.approve(refund.intentId).wait() : "signed";
      if (outcome !== "signed") { setProblem({ text: t.text(passkeyApprovalMessage(outcome)) }); return "stop"; }
      const result = await actions.confirmRefund(refund.intentId).finally(invalidateMoneyReads);
      if (!result.ok) { await refuse(result.code); return APART.has(result.code) ? false : "stop"; }
      if (result.refund.state === "failed") { setProblem("unavailable"); await read(); return false; }
      return result.refund.state === "confirmed" ? result.refund.receipt.hash : null;
    } catch {
      // The answer never came. A review that can still be cancelled was never sent; otherwise the cause's own record says.
      const unsent = await actions.cancelRefund(refund.intentId).catch(() => null);
      if (!unsent?.ok) return null;
      setProblem("unavailable"); await read();
      return false;
    }
  };
  const confirm = async () => {
    if (busy || !review) return;
    // Opened in this tap, before any await: a window opened later is blocked (lib/passkey-approval.ts).
    const passkey = review.refund && openPasskeyApproval();
    setBusy("sending"); setProblem(null);
    try {
      const refunded = review.refund ? await takeRefund(review.refund, passkey) : offer ? false : null;
      if (refunded === "stop" || (refunded === false && returning === 0n)) return;
      let taken: CauseV5ReturnResult | null = null;
      if (returning > 0n) taken = await actions.takeReturn(routeId).catch((): CauseV5ReturnResult | null => null).finally(invalidateMoneyReads);
      const now = await read();
      let landed = refunded || null;
      if (returning > 0n) {
        // The saved part says what became of that payment, also when its answer never came. While it is confirming, or its
        // answer is lost and it can't be read, neither "part was sent" nor "not sent" is known: the card has its own lines.
        const part = now.ok && now.back && now.back !== "unavailable" ? now.back : taken?.ok ? taken.back : null;
        if (part?.state === "confirmed") landed = part.hash;
        setProblem(part?.state === "confirmed" ? refunded === false ? { text: b("Only part of your refund was sent. The rest is still here for you. Try again later.") } : null
          : part?.state === "checking" ? null
            // "Nothing was sent" is only true where this tap asked for no payment from the contract.
            : taken && !taken.ok && (taken.code === "no_trustline" || taken.code === "unauthorized" || (taken.code === "network_fee" && refunded === null)) ? taken.code
              : part || taken ? "return_busy" : null);
      }
      if (landed) {
        onToast(r("Refund confirmed"));
        void keepActivityAfterWrite(landed);
        router.refresh();
      }
    } finally { setReview(null); setBusy(null); }
  };

  const message = problem === null ? null : typeof problem === "object" ? problem.text
    : problem === "no_trustline" || problem === "unauthorized" ? causeUsdcLineText(locale, CAUSE_USDC_LINE_MESSAGES.donor[problem])
      : problem === "expired" ? r("Nothing was sent: the amount changed, or this took too long. Review it again.")
        : problem === "network_fee" ? v("Salapi can't cover the network fee right now. Nothing was sent. Try again later.")
          : problem === "too_many_reviews" ? v("You've already reviewed many transactions this hour. Nothing was sent. Try again later.")
          : problem === "passkey_signature_needed" ? v("Approve this with your passkey first. No transaction was submitted.")
          : problem === "no_wallet" ? v("Your wallet could not be opened, and nothing was sent.")
          : problem === "return_busy" ? b("Your part of the stopped withdrawal is not sent yet. Try again in a minute.")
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
  const { last } = status, returned = back !== null && back !== "unavailable" ? back : null;
  // The contract's refund and their part of the stopped withdrawal are two payments: while one is confirming, the other one
  // can be taken.
  const confirming = last?.state === "checking" || returned?.state === "checking", more = offer !== null || returning > 0n;
  const checking = confirming && <>
    <p className={styles.lock} role="status"><RiTimeLine size={16} aria-hidden="true" /><span>{more || back === "unavailable" ? b("Another payment to you here is still confirming. It can take a minute, and it is never paid twice.")
      : r("This can take a minute. Nothing more to do, and it is never paid twice.")}</span></p>
    <WalletButton kind="secondary" busy={busy === "checking"} disabled={busy !== null} onClick={() => void reload()}>{busy === "checking" ? t("Checking…") : t("Check status")}</WalletButton></>;
  const done = [last?.state === "confirmed" && { units: last.receipt.payoutUnits, hash: last.receipt.hash }, returned?.state === "confirmed" && returned].filter(one => !!one);
  const paid = done.length > 0 && done.map((one, at) => <p key={at} className={styles.good} role="status"><RiCheckboxCircleFill size={16} aria-hidden="true" />
    <span>{r("{amount} is back in your wallet", { amount: formatUsdcExact(one.units) })}</span>
    {one.hash && <Link className={styles.link} href={receiptHref(one.hash)}>{r("See receipt")}</Link>}</p>);
  // Never "nothing here" while a part of theirs can't be read.
  const unread = back === "unavailable" && <p className={styles.problem} role="status">
    <span>{b("There may be more for you here, from a withdrawal Salapi stopped. It can't be read right now.")}</span></p>;
  const again = unread && <WalletButton kind="secondary" busy={busy !== null} onClick={() => void reload()}>{t("Try again")}</WalletButton>;
  if (!more) return confirming ? card(r("Your refund is confirming"), <>{paid}{unread}{checking}</>) : paid ? card(r("Refund confirmed"), <>{paid}{unread}{again}</>)
    : unread ? card(r("Your refund can't be read right now."), <>{unread}{again}</>)
      : quiet ? null : <p className={cx(styles.small, styles.refund)}>{r("This account has nothing to take back here.")}</p>;

  // Salapi's 2%: the two parts of 1% the contract pays, each rounded down, so never 2% worked out again here.
  const shown = review ? review.refund : offer, salapi = shown ? BigInt(shown.vaultUnits) + BigInt(shown.salapiUnits) : 0n;
  const total = (BigInt(shown?.payoutUnits ?? 0) + returning).toString();
  // The limit is a second of that day, so the day before is the last one that counts in full, and the one the card names.
  const lastDay = status.ok ? Math.floor(status.closesAt / 1000) - 86_400 : 0;
  // Only what is still in the contract is ever anybody else's: the stopped withdrawal stays in the cause's own wallet.
  const [before, after] = (returning > 0n && offer ? b("Take it by {date}. After that, {amount} of it goes to Salapi.", { amount: formatUsdcList(offer.payoutUnits) })
    : r("Take it by {date}. After that, it goes to Salapi.")).split("{date}");
  return <>
    {card(r("You can take money back"), <>
      {paid}
      <p className={styles.figure}><b>{formatUsdcList(refundUnits(status))}</b></p>
      <p className={styles.small}>{!offer ? b("Your part of a withdrawal Salapi stopped before it reached the organizer.")
        : returning > 0n ? b("Your part of the money that never reached the organizer.")
        : offer.shareUnits === "0" ? r("Your tips and the organizer's fee that were still held. Nothing is taken off now, but the 2% Salapi took from a tip when you gave it does not come back.")
        : stopped ? r("Your part of what was never withdrawn. No fee is taken, because Salapi stopped this cause.")
          : r("Your part of what was never withdrawn, after 2% to Salapi.")}</p>
      {offer && offer.incomeUnits !== "0" && (offer.shareUnits !== "0" || returning > 0n) && <p className={styles.small}>{r("The 2% Salapi took from a tip when you gave it does not come back.")}</p>}
      {offer && <p className={styles.small}>{before}<LocalDate seconds={lastDay} locale={locale} />{after}</p>}
      {unread}
      {!review && trouble}
      <WalletButton busy={busy === "reading"} disabled={busy !== null} onClick={() => void open()}>{r("Review refund")}</WalletButton>
      {checking}
    </>)}
    <CauseSheet open={review !== null} onClose={close} title={r("Review your refund")} closeLabel={t("Close")}>
      <div className={styles.sheet}>
        {!review?.refund && offer && <p className={styles.problem} role="status"><span>{b("Only this part can be sent right now. The rest stays here for you.")}</span></p>}
        <Rows label={r("Review your refund")}>
          {shown && shown.shareUnits !== "0" && <ListRow label={r("Your part")} value={formatUsdcExact(shown.shareUnits)} />}
          {salapi > 0n && <ListRow label={r("Salapi (2%)")} value={`-${formatUsdcExact(String(salapi))}`} />}
          {shown && shown.incomeUnits !== "0" && <ListRow label={r("Tips and organizer fee")} value={formatUsdcExact(shown.incomeUnits)} />}
          {returning > 0n && <ListRow label={b("Stopped withdrawal")} value={formatUsdcExact(returning.toString())} />}
          <ListRow total label={r("You get")} value={formatUsdcExact(total)} />
        </Rows>
        {returning > 0n && <p className={styles.small}>{b("Salapi's 2% was already taken from the stopped withdrawal.")}</p>}
        <p className={styles.small}>{shown && returning > 0n ? b("It arrives in your Salapi wallet in USDC, in two payments.") : r("It arrives in your Salapi wallet in USDC, in one payment.")}</p>
        <Guarded step={review?.refund?.intentId}><WalletButton busy={busy === "sending"} onClick={() => void confirm()}>{busy === "sending" ? t("Sending…")
          : r("Take back {amount}", { amount: formatUsdcList(total) })}</WalletButton></Guarded>
      </div>
    </CauseSheet>
  </>;
}
