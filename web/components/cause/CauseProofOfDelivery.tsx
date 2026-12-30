"use client";

import { useEffect, useState, type ReactNode } from "react";
import { RiArrowDownSLine } from "@remixicon/react";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { CAUSE_HELD } from "@/lib/cause-controls";
import type { CauseHistoryItem } from "@/lib/cause-history";
import { causeV2FundingOpen, causeV2Money, causeV2Next, causeV2StageViews } from "@/lib/cause-v2-view";
import { readPublicCauseHistory } from "@/lib/ui/public-read";
import { formatUsdcFees, formatUsdcList } from "@/lib/usdc-money";
import CauseHistory from "./CauseHistory";
import { DATE_HERE, DatedText } from "./CauseParts";
import CauseProof from "./CauseProof";
import { useCauseCopy, useCauseLocale } from "./useCauseCopy";
import styles from "./CauseSource.module.css";
import type { FeeAmount } from "./WithdrawalFees";

/**
 * The Proof tab of a Cause v2 to v4, on the cause page and in the web Activity's cause panel. The money and the next step
 * come from the contract's record (lib/cause-v2-view.ts), the photos and payments from the public history once there is one.
 * `children` closes the next step (the cause page's Rate this cause).
 */
export default function CauseProofOfDelivery({ campaign, routeId, now, contractId, held = false, className, amount, feeAmount, note, children }: {
  campaign: CauseV2Campaign;
  /** The cause in full: `v3-5`. */
  routeId: string;
  /** The server's clock, in seconds. */
  now: string;
  contractId?: string;
  /** Salapi holds the cause: nothing is paid out meanwhile. */
  held?: boolean;
  className?: string;
  /** An amount and a fee, when the cause does not hold USDC, and a word on how they were worked out. */
  amount?: (units: string) => string; feeAmount?: FeeAmount; note?: ReactNode;
  children?: ReactNode;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const { stages, state } = campaign;
  // A cause with no photo and no payment has no history to read. A new one of either is read again.
  const told = stages.map(stage => `${stage.proofHash ?? ""}${stage.released}`).join(), some = stages.some(stage => stage.proofHash || stage.released);
  const [items, setItems] = useState<CauseHistoryItem[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!some) return;
    let left = false;
    void readPublicCauseHistory(routeId).then(read => read.history, () => null).then(read => { if (!left) setItems(read); });
    return () => { left = true; };
  }, [routeId, some, told, attempt]);

  const money = causeV2Money(campaign), plan = causeV2Next(campaign, now), over = state === "Refundable" || state === "Closed";
  const stopped = held && !over && state !== "Released" && plan;
  const say = ({ key, ...vars }: { key: Parameters<typeof t>[0]; date?: string; n?: number; stage?: string }) => vars.date === undefined ? t(key, vars)
    : <DatedText text={t(key, { ...vars, date: DATE_HERE })} seconds={vars.date} locale={locale} />;
  const back = plan?.back && t(plan.back);
  // The stages' cents add up to the figure over them, as the rows' do.
  const parts = causeV2StageViews(campaign), figures = amount ? parts.map(part => amount(part.gross)) : formatUsdcFees(0n, parts.map(part => part.gross));
  return <CauseProof className={className} raised={BigInt(campaign.total)} amount={amount} note={note}
    none={t(causeV2FundingOpen(campaign, now) ? "No money has come in yet." : "This cause ended before anyone gave.")}
    rows={money && [
      { key: "held", label: t("Held safely"), units: money.held, small: money.fee === 0n ? t("Not paid to anyone yet") : money.fee === money.held ? t("The organizer's fee, not taken yet")
        : t("Includes the organizer's {amount} fee, not taken yet", { amount: (amount ?? formatUsdcList)(money.fee.toString()) }) },
      { key: "paid", label: t("Paid out"), units: money.paid, small: t(money.fee === 0n ? "Fees included" : "Includes Salapi's 2%") },
      { key: "returned", label: t("Returned to donors"), units: money.returned, small: t("Fees included") }]}
    history={<CauseHistory items={some ? items : []} none={t(over ? "No photos were posted." : "No photos or payments yet.")} onRetry={() => { setItems(undefined); setAttempt(value => value + 1); }}
      amount={amount && (item => amount(item.units ?? "0"))} feeAmount={feeAmount && ((_, ...fee) => feeAmount(...fee))} />}
    next={stopped ? t(CAUSE_HELD) : plan && <>{say(plan.next)}{!plan.otherwise && back && <> {back}</>}</>}
    otherwise={!stopped && plan?.otherwise && <>{say(plan.otherwise)} {back}</>}
    parts={campaign.config.recurring && stages.length > 1 && plan && state !== "Closed" && <details className={styles.proofStages}>
      <summary>{t("See all {n} stages", { n: stages.length })}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
      <ol>{parts.map((view, at) => <li key={view.index}>
        <b>{view.title}</b><strong>{figures[at]}</strong>
        <span>{view.opensAt && <DatedText text={t("Photos from {date}", { date: DATE_HERE })} seconds={view.opensAt} locale={locale} />}</span>
        <span className={`${styles.badge} ${styles.chip}`} data-tone={view.tone}>{t(view.state)}</span>
      </li>)}</ol></details>}
    link={contractId && `https://stellar.expert/explorer/testnet/contract/${contractId}`}>{children}</CauseProof>;
}
