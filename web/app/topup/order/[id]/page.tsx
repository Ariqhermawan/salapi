import { redirect } from "next/navigation";
import RampOrderScreen from "@/components/ramp/RampOrderScreen";
import { comeBackPath } from "@/lib/come-back-path";
import { requireWalletSession } from "@/lib/server/walletGate";
import { rampShown } from "@/app/topup/ramp-shown";

export const metadata = { title: "Add money · Salapi" };
// A partner order asks the test anchor and Stellar one after the other; its actions run under this page.
export const maxDuration = 60;

/** One order of Add money: it opens again after a reload, and once it is finished. The screen reads it itself. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ next?: string | string[] }> }) {
  const { id } = await params, { next: rawNext } = await searchParams;
  const next = comeBackPath(Array.isArray(rawNext) ? rawNext[0] : rawNext) ?? undefined;
  await requireWalletSession(`/topup/order/${encodeURIComponent(id)}${next ? `?${new URLSearchParams({ next })}` : ""}`);
  if (!await rampShown()) redirect("/topup");
  return <RampOrderScreen key={id} kind="deposit" id={id} next={next} />;
}
