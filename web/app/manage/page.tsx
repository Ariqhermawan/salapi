import { redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { YOUR_CAUSES_PATH } from "@/lib/ui/app-tabs";
import { requireOrganizerSession } from "./_lib/organizer-server";

/** The list moved to the profile (owner pick A, 24 Dec 2026). A guest still signs in first and then lands there. */
export default async function ManageCausesPage() {
  if (!isLocalPreview) await requireOrganizerSession("/manage");
  redirect(YOUR_CAUSES_PATH);
}
