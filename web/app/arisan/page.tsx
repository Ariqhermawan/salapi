import { redirect } from "next/navigation";
import ArisanListScreen from "@/components/screens/ArisanListScreen";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export const metadata = { title: "Arisan Rooms · Salapi" };

export default function ArisanPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME);
  return <ArisanListScreen />;
}
