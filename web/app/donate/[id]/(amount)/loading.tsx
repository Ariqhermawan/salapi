import DonateLoading from "@/components/route-loading/DonateLoading";

// Each donate step reads the cause's verified Stellar record on the server first, so its frame shows at once while that read runs.
export default function Loading() {
  return <DonateLoading />;
}
