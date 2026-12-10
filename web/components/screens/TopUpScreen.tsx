"use client";

import { useRouter } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { comeBackPath } from "@/lib/ui/come-back";
import PrototypeTopUpScreen from "./PrototypeTopUpScreen";
import PrototypeTopUpFlowScreen from "./PrototypeTopUpFlowScreen";
import UsdcFaucetScreen from "./UsdcFaucetScreen";

type Props = {
  initialMethod?: "topup" | "provider" | "usdc-faucet";
  initialCurrency?: "IDR" | "PHP" | "USDC" | "Global";
  initialVia?: "qris" | "card" | "va";
  initialStep?: "amount" | "pay";
  initialAmount?: string;
  invalidInitialAmount?: boolean;
  /** Where Top up comes back to (`/topup?next=…`), kept through its own steps. */
  next?: string;
};

export default function TopUpScreen(props: Props = {}) {
  const router = useRouter();
  const next = comeBackPath(props.next);
  const nextQuery = next ? `&next=${encodeURIComponent(next)}` : "";
  if (props.initialMethod === "usdc-faucet") return <UsdcFaucetScreen localPreview={isLocalPreview} />;
  if (isLocalPreview && props.initialMethod === "provider" && (props.initialCurrency === "IDR" || props.initialCurrency === "PHP") && props.initialVia)
    return <PrototypeTopUpFlowScreen currency={props.initialCurrency} via={props.initialVia} step={props.initialStep}
      initialAmount={props.initialAmount} invalidInitialAmount={props.invalidInitialAmount} />;
  return <PrototypeTopUpScreen initialCurrency={props.initialCurrency} initialAmount={props.initialAmount} localPreview={isLocalPreview}
    next={next ?? undefined} onFaucet={() => router.push(`/topup?method=usdc-faucet&cur=usdc${nextQuery}`)} />;
}
