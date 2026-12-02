import { safeAppFallback } from "./ui/app-navigation";

// The pure half of lib/ui/come-back.ts (the prototype's src/lib/comeBack.ts), safe for server route pages.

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
