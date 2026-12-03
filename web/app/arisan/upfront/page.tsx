import { redirect } from "next/navigation";
import { supabaseConfigured } from "@/lib/supabase/env";
import { currentUserId } from "@/lib/server/userWallet";
import { isLocalPreview } from "@/lib/local-preview";
import ArisanCreateScreen from "@/components/screens/ArisanCreateScreen";

export const metadata = { title: "Full-deposit Arisan · Salapi" };

export const dynamic = "force-dynamic";

// Rooms belong to an account (source Vaults35: both ways in are gated). A guest
// signs in first and returns here; every room write also re-checks the owner.
export default async function UpfrontArisanPage() {
  if (!isLocalPreview && supabaseConfigured() && !(await currentUserId())) redirect(`/signin?${new URLSearchParams({ next: "/arisan/upfront" })}`);
  return <ArisanCreateScreen />;
}
