import { cookies } from "next/headers";
import AccountDetailsScreen from "@/components/screens/AccountDetailsScreen";
import SettingsScreen from "@/components/screens/SettingsScreen";
import { readCurrentAccountDetails } from "@/lib/server/accountDetails";
import { readSignupSource } from "@/lib/server/referrals";
import { isWebView, WEB_VIEW_COOKIE } from "@/lib/web-view";

export const metadata = { title: "You · Salapi" };

export default async function SettingsPage() {
  if (!isWebView((await cookies()).get(WEB_VIEW_COOKIE)?.value)) return <SettingsScreen />;
  // The web version on a computer: the settings page with its side list, Account details open (read as /settings/account does).
  const details = readCurrentAccountDetails().catch(() => null);
  return <AccountDetailsScreen signup={await readSignupSource()} initialDetails={details} list={<SettingsScreen />} />;
}
