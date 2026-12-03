import CirclesCreateScreen from "@/components/screens/CirclesCreateScreen";
import { closeCirclesOutsidePreview } from "@/app/circles/closed";

export const metadata = {
  title: "Start a circle · Salapi Circles preview",
};

export default function CirclesCreatePage() {
  closeCirclesOutsidePreview();
  return <CirclesCreateScreen />;
}
