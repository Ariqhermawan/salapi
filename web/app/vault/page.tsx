import TransparencyScreen from "@/components/screens/TransparencyScreen";
import { LEGACY_VAULT_KEY } from "@/lib/vault-key";

export const metadata = {
  title: "Disaster Vault · Salapi",
  description: "A shared disaster relief pool with on-chain approvals and public activity.",
};

export default function DisasterVaultPage() {
  // The XLM vault; PR-10 passes the viewer's current vault key.
  return <TransparencyScreen vaultKey={LEGACY_VAULT_KEY} />;
}
