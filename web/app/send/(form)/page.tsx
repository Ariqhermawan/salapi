import SendScreen from "@/components/screens/SendScreen";
import { requireWalletSession } from "@/lib/server/walletGate";
import { harnessSpendingBalance, harnessUsdcSpending } from "@/lib/server/e2eHarness";
import { viewerSendAsset } from "@/lib/server/usdcSend";
import { networkFeeSponsored } from "@/lib/server/stellar";
import { readAccountBalances } from "@/lib/server/accountSpending";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = { title: "Send · Salapi" };

// Next 16: searchParams arrive as a Promise. Read ?to= so a scanned Receive QR
// (salapi.app/send?to=<username>) opens Send pre-filled with the recipient.
export default async function SendPage({
  searchParams,
}: {
  searchParams: Promise<{ to?: string | string[] }>;
}) {
  const sp = await searchParams;
  const to = Array.isArray(sp.to) ? sp.to[0] : sp.to;
  const recipient = typeof to === "string" ? to : undefined;
  // The spendable balance starts here, while the page renders, and streams to the screen (the same private read as
  // /api/account/spending, checked against the browser's owner there): the screen no longer waits for hydration to ask.
  const initialSpending = isLocalPreview ? null : readAccountBalances(undefined, { fresh: false }).catch(() => null);
  // The page's own checks run side by side: each reads only this request's cookies or the rollout switch.
  const gate = requireWalletSession(recipient ? `/send?${new URLSearchParams({ to: recipient })}` : "/send");
  const harness = harnessSpendingBalance();
  const asset = viewerSendAsset();
  harness.catch(() => {}); asset.catch(() => {});
  // A guest gets the sign-in screen first and comes back to this form (App.tsx: <Gated><Send46 /></Gated>).
  await gate;
  // Dev/CI E2E only (null in production): a set spendable balance for the insufficient-balance states.
  const harnessBalance = await harness;
  // The rollout switch picks the asset on the server (the screen never reads it): XLM for everyone while it is off.
  if (await asset === "USDC")
    return <SendScreen initialTo={recipient} harnessBalance={harnessBalance} sendAsset="USDC" harnessUsdc={await harnessUsdcSpending()}
      networkFeeSponsored={networkFeeSponsored()} initialSpending={initialSpending} />;
  return <SendScreen initialTo={recipient} harnessBalance={harnessBalance} initialSpending={initialSpending} />;
}
