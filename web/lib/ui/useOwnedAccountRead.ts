"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { freshHeaders, knownOwner, PRIVATE_CACHE_INVALIDATED, readCached, rememberOwner, revalidateCached, writeCached } from "@/lib/ui/private-cache";

type Result<T> = { path: string | null; status: "loading" | "ready" | "guest" | "unavailable"; value: T | null };
/** How much older than its request a server-started read can be: the server's copy of a wallet's account
 *  (lib/server/shortReadCache.ts, READ_TTL.account 4 s) and the Horizon read behind it (4 s timeout), with a margin. */
const SERVER_COPY_MS = 10_000;
/** No Server Action queue. Auth changes immediately discard old-owner results; cookie responses must match the
 * browser's current owner. Stale-while-revalidate (lib/ui/private-cache.ts): the last answer this tab kept for the same
 * owner and path shows at once and is replaced by the read that always follows; a money write drops it first. */
/** `initial`: the same read the page's server part started while it rendered (perf round 4). It stands in for the first
 *  fetch only, and only when it validates for the owner the browser session names; otherwise that fetch runs as before. */
export function useOwnedAccountRead<T extends { ok: true; ownerId: string }>(path: string | null, validate: (value: unknown) => value is T,
  initial: Promise<unknown> | null = null) {
  const enabled = !isLocalPreview && supabaseConfigured();
  // The kept answer for this owner and path, validated again, or the loading state.
  const placeholder = useCallback((expectedOwner: string | null): Result<T> => {
    if (!expectedOwner) return { path, status: "guest", value: null };
    const kept = path ? readCached<unknown>(expectedOwner, path) : null;
    return kept && validate(kept.value) && kept.value.ownerId === expectedOwner
      ? { path, status: "ready", value: kept.value } : { path, status: "loading", value: null };
  }, [path, validate]);
  const [result, setResult] = useState<Result<T>>(() => enabled && path
    ? knownOwner() ? placeholder(knownOwner()) : { path, status: "loading", value: null } : { path, status: "guest", value: null });
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const owner = useRef<string | null>(null);
  const early = useRef(initial);
  useEffect(() => {
    if (!enabled || !path) return;
    let active = true, version = 0;
    let controller: AbortController | null = null;
    const read = (expectedOwner: string | null) => {
      const request = ++version;
      controller?.abort();
      owner.current = expectedOwner;
      rememberOwner(expectedOwner);
      const shown = placeholder(expectedOwner);
      setResult(shown);
      if (!expectedOwner) return;
      controller = new AbortController();
      const accept = (value: unknown): value is T => validate(value) && value.ownerId === expectedOwner;
      // Shared with any read of the same owner and path already in flight (Home's warm-up), so it takes no abort signal.
      const viaFetch = (fresh = false) => fetch(path, { credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: freshHeaders(fresh), signal: AbortSignal.timeout(12_000) }).then(async response => {
        if (!response.ok) throw Error("Unavailable");
        return await response.json() as unknown;
      });
      const started = early.current; early.current = null;
      const answer = started
        // A promise a Server Component passes as a prop arrives as React's own thenable, whose then() returns nothing: Promise.resolve adopts it into a real Promise before it is chained.
        ? Promise.resolve(started).then(value => {
          if (!accept(value)) return viaFetch();
          // Read on the server for this page, maybe from its few-second copy (lib/server/shortReadCache.ts): never kept
          // when this device dropped the path since shortly before the window loaded.
          // ponytail: after a soft navigation that bound is the window's load, so a drop since then also skips keeping a
          // good answer (safe: it is still shown, and the next read keeps it); use the navigation's start if that matters.
          writeCached(expectedOwner, path, value, { since: (globalThis.performance?.timeOrigin ?? 0) - SERVER_COPY_MS });
          return value;
        }, () => viaFetch())
        : revalidateCached(expectedOwner, path, viaFetch, accept);
      void answer.then(value => {
        if (!active || request !== version || owner.current !== expectedOwner) return;
        setResult(accept(value) ? { path, status: "ready", value } : { path, status: "unavailable", value: null });
      }).catch(() => {
        // A kept answer stays on screen when the refresh fails: it is still this owner's real data.
        if (active && request === version && shown.status !== "ready") setResult({ path, status: "unavailable", value: null });
      });
    };
    let unsubscribe = () => {};
    let ownerKnown = false;
    try {
      const { data } = createSupabaseBrowser().auth.onAuthStateChange((event, session) => {
        const nextOwner = event === "SIGNED_OUT" ? null : session?.user.id ?? null;
        // The SDK reports one page load's session more than once (SIGNED_IN, then INITIAL_SESSION; a token refresh
        // later). The same owner keeps the read already running or done: restarting it aborted the first request and
        // made the page wait for a second one. Only another owner (or a sign-out) discards and reads again.
        if (ownerKnown && nextOwner === owner.current) return;
        ownerKnown = true;
        // Invalidate synchronously, but never fetch inside the Auth SDK lock.
        ++version; controller?.abort(); owner.current = nextOwner;
        rememberOwner(nextOwner);
        setResult(placeholder(nextOwner));
        queueMicrotask(() => { if (active && owner.current === nextOwner) read(nextOwner); });
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch { queueMicrotask(() => { if (active) setResult({ path, status: "unavailable", value: null }); }); }
    // Before the session names the account, a focus would read as a guest (and drop what this device kept for it).
    const focus = () => { if (ownerKnown) read(owner.current); };
    // A money write dropped this path's kept answer: read it again (the screen waits, never shows the old balance).
    const invalidated = (event: Event) => {
      const keys = (event as CustomEvent<unknown>).detail;
      if (Array.isArray(keys) && keys.includes(path) && ownerKnown) read(owner.current);
    };
    window.addEventListener("focus", focus);
    window.addEventListener(PRIVATE_CACHE_INVALIDATED, invalidated);
    return () => {
      active = false; ++version; owner.current = null; controller?.abort(); unsubscribe();
      window.removeEventListener("focus", focus); window.removeEventListener(PRIVATE_CACHE_INVALIDATED, invalidated);
    };
  }, [enabled, path, revision, validate, placeholder]);
  // A different catalog query must never render the previous query's badges.
  if (!enabled || !path) return { status: "guest" as const, value: null, refresh };
  if (result.path !== path) return { status: "loading" as const, value: null, refresh };
  return { status: result.status, value: result.value, refresh };
}
