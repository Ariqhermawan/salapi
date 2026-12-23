import type { Metadata } from "next";
import PasskeyWallet from "@/components/passkey-wallet/PasskeyWallet";
import { CONTRACTS } from "@/lib/server/stellar";

// wallet.salapi.app "/sign#<review id>" (proxy.ts rewrites it here; 404 on every other host): approve one reviewed
// Salapi transaction with the passkey.
export const metadata: Metadata = { title: "Approve with your passkey", robots: { index: false, follow: false } };

export default function PasskeyWalletSignPage() {
  return <PasskeyWallet mode="sign" organizationId={process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID ?? ""}
    authProxyConfigId={process.env.NEXT_PUBLIC_TURNKEY_AUTH_PROXY_CONFIG_ID ?? ""} causeV5={CONTRACTS.causeCampaignV5Usdc} />;
}
