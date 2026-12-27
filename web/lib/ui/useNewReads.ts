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

/** A cause's page is drawn at once from what it was fetched with; when that is no longer new it is read again and what changed
 *  moves on the page. Never a router.refresh(): that also drops the screen behind it, so Back had to load it again. A read that
 *  fails, or answers nothing, keeps what is there. */
export function useNewest<Record>(given: Record, readAt: number, read: (signal: AbortSignal) => Promise<Record | null>): Record {
  const [newer, setNewer] = useState<{ than: Record; record: Record } | null>(null);
  const ask = useRef(read);
  useEffect(() => { ask.current = read; });
  useEffect(() => {
    if (isNew(readAt)) return;
    const left = new AbortController();
    ask.current(left.signal)
      .then(record => { if (record && !left.signal.aborted) setNewer({ than: given, record }); }, () => {});
    return () => left.abort();
  }, [given, readAt]);
  return newer?.than === given ? newer.record : given;
}
