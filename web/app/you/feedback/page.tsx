import YouFeedbackScreen from "@/components/screens/YouFeedbackScreen";
import { appVersion } from "@/lib/app-version";

export const metadata = { title: "Send feedback · Salapi" };
export default function YouFeedbackPage() { return <YouFeedbackScreen version={appVersion()} />; }
