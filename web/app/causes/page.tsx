import { headers } from "next/headers";
import CauseV1CausesScreen from "@/components/screens/CauseV1CausesScreen";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { firstCausesList } from "@/lib/server/causePublicRoutes";

export const metadata = {
  // The Donate tab's page: the browser tab says the dock's word too (board farreledwin/salapi#18).
  title: "Donate · Salapi",
  description: "Browse causes and their Testnet funding status.",
};

export default async function CausesPage() {
  if (isLocalPreview) return <PrototypeCausesScreen />;
  // Opened at its address, the page's HTML has the causes, so they show before the app's code is in (about 5 s sooner on
  // a slow phone). A tab tap and the warmed tab (BottomNav) ask for no HTML: they carry no data, so none is kept stale.
  const opened = (await headers()).get("accept")?.includes("text/html");
  return <CauseV1CausesScreen first={opened ? await firstCausesList() : null} />;
}
