import { notFound, redirect } from "next/navigation";
import CauseV1DonationRoute from "@/components/screens/CauseV1DonationRoute";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { causeV2DonateAmount, causeV2DonatePath } from "@/lib/cause-v2-route";
import type { CauseV1DonationStep } from "@/lib/cause-v1-route";

export default async function CauseV1DonationStepPage({ params, searchParams }: {
  params: Promise<{ id: string; step: string }>;
  searchParams: Promise<{ amount?: string; tx?: string }>;
}) {
  const [{ id, step: value }, query] = await Promise.all([params, searchParams]);
  if (value !== "review" && value !== "success") notFound();
  // Cause v5 has one donate page, which finds an open or finished gift by itself.
  if (causeV5RouteId(id)) redirect(`/donate/${id}`);
  if (/^v[234]-/.test(id)) redirect(causeV2DonatePath(id, value,
    { amount: causeV2DonateAmount(query.amount), tx: typeof query.tx === "string" ? query.tx : undefined }));
  const step: CauseV1DonationStep = value;
  return <CauseV1DonationRoute id={id} step={step}
    amount={typeof query.amount === "string" ? query.amount : undefined}
    transactionHash={typeof query.tx === "string" ? query.tx : undefined} />;
}
