import type { ReactNode } from "react";
import { Equivalent } from "@/components/wallet/AmountCard";
import type { LocalAmount } from "@/lib/ui/useLocalAmount";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";

/** Donate's total: the exact dollars that leave the wallet and, where Currency is IDR, PHP or VND, what those dollars are
 *  in it, always "≈". The second line keeps its place before an amount or a rate is there. */
export default function YouPay({ testId, value, field, cents, typing }: { testId: string; value: ReactNode; field: LocalAmount; cents: number; typing: boolean }) {
  if (!field.local && !field.offered) return <b data-testid={testId}>{value}</b>;
  const estimate = field.estimate(usdCentsToUsdcUnits(BigInt(cents)));
  return <span className={styles.payBoth}><b data-testid={testId}>{value}</b>
    <small data-testid={`${testId}-local`}>{estimate ? <Equivalent value={estimate} typing={typing} /> : "\u00a0"}</small></span>;
}
