import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultFlowOrigin } from "@/lib/vault-flow";
import { PrototypeDisasterVaultSuccessScreen } from "@/components/screens/PrototypeDisasterVaultScreen";
import { disasterV4ContributionReceipt, disasterV4State } from "@/app/disaster-v4-actions";
import VaultContributionReceiptScreen from "@/components/screens/VaultContributionReceiptScreen";

export const metadata = { title: "Vault contribution · Salapi" };
export const dynamic = "force-dynamic";

/** The receipt of one confirmed Vault contribution, read from the chain and
 * shown only to the wallet that made it (source `FlowSuccess`, gated). */
export default async function DisasterVaultReceiptPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ from?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (isLocalPreview) return <PrototypeDisasterVaultSuccessScreen id={id} />;
  const from = vaultFlowOrigin(query.from);
  const receipt = await disasterV4ContributionReceipt(id);
  if (!receipt.ok && receipt.code === "unauthenticated")
    redirect(`/signin?${new URLSearchParams({ next: `/vault/success/${encodeURIComponent(id)}` })}`);
  const pool = receipt.ok ? await disasterV4State() : null;
  return <VaultContributionReceiptScreen receipt={receipt.ok ? receipt : null} unavailable={!receipt.ok && receipt.code === "unavailable"}
    vaultBalanceStroops={pool?.ok ? pool.status.balance : null} from={from} />;
}
