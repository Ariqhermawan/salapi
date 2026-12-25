import SettingsScreen from "@/components/screens/SettingsScreen";
import YouHeader from "@/components/YouHeader";

export const metadata = { title: "Profile · Salapi" };

/** Kept as long as a warmed tab (lib/ui/app-tabs.ts), so the tab a visit started on opens at once on return too. */
export const unstable_dynamicStaleTime = 300;

// You as a profile (owner decision 14 Dec 2026): the rows live in the settings panel (the menu here, Home's photo) and at
// /settings.
export default function YouPage() {
  return <SettingsScreen view="profile" header={<YouHeader />} />;
}
