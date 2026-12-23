import { redirect } from "next/navigation";
import { VAULT_HIDDEN, VAULT_HIDDEN_HOME } from "@/lib/vault-key";

// One Disaster Vault route (source has no /transparency). Older "Public proof"
// links land on the Vault, which lights the Home tab like the source.
export default function TransparencyPage() {
  redirect(VAULT_HIDDEN ? VAULT_HIDDEN_HOME : "/vault");
}
