import { redirect } from "next/navigation";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export default function CreateRoomAliasPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME);
  redirect("/arisan/new");
}
