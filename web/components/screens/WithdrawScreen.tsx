import PrototypeWithdrawScreen from "./PrototypeWithdrawScreen";
import UsdcWithdrawScreen from "./UsdcWithdrawScreen";
import { isLocalPreview } from "@/lib/local-preview";

type UsdcWallet = NonNullable<Parameters<typeof UsdcWithdrawScreen>[0]>["initialWallet"];

export default function WithdrawScreen({ initialCurrency, initialWallet }: { initialCurrency?: "IDR" | "PHP" | "USDC" | "Global"; initialWallet?: UsdcWallet } = {}) {
  // ponytail: the local-preview Withdraw has no Global row yet (plan-v42, 10 Dec 2026), so it opens on the list.
  if (isLocalPreview) return <PrototypeWithdrawScreen initialCurrency={initialCurrency === "Global" ? undefined : initialCurrency} />;
  return <UsdcWithdrawScreen initialCurrency={initialCurrency} initialWallet={initialWallet} />;
}
