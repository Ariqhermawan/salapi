import { Suspense } from "react";
import PrototypeCreateCauseScreen from "@/components/screens/PrototypeCreateCauseScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { causeCampaignV1Id, causeCampaignV2Id } from "@/lib/server/stellar";

export const metadata = { title: "Create a cause · Salapi", description: "Create a one-time or staged cause on Stellar Testnet." };

export default async function CreateCausePage({ searchParams }: { searchParams: Promise<{ kind?: string; version?: string; category?: string }> }) {
  const { kind, version: versionValue, category } = await searchParams;
  if (isLocalPreview) return <Suspense fallback={null}><PrototypeCreateCauseScreen initialCategory={category} /></Suspense>;
  const version = versionValue === "v1" ? 1 : 2;
  const contractId = version === 1 ? causeCampaignV1Id() : causeCampaignV2Id();
  return <Suspense fallback={null}><PrototypeCreateCauseScreen live initialRecurring={kind === "recurring"}
    contractId={contractId} version={version} initialCategory={category} /></Suspense>;
}
