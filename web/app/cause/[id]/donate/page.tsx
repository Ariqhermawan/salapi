import { redirect } from "next/navigation";
import CauseV1DonationRoute from "@/components/screens/CauseV1DonationRoute";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { causeV2DonateAmount, causeV2DonatePath } from "@/lib/cause-v2-route";

export default async function CauseV1DonateAmountPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ amount?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // Cause v5 has one donate page, which finds an open or finished gift by itself.
  if (causeV5RouteId(id)) redirect(`/donate/${id}`);
  // Cause v2/v3 donate on their own v4.2 routes: Amount → Review → Success under /donate/v2-<id> or /donate/v3-<id>.
  if (/^v[234]-/.test(id)) redirect(causeV2DonatePath(id, "amount", { amount: causeV2DonateAmount(query.amount) }));
  return <CauseV1DonationRoute id={id} step="amount" amount={typeof query.amount === "string" ? query.amount : undefined} />;
}
