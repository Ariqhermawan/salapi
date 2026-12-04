import SettingsScreen from "@/components/screens/SettingsScreen";
import { appVersion } from "@/lib/app-version";

export const metadata = { title: "You · Salapi" };

export default function SettingsPage() {
  return <SettingsScreen version={appVersion()} />;
}
