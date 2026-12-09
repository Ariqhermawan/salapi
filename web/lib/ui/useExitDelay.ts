import { useEffect, useState } from "react";

/** How long a sheet stays on screen after it is closed, while it slides out (source `BottomSheet.tsx`, EXIT_MS). */
export const EXIT_MS = 200;

/** True while `open`, and for EXIT_MS after it turns false, so a sheet can play its exit before it leaves the page
 *  (source BottomSheet: "it stays mounted while it slides out"). Opening again mid-exit keeps it mounted. */
export function useExitDelay(open: boolean): boolean {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  return mounted;
}

/** `value` while it is set; once it turns null, the last value for EXIT_MS while its sheet slides out (a closed sheet
 *  keeps showing what it held), then null. `same` tells a re-render of the held value from a new one; `drop` ends the
 *  exit at once (the screen moved on, so nothing slides out). */
export function useExitValue<T>(value: T | null, same: (held: T, next: T) => boolean = Object.is, drop = false): T | null {
  const mounted = useExitDelay(value !== null);
  const [held, setHeld] = useState<T | null>(value);
  if (value !== null ? held === null || !same(held, value) : drop && held !== null) setHeld(value);
  return value ?? (mounted && !drop ? held : null);
}
