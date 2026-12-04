"use client";

import { useEffect, useMemo, useState } from "react";
import { PUBLIC_ACCOUNT_PHOTO_BATCH, parsePublicAccountPhotos, publicAccountPhotoWallet } from "@/lib/public-account-photo";

const KEEP_MS = 60_000;
const MAX_BATCHES = 4;
/** What this tab already knows, by wallet (url, or null for no photo), shared by every screen that shows people. */
const known = new Map<string, { at: number; url: string | null }>();

function fresh(wallet: string, now: number) {
  const entry = known.get(wallet);
  return entry && now - entry.at < KEEP_MS ? entry : null;
}

/**
 * The public profile photos of the people with these wallets (lib/public-account-photo.ts), read once the screen has
 * its own data: cards draw with initials, then each photo fills in. A wallet whose read fails keeps its initials.
 */
export function usePublicAccountPhotos(wallets: readonly (string | null | undefined)[], enabled = true): ReadonlyMap<string, string> {
  const key = useMemo(() => [...new Set(wallets.filter(publicAccountPhotoWallet))].sort().join(","), [wallets]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled || !key) return;
    const now = Date.now();
    const missing = key.split(",").filter(wallet => !fresh(wallet, now));
    if (!missing.length) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    const batches = Array.from({ length: Math.min(MAX_BATCHES, Math.ceil(missing.length / PUBLIC_ACCOUNT_PHOTO_BATCH)) },
      (_, index) => missing.slice(index * PUBLIC_ACCOUNT_PHOTO_BATCH, (index + 1) * PUBLIC_ACCOUNT_PHOTO_BATCH));
    void Promise.all(batches.map(async batch => {
      try {
        const response = await fetch(`/api/public/account-photos?wallets=${batch.join(",")}`, {
          credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
        });
        if (!response.ok) return;
        const photos = parsePublicAccountPhotos(await response.json(), batch);
        const at = Date.now();
        for (const wallet of batch) known.set(wallet, { at, url: photos.get(wallet) ?? null });
        if (!controller.signal.aborted) setTick(value => value + 1);
      } catch { /* Initials stay. */ }
    }));
    return () => controller.abort();
  }, [key, enabled]);
  return useMemo(() => {
    const photos = new Map<string, string>();
    if (!key) return photos;
    for (const wallet of key.split(",")) {
      const url = known.get(wallet)?.url;
      if (url) photos.set(wallet, url);
    }
    return photos;
    // `tick` changes after each read: the module map above is the source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
}
