import { redirect } from "next/navigation";
import TopUpScreen from "@/components/screens/TopUpScreen";
import { isLocalPreview } from "@/lib/local-preview";
import type { PaymentChannelId } from "@/lib/payment-channels";
import { comeBackPath } from "@/lib/come-back-path";
import { requireWalletSession } from "@/lib/server/walletGate";
import RampStart from "@/components/ramp/RampStart";
import { rampCurrencyOf } from "@/lib/ramp-view";
import { usdTextToCents } from "@/lib/usdc-money";
import { rampShown } from "./ramp-shown";

export const metadata = { title: "Add money · Salapi" };
// A partner order asks the test anchor and Stellar one after the other; its actions run under this page.
export const maxDuration = 60;

export default async function TopUpPage({ searchParams }: { searchParams: Promise<{ method?: string; channel?: string; via?: string; cur?: string; step?: string; amount?: string; invalid?: string; next?: string | string[]; need?: string | string[] }> }) {
  const { method, channel, via, cur, step, amount, invalid, next: rawNext, need: rawNeed } = await searchParams;
  // Another flow sent the person here to add money (`/topup?next=…`); Back comes back to it.
  const next = comeBackPath(Array.isArray(rawNext) ? rawNext[0] : rawNext) ?? undefined;
  // The dollars that flow is short of (lib/ui/come-back.ts useAddMoney).
  const need = typeof rawNeed === "string" && usdTextToCents(rawNeed) !== null ? rawNeed : undefined;
  // A guest gets the sign-in screen first and comes back here (App.tsx: <Gated><TopUp51 /></Gated>).
  const back = new URLSearchParams({ ...(cur ? { cur } : {}), ...(method === "usdc-faucet" ? { method } : {}), ...(next ? { next } : {}), ...(need ? { need } : {}) }).toString();
  await requireWalletSession(back ? `/topup?${back}` : "/topup");
  // Another currency than these, or none, opens the currencies (components/ramp); USDC and its faucet stay as they are.
  const ramp = await rampShown();
  if (ramp && method !== "usdc-faucet" && cur?.toUpperCase() !== "USDC") return <RampStart kind="deposit" currency={rampCurrencyOf(cur)} next={next} need={need} />;
  const initialMethod = method === "provider" ? "provider" : method === "usdc-faucet" ? "usdc-faucet" : undefined;
  const validChannel = ["gcash", "qris", "bank-wallet"].includes(channel ?? "") ? channel as PaymentChannelId : undefined;
  const initialCurrency = (["IDR", "PHP", "USDC", "Global"] as const).find(id => id.toLowerCase() === cur?.toLowerCase());
  const selectedVia = via ?? channel;
  const initialVia = ["qris", "card", "va"].includes(selectedVia ?? "") ? selectedVia as "qris" | "card" | "va" : undefined;
  const amountCents = typeof amount === "string" && /^\d{1,8}$/.test(amount) ? Number(amount) : NaN;
  const validAmount = Number.isSafeInteger(amountCents) && amountCents >= 100 && amountCents <= 99_999_999;
  const invalidInitialAmount = isLocalPreview && invalid === "amount";
  const supportedLocalFlow = isLocalPreview && initialMethod === "provider" && validChannel && initialVia && (initialCurrency === "IDR" || initialCurrency === "PHP");

  if (supportedLocalFlow && (step === "pay" || amount !== undefined) && !validAmount) {
    const query = new URLSearchParams({ method: "provider", channel: validChannel, via: initialVia, cur: initialCurrency.toLowerCase(), invalid: "amount" });
    redirect(`/topup?${query.toString()}`);
  }

  const initialStep = step === "pay" && validAmount ? "pay" : "amount";
  const initialAmount = invalidInitialAmount ? "" : validAmount ? (amountCents / 100).toFixed(2).replace(/\.00$/, "") : undefined;
  return <TopUpScreen key={`${initialMethod ?? "default"}:${validChannel ?? initialVia ?? "default"}:${initialCurrency ?? "choose"}:${initialStep}:${initialAmount ?? ""}:${invalidInitialAmount ? "invalid" : ""}`} initialMethod={initialMethod} initialCurrency={initialCurrency} initialVia={initialVia} initialStep={initialStep} initialAmount={initialAmount} invalidInitialAmount={invalidInitialAmount} next={next} ramp={ramp} />;
}
