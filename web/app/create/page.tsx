import { Suspense } from "react";
import { redirect } from "next/navigation";
import PrototypeCreateCauseScreen from "@/components/screens/PrototypeCreateCauseScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { causeCampaignV2Id } from "@/lib/server/stellar";
import { requireOrganizerSession } from "@/app/manage/_lib/organizer-server";

export const metadata = { title: "Create a cause · Salapi", description: "Create a one-time or staged cause on Stellar Testnet." };

type CreateQuery = { kind?: string; version?: string; category?: string; draft?: string; step?: string };

export default async function CreateCausePage({ searchParams }: { searchParams: Promise<CreateQuery> }) {
  const query = await searchParams;
  const { kind, version: versionValue, category } = query;
  if (isLocalPreview) return <Suspense fallback={null}><PrototypeCreateCauseScreen initialCategory={category} /></Suspense>;
  // New Cause v1 donations are closed, so a new v1 cause could never be given to: the legacy v1 wizard (and a v1
  // draft's return link) opens the Cause v2 wizard instead. A v1 draft id means nothing to v2, so it is dropped.
  if (versionValue === "v1") {
    const kept = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] =>
      ["kind", "category", "step"].includes(entry[0]) && typeof entry[1] === "string")).toString();
    redirect(kept ? `/create?${kept}` : "/create");
  }
  // Create is a signed-in screen in the source (`Gated`): a guest signs in first and comes back here.
  const next = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] =>
    ["kind", "version", "category", "draft", "step"].includes(entry[0]) && typeof entry[1] === "string")).toString();
  await requireOrganizerSession(next ? `/create?${next}` : "/create");
  const version = 2;
  const contractId = causeCampaignV2Id();
  return <Suspense fallback={null}><PrototypeCreateCauseScreen live initialRecurring={kind === "recurring"}
    contractId={contractId} version={version} initialCategory={category} /></Suspense>;
}
