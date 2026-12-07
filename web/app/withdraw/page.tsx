import WithdrawScreen from "@/components/screens/WithdrawScreen";
import { requireWalletSession } from "@/lib/server/walletGate";
import { walletUsdcState } from "@/app/usdc-wallet-actions";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = { title: "Withdraw · Salapi" };

export default async function WithdrawPage({ searchParams }: { searchParams: Promise<{ cur?: string }> }) {
  const { cur } = await searchParams;
  const initialCurrency = ["idr", "php", "usdc"].includes(cur?.toLowerCase() ?? "") ? cur!.toUpperCase() as "IDR" | "PHP" | "USDC" : undefined;
  // A guest gets the sign-in screen first (App.tsx: <Gated><Withdraw52 /></Gated>).
  await requireWalletSession(initialCurrency ? `/withdraw?cur=${initialCurrency.toLowerCase()}` : "/withdraw");
  // The wallet's USDC state starts here, while the page renders, and streams to the screen: a Server Action from the
  // screen could only start after hydration (perf round 4). The screen still checks and refreshes it as before.
  const initialWallet = isLocalPreview ? undefined : walletUsdcState().catch(() => null);
  return <WithdrawScreen initialCurrency={initialCurrency} initialWallet={initialWallet} />;
}
