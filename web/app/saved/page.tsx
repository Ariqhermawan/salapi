import CauseV1CausesScreen from "@/components/screens/CauseV1CausesScreen";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = { title: "Saved causes · Salapi" };

export default function SavedCausesPage() {
  return isLocalPreview ? <PrototypeCausesScreen initialSavedOnly /> : <CauseV1CausesScreen initialSavedOnly />;
}
