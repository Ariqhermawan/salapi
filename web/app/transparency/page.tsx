import { redirect } from "next/navigation";

// One Disaster Vault route (source has no /transparency). Older "Public proof"
// links land on the Vault, which lights the Home tab like the source.
export default function TransparencyPage() {
  redirect("/vault");
}
