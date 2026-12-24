import PrototypeLearnScreen from "@/components/screens/PrototypeLearnScreen";
import { causeV5ShownTo } from "@/lib/server/causeV5Rollout";
import { currentUserId } from "@/lib/server/userWallet";

export const metadata = { title: "USDC questions · Salapi" };

export default async function LearnUsdcPage() {
  return <PrototypeLearnScreen faq="usdc" causeV5={await causeV5ShownTo(currentUserId)} />;
}
