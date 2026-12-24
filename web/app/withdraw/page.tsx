import WithdrawScreen from "@/components/screens/WithdrawScreen";
import { requireWalletSession } from "@/lib/server/walletGate";
import { walletUsdcState } from "@/app/usdc-wallet-actions";
import { isLocalPreview } from "@/lib/local-preview";
import RampStart from "@/components/ramp/RampStart";
import FindUnresolvedWithdrawal from "@/components/screens/FindUnresolvedWithdrawal";
import { rampCurrencyOf } from "@/lib/ramp-view";
import { readAccountBalances } from "@/lib/server/accountSpending";
import { harnessSpendingBalance, harnessUsdcSpending } from "@/lib/server/e2eHarness";
import { rampShown } from "@/app/topup/ramp-shown";

export const metadata = { title: "Withdraw · Salapi" };
// A partner order asks the test anchor and Stellar one after the other; its actions run under this page.
export const maxDuration = 60;

export default async function WithdrawPage({ searchParams }: { searchParams: Promise<{ cur?: string }> }) {
  const { cur } = await searchParams;
  const initialCurrency = (["IDR", "PHP", "USDC", "Global"] as const).find(id => id.toLowerCase() === cur?.toLowerCase());
  // A guest gets the sign-in screen first (App.tsx: <Gated><Withdraw52 /></Gated>).
  const known = initialCurrency ?? rampCurrencyOf(cur);
  await requireWalletSession(known ? `/withdraw?cur=${known.toLowerCase()}` : "/withdraw");
  const ramp = await rampShown();
  if (ramp && initialCurrency !== "USDC") {
    const [xlm, usdc] = await Promise.all([harnessSpendingBalance(), harnessUsdcSpending()]);
    return <>{cur ? null : <FindUnresolvedWithdrawal />}<RampStart kind="withdraw" currency={rampCurrencyOf(cur)} harness={xlm && usdc ? { xlm, usdc } : null}
      initialSpending={xlm ? null : readAccountBalances(undefined, { fresh: false }).catch(() => null)} /></>;
  }
  // The wallet's USDC state starts here, while the page renders, and streams to the screen: a Server Action from the
  // screen could only start after hydration (perf round 4). The screen still checks and refreshes it as before.
  const initialWallet = isLocalPreview ? undefined : walletUsdcState().catch(() => null);
  return <WithdrawScreen initialCurrency={initialCurrency} initialWallet={initialWallet} ramp={ramp} />;
}
