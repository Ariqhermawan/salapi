import SettingsScreen from "@/components/screens/SettingsScreen";
import YouHeader from "@/components/YouHeader";
import { appVersion } from "@/lib/app-version";

export const metadata = { title: "Profile · Salapi" };

// You as a profile (owner decision 14 Dec 2026): the rows live in the settings panel (the menu here, Home's photo) and at
// /settings.
export default function YouPage() {
  return <SettingsScreen version={appVersion()} view="profile" header={<YouHeader />} />;
}
