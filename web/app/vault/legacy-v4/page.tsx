import { redirect } from "next/navigation";
import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { vaultAccess, viewerRolloutPhase, viewerVaultKey } from "@/lib/server/vaultViewer";
import { VAULT_HIDDEN_HOME } from "@/lib/vault-key";

export const metadata = {
  title: "Earlier Disaster Vault · Salapi",
  description: "The Testnet XLM Disaster Vault: its pool, proposals, partner payouts and history.",
};
export const dynamic = "force-dynamic";

/**
 * The XLM Disaster Vault (CB76, `legacy-v4`) once a viewer's current vault is the USDC one (DESIGN.md PR-10, [C3]):
 * its pool, proposals, events, partner acceptance and guardian approve/execute, every read and write naming
 * `legacy-v4`. It takes no new contributions. While CB76 is still the viewer's current vault (always, while
 * SALAPI_USDC_ROLLOUT is off) this page is `/vault`, with the same query.
 */
export default async function LegacyV4DisasterVaultPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const access = await vaultAccess(query);
  if (access === "hidden") redirect(VAULT_HIDDEN_HOME);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (typeof value === "string") params.set(key, value);
  if (access === "sign-in") redirect(`/signin?${new URLSearchParams({ next: `/vault/legacy-v4?${params}` })}`);
  const phase = await viewerRolloutPhase();
  if (await viewerVaultKey(phase) === "legacy-v4") redirect(`/vault${params.size ? `?${params}` : ""}`);
  return <TransparencyScreen vaultKey="legacy-v4" archive contribute={false} rollout={phase !== "off"} />;
}
