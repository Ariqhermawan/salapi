"use client";

import { RampCurrencies } from "@/components/ramp/RampParts";
import { useRampNav } from "@/components/ramp/useRampNav";
import PrototypeWithdrawScreen from "./PrototypeWithdrawScreen";
import UsdcWithdrawScreen from "./UsdcWithdrawScreen";
import { isLocalPreview } from "@/lib/local-preview";

type UsdcWallet = NonNullable<Parameters<typeof UsdcWithdrawScreen>[0]>["initialWallet"];

export default function WithdrawScreen({ initialCurrency, initialWallet, ramp }: { initialCurrency?: "IDR" | "PHP" | "USDC" | "Global"; initialWallet?: UsdcWallet;
  /** Local money is open to this person (components/ramp): USDC is then one of its currencies. */ ramp?: boolean } = {}) {
  const nav = useRampNav("withdraw");
  // ponytail: the local-preview Withdraw has no Global row yet (plan-v42, 10 Dec 2026), so it opens on the list.
  if (isLocalPreview) return <PrototypeWithdrawScreen initialCurrency={initialCurrency === "Global" ? undefined : initialCurrency} />;
  return <UsdcWithdrawScreen initialCurrency={initialCurrency} initialWallet={initialWallet}
    {...(ramp ? { choice: <RampCurrencies kind="withdraw" value="USDC" onChange={nav.choose} onList={nav.toList} />, onBack: nav.toList } : {})} />;
}
