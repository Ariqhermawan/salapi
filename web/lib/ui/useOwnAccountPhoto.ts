"use client";

import { useEffect, useState } from "react";
import { readAccountPhotoClient } from "@/lib/ui/account-photo-read";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";

const KEEP_MS = 60_000;
/** One read per tab per minute, shared by every screen that shows the person their own end of a movement. */
let cached: { at: number; read: Promise<string | null>; url?: string | null } | null = null;

function readOwnPhoto(): Promise<string | null> {
  const now = Date.now();
  if (cached && now - cached.at < KEEP_MS) return cached.read;
  const read = readAccountPhotoClient()
    .then(result => result.ok && result.profile.source !== "initials" ? result.profile.photoUrl : null)
    .catch(() => null);
  const entry: NonNullable<typeof cached> = { at: now, read };
  void read.then(url => { entry.url = url; });
  cached = entry;
  return read;
}

/**
 * The signed-in person's own photo, from the same private read as the You tab's avatar (`/api/account/photo`): their
 * custom upload, else their Google photo, else null (initials). Only ever shown to that person, on their own
 * screens (the Send review's From row, their receipts). `enabled` false (no account, a guest) reads nothing.
 */
export function useOwnAccountPhoto(enabled = true): string | null {
  // A read this tab already answered draws on the first render (a receipt drawn twice keeps its photo).
  const [photo, setPhoto] = useState<string | null>(() => cached && Date.now() - cached.at < KEEP_MS ? cached.url ?? null : null);
  const allowed = enabled && !isLocalPreview && supabaseConfigured();
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    void readOwnPhoto().then(url => { if (active) setPhoto(url); });
    return () => { active = false; };
  }, [allowed]);
  return allowed ? photo : null;
}

/**
 * The two pictures on a receipt of the person's own movement (Send success, a transfer's Activity receipt, its share
 * poster). Each end keeps the photo the receipt's verified identities carry; when that is missing, the person's own end
 * takes their own photo (`useOwnAccountPhoto`) and the other end, a registered @username, takes its public photo
 * (`/api/public/account-photos`), so neither falls back to initials while a photo exists.
 */
export function useReceiptPhotos(identities: readonly { address: string; handle: string | null; photoUrl: string | null }[],
  address: string | null | undefined, counterparty: string | null | undefined, enabled = true) {
  const self = address ? identities.find(identity => identity.address === address) : undefined;
  const other = counterparty ? identities.find(identity => identity.address === counterparty) : undefined;
  const own = useOwnAccountPhoto(enabled && !!address && !self?.photoUrl);
  const lookup = enabled && !!counterparty && !!other?.handle && !other.photoUrl;
  const photos = usePublicAccountPhotos(lookup ? [counterparty] : [], lookup);
  return {
    self: self?.photoUrl ?? own,
    other: other?.photoUrl ?? (lookup && counterparty ? photos.get(counterparty) ?? null : null),
  };
}
