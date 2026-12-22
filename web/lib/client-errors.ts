// Uncaught errors from salapi.app pages, after Catatu's digest guide (§3a). Shared by the page's reporter
// (components/ErrorReporter.tsx) and the route that stores them (app/api/client-errors/route.ts). Pure, so it is tested.

export const CLIENT_ERROR_PATH = "/api/client-errors";
export const CLIENT_ERROR_MAX_BYTES = 8_192;
/** The same message is sent at most once in this window, and a page sends at most MAX_PER_PAGE in all. */
export const SAME_MESSAGE_MS = 10_000;
export const MAX_PER_PAGE = 20;
/** Sent when a signed-in start is held for lack of a verdict (lib/supabase/client.ts); ErrorReporter logs it once. */
export const AUTH_HOLD_EVENT = "salapi:auth-hold";
export const AUTH_HOLD_MESSAGE = "Auth start held: token refresh had no answer, kept signed in";

export type ClientErrorRow = {
  message: string;
  stack: string | null;
  url: string | null;
  user_agent: string | null;
  context: Record<string, string | number | boolean> | null;
  app_build: string | null;
};

/** Known noise that says nothing about Salapi: browser extensions, cross-origin scripts, ResizeObserver chatter. */
export function isNoise(message: string, source = ""): boolean {
  return /ResizeObserver loop|^Script error\.?$/i.test(message)
    || /^(?:chrome|moz|safari(?:-web)?)-extension:\/\//i.test(source);
}

/** The address without its query and with no hash that could hold a token (sign-in links carry them there). */
export function safeUrl(href: string): string | null {
  try {
    const url = new URL(href);
    const hash = url.hash && !/[=&]|token|code/i.test(url.hash) ? url.hash : "";
    return `${url.origin}${url.pathname}${hash}`.slice(0, 500);
  } catch { return null; }
}

const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** What the route accepts: strings cut to the table's limits, a flat context of at most 12 short values. */
export function parseClientError(body: unknown): ClientErrorRow | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const message = text(input.message, 1000);
  // "[server]" rows are the server's own (lib/action-errors.ts): the team's alert counts them, so a page cannot send one.
  if (!message || message.startsWith("[server]") || isNoise(message, typeof input.source === "string" ? input.source : "")) return null;
  let context: ClientErrorRow["context"] = null;
  if (input.context && typeof input.context === "object" && !Array.isArray(input.context)) {
    const entries = Object.entries(input.context as Record<string, unknown>)
      .filter(([key, value]) => /^[a-z_]{1,32}$/i.test(key) && (typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))))
      .slice(0, 12)
      .map(([key, value]) => [key, typeof value === "string" ? value.slice(0, 120) : value as number | boolean] as const);
    if (entries.length) context = Object.fromEntries(entries);
  }
  const url = typeof input.url === "string" ? safeUrl(input.url) : null;
  return {
    message,
    stack: text(input.stack, 4000),
    url,
    user_agent: text(input.userAgent, 300),
    context,
    app_build: text(input.build, 64),
  };
}
