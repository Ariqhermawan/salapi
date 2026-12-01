"use client";
import { useEffect, useState } from "react";

type PublicOrganizer = { handle: string | null; rating: { figure: string | null; count: number } | null };

export function usePublicCauseOrganizer(wallet: string | null) {
  const [result, setResult] = useState<{ wallet: string; organizer: PublicOrganizer } | null>(null);
  useEffect(() => {
    if (!wallet || !/^G[A-Z2-7]{55}$/.test(wallet)) return;
    const controller = new AbortController();
    void fetch(`/api/public/cause-organizers/${wallet}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const organizer = await response.json() as PublicOrganizer;
        if (!controller.signal.aborted) setResult({ wallet, organizer });
      }).catch(() => {});
    return () => controller.abort();
  }, [wallet]);
  return result?.wallet === wallet ? result.organizer : null;
}
