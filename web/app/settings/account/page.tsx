import AccountDetailsScreen from "@/components/screens/AccountDetailsScreen";
import { readSignupSource } from "@/lib/server/referrals";
import { readCurrentAccountDetails } from "@/lib/server/accountDetails";

export const metadata = { title: "Account details · Salapi" };

export default async function AccountDetailsPage() {
  // Started before the signup source is awaited, so the two reads run together. The screen takes this answer in
  // place of its first Server Action, which used to start only after the photo read on the client.
  const details = readCurrentAccountDetails().catch(() => null);
  return <AccountDetailsScreen signup={await readSignupSource()} initialDetails={details} />;
}
