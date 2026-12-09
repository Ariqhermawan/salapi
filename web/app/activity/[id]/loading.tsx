import ActivityReceiptLoading from "@/components/route-loading/ActivityReceiptLoading";

// A receipt is its Stellar transaction, read on the server (currentWalletActivity), so its frame shows at once while that read runs.
export default function Loading() {
  return <ActivityReceiptLoading />;
}
