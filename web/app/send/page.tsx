import SendScreen from "@/components/screens/SendScreen";
import { requireWalletSession } from "@/lib/server/walletGate";
import { harnessSpendingBalance } from "@/lib/server/e2eHarness";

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
  // A guest gets the sign-in screen first and comes back to this form (App.tsx: <Gated><Send46 /></Gated>).
  await requireWalletSession(recipient ? `/send?${new URLSearchParams({ to: recipient })}` : "/send");
  // Dev/CI E2E only (null in production): a set spendable balance for the insufficient-balance states.
  return <SendScreen initialTo={recipient} harnessBalance={await harnessSpendingBalance()} />;
}
