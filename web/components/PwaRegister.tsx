"use client";

import { useEffect } from "react";
import { whenScreenSettled } from "@/lib/ui/screen-settled";

export default function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // In development the offline-fallback SW only causes confusion: if the dev
    // server is briefly down it serves a sticky "You're offline" shell. So in
    // dev we proactively tear down any previously-registered SW + its caches,
    // and only register it for real production builds.
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => r.unregister()))
        .catch(() => {});
      if ("caches" in window) {
        caches
          .keys()
          .then((keys) => keys.forEach((k) => caches.delete(k)))
          .catch(() => {});
      }
      return;
    }

    let done = false;
    const register = () => {
      if (done) return;
      done = true;
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* non-fatal: app still works without the SW */
      });
    };
    // A page the worker already controls registers at once (the update check, as before). On a first visit the
    // install downloads the offline drawings (~180 KB): it waits until the screen's own reads and photos are in
    // (lib/ui/screen-settled.ts), and at most 30 s, so it never competes with the first screen.
    if (navigator.serviceWorker.controller) { register(); return; }
    const cancel = whenScreenSettled(register);
    const latest = window.setTimeout(register, 30_000);
    return () => { cancel(); window.clearTimeout(latest); };
  }, []);
  return null;
}
