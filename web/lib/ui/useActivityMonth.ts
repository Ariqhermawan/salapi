"use client";

import { useEffect, useRef, useState } from "react";
import { PRIVATE_KEYS, readCached, writeCached } from "@/lib/ui/private-cache";
import { readWalletActivityMonth } from "@/lib/ui/wallet-activity-read";
import { monthRange, monthTotalsFromJson, type WebActivityTotals } from "@/lib/web-activity";

/** `giftTips`: the tips given with a gift, which the totals count under `out.tip`; null when the answer does not know. */
type MonthRead = { totals: WebActivityTotals; complete: boolean; giftTips?: bigint | null };
/** `head`: the newest movement on the list when the month was read, so a total from before a later one is known as such. */
type KeptMonth = MonthRead & { head: unknown };

const monthOf = (key: string) => {
  const [owner, from, to] = key.split(":");
  // Under /api/account/, so a money write drops it like every balance and movement (lib/ui/private-cache.ts).
  return { owner, from: Number(from), to: Number(to), path: `${PRIVATE_KEYS.activity}/month:${from}:${to}` };
};
/** The server's answer for `owner`, kept with its `head`, or null: a failure, another account's, or malformed. */
function monthAnswer(value: unknown, owner: string): KeptMonth | null {
  const answer = value as { ok?: unknown; ownerId?: unknown; complete?: unknown; giftTips?: unknown; head?: unknown } | null | undefined;
  const totals = answer?.ok === true && answer.ownerId === owner && typeof answer.complete === "boolean" ? monthTotalsFromJson(answer) : null;
  const giftTips = typeof answer?.giftTips === "string" && /^\d{1,30}$/.test(answer.giftTips) ? BigInt(answer.giftTips) : null;
  return totals && { totals, complete: answer!.complete as boolean, giftTips, head: answer!.head };
}
function keptMonth(key: string): KeptMonth | null {
  if (!key) return null;
  const { owner, path } = monthOf(key);
  return monthAnswer(readCached(owner, path)?.value, owner);
}
/** The month read again and kept with `head`, the newest movement on the list; null when it failed or was stopped. */
async function readMonth(key: string, head: string, signal: AbortSignal): Promise<KeptMonth | null> {
  const { owner, from, to, path } = monthOf(key), since = Date.now();
  // Past the server's few-second copy when that could be from before the newest movement, or before a money write (which
  // dropped the one kept here).
  const fresh = keptMonth(key)?.head !== head;
  const value = await readWalletActivityMonth(from, to, signal, fresh).catch(() => null);
  if (signal.aborted) return null;
  const answer = { ...(value as object | null), head }, last = monthAnswer(answer, owner);
  if (last) writeCached(owner, path, answer, { since });
  return last;
}
/** A little over the longest the server takes for a month (its route's maxDuration). */
const MONTH_MS = 65_000;
type Reading = { key: string; head: string; read: Promise<KeptMonth | null>; stop: AbortController };
let reading: Reading | null = null;
/** The month's one read, whoever asks first: read ahead, or by a tap that came before it. The other waits for the same
 *  answer (an early tap read the month twice at once, a second slower: 30 Dec 2026), and a newer movement or
 *  another month drops it. */
function shareMonth(key: string, head: string): Promise<KeptMonth | null> {
  if (reading?.key === key && reading.head === head) return reading.read;
  reading?.stop.abort();
  const stop = new AbortController(), signal = AbortSignal.any([stop.signal, AbortSignal.timeout(MONTH_MS)]);
  const mine: Reading = reading = { key, head, stop, read: readMonth(key, head, signal).finally(() => { if (reading === mine) reading = null; }) };
  return mine.read;
}
/** Read ahead for a list read ahead (lib/ui/private-read.ts warmActivity): the month Activity opens with, unless the rows
 *  already hold all of it or it is kept. */
export async function warmActivityMonth(owner: string, items: readonly { id: string; createdAt: string }[], morePages: boolean): Promise<void> {
  const newest = items[0], oldest = items[items.length - 1];
  if (!newest || !morePages) return;
  const { from, to } = monthRange(newest.createdAt), key = `${owner}:${from}:${to}`, head = newest.id.split(":")[0];
  if (monthRange(oldest.createdAt).from !== from || keptMonth(key)?.head === head) return;
  // The screen asked for a month of its own meanwhile, from a list that may be newer than this one: that read goes on.
  if (reading && (reading.key !== key || reading.head !== head)) return;
  await shareMonth(key, head);
}

/**
 * One calendar month of the signed-in wallet, totalled by the server (app/api/account/activity/month), which reads past
 * the rows a screen has loaded. `key` is "owner:from:to" (lib/web-activity monthRange), empty for no read; `refreshKey`
 * is the newest movement's id. The last answer this device kept for the account and month shows at once and the read
 * replaces it; with none kept, null until it answers. A read that fails leaves the one shown, unless a movement is newer
 * than it: then "failed", as with none kept, for that total would leave the movement out.
 */
export function useActivityMonth(key: string, refreshKey: string | null): MonthRead | "failed" | null {
  const [read, setRead] = useState<{ key: string; last: KeptMonth | null; failedAt: string | null } | null>(null);
  const asked = useRef(0);
  useEffect(() => {
    // Only the last one asked for is shown. Leaving the screen does not stop it: its answer is kept for the next visit.
    const mine = ++asked.current;
    // Read once the list is ready (its head known), then again for each new head.
    if (!key || !refreshKey) return;
    void shareMonth(key, refreshKey).then(last => {
      if (mine !== asked.current) return;
      setRead(now => last ? { key, last, failedAt: null } : { key, last: now?.key === key ? now.last : null, failedAt: refreshKey });
    });
  }, [key, refreshKey]);
  const own = read?.key === key ? read : null;
  const last = own?.last ?? keptMonth(key);
  return own?.failedAt && own.failedAt !== last?.head ? "failed" : last;
}
