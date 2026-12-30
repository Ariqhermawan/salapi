"use client";

import type { CauseV5HomeRow } from "@/lib/cause-v5-view";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { clearPrivateCache, freshHeaders, PRIVATE_CACHE_INVALIDATED, PRIVATE_CACHE_MAX_AGE_MS, PRIVATE_KEYS, readCached, refreshMoneyReads, rememberOwner, revalidateCached, writeCached } from "@/lib/ui/private-cache";
import { readWalletActivity } from "@/lib/ui/wallet-activity-read";

/** How long after a write that names no transaction the balances it dropped are read again behind the screen: a ledger, so
 *  the history service, which can trail the network by a moment, tells the balance after it. */
const READ_AFTER_WRITE_MS = 5_000;
let readAfterWrite: ReturnType<typeof setTimeout> | undefined;
/** A money write drops every balance (lib/ui/private-cache.ts). Whatever screen is open, they are read again once the last
 *  write has settled, so going back to Home finds the new balance there, never an empty card (owner's recording, 27 Dec
 *  2026: 1.4 s of it after a gift and its tip). Home reads its own again when it is what is open. Never Activity: whether a list
 *  read now has the write in it is not known here (keepActivityAfterWrite looks). */
function readDroppedBalances(event: Event) {
  const keys = (event as CustomEvent<unknown>).detail;
  if (!Array.isArray(keys) || !keys.includes(PRIVATE_KEYS.homeWallet)) return;
  clearTimeout(readAfterWrite);
  readAfterWrite = setTimeout(() => { if (document.visibilityState === "visible") void warmPrivateReads({ activity: false }).catch(() => {}); }, READ_AFTER_WRITE_MS);
}

let watching = false;
/** Once per page: a sign-out (here or in another tab) or another account clears this tab's private cache. */
function watchAccount() {
  if (watching || typeof window === "undefined" || !supabaseConfigured()) return;
  watching = true;
  window.addEventListener(PRIVATE_CACHE_INVALIDATED, readDroppedBalances);
  try {
    createSupabaseBrowser().auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      if (event === "SIGNED_OUT" || !user || user.is_anonymous === true) clearPrivateCache();
      else rememberOwner(user.id);
    });
  } catch { watching = false; window.removeEventListener(PRIVATE_CACHE_INVALIDATED, readDroppedBalances); }
}

/** The signed-in account this tab's session names (no network), bound to the private cache. Null for a guest. */
export async function privateCacheOwner(): Promise<string | null> {
  if (isLocalPreview || !supabaseConfigured()) return null;
  watchAccount();
  const owner = await sessionOwnerId();
  rememberOwner(owner);
  return owner;
}

export { readCached, writeCached, revalidateCached };

/** The Receive screen's one GET (app/api/account/receive): the account, its @username and its USDC state. */
export async function readReceiveState(ownerId: string, fresh = false, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch("/api/account/receive", {
    credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { Accept: "application/json", "x-salapi-owner": ownerId, ...freshHeaders(fresh) },
    signal: signal ?? AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw Error("Receive is unavailable");
  return response.json();
}

const ownedBy = (owner: string) => (value: unknown) => !!value && typeof value === "object"
  && (value as { ok?: unknown }).ok === true && (value as { ownerId?: unknown }).ownerId === owner;

/** A private GET in the same shape useOwnedAccountRead reads and validates. */
async function readOwnedJson(path: string, fresh: boolean): Promise<unknown> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: freshHeaders(fresh), signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Error("Unavailable");
  return response.json();
}

type OwnCauses = { ok: true; ownerId: string; rows: CauseV5HomeRow[] };
const ownCausesOf = (owner: string) => (value: unknown): value is OwnCauses => ownedBy(owner)(value) && Array.isArray((value as OwnCauses).rows);

/** The organizer's own causes as Home last read them on this device, or null. */
export function keptOwnCauses(owner: string | null): CauseV5HomeRow[] | null {
  const kept = readCached<unknown>(owner, PRIVATE_KEYS.ownCauses)?.value;
  return owner && ownCausesOf(owner)(kept) ? kept.rows : null;
}
/** Read again, and kept for the next visit even when Home was left meanwhile. */
export async function readOwnCauses(owner: string): Promise<CauseV5HomeRow[]> {
  const since = Date.now();
  const value = await readOwnedJson(PRIVATE_KEYS.ownCauses, false);
  if (!ownCausesOf(owner)(value)) throw Error("Unavailable");
  writeCached(owner, PRIVATE_KEYS.ownCauses, value, { since });
  return value.rows;
}

/** The donor's own gifts (which cause, when) and the organizers they follow, for the For you tab on Donate. */
export type ForYouRead = { ok: true; ownerId: string; donated: { id: string; at: number }[]; followedWallets: string[] };
const forYouOf = (owner: string) => (value: unknown): value is ForYouRead => {
  if (!ownedBy(owner)(value)) return false;
  const { donated, followedWallets } = value as ForYouRead;
  return Array.isArray(donated) && donated.every(gift => typeof gift?.id === "string" && Number.isSafeInteger(gift?.at))
    && Array.isArray(followedWallets) && followedWallets.every(wallet => typeof wallet === "string");
};
/** For you's gifts and follows as this device last read them for the account, or null. */
export function keptForYou(owner: string | null): ForYouRead | null {
  const kept = readCached<unknown>(owner, PRIVATE_KEYS.forYou)?.value;
  return owner && forYouOf(owner)(kept) ? kept : null;
}
/** Read again (one read, however many ask) and kept; null when the server could not say. */
export async function readForYou(owner: string): Promise<ForYouRead | null> {
  const value = await revalidateCached(owner, PRIVATE_KEYS.forYou, fresh => readOwnedJson("/api/account/for-you", fresh), forYouOf(owner));
  return forYouOf(owner)(value) ? value : null;
}

/** The part of Home's wallet card (homeWalletOverview) that is looked at here. */
type HomeWallet = { ownerId?: string | null; organizer?: true; wallet: { ok?: boolean } };
/** What Home opens with, read behind another screen: the wallet card, then an organizer's own causes. */
async function warmHome(owner: string, again: boolean): Promise<void> {
  const card = (again ? null : readCached<HomeWallet>(owner, PRIVATE_KEYS.homeWallet)?.value)
    ?? await revalidateCached(owner, PRIVATE_KEYS.homeWallet, fresh => readOwnedJson("/api/account/home", fresh) as Promise<HomeWallet>,
      value => value.ownerId === owner && !!value.wallet && value.wallet.ok !== false);
  if (card.ownerId === owner && card.organizer && (again || !readCached(owner, PRIVATE_KEYS.ownCauses))) await readOwnCauses(owner);
}

let activityWarm: Promise<void> | null = null;
/** Activity's list, then the month it opens with, kept for the tap on it: the slowest of what a tap from Home opens, so Home
 *  asks for it as soon as it knows the account, not once it has settled. One read at a time; nothing when a list from the last hour is kept
 *  (an older one shows meanwhile). */
export function warmActivity(): Promise<void> {
  return activityWarm ??= (async () => {
    const owner = await privateCacheOwner();
    if (!owner || readCached(owner, PRIVATE_KEYS.activity, PRIVATE_CACHE_MAX_AGE_MS)) return;
    const page = await revalidateCached(owner, PRIVATE_KEYS.activity, fresh => readWalletActivity(null, AbortSignal.timeout(20_000), fresh), ownedBy(owner));
    if (!page.ok || page.ownerId !== owner) return;
    // Only now: every page loads this file (components/LiveBalance.tsx), and the totals bring the example causes' texts along.
    const { warmActivityMonth } = await import("@/lib/ui/useActivityMonth");
    await warmActivityMonth(owner, page.items, page.nextCursor !== null);
  })().finally(() => { activityWarm = null; });
}

/**
 * Once Home has settled, and after a money write: read what the next tap opens (Home's own card, Activity, the spendable
 * balance, Receive, Profile's card and For you) in the background, as plain GETs (never the Server Action queue), so each opens with the
 * account's real data. Reads that are already kept are skipped, unless `again`; a failure leaves what is kept as it was and the
 * screen reads as before.
 */
export async function warmPrivateReads({ again = false, activity = true } = {}): Promise<void> {
  const owner = await privateCacheOwner();
  if (!owner) return;
  const keep = ownedBy(owner), wanted = (key: string) => again || !readCached(owner, key);
  const pending: Promise<unknown>[] = [];
  if (activity) pending.push(warmActivity());
  if (wanted(PRIVATE_KEYS.spending))
    pending.push(revalidateCached(owner, PRIVATE_KEYS.spending, fresh => readOwnedJson(PRIVATE_KEYS.spending, fresh), keep));
  if (wanted(PRIVATE_KEYS.receive))
    pending.push(revalidateCached(owner, PRIVATE_KEYS.receive, fresh => readReceiveState(owner, fresh), keep));
  if (wanted(PRIVATE_KEYS.you))
    pending.push(revalidateCached(owner, PRIVATE_KEYS.you, fresh => readOwnedJson("/api/account/you", fresh), keep));
  if (again || !keptForYou(owner)) pending.push(readForYou(owner));
  pending.push(warmHome(owner, again));
  await Promise.allSettled(pending);
}

/** How long after a confirmed write Activity is asked, and asked again while no answer lists that write yet (the history
 *  service can trail the network by a moment, and a read can fail). The last look comes after the read of readDroppedBalances,
 *  so a balance that one read too early is read again. */
const ACTIVITY_WAITS_MS = [0, 2_500, 7_500];

/**
 * After a write the network confirmed (`hash`, as the confirm returned it): read Activity again in the background and keep
 * it only once it lists that transaction, so opening Activity next shows it at once. A list from before the write is
 * never kept (the screen then reads as before). Always a fresh read: the server's few-second cache may hold the old list.
 * Then every balance is read again, also one kept since the write: the history service that lists the write is the one that
 * tells the balance, so only now is an answer sure to have it. Profile's card and For you gained a gift too.
 */
export async function keepActivityAfterWrite(hash: unknown): Promise<void> {
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return;
  const owner = await privateCacheOwner().catch(() => null);
  if (!owner) return;
  for (const wait of ACTIVITY_WAITS_MS) {
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const since = Date.now();
    const result = await readWalletActivity(null, AbortSignal.timeout(20_000), true).catch(() => null);
    if (!result?.ok) continue;
    if (result.ownerId !== owner) return;
    // writeCached refuses an answer read before a later drop of the key (another write, here or in another tab).
    if (result.items.some(item => item.hash === hash)) {
      writeCached(owner, PRIVATE_KEYS.activity, result, { since });
      refreshMoneyReads([PRIVATE_KEYS.you, PRIVATE_KEYS.forYou]);
      await warmPrivateReads({ again: true, activity: false });
      return;
    }
  }
}
