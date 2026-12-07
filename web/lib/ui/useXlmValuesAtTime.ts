"use client";

import { useEffect, useMemo, useState } from "react";
import { readXlmValuesAtTime } from "@/app/xlm-value-actions";
import { atTimeFigure } from "@/lib/xlm-dollars";

/** An earlier XLM movement to value at its own time: a stable key, its stroops, and when it happened (ISO or ms). */
export type XlmMovement = { key: string; stroops: string; at: string | number | null | undefined };

const STROOPS = /^[1-9]\d{0,38}$/;
const MAX = 120;

/**
 * The dollars of earlier XLM movements at their own time ([C16]), for a viewer whose money is USDC (owner decision,
 * 7 Dec 2026). `figure(key)` is "≈ $1.23" (or "< $0.01"), null when no price from that time is known ("Value
 * unavailable"), and undefined while it is being read. Nothing is read while `enabled` is false (a viewer on XLM, whose
 * screen shows the XLM itself). A movement with no time, or past the first 120, is null.
 */
export function useXlmValuesAtTime(movements: readonly XlmMovement[], enabled: boolean): { figure: (key: string) => string | null | undefined } {
  const wanted = useMemo(() => movements.filter(item => STROOPS.test(item.stroops) && item.at !== null && item.at !== undefined && item.at !== "")
    .slice(0, MAX).map(item => ({ key: item.key, stroops: item.stroops, at: item.at as string | number })), [movements]);
  const signature = useMemo(() => JSON.stringify(wanted.map(item => [item.key, item.stroops, item.at])), [wanted]);
  const [read, setRead] = useState<{ signature: string; values: Map<string, string | null> } | null>(null);
  useEffect(() => {
    if (!enabled || !wanted.length) return;
    let live = true;
    readXlmValuesAtTime(wanted.map(({ stroops, at }) => ({ stroops, at })))
      .then(values => wanted.map((item, index) => [item.key, atTimeFigure(values[index])] as const))
      .catch(() => wanted.map(item => [item.key, null] as const))
      .then(entries => { if (live) setRead({ signature, values: new Map(entries) }); });
    return () => { live = false; };
    // `signature` names the movements; `wanted` is rebuilt with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, signature]);
  const keys = useMemo(() => new Set(wanted.map(item => item.key)), [wanted]);
  return {
    figure: (key: string) => {
      if (!keys.has(key)) return null;
      if (!read || read.signature !== signature) return undefined;
      return read.values.get(key) ?? null;
    },
  };
}
