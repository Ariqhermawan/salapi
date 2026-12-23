"use client";

import { useEffect, useRef, useState } from "react";
import { readWalletActivityMonth } from "@/lib/ui/wallet-activity-read";
import { monthTotalsFromJson, type WebActivityTotals } from "@/lib/web-activity";

/**
 * One calendar month of the signed-in wallet, totalled by the server (app/api/account/activity/month), which reads past
 * the rows a screen has loaded. `key` is "owner:from:to" (lib/web-activity monthRange), empty for no read; `refreshKey`
 * is the newest movement's id. Null until it answers; a read that fails after one that worked keeps that one.
 */
export function useActivityMonth(key: string, refreshKey: string | null): { totals: WebActivityTotals; complete: boolean } | "failed" | null {
  const [read, setRead] = useState<{ key: string; totals: WebActivityTotals; complete: boolean } | { key: string; failed: true } | null>(null);
  const seenHead = useRef<string | null>(null);
  useEffect(() => {
    // Read once the list is ready (its head known), then again past the server's few-second copy for each new head.
    if (!key || !refreshKey) return;
    const fresh = seenHead.current !== null && seenHead.current !== refreshKey;
    seenHead.current = refreshKey;
    const [, from, to] = key.split(":").map(Number);
    const controller = new AbortController();
    readWalletActivityMonth(from, to, controller.signal, fresh)
      .then(value => {
        const answer = value as { ok?: unknown; complete?: unknown } | null;
        const totals = answer?.ok === true && typeof answer.complete === "boolean" ? monthTotalsFromJson(answer) : null;
        setRead(current => totals ? { key, totals, complete: answer!.complete as boolean }
          : current?.key === key && "totals" in current ? current : { key, failed: true });
      },
        () => { if (!controller.signal.aborted) setRead(current => current?.key === key && "totals" in current ? current : { key, failed: true }); });
    return () => controller.abort();
  }, [key, refreshKey]);
  if (read?.key !== key) return null;
  return "totals" in read ? read : "failed";
}
