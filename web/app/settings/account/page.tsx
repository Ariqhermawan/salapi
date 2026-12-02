import AccountDetailsScreen from "@/components/screens/AccountDetailsScreen";
import { readSignupSource } from "@/lib/server/referrals";

export const metadata = { title: "Account details · Salapi" };

export default async function AccountDetailsPage() {
  return <AccountDetailsScreen signup={await readSignupSource()} />;
}
