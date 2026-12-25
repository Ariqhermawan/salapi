"use client";

import dynamic from "next/dynamic";
import { orReload } from "@/lib/ui/or-reload";

/*
 * Each cause and Donate screen in a download of its own (25 Dec 2026). A cause's page picks one of them on the server, but
 * Next sends every client screen a server file names, also one behind its import(), so an opened cause used to bring the
 * screens of all versions and the samples. Only an import() in a client file is a download of its own.
 */
export const CauseV1DetailScreen = dynamic(() => orReload(import("@/components/screens/CauseV1DetailScreen")));
export const CauseV2DetailScreen = dynamic(() => orReload(import("@/components/screens/CauseV2DetailScreen")));
export const CauseV5DetailScreen = dynamic(() => orReload(import("@/components/cause-v5/DonorScreen")));
export const PrototypeCauseDetailScreen = dynamic(() => orReload(import("@/components/screens/PrototypeCauseDetailScreen")));
export const CauseV2DonationScreen = dynamic(() => orReload(import("@/components/screens/CauseV2DonationScreen")));
export const CauseV5DonationScreen = dynamic(() => orReload(import("@/components/cause-v5/DonateScreen")));
export const PrototypeDonationScreen = dynamic(() => orReload(import("@/components/screens/PrototypeDonationScreen")));
/** Local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1). */
export const CauseV5GivePreview = dynamic(() => import("@/components/cause-v5/GivePreview"));

/** Asks for the code of `/cause/<id>`'s screen ahead of the page. A failed one is left to the page's own import above. */
export function loadCauseScreen(id: string) {
  const screen = id.startsWith("v5-") ? import("@/components/cause-v5/DonorScreen") : /^v[2-4]-/.test(id) ? import("@/components/screens/CauseV2DetailScreen") : null;
  screen?.catch(() => {});
}

/** The same for `/donate/<id>`: its cause's page asks as soon as it is drawn, ahead of what its other links fetch, because
 *  Donate is the tap most likely to come next. */
export function loadDonateScreen(id: string) {
  const screen = id.startsWith("v5-") ? import("@/components/cause-v5/DonateScreen") : /^v[2-4]-/.test(id) ? import("@/components/screens/CauseV2DonationScreen") : null;
  screen?.catch(() => {});
}
