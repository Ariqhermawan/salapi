"use client";

import type { CauseV5HomeRow } from "@/lib/cause-v5-view";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { clearPrivateCache, freshHeaders, PRIVATE_KEYS, readCached, rememberOwner, revalidateCached, writeCached } from "@/lib/ui/private-cache";
import { readWalletActivity } from "@/lib/ui/wallet-activity-read";

let watching = false;
/** Once per page: a sign-out (here or in another tab) or another account clears this tab's private cache. */
function watchAccount() {
  if (watching || typeof window === "undefined" || !supabaseConfigured()) return;
  watching = true;
  try {
    createSupabaseBrowser().auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      if (event === "SIGNED_OUT" || !user || user.is_anonymous === true) clearPrivateCache();
      else rememberOwner(user.id);
    });
  } catch { watching = false; }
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

/**
 * Once Home has settled: read Activity, the spendable balance and Receive in the background (plain GETs, never the
 * Server Action queue), so the first tap on each already has the account's real data. Reads that are already kept are
 * skipped; a failure leaves nothing behind and the screen reads as before.
 */
export async function warmPrivateReads(): Promise<void> {
  const owner = await privateCacheOwner();
  if (!owner) return;
  const keep = ownedBy(owner);
  const pending: Promise<unknown>[] = [];
  if (!readCached(owner, PRIVATE_KEYS.activity))
    pending.push(revalidateCached(owner, PRIVATE_KEYS.activity, fresh => readWalletActivity(null, AbortSignal.timeout(20_000), fresh), keep));
  if (!readCached(owner, PRIVATE_KEYS.spending))
    pending.push(revalidateCached(owner, PRIVATE_KEYS.spending, fresh => readOwnedJson(PRIVATE_KEYS.spending, fresh), keep));
  if (!readCached(owner, PRIVATE_KEYS.receive))
    pending.push(revalidateCached(owner, PRIVATE_KEYS.receive, fresh => readReceiveState(owner, fresh), keep));
  await Promise.allSettled(pending);
}

/** How long after a confirmed write Activity is asked again when its first answer does not list that write yet (the
 *  history service can trail the network by a moment). */
const ACTIVITY_RETRY_MS = 2_500;

/**
 * After a write the network confirmed (`hash`, as the confirm returned it): read Activity again in the background and keep
 * it only once it lists that transaction, so opening Activity next shows it at once. A list from before the write is
 * never kept (the screen then reads as before). Always a fresh read: the server's few-second cache may hold the old list.
 */
export async function keepActivityAfterWrite(hash: unknown): Promise<void> {
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return;
  const owner = await privateCacheOwner().catch(() => null);
  if (!owner) return;
  for (const wait of [0, ACTIVITY_RETRY_MS]) {
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const since = Date.now();
    const result = await readWalletActivity(null, AbortSignal.timeout(20_000), true).catch(() => null);
    if (!result?.ok || result.ownerId !== owner) return;
    // writeCached refuses an answer read before a later drop of the key (another write, here or in another tab).
    if (result.items.some(item => item.hash === hash)) { writeCached(owner, PRIVATE_KEYS.activity, result, { since }); return; }
  }
}
