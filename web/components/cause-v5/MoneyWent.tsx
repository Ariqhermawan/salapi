"use client";

// The Proof tab of a Cause v5 (board Y4), on its page (DonorScreen.tsx) and on its card in the web Activity
// (components/web/WebActivityCause.tsx): the organizer withdraws first and posts photos after, with no date for them.
import CauseHistory from "@/components/cause/CauseHistory";
import CauseProof, { type MoneyRow } from "@/components/cause/CauseProof";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import styles from "@/components/cause/CauseSource.module.css";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { causeV5History } from "@/lib/cause-history";
import type { CauseV5PublicView } from "@/lib/cause-v5-view";
import type { Locale } from "@/lib/i18n/config";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "@/lib/i18n/cause-v5-refund";
import { causeV5ReturnsCopy } from "@/lib/i18n/cause-v5-returns";

export function galleryLabels(t: ReturnType<typeof useCauseCopy>, dialog: string, video?: string) {
  return { dialog, close: t("Close photos"), previous: t("Previous photo"), next: t("Next photo"), ...(video ? { video } : {}),
    count: (n: number, total: number) => t("{n} of {total}", { n, total }), photo: (n: number, total: number) => t("Photo {n} of {total}", { n, total }) };
}

/** Where a cause stands once it does not simply take donations, or null. `now` in milliseconds. */
export function causeV5Standing(view: CauseV5PublicView, now: number, t: ReturnType<typeof useCauseCopy>, locale: Locale): { chip: string; tone: "warning" | "faded"; line: string } | null {
  const { state } = view, v = causeV5GiveCopy(locale), r = causeV5RefundCopy(locale), left = view.poolUnits !== "0";
  if (state === "Frozen") return { chip: v("Stopped"), tone: "warning", line: view.withdrawals?.some(out => out.stopped)
    ? causeV5ReturnsCopy(locale)("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of the money that never reached the organizer.")
    : left ? r("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of what was never withdrawn.")
      : v("Salapi stopped this cause. It takes no donations, and the organizer can't withdraw.") };
  if (state === "Refunding" && left) return { chip: t("Refunds open"), tone: "warning", line: r("Donations and withdrawals are closed. Donors can take back their part of what was never withdrawn.") };
  if (state === "Refunding" || state === "Closed") return { chip: t("Closed"), tone: "faded", line: v("Donations and withdrawals are closed.") };
  if (view.held) return { chip: t("Paused"), tone: "warning", line: t(CAUSE_HELD) };
  if (state === "Paused" || state === "Open" && view.deadlineAt > now) return null;
  return { chip: t("Closed"), tone: "faded", line: left ? v("Donations are closed. The organizer can still withdraw what was raised.") : v("Donations are closed, and nothing is left to withdraw.") };
}

/** Every withdrawal and every set of photos, newest first. The money in another currency is not shown: the receipt in the
 *  photos has it, and Salapi does not read it. */
export default function MoneyWent({ view, now, className, alone = false }: { view: CauseV5PublicView; now: number; className?: string;
  /** Nothing over it says where the cause stands (the web Activity's panel): it does. */
  alone?: boolean }) {
  const t = useCauseCopy(), locale = useCauseLocale(), v = causeV5GiveCopy(locale), r = causeV5RefundCopy(locale), b = causeV5ReturnsCopy(locale);
  const { state, withdrawals, proofs } = view, items = causeV5History({ withdrawals: withdrawals ?? [], proofs: proofs ?? [] });
  const donated = BigInt(view.donatedUnits), withdrawn = BigInt(view.withdrawnUnits), over = state === "Frozen" || state === "Refunding" || state === "Closed";
  // An answer kept at the edge from before this field has none: what went back is then not known, and not drawn as nothing.
  const returned = view.refundedUnits === undefined ? null : BigInt(view.refundedUnits);
  // Counted as withdrawn, and stopped on its way: it goes back to donors, with an organizer's fee they had not earned yet.
  const caught = state === "Frozen" && withdrawals?.some(out => out.stopped || out.feeReturned);
  const rows: MoneyRow[] | null = returned === null ? null : [
    { key: "held", label: v(state === "Closed" ? "Never taken back by donors" : "In the cause now"), units: donated - withdrawn - returned,
      small: state === "Closed" ? v("Goes to Salapi") : withdrawn === 0n && !over ? v("Nothing has been withdrawn yet.") : undefined },
    { key: "paid", label: v("Withdrawn so far"), units: withdrawn, small: caught ? b("Part of it goes back to donors") : t("Fees included") },
    { key: "returned", label: t("Returned to donors"), units: returned, small: view.refundFee && t("Includes Salapi's 2%") }];
  const ended = donated === 0n && (over || state === "Ended" || view.deadlineAt <= now);
  const last = withdrawals?.[0], toShow = !!last && (view.lastProofAt === null || last.at > view.lastProofAt);
  const left = view.poolUnits !== "0", allShown = !!last && !toShow && !left;
  // The cause's page says why it is over or held right above, so what is left to do is said here and nothing twice.
  const stopped = !over && !view.held ? null : alone ? causeV5Standing(view, now, t, locale)?.line
    : caught ? b("Donors can take back their part of the money that never reached the organizer.")
      : left && state !== "Closed" && over ? r("Donors can take back their part of what was never withdrawn.")
        : state === "Frozen" ? v("Nothing more can be withdrawn.") : !over ? t("No money is paid out until Salapi finishes its check.")
          : state === "Refunding" && toShow ? null : v("Nothing more. This cause is closed.");
  return <CauseProof className={className} raised={donated} rows={rows} none={t(ended ? "This cause ended before anyone gave." : "No money has come in yet.")}
    history={<>
      {withdrawals === null && <p className={`${styles.paraXs} ${styles.sub}`} role="status">{v("The withdrawals could not be read. Refresh the page in a moment.")}</p>}
      {proofs === null && <p className={`${styles.paraXs} ${styles.sub}`} role="status">{v("The photos could not be read. Refresh the page in a moment.")}</p>}
      {(items.length > 0 || withdrawals && proofs) && <CauseHistory items={items} none={t(over || ended ? "No photos were posted." : "No photos or payments yet.")} network={view.network} />}</>}
    next={ended ? null : stopped ?? (toShow ? v("Next come photos of what the last withdrawal bought. There is no set date.")
      : allShown ? v("Everything given so far was withdrawn, and photos were posted after that.")
        : v("The organizer takes money out when they need it, then posts photos of what it bought. There is no set date."))}
    otherwise={!ended && !stopped && !allShown && v(view.lastProofAt === null ? "Until they post photos, any fee or tips for them stay locked."
      : "Any fee or tips since their last photos stay locked until they post new ones.")}
    link={view.contractId && `https://stellar.expert/explorer/${view.network === "mainnet" ? "public" : "testnet"}/contract/${view.contractId}`} />;
}
