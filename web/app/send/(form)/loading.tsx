import SendLoading from "@/components/route-loading/SendLoading";

// Send checks the session and the rollout on the server before it draws, so its frame shows at once while those checks run.
export default function Loading() {
  return <SendLoading />;
}
