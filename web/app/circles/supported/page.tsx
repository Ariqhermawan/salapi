import SupportedCirclesScreen from "@/components/screens/SupportedCirclesScreen";
import { closeCirclesOutsidePreview } from "@/app/circles/closed";

export const metadata = {
  title: "My supported causes · Salapi local demo",
  description: "Follow fictional cause updates from explicitly confirmed local donation demos. No payment or on-chain receipt.",
};

export default function SupportedCirclesPage() {
  closeCirclesOutsidePreview();
  return <SupportedCirclesScreen />;
}
