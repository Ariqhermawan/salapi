import KycTierScreen from "@/components/screens/KycTierScreen";
import { kycReady } from "@/lib/server/causeKyc";

export const metadata = {
  title: "Verify identity · Salapi",
};

export default function KycTierPage() {
  return <KycTierScreen connected={kycReady()} />;
}
