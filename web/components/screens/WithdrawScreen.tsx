import PrototypeWithdrawScreen from "./PrototypeWithdrawScreen";
import UsdcWithdrawScreen from "./UsdcWithdrawScreen";
import { isLocalPreview } from "@/lib/local-preview";

export default function WithdrawScreen({ initialCurrency }: { initialCurrency?: "IDR" | "PHP" | "USDC" } = {}) {
  if (isLocalPreview) return <PrototypeWithdrawScreen initialCurrency={initialCurrency} />;
  return <UsdcWithdrawScreen initialCurrency={initialCurrency} />;
}
