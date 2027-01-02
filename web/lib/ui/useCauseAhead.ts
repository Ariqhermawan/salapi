"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { loadCauseScreen } from "@/components/cause/CauseScreens";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeApiNamespace, causeV2RouteId } from "@/lib/cause-deployment";
import { fetchCauseV5 } from "@/lib/cause-v5-card";
import type { CauseV5PublicView } from "@/lib/cause-v5-view";
import { connectionAllowsExtras } from "@/lib/ui/screen-settled";
import { keepNewest } from "@/lib/ui/useNewReads";

/** A v2, v3 or v4 cause as Stellar has it now, from the public answer for one cause. Null for anything else. */
export async function readCauseV2(routeId: string, contractId: string, signal: AbortSignal): Promise<CauseV2Campaign | null> {
  const route = causeV2RouteId(routeId);
  const response = route && await fetch(`/api/public/${causeApiNamespace(route.key)}/${route.id}`, { credentials: "same-origin", redirect: "error", signal, headers: { Accept: "application/json" } });
  const answer = response && response.ok ? await response.json() as { ok?: unknown; contractId?: unknown; campaign?: CauseV2Campaign; held?: unknown } : null;
  if (answer?.ok !== true || answer.contractId !== contractId || answer.campaign?.id !== String(route?.id)) return null;
  // Held by an admin since the page was fetched: it takes no gift, as in the lists (lib/server/causeControls.ts listedPage).
  return answer.held === true ? { ...answer.campaign, paused: true, held: true } : answer.campaign;
}

/** A v5 cause now. One with a part missing (it could not be read) is no answer: it never takes away what is on the page. */
export const readCauseV5 = (routeId: string, signal: AbortSignal): Promise<CauseV5PublicView | null> =>
  fetchCauseV5(routeId, signal).then(found => found?.page && found.withdrawals && found.proofs && found.gifts ? found : null);

/** Lets Thank you's own entrance play first, and Stellar's other nodes learn of the gift. */
const SETTLE_MS = 600;

/** Thank you stands (`standing`: the gift is confirmed): where its Done goes is fetched meanwhile, the cause's page and its
 *  newest figures, so Done opens the whole page at once with the gift counted. It was 0.8 s of an empty screen and a loading
 *  frame (owner's recording, 27 Dec 2026). Reads only; a tap that comes sooner opens the page as any other link does. */
export function useCauseAhead(standing: boolean, routeId: string, read: (signal: AbortSignal) => Promise<unknown>) {
  const router = useRouter();
  const ask = useRef(read);
  useEffect(() => { ask.current = read; });
  useEffect(() => {
    if (!standing || !connectionAllowsExtras()) return;
    const left = new AbortController();
    const timer = window.setTimeout(() => {
      loadCauseScreen(routeId);
      router.prefetch(`/cause/${routeId}`, { kind: "full" } as unknown as Parameters<typeof router.prefetch>[1]);
      ask.current(left.signal).then(record => { if (record && !left.signal.aborted) keepNewest(routeId, record); }, () => {});
    }, SETTLE_MS);
    return () => { window.clearTimeout(timer); left.abort(); };
  }, [standing, routeId, router]);
}
