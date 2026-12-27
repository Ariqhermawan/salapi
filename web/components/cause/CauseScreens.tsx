"use client";

import dynamic from "next/dynamic";
import { useState, type ComponentType } from "react";
import { orReload } from "@/lib/ui/or-reload";

/*
 * Each cause and Donate screen in a download of its own (25 Dec 2026). A cause's page picks one of them on the server, but
 * Next sends every client screen a server file names, also one behind its import(), so an opened cause used to bring the
 * screens of all versions and the samples. Only an import() in a client file is a download of its own.
 */

/** A screen whose code can be asked for ahead (`ask`). Once it is here it is drawn in the very frame the page opens in: `dynamic`
 *  suspends for a moment even then, and that moment put the page's loading frame back for 300 ms (27 Dec 2026). */
function ahead<Props extends object>(Later: ComponentType<Props>, load: () => Promise<{ default: ComponentType<Props> }>) {
  let here: ComponentType<Props> | undefined;
  // A failed one is left to the page's own import, in `Later`.
  const ask = () => { if (!here) load().then(code => { here = code.default; }, () => {}); };
  function Screen(props: Props) {
    const [Drawn] = useState(() => here ?? Later);
    return <Drawn {...props} />;
  }
  return [Screen, ask] as const;
}

export const CauseV1DetailScreen = dynamic(() => orReload(import("@/components/screens/CauseV1DetailScreen")));
export const [CauseV2DetailScreen, askCauseV2Detail] = ahead(dynamic(() => orReload(import("@/components/screens/CauseV2DetailScreen"))), () => import("@/components/screens/CauseV2DetailScreen"));
export const [CauseV5DetailScreen, askCauseV5Detail] = ahead(dynamic(() => orReload(import("@/components/cause-v5/DonorScreen"))), () => import("@/components/cause-v5/DonorScreen"));
export const PrototypeCauseDetailScreen = dynamic(() => orReload(import("@/components/screens/PrototypeCauseDetailScreen")));
export const [CauseV2DonationScreen, askCauseV2Donation] = ahead(dynamic(() => orReload(import("@/components/screens/CauseV2DonationScreen"))), () => import("@/components/screens/CauseV2DonationScreen"));
export const [CauseV5DonationScreen, askCauseV5Donation] = ahead(dynamic(() => orReload(import("@/components/cause-v5/DonateScreen"))), () => import("@/components/cause-v5/DonateScreen"));
export const PrototypeDonationScreen = dynamic(() => orReload(import("@/components/screens/PrototypeDonationScreen")));
/** Local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1). */
export const CauseV5GivePreview = dynamic(() => import("@/components/cause-v5/GivePreview"));

/** Asks for the code of `/cause/<id>`'s screen ahead of the page. */
export function loadCauseScreen(id: string) {
  if (id.startsWith("v5-")) askCauseV5Detail();
  else if (/^v[2-4]-/.test(id)) askCauseV2Detail();
}

/** The same for `/donate/<id>`: its cause's page asks as soon as it is drawn, ahead of what its other links fetch, because
 *  Donate is the tap most likely to come next. */
export function loadDonateScreen(id: string) {
  if (id.startsWith("v5-")) askCauseV5Donation();
  else if (/^v[2-4]-/.test(id)) askCauseV2Donation();
}
