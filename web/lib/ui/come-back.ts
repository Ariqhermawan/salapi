// No "use client": the pure path helpers are also read by server route pages. The hooks run in client screens only.
import { usePathname, useRouter } from "next/navigation";
import { canGoBackInApp, safeAppFallback } from "./app-navigation";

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
 */

type Mark = { path: string; at: number };
const MARK_TTL_MS = 30 * 60_000;
const marks = new Map<string, Mark>();
/** What a form held when the person left it to add money, by the form's pathname. */
const kept = new Map<string, { values: Record<string, string>; at: number }>();

const fresh = (at: number) => Date.now() - at <= MARK_TTL_MS;

/** A same-origin app path to come back to, or null. Never an absolute URL, an API route or a transaction page. */
export function comeBackPath(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  const safe = safeAppFallback(value);
  // safeAppFallback answers "/app" for anything it rejects; only an explicit Home request may resolve there.
  if (safe === "/app" && value !== "/app" && value !== "/") return null;
  return safe;
}

/** The Top up entry that comes back to `next` afterwards. */
export function topUpHref(next: string | null | undefined, query?: Record<string, string>): string {
  const params = new URLSearchParams(query);
  const back = comeBackPath(next);
  if (back) params.set("next", back);
  const search = params.toString();
  return search ? `/topup?${search}` : "/topup";
}

/** Marks `path` as the place a detour (`key`, e.g. "topup") returns to. */
export function markReturn(key: string, path: string) {
  marks.set(key, { path, at: Date.now() });
}

/** True when "Done" has a marked screen of its own to return to. */
export function hasReturn(key: string, path?: string | null): boolean {
  const mark = marks.get(key);
  return !!mark && fresh(mark.at) && (path === undefined || mark.path === path);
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

/** "Add money" from the middle of another flow: Top up comes back to this screen with the form as it was. */
export function useAddMoney(keep?: () => Record<string, string>) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  return () => {
    // Read at tap time, so no Suspense boundary is needed for search params.
    const search = typeof window === "undefined" ? "" : window.location.search;
    const path = `${pathname}${search}`;
    markReturn("topup", path);
    if (keep) kept.set(pathname, { values: keep(), at: Date.now() });
    router.push(topUpHref(path));
  };
}

/** Takes what this path's form held before the person left it to add money, once. */
export function takeKept(pathname: string): Record<string, string> | undefined {
  const entry = kept.get(pathname);
  kept.delete(pathname);
  return entry && fresh(entry.at) ? entry.values : undefined;
}

/** Test seam: forget every mark and kept form. */
export function resetComeBack() {
  marks.clear();
  kept.clear();
}
