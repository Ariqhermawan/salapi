"use client";

import { useEffect, useRef } from "react";

/** Seconds before each next read: soon at first, then further apart, at most a minute. */
const PAUSES = [3, 5, 8, 13, 20, 30, 60];
/** About 25 minutes on an open page; coming back to the page starts over. */
const MOST_READS = 30;

/** Reads again by itself while `on` (an identity check still being decided), so nobody has to tap Refresh. The pause
 *  grows, a read never overlaps the one before it, a hidden page reads nothing, and coming back to it reads at once. */
export function useGrowingPoll(read: () => Promise<unknown>, on: boolean) {
  const latest = useRef(read);
  useEffect(() => { latest.current = read; }, [read]);
  useEffect(() => {
    if (!on) return;
    let turn = 0, timer = 0, stopped = false;
    const plan = () => {
      window.clearTimeout(timer);
      if (stopped || document.hidden || turn >= MOST_READS) return;
      timer = window.setTimeout(() => void again(), PAUSES[Math.min(turn, PAUSES.length - 1)] * 1_000);
    };
    const again = async () => {
      turn += 1;
      await latest.current().catch(() => null);
      plan();
    };
    const seen = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      turn = 0;
      void again();
    };
    plan();
    document.addEventListener("visibilitychange", seen);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [on]);
}
