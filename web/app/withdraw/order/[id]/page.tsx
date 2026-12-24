import { redirect } from "next/navigation";
import RampOrderScreen from "@/components/ramp/RampOrderScreen";
import { comeBackPath } from "@/lib/come-back-path";
import { requireWalletSession } from "@/lib/server/walletGate";
import { rampShown } from "@/app/topup/ramp-shown";

export const metadata = { title: "Withdraw · Salapi" };
// A partner order asks the test anchor and Stellar one after the other; its actions run under this page.
export const maxDuration = 60;

/** One order of Withdraw: it opens again after a reload, and once it is finished. The screen reads it itself. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ next?: string | string[] }> }) {
  const { id } = await params, { next: rawNext } = await searchParams;
  const next = comeBackPath(Array.isArray(rawNext) ? rawNext[0] : rawNext) ?? undefined;
  await requireWalletSession(`/withdraw/order/${encodeURIComponent(id)}${next ? `?${new URLSearchParams({ next })}` : ""}`);
  if (!await rampShown()) redirect("/withdraw");
  return <RampOrderScreen key={id} kind="withdraw" id={id} next={next} />;
}
