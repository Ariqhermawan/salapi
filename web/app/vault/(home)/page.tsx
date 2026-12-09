import { redirect } from "next/navigation";
import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { vaultPageChoice } from "@/lib/server/vaultViewer";

export const metadata = {
  title: "Disaster Vault · Salapi",
  description: "A shared disaster relief pool with on-chain approvals and public activity.",
};
export const dynamic = "force-dynamic";

/**
 * The viewer's current Disaster Vault (DESIGN.md PR-10): CB76 (`legacy-v4`, XLM) for everyone while SALAPI_USDC_ROLLOUT
 * is off, exactly as before; the USDC vault (`usdc-v4`) for the viewers usdcForUser() picks. [C30] `?vault=usdc-v4`
 * opens the USDC vault only for its own guardians and its assigned partners (lib/server/vaultViewer.ts vaultPageChoice);
 * a guest who asks for it signs in first. Contribute is offered only on the viewer's current vault.
 */
export default async function DisasterVaultPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const choice = await vaultPageChoice(query);
  if (choice.kind === "sign-in") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (typeof value === "string") params.set(key, value);
    redirect(`/signin?${new URLSearchParams({ next: `/vault?${params}` })}`);
  }
  const { vaultKey, current, phase } = choice;
  // `rollout`: #209 left the one visible "Cause v2 #N" to this PR ("Cause #N" only under the rollout, or on the USDC
  // vault, whose causes are v3), and CB76's partner links name its archive route while the rollout is on.
  return <TransparencyScreen vaultKey={vaultKey} contribute={vaultKey === current} rollout={phase !== "off"} />;
}
