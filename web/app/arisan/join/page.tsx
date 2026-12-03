import { redirect } from "next/navigation";
import { supabaseConfigured } from "@/lib/supabase/env";
import { currentUserId } from "@/lib/server/userWallet";
import { isLocalPreview } from "@/lib/local-preview";
import ArisanJoinScreen from "@/components/screens/ArisanJoinScreen";

export const metadata = { title: "Join Arisan · Salapi" };

export const dynamic = "force-dynamic";

// Rooms belong to an account (source Vaults35: both ways in are gated). A guest
// signs in first and returns here; every room write also re-checks the owner.
export default async function ArisanJoinPage() {
  if (!isLocalPreview && supabaseConfigured() && !(await currentUserId())) redirect(`/signin?${new URLSearchParams({ next: "/arisan/join" })}`);
  return <ArisanJoinScreen />;
}
