import { notFound } from "next/navigation";
import { qaBalance } from "@/lib/qa-balance";
import { SpendingBalanceFixture } from "@/lib/ui/useSpendingBalance";
import SendScreen from "@/components/screens/SendScreen";
import TransparencyScreen from "@/components/screens/TransparencyScreen";

/** Development and E2E harness for the insufficient-balance states of Send and Vault contribute. Not in production. */
export default async function QaBalancePage({ searchParams }: { searchParams: Promise<{ flow?: string; balance?: string }> }) {
  if (process.env.NODE_ENV !== "development" && process.env.SALAPI_E2E_HARNESS !== "1") notFound();
  const { flow, balance } = await searchParams;
  const fixture = qaBalance(balance);
  if (flow === "vault") return <SpendingBalanceFixture balance={fixture}><TransparencyScreen initialPhase="amount" /></SpendingBalanceFixture>;
  if (flow === "send") return <SpendingBalanceFixture balance={fixture}><SendScreen /></SpendingBalanceFixture>;
  notFound();
}
