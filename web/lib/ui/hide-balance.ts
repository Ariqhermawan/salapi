import { useLayoutEffect, useState } from "react";

// Hide balance: one kept choice per browser, read by You › Security's switch and by the eye on Home's balance card
// (K11, owner pick 20 Dec 2026), so the two always agree, even while both are mounted.

export const HIDE_BALANCE_KEY = "salapi.security.hide-home-balance.v1";
const listeners = new Set<() => void>();
/** The choice for this visit when storage is unavailable (private browsing). */
let memory = false;

export function readHideBalance(): boolean {
  try { memory = window.localStorage.getItem(HIDE_BALANCE_KEY) === "1"; } catch { /* Keep this visit's choice. */ }
  return memory;
}

export function saveHideBalance(hidden: boolean) {
  memory = hidden;
  try { window.localStorage.setItem(HIDE_BALANCE_KEY, hidden ? "1" : "0"); } catch { /* Still works for this visit. */ }
  for (const listener of listeners) listener();
}

/** The choice and its setter. Read in a layout effect, before the first paint, so a balance kept from the last visit
 *  is never drawn unmasked; another tab's change follows through the storage event. */
export function useHideBalance(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(false);
  useLayoutEffect(() => {
    const sync = () => setHidden(readHideBalance());
    sync();
    listeners.add(sync);
    const onStorage = (event: StorageEvent) => { if (event.key === HIDE_BALANCE_KEY || event.key === null) sync(); };
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(sync); window.removeEventListener("storage", onStorage); };
  }, []);
  return [hidden, saveHideBalance];
}
