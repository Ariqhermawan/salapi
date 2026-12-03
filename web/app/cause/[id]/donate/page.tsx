import { redirect } from "next/navigation";
import CauseV1DonationRoute from "@/components/screens/CauseV1DonationRoute";
import { causeV2DonateAmount, causeV2DonatePath } from "@/lib/cause-v2-route";

export default async function CauseV1DonateAmountPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ amount?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // Cause v2 donates on its own v4.2 routes: Amount → Review → Success under /donate/v2-<id>.
  if (id.startsWith("v2-")) redirect(causeV2DonatePath(id.slice(3), "amount", { amount: causeV2DonateAmount(query.amount) }));
  return <CauseV1DonationRoute id={id} step="amount" amount={typeof query.amount === "string" ? query.amount : undefined} />;
}
