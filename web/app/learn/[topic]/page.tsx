import { notFound, redirect } from "next/navigation";
import LearnArticleScreen from "@/components/screens/LearnArticleScreen";
import { LEARN_TOPICS, type LearnTopicId } from "@/lib/learn-content";
import { causeV5ShownTo } from "@/lib/server/causeV5Rollout";
import { currentUserId } from "@/lib/server/userWallet";

export const metadata = { title: "Learn · Salapi" };

export default async function LearnArticlePage({
  params,
}: {
  params: Promise<{ topic: string }>;
}) {
  const { topic } = await params;
  if (!LEARN_TOPICS.includes(topic as LearnTopicId)) notFound();
  // This older guide tells only the rules of causes with three ratings; Learn tells both.
  if (topic === "fund" && await causeV5ShownTo(currentUserId)) redirect("/learn");
  return <LearnArticleScreen topic={topic as LearnTopicId} />;
}
