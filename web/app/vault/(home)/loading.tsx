import VaultLoading from "@/components/route-loading/VaultLoading";
import { causeV2HarnessEnabled } from "@/lib/server/e2eHarness";
import { VAULT_HIDDEN } from "@/lib/vault-key";

// The vault page asks the server which vault this viewer sees (session and rollout), so its frame shows at once while that runs.
// While the Vault is hidden most viewers are on their way to Donate, so no Vault frame is drawn for them.
export default function Loading() {
  return VAULT_HIDDEN && !causeV2HarnessEnabled() ? null : <VaultLoading />;
}
