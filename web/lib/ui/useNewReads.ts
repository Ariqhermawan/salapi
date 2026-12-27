"use client";

import { useEffect, useRef, useState } from "react";

/*
 * The cause popup fetches the cause's page and Donate before they are tapped (components/CausePeek.tsx, 27 Dec 2026), and Next
 * keeps such a page for five minutes. What it says of money is trusted for this long after the server read it. The two clocks
 * may differ: a page then mostly counts as old and is read again. On a phone whose clock runs behind, one just as old as that
 * difference can pass for new; the server checks the balance and an open donation again before anything is sent.
 */
const NEW_MS = 10_000;
export const isNew = (readAt: number, now = Date.now()) => Math.abs(now - readAt) < NEW_MS;

/** The answers Donate's page started on the server stand in for the screen's first reads only while they are new: the balance,
 *  or a donation still confirming, may be another by the tap. Without them the screen reads for itself. */
export function useNewReads<Reads extends { readAt: number }>(reads: Reads | null | undefined): Reads | null {
  const [kept] = useState(() => reads && isNew(reads.readAt) ? reads : null);
  return kept;
}

/** What the last screen read for the next one, by cause: Thank you reads the cause with the gift counted (lib/ui/useCauseAhead.ts).
 *  The page that opens next takes it once, within a minute, over what it was itself fetched with, which may be from before. */
const kept = new Map<string, { record: unknown; at: number }>();
export function keepNewest(cause: string, record: unknown) { kept.set(cause, { record, at: Date.now() }); }
const taken = <Record>(cause: string) => {
  const found = kept.get(cause);
  return found && Date.now() - found.at < 60_000 ? found.record as Record : null;
};

/** A cause's page is drawn at once from what it was fetched with; when that is no longer new it is read again and what changed
 *  moves on the page. Never a router.refresh(): that also drops the screen behind it, so Back had to load it again. A read that
 *  fails, or answers nothing, keeps what is there. */
export function useNewest<Record>(cause: string, given: Record, readAt: number, read: (signal: AbortSignal) => Promise<Record | null>): Record {
  const [newer, setNewer] = useState<{ than: Record; record: Record } | null>(() => {
    const record = taken<Record>(cause);
    return record && { than: given, record };
  });
  const ask = useRef(read);
  useEffect(() => { ask.current = read; });
  useEffect(() => {
    // Once: a later visit has a newer page than what was kept for this one.
    if (!kept.delete(cause) && isNew(readAt)) return;
    const left = new AbortController();
    ask.current(left.signal)
      .then(record => { if (record && !left.signal.aborted) setNewer({ than: given, record }); }, () => {});
    return () => left.abort();
  }, [cause, given, readAt]);
  return newer?.than === given ? newer.record : given;
}
