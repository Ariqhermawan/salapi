import type { Metadata } from "next";
import DeleteAccountScreen from "@/components/screens/DeleteAccountScreen";
import { currentUserId } from "@/lib/server/userWallet";

export const metadata: Metadata = {
  title: "Delete account · Salapi",
  description: "How to delete your Salapi account, and what is deleted and what stays.",
};

export default async function DeleteAccountPage() {
  return <DeleteAccountScreen signedIn={!!await currentUserId()} />;
}
