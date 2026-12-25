import { headers } from "next/headers";
import CauseV1CausesScreen from "@/components/screens/CauseV1CausesScreen";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { firstCausesList } from "@/lib/server/causePublicRoutes";
import { hasAuthCookie } from "@/lib/supabase/client";

export const metadata = {
  // The Donate tab's page: the browser tab says the dock's word too (board farreledwin/salapi#18).
  title: "Donate · Salapi",
  description: "Browse causes and their Testnet funding status.",
};

/** Kept as long as a warmed tab (lib/ui/app-tabs.ts), so the tab a visit started on opens at once on return too. */
export const unstable_dynamicStaleTime = 300;

export default async function CausesPage() {
  if (isLocalPreview) return <PrototypeCausesScreen />;
  // Opened at its address, the page's HTML has the causes, so they show before the app's code is in (about 5 s sooner on
  // a slow phone). A tab tap and the warmed tab (BottomNav) ask for no HTML: they carry no data, so none is kept stale.
  // Guests only: a signed-in person's screen starts by waiting for their own For you picks, so it would not match.
  const request = await headers();
  const draw = request.get("accept")?.includes("text/html") && !hasAuthCookie(request.get("cookie") ?? "");
  return <CauseV1CausesScreen first={draw ? await firstCausesList() : null} />;
}
