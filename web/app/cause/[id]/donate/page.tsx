import CauseV1DonationRoute from "@/components/screens/CauseV1DonationRoute";
import CauseV2DetailRoute from "@/components/screens/CauseV2DetailRoute";

export default async function CauseV1DonateAmountPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ amount?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (id.startsWith("v2-")) return <CauseV2DetailRoute id={id.slice(3)} initialDonate />;
  return <CauseV1DonationRoute id={id} step="amount" amount={typeof query.amount === "string" ? query.amount : undefined} />;
}
