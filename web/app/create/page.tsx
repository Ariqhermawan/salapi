import { Suspense } from "react";
import PrototypeCreateCauseScreen from "@/components/screens/PrototypeCreateCauseScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { causeCampaignV1Id, causeCampaignV2Id } from "@/lib/server/stellar";
import { requireOrganizerSession } from "@/app/manage/_lib/organizer-server";

export const metadata = { title: "Create a cause · Salapi", description: "Create a one-time or staged cause on Stellar Testnet." };

type CreateQuery = { kind?: string; version?: string; category?: string; draft?: string; step?: string };

export default async function CreateCausePage({ searchParams }: { searchParams: Promise<CreateQuery> }) {
  const query = await searchParams;
  const { kind, version: versionValue, category } = query;
  if (isLocalPreview) return <Suspense fallback={null}><PrototypeCreateCauseScreen initialCategory={category} /></Suspense>;
  // Create is a signed-in screen in the source (`Gated`): a guest signs in first and comes back here.
  const next = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] =>
    ["kind", "version", "category", "draft", "step"].includes(entry[0]) && typeof entry[1] === "string")).toString();
  await requireOrganizerSession(next ? `/create?${next}` : "/create");
  const version = versionValue === "v1" ? 1 : 2;
  const contractId = version === 1 ? causeCampaignV1Id() : causeCampaignV2Id();
  return <Suspense fallback={null}><PrototypeCreateCauseScreen live initialRecurring={kind === "recurring"}
    contractId={contractId} version={version} initialCategory={category} /></Suspense>;
}
