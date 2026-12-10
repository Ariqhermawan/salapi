import ActivityScreen from "@/components/screens/ActivityScreen";

// The page carries no data, so this frame is the screen itself: a tab tap before the tab bar warmed /activity (or on
// Data Saver) draws the account's kept list, or its list-shaped skeleton, from the prefetch instead of waiting on the
// server. A route group keeps it off the receipts, which draw their own frame (app/activity/[id]/loading.tsx).
export default function Loading() {
  return <ActivityScreen />;
}
