import WithdrawScreen from "@/components/screens/WithdrawScreen";
import { requireWalletSession } from "@/lib/server/walletGate";

export const metadata = { title: "Withdraw · Salapi" };

export default async function WithdrawPage({ searchParams }: { searchParams: Promise<{ cur?: string }> }) {
  const { cur } = await searchParams;
  const initialCurrency = ["idr", "php", "usdc"].includes(cur?.toLowerCase() ?? "") ? cur!.toUpperCase() as "IDR" | "PHP" | "USDC" : undefined;
  // A guest gets the sign-in screen first (App.tsx: <Gated><Withdraw52 /></Gated>).
  await requireWalletSession(initialCurrency ? `/withdraw?cur=${initialCurrency.toLowerCase()}` : "/withdraw");
  return <WithdrawScreen initialCurrency={initialCurrency} />;
}
