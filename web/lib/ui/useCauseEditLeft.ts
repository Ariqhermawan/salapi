import { useEffect, useState } from "react";
import type { CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";

/** Seconds left to edit a cause by this device's clock (source `editLeft`), counted down; the server decides by its own.
 *  `closesAt` is null when the cause cannot be edited at all. */
export function useCauseEditLeft(closesAt: number | null) {
  const [now, setNow] = useState<number | null>(null);
  const left = closesAt !== null && now !== null ? Math.max(0, Math.ceil((closesAt - now) / 1000)) : 0;
  const ticking = closesAt !== null && (now === null || closesAt > now);
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return { left, known: now !== null || closesAt === null };
}

export function causeEditStatus(left: number, c: CauseOrganizerCopy) {
  return left > 0 ? c("Time left to edit: {time}", { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` })
    : c("Closed 15 minutes after launch");
}
