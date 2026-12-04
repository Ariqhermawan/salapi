import WalletSetupScreen from "@/components/screens/WalletSetupScreen";

export const metadata = { title: "Wallet setup · Salapi" };
// The screen's wallet check (initializeWallet) may wait up to about 20 s for a new wallet's Testnet funding.
export const maxDuration = 60;

export default async function WalletSetupPage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  return <WalletSetupScreen nextPath={typeof params.next === "string" ? params.next : "/app"} />;
}
