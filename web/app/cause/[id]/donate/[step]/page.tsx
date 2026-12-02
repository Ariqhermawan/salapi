import { notFound } from "next/navigation";
import CauseV1DonationRoute from "@/components/screens/CauseV1DonationRoute";
import CauseV2DetailRoute from "@/components/screens/CauseV2DetailRoute";
import type { CauseV1DonationStep } from "@/lib/cause-v1-route";

export default async function CauseV1DonationStepPage({ params, searchParams }: {
  params: Promise<{ id: string; step: string }>;
  searchParams: Promise<{ amount?: string; tx?: string }>;
}) {
  const [{ id, step: value }, query] = await Promise.all([params, searchParams]);
  if (value !== "review" && value !== "success") notFound();
  if (id.startsWith("v2-")) return <CauseV2DetailRoute id={id.slice(3)} initialDonate={value === "review"} />;
  const step: CauseV1DonationStep = value;
  return <CauseV1DonationRoute id={id} step={step}
    amount={typeof query.amount === "string" ? query.amount : undefined}
    transactionHash={typeof query.tx === "string" ? query.tx : undefined} />;
}
