import LimitsScreen from "@/components/screens/LimitsScreen";
import { kycReady } from "@/lib/server/causeKyc";

export const metadata = {
  title: "Limits · Salapi",
};

export default function LimitsPage() {
  return <LimitsScreen kycReady={kycReady()} />;
}
