import { redirect } from "next/navigation";
import { supabaseConfigured } from "@/lib/supabase/env";
import { currentUserId } from "@/lib/server/userWallet";
import { isLocalPreview } from "@/lib/local-preview";
import ArisanJoinScreen from "@/components/screens/ArisanJoinScreen";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export const metadata = { title: "Join Arisan · Salapi" };

export const dynamic = "force-dynamic";

// Rooms belong to an account (source Vaults35: both ways in are gated). A guest
// signs in first and returns here; every room write also re-checks the owner.
export default async function ArisanJoinPage() {
  // Arisan is closed to new rooms in production (owner, 3 Dec 2026).
  if (arisanClosed) redirect(ARISAN_CLOSED_HOME);
  if (!isLocalPreview && supabaseConfigured() && !(await currentUserId())) redirect(`/signin?${new URLSearchParams({ next: "/arisan/join" })}`);
  return <ArisanJoinScreen />;
}
