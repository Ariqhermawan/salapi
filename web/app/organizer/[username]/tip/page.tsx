import { notFound } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import TipScreen from "@/components/screens/TipScreen";
import { networkFeeSponsored } from "@/lib/server/stellar";
import { resolveUsernameWallet } from "@/lib/server/walletUsername";
import { requireWalletSession } from "@/lib/server/walletGate";
import { harnessSpendingBalance, harnessTipOrganizer, harnessUsdcSpending } from "@/lib/server/e2eHarness";
import { viewerSendAsset } from "@/lib/server/usdcSend";
import { organizerTipsReady } from "@/lib/server/organizerTips";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tip the organizer · Salapi" };

/**
 * Tip the organizer: a username Send to the organizer's own wallet (app/organizer-tip-actions.ts). A guest signs in
 * first and comes back to this tip page. The asset is chosen on the server by the USDC rollout switch, as on
 * /send: Testnet XLM for everyone while it is off.
 */
export default async function OrganizerTipPage({ params }: { params: Promise<{ username: string }> }) {
  const { username: raw } = await params;
  const handle = raw.trim().toLowerCase();
  if (isLocalPreview || !/^[a-z0-9_]{3,32}$/.test(handle)) notFound();
  await requireWalletSession(`/organizer/${handle}/tip`);
  // Dev/CI E2E only (null in production): the harness organizer's fixture wallet, without the registry read.
  const harnessWallet = harnessTipOrganizer(handle);
  let resolved: unknown = harnessWallet;
  if (!harnessWallet) {
    try { resolved = await resolveUsernameWallet(handle); }
    catch { /* Unregistered, a deleted account, or the registry did not answer: there is no wallet to tip. */ }
  }
  if (typeof resolved !== "string" || !StrKey.isValidEd25519PublicKey(resolved)) notFound();
  // Tips are offered only while they can be told apart (tips table and saved reviews readable), so an Anonymous choice
  // can always be kept.
  if (!harnessWallet && !await organizerTipsReady()) return <TipScreen handle={handle} address={resolved} unavailable />;
  // Dev/CI E2E only (null in production): a set spendable balance instead of the wallet read.
  const harnessBalance = await harnessSpendingBalance();
  if (await viewerSendAsset() === "USDC")
    return <TipScreen handle={handle} address={resolved} sendAsset="USDC" harnessBalance={harnessBalance} harnessUsdc={await harnessUsdcSpending()}
      networkFeeSponsored={networkFeeSponsored()} />;
  return <TipScreen handle={handle} address={resolved} harnessBalance={harnessBalance} />;
}
