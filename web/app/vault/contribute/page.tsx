import { isLocalPreview } from "@/lib/local-preview";
import { PrototypeDisasterVaultContributeScreen } from "@/components/screens/PrototypeDisasterVaultScreen";
import TransparencyScreen from "@/components/screens/TransparencyScreen";

export const metadata = { title: "Contribute to Disaster Vault · Salapi" };

export default function DisasterVaultContributePage() {
  return isLocalPreview ? <PrototypeDisasterVaultContributeScreen /> : <TransparencyScreen initialPhase="amount" />;
}
