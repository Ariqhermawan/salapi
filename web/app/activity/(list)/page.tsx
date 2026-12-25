import ActivityScreen from "@/components/screens/ActivityScreen";

export const metadata = { title: "Activity · Salapi" };

/** Kept as long as a warmed tab (lib/ui/app-tabs.ts), so the tab a visit started on opens at once on return too. */
export const unstable_dynamicStaleTime = 300;

export default function ActivityPage() {
  return <ActivityScreen />;
}
