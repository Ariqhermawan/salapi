import { Suspense } from "react";
import PrototypeCreateCauseScreen from "@/components/screens/PrototypeCreateCauseScreen";
import { isLocalPreview } from "@/lib/local-preview";

export const metadata = { title: "Create a cause · Salapi", description: "Create a one-time or staged cause on Stellar Testnet." };

export default async function CreateCausePage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  if (isLocalPreview) return <Suspense fallback={null}><PrototypeCreateCauseScreen /></Suspense>;
  return <Suspense fallback={null}><PrototypeCreateCauseScreen live initialRecurring={kind === "recurring"} /></Suspense>;
}
