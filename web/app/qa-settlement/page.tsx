import { notFound } from "next/navigation";
import PreviewSettlement from "./PreviewSettlement";

/** Test-only: the Sprint 2 settlement page over sample campaigns, since the contract and its receipts are read only where
 *  their settings are. It is intentionally unavailable in production. */
export default async function SettlementQaPage({ searchParams }: { searchParams: Promise<{ state?: string; viewer?: string; answer?: string; history?: string }> }) {
  if (process.env.NODE_ENV !== "development" && process.env.SALAPI_E2E_HARNESS !== "1") notFound();
  const { state = "released", viewer = "guest", answer = "confirmed", history } = await searchParams;
  return <PreviewSettlement state={state} viewer={viewer} answer={answer} history={history !== "none"} />;
}
