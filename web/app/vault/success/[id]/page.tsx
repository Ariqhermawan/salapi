import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultFlowOrigin } from "@/lib/vault-flow";
import { PrototypeDisasterVaultSuccessScreen } from "@/components/screens/PrototypeDisasterVaultScreen";
import { disasterV4ContributionReceipt, disasterV4State } from "@/app/disaster-v4-actions";
import VaultContributionReceiptScreen from "@/components/screens/VaultContributionReceiptScreen";
import { ANY_PINNED_VAULT, VAULT_HIDDEN } from "@/lib/vault-key";

export const metadata = { title: "Disaster relief gift · Salapi" };
export const dynamic = "force-dynamic";

/** The receipt of one confirmed Vault contribution, read from the chain and
 * shown only to the wallet that made it (source `FlowSuccess`, gated). */
export default async function DisasterVaultReceiptPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ from?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (isLocalPreview) return <PrototypeDisasterVaultSuccessScreen id={id} />;
  const from = vaultFlowOrigin(query.from);
  // [C3] The receipt's own contract is matched against every pinned vault: an XLM receipt link keeps working after the
  // flip, and the pool shown is that vault's (never the USDC pool under an XLM receipt).
  const receipt = await disasterV4ContributionReceipt(id, ANY_PINNED_VAULT);
  if (!receipt.ok && receipt.code === "unauthenticated")
    redirect(`/signin?${new URLSearchParams({ next: `/vault/success/${encodeURIComponent(id)}` })}`);
  const pool = receipt.ok && !VAULT_HIDDEN ? await disasterV4State(receipt.vaultKey) : null;
  return <VaultContributionReceiptScreen receipt={receipt.ok ? receipt : null} unavailable={!receipt.ok && receipt.code === "unavailable"}
    vaultBalanceStroops={pool?.ok ? pool.status.balance : null} from={from} />;
}
