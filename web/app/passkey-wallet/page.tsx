import type { Metadata } from "next";
import PasskeyWallet from "@/components/passkey-wallet/PasskeyWallet";

// wallet.salapi.app "/" (proxy.ts rewrites it here; 404 on every other host): move a Salapi wallet to its owner's passkey.
export const metadata: Metadata = { title: "Salapi passkey wallet", robots: { index: false, follow: false } };

export default function PasskeyWalletSetupPage() {
  return <PasskeyWallet mode="setup" organizationId={process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID ?? ""}
    authProxyConfigId={process.env.NEXT_PUBLIC_TURNKEY_AUTH_PROXY_CONFIG_ID ?? ""} />;
}
