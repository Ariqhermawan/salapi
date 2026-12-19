"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { saveAccountPhoto, restoreGooglePhoto, removePhoto } from "@/app/account-photo-actions";
import { readAccountPhotoClient } from "@/lib/ui/account-photo-read";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { ACCOUNT_AVATAR_MAX_BYTES, accountPhotoFileAllowed, type AccountPhoto, type AccountPhotoCode, type AccountPhotoFileProblem,
  type AccountPhotoResult } from "@/lib/account-photo";
import { photoProblem, shrinkPhoto, type PhotoProblem } from "@/lib/ui/campaign-photo-preparation";
import { knownOwner, PRIVATE_KEYS, readCached, rememberOwner, writeCached } from "@/lib/ui/private-cache";
import { sessionCookieOwner } from "@/lib/ui/session-owner";

const PHOTO_CHANGED = "salapi:account-photo-changed";
const FILE_PROBLEM: Record<PhotoProblem, AccountPhotoFileProblem> = { type: "file_type", format: "file_format", too_large: "file_too_large",
  animated: "file_animated", unreadable: "file_unreadable", duplicate: "file_failed", other: "file_failed" };
type PhotoState = { status: "loading" | "ready" | "error"; profile: AccountPhoto | null; code: AccountPhotoCode | null };

export function useAccountPhoto(isSignOutPending?: () => boolean) {
  const enabled = !isLocalPreview && supabaseConfigured();
  // A soft navigation already knows the account: the profile this device last read for it is the first render, so the
  // avatar is drawn at once; the read below still runs and replaces it. A page load knows no account yet (see below).
  const [state, setState] = useState<PhotoState>(() => {
    const owner = enabled ? knownOwner() : null;
    const kept = owner ? readCached<AccountPhoto>(owner, PRIVATE_KEYS.photo)?.value : null;
    return kept?.ownerId === owner && kept ? { status: "ready", profile: kept, code: kept.warning ?? null }
      : { status: enabled ? "loading" : "ready", profile: null, code: null };
  });
  // Owner decision 6 (10 Dec 2026): the profile is kept on this device for up to an hour (lib/ui/private-cache.ts), so a
  // page load draws the avatar before its first paint once hydrated: the session cookie names the account, as it does for
  // Home's card. The server's HTML and the hydrating render stay neutral; the read below still runs and replaces it.
  useLayoutEffect(() => {
    if (!enabled) return;
    const owner = sessionCookieOwner();
    const kept = owner ? readCached<AccountPhoto>(owner, PRIVATE_KEYS.photo)?.value : null;
    if (!owner || !kept || kept.ownerId !== owner) return;
    rememberOwner(owner);
    setState(current => current.status === "loading" ? { status: "ready", profile: kept, code: kept.warning ?? null } : current);
  }, [enabled]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<"saved" | "restored" | "removed" | AccountPhotoCode | AccountPhotoFileProblem | null>(null);
  const version = useRef(0);
  const active = useRef(false);
  const inFlight = useRef(false);
  const mutationOwner = useRef<string | null>(null);
  // A browser session is only a response-correlation hint. The server still
  // authenticates every GET read and Server Action write with getUser.
  const authOwner = useRef<string | null | undefined>(undefined);
  const owner = useRef<string | null>(null);
  const ownerTransitionPending = useRef(false);
  // Settings supplies a getter over its stable signout ref. Read it directly
  // during Auth events, without depending on a React state render completing.
  const explicitSignOut = useRef(isSignOutPending);

  const reload = useCallback(async () => {
    const requestedOwner = authOwner.current;
    if (!enabled || !active.current || !requestedOwner || ownerTransitionPending.current
      || (inFlight.current && mutationOwner.current === requestedOwner)) return;
    const request = ++version.current;
    // The profile this device last read for this owner (under an hour old) shows while it is read again.
    rememberOwner(requestedOwner);
    const kept = readCached<AccountPhoto>(requestedOwner, PRIVATE_KEYS.photo)?.value;
    if (kept?.ownerId === requestedOwner) {
      owner.current = requestedOwner;
      setState(current => current.status === "ready" && current.profile?.ownerId === requestedOwner ? current
        : { status: "ready", profile: kept, code: kept.warning ?? null });
    }
    try {
      const result = await readAccountPhotoClient();
      if (!active.current || request !== version.current || authOwner.current !== requestedOwner) return;
      if (result.ok) {
        // Cookies may switch accounts before the browser Auth event arrives.
        // Never render that other owner's email or photo during the gap.
        if (result.profile.ownerId !== requestedOwner) {
          owner.current = null;
          setState({ status: "error", profile: null, code: "account_changed" });
          return;
        }
        owner.current = result.profile.ownerId;
        writeCached(requestedOwner, PRIVATE_KEYS.photo, result.profile);
        setState({ status: "ready", profile: result.profile, code: result.profile.warning ?? null });
      } else {
        owner.current = null;
        setState({ status: result.code === "unauthenticated" ? "ready" : "error", profile: null, code: result.code });
      }
    } catch {
      // A failed refresh keeps the profile already shown for this owner.
      if (!active.current || request !== version.current || kept?.ownerId === requestedOwner) return;
      owner.current = null;
      setState({ status: "error", profile: null, code: "unavailable" });
    }
  }, [enabled]);

  useEffect(() => {
    active.current = true;
    let disposed = false;
    let ownerReload: number | undefined;
    const cancelRequests = () => {
      disposed = true;
      version.current++; owner.current = null; authOwner.current = undefined;
      ownerTransitionPending.current = false;
      if (ownerReload !== undefined) window.clearTimeout(ownerReload);
    };
    if (!enabled) return () => { active.current = false; cancelRequests(); };
    let unsubscribe = () => {};
    const invalidate = () => {
      version.current++;
      owner.current = null;
      setPending(false);
      setMessage(null);
      setState({ status: "loading", profile: null, code: null });
    };
    try {
      const client = createSupabaseBrowser();
      const { data } = client.auth.onAuthStateChange((event, session) => {
        if (!active.current || disposed) return;
        // Auth callbacks stay synchronous. Never reuse session user metadata as
        // proof of identity; reload against getUser outside the SDK callback.
        const nextOwner = event === "SIGNED_OUT" ? null : session?.user.id ?? null;
        const previousOwner = authOwner.current;
        if (previousOwner !== nextOwner) invalidate();
        authOwner.current = nextOwner;
        if (!nextOwner) setState({ status: "ready", profile: null, code: "unauthenticated" });
        if (previousOwner !== undefined && previousOwner !== nextOwner) {
          // Home and Settings also contain mount-scoped wallet/handle data.
          // Reset the whole document, not just the avatar, on a real owner
          // change. Never fetch/render the next photo beside the old identity.
          ownerTransitionPending.current = true;
          if (ownerReload !== undefined) window.clearTimeout(ownerReload);
          // Explicit signout owns its hard redirect. In particular, assigning
          // location.href need not update location.pathname before navigation.
          if (!nextOwner && explicitSignOut.current?.()) return;
          ownerReload = window.setTimeout(() => {
            ownerReload = undefined;
            if (!active.current || disposed) return;
            if (!authOwner.current && explicitSignOut.current?.()) return;
            // Explicit Settings signout already performs a hard redirect after
            // the SDK resolves. Let that navigation win over this fallback.
            if (window.location.pathname === "/signin") return;
            window.location.reload();
          }, 0);
        } else if (nextOwner && (previousOwner !== nextOwner || event === "USER_UPDATED")) {
          // The SDK reports one page load's session more than once (SIGNED_IN, then INITIAL_SESSION; a token refresh
          // later). Only a new owner or a changed user reads again: a second read of the same owner superseded the
          // first and made the avatar wait for both.
          queueMicrotask(() => { if (active.current && !disposed) void reload(); });
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      queueMicrotask(() => { if (active.current && !disposed) setState({ status: "error", profile: null, code: "unavailable" }); });
      return () => { active.current = false; cancelRequests(); };
    }
    // INITIAL_SESSION supplies the initial correlation owner. Until it arrives,
    // retain the neutral loading state rather than reading an unbound profile.
    const refresh = () => { if (active.current) void reload(); };
    const timer = setInterval(refresh, 15 * 60 * 1000);
    window.addEventListener("focus", refresh);
    window.addEventListener(PHOTO_CHANGED, refresh);
    return () => {
      active.current = false; cancelRequests();
      unsubscribe(); clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(PHOTO_CHANGED, refresh);
    };
  }, [enabled, reload]);

  async function mutate(kind: "saved" | "restored" | "removed", file?: File) {
    const expectedOwner = owner.current;
    if (!enabled || !expectedOwner || inFlight.current) return;
    if (kind === "saved" && !file) { setMessage("invalid_file"); return; }
    inFlight.current = true;
    mutationOwner.current = expectedOwner;
    const request = ++version.current;
    setPending(true); setMessage(null);
    try {
      let result: AccountPhotoResult;
      if (kind === "saved") {
        // Any size is fine: the photo is shrunk here (the server crops it to 512 × 512 anyway) to fit its 512 KB limit.
        // A photo that cannot be prepared says why (format, size, animation, unreadable), not one generic line.
        const photo = await shrinkPhoto(file!, { maxEdge: 1024, maxBytes: ACCOUNT_AVATAR_MAX_BYTES })
          .catch((failure: unknown) => FILE_PROBLEM[photoProblem(failure)]);
        if (typeof photo === "string" || !accountPhotoFileAllowed(photo)) {
          if (active.current && request === version.current) setMessage(typeof photo === "string" ? photo : "invalid_file");
          return;
        }
        const data = new FormData(); data.set("photo", photo);
        result = await saveAccountPhoto(expectedOwner, data);
      } else result = await (kind === "restored" ? restoreGooglePhoto : removePhoto)(expectedOwner);
      if (!active.current || request !== version.current || owner.current !== expectedOwner || authOwner.current !== expectedOwner) return;
      if (!result.ok) {
        if (result.code === "account_changed" || result.code === "unauthenticated") {
          owner.current = null;
          setState({ status: result.code === "unauthenticated" ? "ready" : "error", profile: null, code: result.code });
        }
        setMessage(result.code); return;
      }
      if (result.profile.ownerId !== expectedOwner) {
        owner.current = null;
        setState({ status: "error", profile: null, code: "account_changed" });
        setMessage("account_changed"); return;
      }
      writeCached(expectedOwner, PRIVATE_KEYS.photo, result.profile);
      setState({ status: "ready", profile: result.profile, code: result.profile.warning ?? null });
      setMessage(kind);
      // Only invalidate other mounted readers. No token, URL or private photo
      // data is placed into localStorage or an event payload.
      window.dispatchEvent(new Event(PHOTO_CHANGED));
    } catch {
      if (active.current && request === version.current && owner.current === expectedOwner) setMessage("save_failed");
    } finally {
      // An Auth event must not unlock a still-running write. Retire its lock
      // when it actually settles, even when that old response was invalidated.
      inFlight.current = false;
      mutationOwner.current = null;
      if (active.current && request === version.current) setPending(false);
    }
  }
  return { ...state, pending, message, reload, upload: (file: File) => mutate("saved", file), restore: () => mutate("restored"),
    remove: () => mutate("removed") };
}
