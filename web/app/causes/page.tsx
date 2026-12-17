import CauseV1CausesScreen from "@/components/screens/CauseV1CausesScreen";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = {
  // The Donate tab's page: the browser tab says the dock's word too (board farreledwin/salapi#18).
  title: "Donate · Salapi",
  description: "Browse causes and their Testnet funding status.",
};

export default function CausesPage() {
  return isLocalPreview ? <PrototypeCausesScreen /> : <CauseV1CausesScreen />;
}
