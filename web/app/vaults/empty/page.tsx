import { redirect } from "next/navigation";
import PrototypeSampleNotice from "@/components/PrototypeSampleNotice";
import PrototypeArisanListScreen from "@/components/screens/PrototypeArisanListScreen";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export default function ArisanEmptyAliasPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME);
  return <><PrototypeSampleNotice kind="arisan-empty" /><PrototypeArisanListScreen mode="empty" /></>;
}
