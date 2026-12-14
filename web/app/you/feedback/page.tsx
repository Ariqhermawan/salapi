import YouFeedbackScreen from "@/components/screens/YouFeedbackScreen";
import { appVersion } from "@/lib/app-version";
import { feedbackAbout } from "@/lib/feedback-about";

export const metadata = { title: "Send feedback · Salapi" };

export default async function YouFeedbackPage({ searchParams }: { searchParams: Promise<{ about?: string | string[] }> }) {
  const { about } = await searchParams;
  return <YouFeedbackScreen version={appVersion()} about={feedbackAbout(about)} />;
}
