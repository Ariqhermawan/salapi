import { notFound, redirect } from "next/navigation";
import PrototypeKycScreen from "@/components/screens/PrototypeKycScreen";
import { isLocalPreview } from "@/lib/local-preview";

export default async function VerifyPreviewAliasPage({ params }: { params: Promise<{ outcome?: string[] }> }) {
  // These routes show the prototype's sample-only KYC outcomes. They exist for the local design
  // preview; a production build answers 404 so a sample result is never shown as a real check.
  if (!isLocalPreview) notFound();
  const { outcome = [] } = await params;
  const state = outcome[0];
  if (state && !["pending", "approved", "retry", "rejected", "levels"].includes(state)) redirect("/you/verify/preview");
  return <PrototypeKycScreen state={state} />;
}
