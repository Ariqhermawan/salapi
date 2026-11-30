import CauseV1DonationRoute from "@/components/screens/CauseV1DonationRoute";

export default async function CauseV1DonateAmountPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ amount?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <CauseV1DonationRoute id={id} step="amount" amount={typeof query.amount === "string" ? query.amount : undefined} />;
}
