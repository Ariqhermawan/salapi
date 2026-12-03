"use client";

import { OfflinePage } from "@/components/AppShell";

/** The `/offline` route: Figma 17's offline screen (source `Offline17`), translated, with "Try again". The service
 *  worker serves its own copy for a page opened with no network; the app covers a page that loses it later. */
export default function OfflineScreen() {
  return <OfflinePage />;
}
