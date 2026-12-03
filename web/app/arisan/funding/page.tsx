import { redirect } from "next/navigation";
import ArisanFundingScreen from "@/components/screens/ArisanFundingScreen";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export const metadata = { title: "Arisan Installment Funding · Salapi" };
export default function ArisanFundingPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME); return <ArisanFundingScreen />; }
