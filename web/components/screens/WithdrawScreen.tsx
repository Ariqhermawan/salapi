import PrototypeWithdrawScreen from "./PrototypeWithdrawScreen";
import UsdcWithdrawScreen from "./UsdcWithdrawScreen";
import { isLocalPreview } from "@/lib/local-preview";

type UsdcWallet = NonNullable<Parameters<typeof UsdcWithdrawScreen>[0]>["initialWallet"];

export default function WithdrawScreen({ initialCurrency, initialWallet }: { initialCurrency?: "IDR" | "PHP" | "USDC"; initialWallet?: UsdcWallet } = {}) {
  if (isLocalPreview) return <PrototypeWithdrawScreen initialCurrency={initialCurrency} />;
  return <UsdcWithdrawScreen initialCurrency={initialCurrency} initialWallet={initialWallet} />;
}
