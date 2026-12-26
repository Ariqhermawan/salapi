"use client";

import { Fragment } from "react";
import { useT } from "@/components/I18nProvider";
import type { CauseHistoryItem } from "@/lib/cause-history";
import { causeHistoryCopy } from "@/lib/i18n/cause-history";
import { formatUsdcFees } from "@/lib/usdc-money";
import styles from "./CauseHistory.module.css";

/** One fee's money when its cause does not hold USDC, or null when its value can't be shown. */
export type FeeAmount = (units: string, part: "salapi" | "organizer") => string | null;

/**
 * The fees that came out of a cause together with one withdrawal (owner, 26 Dec 2026). `units`: what was left after them.
 * It never says the organizer has their fee: Cause v4 and v5 hold it until they claim it,
 * and it goes back to donors when Salapi stops the cause first. A fee nobody could read is said
 * to be unread, never drawn as zero.
 */
export default function WithdrawalFees({ units, fees, amount }: { units: string; fees: CauseHistoryItem["fees"]; amount?: FeeAmount }) {
  const c = causeHistoryCopy(useT().locale);
  const [salapi, organizer] = !fees ? [null, null] : amount ? [amount(fees.salapi, "salapi"), amount(fees.organizer, "organizer")]
    : formatUsdcFees(units, [fees.salapi, fees.organizer]);
  const text = !fees || salapi === null ? null : fees.organizer === "0" ? c("Fees: Salapi 2% {salapi}", { salapi })
    : organizer === null ? null : c(fees.returned ? "Fees: Salapi 2% {salapi} · {organizer} back to donors" : "Fees: Salapi 2% {salapi} · organizer {organizer}", { salapi, organizer });
  // A large amount wraps between the two fees, never inside one.
  return <p className={styles.fees} data-testid="withdrawal-fees">{text?.split(" · ").map((part, index) => <Fragment key={index}>{index ? " · " : null}<span>{part}</span></Fragment>)
    ?? c("The fees of this withdrawal can't be shown right now.")}</p>;
}
