import type { Metadata } from "next";
import MoveWallet from "@/components/passkey-wallet/MoveWallet";
import { passkeyCopy } from "@/lib/i18n/passkey-wallet";
import { pageLocale } from "./locale";

// wallet.salapi.app "/" (proxy.ts rewrites it here; 404 on every other host): move a Salapi wallet to its owner's passkey.
export async function generateMetadata(): Promise<Metadata> {
  return { title: `${passkeyCopy(await pageLocale())("setupTitle")} · Salapi`, robots: { index: false, follow: false } };
}

export default async function PasskeyWalletSetupPage() {
  return <MoveWallet locale={await pageLocale()} organizationId={process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID ?? ""}
    authProxyConfigId={process.env.NEXT_PUBLIC_TURNKEY_AUTH_PROXY_CONFIG_ID ?? ""} />;
}
