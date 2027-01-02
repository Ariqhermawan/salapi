import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultFlowOrigin } from "@/lib/vault-flow";
import { currentUserId } from "@/lib/server/userWallet";
import { supabaseConfigured } from "@/lib/supabase/env";
import { PrototypeDisasterVaultContributeScreen } from "@/components/screens/PrototypeDisasterVaultScreen";
import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { harnessSpendingBalance, harnessUsdcSpending } from "@/lib/server/e2eHarness";
import { vaultShown } from "@/lib/server/vaultShown";
import { viewerVaultKey } from "@/lib/server/vaultViewer";
import { VAULT_HIDDEN_HOME } from "@/lib/vault-key";

export const metadata = { title: "Contribute to Disaster Vault · Salapi" };
export const dynamic = "force-dynamic";

// The source gates this route (App.tsx `<Gated>`): a contribution is personal,
// signed by the owner's own wallet, so a guest signs in first and comes back
// here. The server action independently refuses any unauthenticated request,
// including in an environment without auth configured, where nobody can sign in.
export default async function DisasterVaultContributePage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  if (isLocalPreview) return <PrototypeDisasterVaultContributeScreen />;
  if (!await vaultShown()) redirect(VAULT_HIDDEN_HOME);
  const from = vaultFlowOrigin((await searchParams).from);
  const here = `/vault/contribute${from ? `?${new URLSearchParams({ from })}` : ""}`;
  if (supabaseConfigured() && !(await currentUserId())) redirect(`/signin?${new URLSearchParams({ next: here })}`);
  // The viewer's current vault (CB76 while the USDC rollout is off); the action refuses any other [C9].
  const vaultKey = await viewerVaultKey();
  // Dev/CI E2E only (null in production): a set balance so the history after Done can be checked end to end.
  return <TransparencyScreen vaultKey={vaultKey} initialPhase="amount" from={from} harnessBalance={await harnessSpendingBalance()}
    harnessUsdc={await harnessUsdcSpending()} />;
}
