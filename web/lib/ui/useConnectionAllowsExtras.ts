import { useSyncExternalStore } from "react";
import type { ConnectionHint } from "./app-tabs.ts";
import { connectionAllowsExtras } from "./screen-settled.ts";

type Connection = ConnectionHint & { addEventListener?(type: "change", listener: () => void): void; removeEventListener?(type: "change", listener: () => void): void };
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

function subscribe(notify: () => void) {
  const current = connection();
  current?.addEventListener?.("change", notify);
  return () => current?.removeEventListener?.("change", notify);
}

/** False with Data Saver on or on a 2G/3G-class connection (the tab warm-up's check), following changes; true on the
 *  server and in browsers that do not report their connection. For optional prefetches only. */
export function useConnectionAllowsExtras(): boolean {
  return useSyncExternalStore(subscribe, () => connectionAllowsExtras({ connection: connection() }), () => true);
}
