import CauseV1ManageScreen from "@/components/screens/CauseV1ManageScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { requireOrganizerSession } from "./_lib/organizer-server";

export const metadata = { title: "Your causes · Salapi" };

export default async function ManageCausesPage() {
  // Your causes is a signed-in screen in the source (`Gated`).
  if (!isLocalPreview) await requireOrganizerSession("/manage");
  return <CauseV1ManageScreen mode="list" />;
}
