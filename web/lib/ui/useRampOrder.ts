"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RampKind, RampOrder, RampResult } from "@/lib/ramp";
import { isRampOpen, isRampUnsettled, rampOrderFrom, rampPollMs, rampReturned } from "@/lib/ramp-view";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";

/** The order an action just answered with, so its status screen opens on it at once, and the local amount as it was typed.
 *  In memory only; a reload asks. */
let handed: { order: RampOrder; typed?: string } | null = null;
export function handRampOrder(order: RampOrder, typed?: string) { handed = { order, typed }; }

type Look = { order: RampOrder | null; status: "loading" | "ready" | "guest" | "missing" | "failed"; slow: boolean; at: number };

async function ask(path: string, signal: AbortSignal) {
  // By hand: AbortSignal.any() is missing on phones of a few years ago.
  const stop = new AbortController(), end = () => stop.abort(), timer = window.setTimeout(end, 12_000);
  signal.addEventListener("abort", end, { once: true });
  if (signal.aborted) end();
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store", signal: stop.signal });
    return { code: response.status, body: response.ok || response.status === 404 ? await response.json() as Record<string, unknown> : null };
  } finally { window.clearTimeout(timer); signal.removeEventListener("abort", end); }
}

/** When it is asked, after a lost answer. The server saves the order only after it read the wallet and the open orders
 *  (app/ramp-actions.ts), so the last look is late. An order saved later still is found by trying again: same id. */
const LOOKS_MS = [0, 3_000, 15_000];
/**
 * What became of a request whose answer got lost, asked by its id (lib/ramp.ts): its order, or `unavailable` once it is
 * clear, a good while later too, that nothing is saved for it. `unknown` while nobody can say.
 */
export async function whatBecameOf(id: string): Promise<RampResult> {
  try {
    for (const [look, at] of LOOKS_MS.entries()) {
      await new Promise(resolve => window.setTimeout(resolve, at - (LOOKS_MS[look - 1] ?? 0)));
      const { code, body } = await ask(`/api/ramp/orders/${encodeURIComponent(id)}`, new AbortController().signal);
      const order = rampOrderFrom(body?.order);
      if (order) return { ok: true, order };
      if (code !== 404 || body?.code !== "not_found") return { ok: false, problem: "unknown" };
    }
    return { ok: false, problem: "unavailable" };
  } catch { return { ok: false, problem: "unknown" }; }
}

/**
 * One order, asked again until it is finished (GET /api/ramp/orders/<id>, where the server asks the partner and Stellar).
 * One that ended is still asked about, slowly, while nobody can say whether its USDC came back. It rests while the page is
 * hidden. What is on screen changes only with an answer. When money moved, every kept balance is read again.
 */
export function useRampOrder(id: string) {
  const [look, setLook] = useState<Look>(() => handed?.order.id === id ? { order: handed.order, status: "ready", slow: false, at: Date.now() } : { order: null, status: "loading", slow: false, at: 0 });
  const [typed] = useState(() => handed?.order.id === id ? handed.typed : undefined);
  const [round, setRound] = useState(0);
  const last = useRef(look.order), acted = useRef(0);
  /** An order from an action, or from the poll. */
  const take = useCallback((order: RampOrder) => {
    const before = last.current;
    // A finished order stays finished: an action's answer can be older than the last look.
    if (before && !isRampOpen(before.stage) && isRampOpen(order.stage)) return;
    last.current = order;
    setLook({ order, status: "ready", slow: false, at: Date.now() });
    if (before && (before.transactionHash !== order.transactionHash || isRampOpen(before.stage) && !isRampOpen(order.stage)
      || before.returned === "unknown" && order.returned !== "unknown")) invalidateMoneyReads();
  }, []);
  useEffect(() => {
    const stop = new AbortController(), since = Date.now();
    let timer = 0, asking = false;
    const check = async () => {
      if (asking || document.hidden || stop.signal.aborted) return;
      asking = true;
      window.clearTimeout(timer);
      const before = acted.current;
      try {
        const { code, body } = await ask(`/api/ramp/orders/${encodeURIComponent(id)}`, stop.signal);
        if (stop.signal.aborted) return;
        // Asked before an action answered, so it may not know of that yet: it is asked again.
        if (before === acted.current) {
          const order = rampOrderFrom(body?.order);
          if (code === 401 || code === 404) { setLook({ order: null, status: code === 401 ? "guest" : "missing", slow: false, at: 0 }); return; }
          if (!order) throw new Error("No order in the answer.");
          take(order);
        }
      } catch {
        if (stop.signal.aborted) return;
        // A missed answer says nothing about the order: what was last known stays, and it is asked again.
        setLook(now => ({ ...now, slow: true, status: now.order ? "ready" : "failed" }));
      } finally { asking = false; }
      const now = last.current;
      if (!now || isRampUnsettled(now)) timer = window.setTimeout(() => void check(), rampPollMs(Date.now() - since, !!now && !isRampOpen(now.stage)));
    };
    const back = () => { if (!document.hidden && (!last.current || isRampUnsettled(last.current))) void check(); };
    // An action's answer is the newest there is: the first question waits its turn.
    timer = window.setTimeout(() => void check(), last.current ? 1_200 : 0);
    document.addEventListener("visibilitychange", back);
    return () => { stop.abort(); window.clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [id, round, take]);
  return { ...look, typed, take: (order: RampOrder) => { acted.current++; take(order); }, retry: () => setRound(value => value + 1) };
}

/** Orders found settled since the app opened. That is final, so they are neither shown nor asked about again. */
const settled = new Set<string>();

/** The orders of this kind to lead back to, from Salapi's own table: the open one, or else the withdrawals that failed after
 *  their USDC left, newest first, because nothing else in the app opens those. */
export async function readStandingRampOrders(kind: RampKind, signal: AbortSignal): Promise<RampOrder[]> {
  const { body } = await ask("/api/ramp/orders", signal);
  if (!body) throw new Error("No orders in the answer.");
  const mine = (rows: unknown) => (Array.isArray(rows) ? rows : []).map(rampOrderFrom).filter((order): order is RampOrder => order?.kind === kind);
  const [open] = mine(body.open);
  return open ? [open] : mine(body.lost).filter(order => !settled.has(order.id));
}

/** Whether nothing is left to lead back to. In Salapi's table a withdrawal that lost its USDC stays failed for good, but its
 *  own page also asks the partner: it may have been paid out after all, or its USDC came back whole. No answer is a no. */
export async function isRampOrderSettled(order: RampOrder, signal: AbortSignal): Promise<boolean> {
  if (isRampOpen(order.stage)) return false;
  const answer = await ask(`/api/ramp/orders/${order.id}`, signal).catch(() => null);
  if (signal.aborted) throw new Error("Nobody waits for this answer any more.");
  const now = rampOrderFrom(answer?.body?.order);
  if (now?.id !== order.id || now.stage !== "done" && !rampReturned(now)?.whole) return false;
  settled.add(order.id);
  return true;
}
