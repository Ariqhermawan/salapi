"use client";

import { useRouter } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import PrototypeTopUpScreen from "./PrototypeTopUpScreen";
import PrototypeTopUpFlowScreen from "./PrototypeTopUpFlowScreen";
import UsdcFaucetScreen from "./UsdcFaucetScreen";

type Props = {
  initialMethod?: "topup" | "provider" | "usdc-faucet";
  initialCurrency?: "IDR" | "PHP" | "USDC";
  initialVia?: "qris" | "card" | "va";
  initialStep?: "amount" | "pay";
  initialAmount?: string;
  invalidInitialAmount?: boolean;
};

export default function TopUpScreen(props: Props = {}) {
  const router = useRouter();
  if (props.initialMethod === "usdc-faucet") return <UsdcFaucetScreen localPreview={isLocalPreview} />;
  if (isLocalPreview && props.initialMethod === "provider" && props.initialCurrency && props.initialCurrency !== "USDC" && props.initialVia)
    return <PrototypeTopUpFlowScreen currency={props.initialCurrency} via={props.initialVia} step={props.initialStep}
      initialAmount={props.initialAmount} invalidInitialAmount={props.invalidInitialAmount} />;
  return <PrototypeTopUpScreen initialCurrency={props.initialCurrency} initialAmount={props.initialAmount} localPreview={isLocalPreview}
    onFaucet={() => router.push("/topup?method=usdc-faucet&cur=usdc")} />;
}
