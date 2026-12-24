"use client";

import { usePathname, useRouter } from "next/navigation";
import { canGoBackInApp, safeAppFallback } from "./app-navigation";
import { comeBackPath, topUpHref } from "../come-back-path";
import { usdCentsToText } from "../usdc-money";

export { comeBackPath, topUpHref };

/**
 * Port of the v4.2 prototype's `src/lib/comeBack.ts` for the Next router.
 *
 * A flow that ends on "Done" (or Back) returns to the screen it started from: the screen that sent the
 * person to Top up comes back after the top up. The start marks itself here; coming back pops the history
 * to that same entry when it is the one behind Top up, so the back button never walks through the
 * finished detour, and otherwise replaces Top up with the marked screen.
 *
 * Other screens link here with `/topup?next=<their path>` (`topUpHref`). What a form held when the person
 * left it (who, how much) is kept in memory only, never in web storage, and is handed back once, to the
 * same path, so the form comes back as it was left. A reload drops it, as the prototype's store did.
 * The web's Donate popup is a frame with a memory of its own that closes with it: it tells the page around it
 * (KEPT_FORM), which opens Add money in its place and keeps the form (components/web/WebQuickDonate). Opened again, the
 * popup gives it back: the frame's address carries it, but for the tip, which the frame asks for (KEPT_FORM, no values).
 */
export const KEPT_FORM = "salapi:kept-form";

type Mark = { path: string; at: number };
const MARK_TTL_MS = 30 * 60_000;
const marks = new Map<string, Mark>();
/** What a form held when the person left it to add money, by the form's pathname. */
const kept = new Map<string, { values: Record<string, string>; at: number }>();

const fresh = (at: number) => Date.now() - at <= MARK_TTL_MS;

/** Marks `path` as the place a detour (`key`, e.g. "topup") returns to. */
export function markReturn(key: string, path: string) {
  marks.set(key, { path, at: Date.now() });
}

/**
 * Leave a detour for the screen it started from. `next` is where the detour was asked to return; it wins
 * over the fallback. When the marked screen is the entry behind this one, history is popped; otherwise the
 * detour is replaced, so it is never left behind the back button.
 */
export function comeBack(router: { back(): void; replace(href: string): void }, key: string, next: string | null | undefined, fallback: string) {
  const mark = marks.get(key);
  marks.delete(key);
  const target = comeBackPath(next) ?? (mark && fresh(mark.at) ? mark.path : null) ?? safeAppFallback(fallback);
  if (mark && fresh(mark.at) && mark.path === target && canGoBackInApp()) router.back();
  else router.replace(target);
}

/** Keeps what the form at `pathname` holds, for `takeKept` once the person is back. */
export function keepForm(pathname: string, values: Record<string, string>) {
  kept.set(pathname, { values, at: Date.now() });
}

/** "Add money" from the middle of another flow: Top up comes back to this screen with the form as it was. `missing`: the
 *  USDC units this amount is short of, which Add money names and starts on (rounded up to a cent). */
export function useAddMoney(keep?: () => Record<string, string>, missing?: bigint | null) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  return () => {
    // Read at tap time, so no Suspense boundary is needed for search params.
    const search = typeof window === "undefined" ? "" : window.location.search;
    const path = `${pathname}${search}`;
    markReturn("topup", path);
    if (keep) {
      const values = keep();
      keepForm(pathname, values);
      if (window.parent !== window) window.parent.postMessage({ type: KEPT_FORM, values }, window.location.origin);
    }
    router.push(topUpHref(path, missing && missing > 0n ? { need: usdCentsToText((missing + 99_999n) / 100_000n) } : undefined));
  };
}

/** Takes what this path's form held before the person left it to add money, once. */
export function takeKept(pathname: string): Record<string, string> | undefined {
  const entry = kept.get(pathname);
  kept.delete(pathname);
  return entry && fresh(entry.at) ? entry.values : undefined;
}
