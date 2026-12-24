import type { Metadata } from "next";
import ApprovePayment from "@/components/passkey-wallet/ApprovePayment";
import { passkeyCopy } from "@/lib/i18n/passkey-wallet";
import { CONTRACTS } from "@/lib/server/stellar";
import { STELLAR_TESTNET_USDC, USDC_WITHDRAWAL_FEE_WALLET } from "@/lib/usdc";
import { pageLocale } from "../locale";

// wallet.salapi.app "/sign#<review id>" (proxy.ts rewrites it here; 404 on every other host): approve one reviewed
// Salapi transaction with the passkey.
export async function generateMetadata(): Promise<Metadata> {
  return { title: `${passkeyCopy(await pageLocale())("signTitle")} · Salapi`, robots: { index: false, follow: false } };
}

// Only these contracts are put in words on the page; a call to any other is shown as it is.
const contracts = { causeV2: CONTRACTS.causeCampaignV2, causeV3: CONTRACTS.causeCampaignV3Usdc, causeV4: CONTRACTS.causeCampaignV4Usdc,
  causeV5: CONTRACTS.causeCampaignV5Usdc, tipRouter: CONTRACTS.tipRouterUsdc, usdc: CONTRACTS.tokenUsdcSac, xlm: CONTRACTS.tokenXlmSac,
  usdcIssuer: STELLAR_TESTNET_USDC.issuer, withdrawalFee: USDC_WITHDRAWAL_FEE_WALLET };

export default async function PasskeyWalletSignPage() {
  return <ApprovePayment locale={await pageLocale()} contracts={contracts} />;
}
