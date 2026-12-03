import { redirect } from "next/navigation";
import PaluwaganScreen from "@/components/screens/PaluwaganScreen";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export const metadata = { title: "Paluwagan · Salapi" };

export default function PaluwaganPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME);
  return <PaluwaganScreen />;
}
