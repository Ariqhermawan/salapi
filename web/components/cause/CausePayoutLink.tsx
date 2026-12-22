"use client";

import { Suspense, use } from "react";
import type { CauseV2Activity, CauseV2Payout } from "@/lib/cause-v2-activity";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CauseSource.module.css";

type Payout = Pick<CauseV2Payout, "action" | "stageIndex">;

/** " · See on Stellar" after a payout line, opening that payout's own transaction. Nothing while it is not known: a
 *  payout sent outside the app, or Activity still being read. */
export default function CausePayoutLink({ activity, ...payout }: Payout & { activity?: CauseV2Activity | PromiseLike<CauseV2Activity> }) {
  if (!activity) return null;
  if ("then" in activity) return <Suspense fallback={null}><StreamedLink activity={activity} {...payout} /></Suspense>;
  return <PayoutLink activity={activity} {...payout} />;
}

function StreamedLink({ activity, ...payout }: Payout & { activity: PromiseLike<CauseV2Activity> }) {
  return <PayoutLink activity={use(activity)} {...payout} />;
}

function PayoutLink({ activity, action, stageIndex }: Payout & { activity: CauseV2Activity }) {
  const t = useCauseCopy();
  const found = activity.payouts?.find(row => row.action === action && row.stageIndex === stageIndex);
  return found ? <>{" · "}<a className={styles.textLink} href={`https://stellar.expert/explorer/testnet/tx/${found.transactionHash}`}
    target="_blank" rel="noreferrer">{t("See on Stellar")}</a></> : null;
}
