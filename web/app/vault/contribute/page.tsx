import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultFlowOrigin } from "@/lib/vault-flow";
import { currentUserId } from "@/lib/server/userWallet";
import { supabaseConfigured } from "@/lib/supabase/env";
import { PrototypeDisasterVaultContributeScreen } from "@/components/screens/PrototypeDisasterVaultScreen";
import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { harnessBalanceStroops } from "@/lib/server/e2eHarness";

export const metadata = { title: "Contribute to Disaster Vault · Salapi" };
export const dynamic = "force-dynamic";

// The source gates this route (App.tsx `<Gated>`): a contribution is personal,
// signed by the owner's own wallet, so a guest signs in first and comes back
// here. The server action independently refuses any unauthenticated request,
// including in an environment without auth configured, where nobody can sign in.
export default async function DisasterVaultContributePage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  if (isLocalPreview) return <PrototypeDisasterVaultContributeScreen />;
  const from = vaultFlowOrigin((await searchParams).from);
  const here = `/vault/contribute${from ? `?${new URLSearchParams({ from })}` : ""}`;
  if (supabaseConfigured() && !(await currentUserId())) redirect(`/signin?${new URLSearchParams({ next: here })}`);
  // Dev/CI E2E only (null in production): a set balance so the history after Done can be checked end to end.
  return <TransparencyScreen initialPhase="amount" from={from} harnessBalanceStroops={await harnessBalanceStroops()} />;
}
