import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultFlowOrigin } from "@/lib/vault-flow";
import { currentUserId } from "@/lib/server/userWallet";
import { PrototypeDisasterVaultContributeScreen } from "@/components/screens/PrototypeDisasterVaultScreen";
import TransparencyScreen from "@/components/screens/TransparencyScreen";

export const metadata = { title: "Contribute to Disaster Vault · Salapi" };
export const dynamic = "force-dynamic";

// The source gates this route (App.tsx `<Gated>`): a contribution is personal,
// signed by the owner's own wallet, so a guest signs in first and comes back
// here. The server action independently refuses any unauthenticated request.
export default async function DisasterVaultContributePage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  if (isLocalPreview) return <PrototypeDisasterVaultContributeScreen />;
  const from = vaultFlowOrigin((await searchParams).from);
  const here = `/vault/contribute${from ? `?${new URLSearchParams({ from })}` : ""}`;
  if (!(await currentUserId())) redirect(`/signin?${new URLSearchParams({ next: here })}`);
  return <TransparencyScreen initialPhase="amount" from={from} />;
}
