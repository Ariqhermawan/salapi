import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { viewerGuardsVault, viewerRolloutPhase, viewerVaultKey } from "@/lib/server/vaultViewer";

export const metadata = {
  title: "Disaster Vault · Salapi",
  description: "A shared disaster relief pool with on-chain approvals and public activity.",
};
export const dynamic = "force-dynamic";

const REFERENCE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;

/**
 * The viewer's current Disaster Vault (DESIGN.md PR-10): CB76 (`legacy-v4`, XLM) for everyone while SALAPI_USDC_ROLLOUT
 * is off, exactly as before; the USDC vault (`usdc-v4`) for the viewers usdcForUser() picks. [C30] `?vault=usdc-v4`
 * opens the USDC vault for its own guardians (to unpause it without joining the owners list) and for a partner's
 * acceptance link; anyone else gets their current vault. Contribute is offered only on the viewer's current vault.
 */
export default async function DisasterVaultPage({ searchParams }: { searchParams: Promise<{ vault?: string | string[]; partner?: string | string[] }> }) {
  const query = await searchParams;
  const phase = await viewerRolloutPhase();
  const current = await viewerVaultKey(phase);
  const partner = typeof query.partner === "string" && REFERENCE.test(query.partner);
  const vaultKey = query.vault === "usdc-v4" && current !== "usdc-v4" && (partner || await viewerGuardsVault("usdc-v4")) ? "usdc-v4" : current;
  // #209 left the one visible "Cause v2 #N" to this PR: "Cause #N" only under the rollout (or on the USDC vault, whose
  // causes are v3), never on CB76 while the rollout is off.
  return <TransparencyScreen vaultKey={vaultKey} contribute={vaultKey === current} plainCauseLabel={phase !== "off" || vaultKey === "usdc-v4"} />;
}
