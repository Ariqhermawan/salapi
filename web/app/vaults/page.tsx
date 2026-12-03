import { redirect } from "next/navigation";
import ArisanListScreen from "@/components/screens/ArisanListScreen";
import PrototypeArisanListScreen from "@/components/screens/PrototypeArisanListScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export const metadata = { title: "Arisan · Salapi" };

export default function VaultsPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME);
  // Match the prototype's first-visit empty state in local review mode. Once a
  // visitor creates or joins a local room, PrototypeArisanListScreen hands off
  // to the functional list screen. Production continues to read live rooms.
  if (isLocalPreview) return <PrototypeArisanListScreen />;
  return <ArisanListScreen />;
}
