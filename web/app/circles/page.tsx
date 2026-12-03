import CirclesDiscoverScreen from "@/components/screens/CirclesDiscoverScreen";
import { closeCirclesOutsidePreview } from "@/app/circles/closed";

export const metadata = {
  title: "Salapi Circles · Preview",
  description:
    "Salapi Circles is the Build-Award expansion of Salapi's Disaster Vault. This is a preview surface; on-chain receipts launch at Build-Award.",
};

export default function CirclesDiscoverPage() {
  closeCirclesOutsidePreview();
  return <CirclesDiscoverScreen />;
}
