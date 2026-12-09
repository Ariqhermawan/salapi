import VaultLoading from "@/components/route-loading/VaultLoading";

// The vault page asks the server which vault this viewer sees (session and rollout), so its frame shows at once while that runs.
export default function Loading() {
  return <VaultLoading />;
}
