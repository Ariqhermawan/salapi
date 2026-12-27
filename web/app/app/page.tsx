import { headers } from "next/headers";
import Home from "../page";
import { isLocalPreview } from "@/lib/local-preview";
import { firstHomeCauses } from "@/lib/server/causePublicRoutes";
import { homeFirstReads } from "@/lib/server/homeFirstReads";
import { hasAuthCookie } from "@/lib/supabase/client";

/** Kept as long as a warmed tab (lib/ui/app-tabs.ts), so the tab a visit started on opens at once on return too. */
export const unstable_dynamicStaleTime = 300;

// Production root is the landing page. This stable alias keeps the interactive
// application available to the handset preview, installed PWA, and app links.
export default async function AppPage() {
  if (isLocalPreview) return <Home />;
  // As on /causes (app/causes/page.tsx): a guest who opens the address gets the causes in the page's HTML. A tab tap and
  // the warmed tab ask for no HTML and carry none; a signed-in person's picks may give way to their own causes.
  const request = await headers();
  const draw = request.get("accept")?.includes("text/html") && !hasAuthCookie(request.get("cookie") ?? "");
  // Theirs start here too and follow the page, which waits for none of them. Never for a tab tap or the warmed tab: that
  // answer is kept for five minutes, a balance is not.
  const own = !draw && request.get("accept")?.includes("text/html");
  return <Home first={draw ? await firstHomeCauses() : null} reads={own ? homeFirstReads() : null} />;
}
