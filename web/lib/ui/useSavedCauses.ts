"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { importAccountSavedCauses, readAccountSavedCauses, setAccountSavedCause } from "@/app/cause-saved-actions";
import { useCirclesSignupIdentity } from "@/lib/ui/useCirclesSignupIdentity";
import { LEGACY_SAVED_CAUSES_KEY, readLegacySavedCauses, savedCauseIds } from "@/lib/saved-causes";

/** The local-preview sample list. Preview has no accounts, so its bookmarks stay in this browser. */
const PREVIEW_SAVED_KEY = "salapi.local-preview.prototype-causes.v1";

export type SavedCausesStatus = "loading" | "guest" | "unverified" | "ready" | "failed";
export type SavedCauseToggle = "saved" | "removed" | "signin" | "unverified" | "error" | "busy";
type State = { owner: string | null; status: SavedCausesStatus; ids: string[] };

function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

function readPreview(): string[] {
  try {
    const value: unknown = JSON.parse(storage()?.getItem(PREVIEW_SAVED_KEY) || "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^[a-z0-9-]+$/.test(id)) : [];
  } catch { return []; }
}

/** Saved causes belong to the signed-in account (v4.2: `<Gated><Saved/>`, store `saved`). A guest's bookmark tap
 *  goes to sign-in and comes back. The first signed-in visit adds the causes this browser saved before, then
 *  clears that browser-only list, so another account on the same browser never inherits them.
 *  `live` is false only in local preview, which keeps its sample bookmarks in this browser. */
export function useSavedCauses(live: boolean) {
  const router = useRouter();
  const [state, setState] = useState<State>(() => ({ owner: null, status: live ? "loading" : "ready", ids: [] }));
  const [pending, setPending] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pendingRef = useRef<string | null>(null);
  const { identity, captureOwnerRevision, isCurrentOwner } = useCirclesSignupIdentity(() => {
    setState({ owner: null, status: "loading", ids: [] });
  });

  useEffect(() => {
    if (live) return;
    const timer = window.setTimeout(() => setState({ owner: null, status: "ready", ids: readPreview() }), 0);
    return () => window.clearTimeout(timer);
  }, [live]);

  useEffect(() => {
    if (!live) return;
    let active = true;
    const current = identity;
    const set = (next: State) => queueMicrotask(() => { if (active) setState(next); });
    if (current.status === "loading") { set({ owner: null, status: "loading", ids: [] }); return () => { active = false; }; }
    if (current.status === "guest") { set({ owner: null, status: "guest", ids: [] }); return () => { active = false; }; }
    if (current.status === "unverified") { set({ owner: null, status: "unverified", ids: [] }); return () => { active = false; }; }
    if (current.status !== "verified") { set({ owner: null, status: "failed", ids: [] }); return () => { active = false; }; }
    const owner = current.ownerId;
    const revision = captureOwnerRevision();
    const local = storage();
    const rawLegacy = (() => { try { return local?.getItem(LEGACY_SAVED_CAUSES_KEY) ?? null; } catch { return null; } })();
    const legacy = readLegacySavedCauses(local);
    set({ owner, status: "loading", ids: [] });
    const read = legacy.length ? importAccountSavedCauses(legacy, owner) : readAccountSavedCauses(owner);
    void read.then(result => {
      if (!active || !isCurrentOwner(revision)) return;
      if (!result.ok) { setState({ owner, status: "failed", ids: [] }); return; }
      // Imported: clear the browser-only list, unless a cause page changed it meanwhile (the next visit imports that).
      if (rawLegacy !== null) {
        try { if (local?.getItem(LEGACY_SAVED_CAUSES_KEY) === rawLegacy) local.removeItem(LEGACY_SAVED_CAUSES_KEY); }
        catch { /* The account copy is saved; the list is imported again, without duplicates, next time. */ }
      }
      setState({ owner, status: "ready", ids: savedCauseIds(result.causeIds) });
    }).catch(() => {
      if (active && isCurrentOwner(revision)) setState({ owner, status: "failed", ids: [] });
    });
    return () => { active = false; };
  }, [live, identity, attempt, captureOwnerRevision, isCurrentOwner]);

  const toggle = useCallback(async (id: string): Promise<SavedCauseToggle> => {
    if (pendingRef.current) return "busy";
    if (!live) {
      const ids = readPreview();
      const next = ids.includes(id) ? ids.filter(item => item !== id) : [id, ...ids];
      try { storage()?.setItem(PREVIEW_SAVED_KEY, JSON.stringify(next)); } catch { return "error"; }
      setState({ owner: null, status: "ready", ids: next });
      return next.includes(id) ? "saved" : "removed";
    }
    if (state.status === "guest") {
      router.push(`/signin?next=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`);
      return "signin";
    }
    if (state.status === "unverified") return "unverified";
    if (state.status !== "ready" || !state.owner || identity.status !== "verified" || identity.ownerId !== state.owner) return "error";
    const owner = state.owner;
    const before = state.ids;
    const save = !before.includes(id);
    const revision = captureOwnerRevision();
    pendingRef.current = id; setPending(id);
    setState({ owner, status: "ready", ids: save ? [id, ...before] : before.filter(item => item !== id) });
    try {
      const result = await setAccountSavedCause(id, save, owner);
      if (!isCurrentOwner(revision)) return "error";
      if (!result.ok) { setState(current => current.owner === owner ? { ...current, ids: before } : current); return "error"; }
      return save ? "saved" : "removed";
    } catch {
      if (isCurrentOwner(revision)) setState(current => current.owner === owner ? { ...current, ids: before } : current);
      return "error";
    } finally {
      pendingRef.current = null; setPending(null);
    }
  }, [live, state, identity, router, captureOwnerRevision, isCurrentOwner]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { status: state.status, ids: state.ids, pending, toggle, retry };
}
