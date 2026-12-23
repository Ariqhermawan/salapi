"use client";

import { useEffect, useRef, useState } from "react";
import { PRIVATE_KEYS, readCached, writeCached } from "@/lib/ui/private-cache";
import { readWalletActivityMonth } from "@/lib/ui/wallet-activity-read";
import { monthTotalsFromJson, type WebActivityTotals } from "@/lib/web-activity";

type MonthRead = { totals: WebActivityTotals; complete: boolean };

const monthOf = (key: string) => {
  const [owner, from, to] = key.split(":");
  // Under /api/account/, so a money write drops it like every balance and movement (lib/ui/private-cache.ts).
  return { owner, from: Number(from), to: Number(to), path: `${PRIVATE_KEYS.activity}/month:${from}:${to}` };
};
/** The server's answer for `owner`, or null: a failure, another account's, or malformed. */
function monthAnswer(value: unknown, owner: string): MonthRead | null {
  const answer = value as { ok?: unknown; ownerId?: unknown; complete?: unknown } | null | undefined;
  const totals = answer?.ok === true && answer.ownerId === owner && typeof answer.complete === "boolean" ? monthTotalsFromJson(answer) : null;
  return totals && { totals, complete: answer!.complete as boolean };
}
function keptMonth(key: string): MonthRead | null {
  if (!key) return null;
  const { owner, path } = monthOf(key);
  return monthAnswer(readCached(owner, path)?.value, owner);
}

/**
 * One calendar month of the signed-in wallet, totalled by the server (app/api/account/activity/month), which reads past
 * the rows a screen has loaded. `key` is "owner:from:to" (lib/web-activity monthRange), empty for no read; `refreshKey`
 * is the newest movement's id. The last answer this device kept for the account and month shows at once and the read
 * replaces it; with none kept, null until it answers. A read that fails leaves the one shown.
 */
export function useActivityMonth(key: string, refreshKey: string | null): MonthRead | "failed" | null {
  const [read, setRead] = useState<{ key: string; answer: MonthRead | null } | null>(null);
  const seenHead = useRef<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => {
    // A newer read replaces this one. Leaving the screen does not stop it: its answer is kept for the next visit.
    running.current?.abort();
    // Read once the list is ready (its head known), then again past the server's few-second copy for each new head.
    if (!key || !refreshKey) return;
    const fresh = seenHead.current !== null && seenHead.current !== refreshKey;
    seenHead.current = refreshKey;
    const { owner, from, to, path } = monthOf(key);
    const { signal } = running.current = new AbortController();
    const since = Date.now();
    // Nothing kept: maybe a money write dropped it, so the server's copy could be from before that write.
    void readWalletActivityMonth(from, to, signal, fresh || !keptMonth(key)).catch(() => null).then(value => {
      if (signal.aborted) return;
      const answer = monthAnswer(value, owner);
      if (answer) writeCached(owner, path, value, { since });
      setRead(current => answer || current?.key !== key ? { key, answer } : current);
    });
  }, [key, refreshKey]);
  const own = read?.key === key ? read : null;
  return own?.answer ?? keptMonth(key) ?? (own ? "failed" : null);
}
