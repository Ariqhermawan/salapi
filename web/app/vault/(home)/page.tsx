import type { Metadata } from "next";
import { redirect } from "next/navigation";
import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { vaultPageChoice, vaultShown } from "@/lib/server/vaultViewer";
import { VAULT_HIDDEN_HOME } from "@/lib/vault-key";

// The share card is the Vault's own pig (public/prototype-ui/disaster-vault-funded.webp) on the brand background. A
// page's openGraph and twitter replace the layout's whole objects, so their other fields are restated.
const shareImages = [{ url: "/og/disaster-vault.jpg", width: 1200, height: 630, alt: "The Disaster Vault, a glass piggy bank" }];
export const metadata: Metadata = {
  title: "Disaster Vault · Salapi",
  description: "A shared disaster relief pool with on-chain approvals and public activity.",
  openGraph: { type: "website", siteName: "Salapi", images: shareImages },
  twitter: { card: "summary_large_image", images: shareImages },
};
export const dynamic = "force-dynamic";

/**
 * The viewer's current Disaster Vault (DESIGN.md PR-10): CB76 (`legacy-v4`, XLM) for everyone while SALAPI_USDC_ROLLOUT
 * is off, exactly as before; the USDC vault (`usdc-v4`) for the viewers usdcForUser() picks. [C30] `?vault=usdc-v4`
 * opens the USDC vault only for its own guardians and its assigned partners (lib/server/vaultViewer.ts vaultPageChoice);
 * a guest who asks for it signs in first. Contribute is offered only on the viewer's current vault.
 * While the Vault is hidden (lib/vault-key.ts) everyone but its guardians and assigned partners goes to Donate.
 */
export default async function DisasterVaultPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const choice = await vaultPageChoice(query);
  if (choice.kind === "hidden") redirect(VAULT_HIDDEN_HOME);
  if (choice.kind === "sign-in") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (typeof value === "string") params.set(key, value);
    redirect(`/signin?${new URLSearchParams({ next: `/vault?${params}` })}`);
  }
  const { vaultKey, current, phase } = choice;
  // `rollout`: #209 left the one visible "Cause v2 #N" to this PR ("Cause #N" only under the rollout, or on the USDC
  // vault, whose causes are v3), and CB76's partner links name its archive route while the rollout is on.
  return <TransparencyScreen vaultKey={vaultKey} contribute={vaultKey === current && await vaultShown()} rollout={phase !== "off"} />;
}
