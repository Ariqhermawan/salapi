// The viewer's time zone, kept in a cookie so the server writes a receipt's day and time as the phone will.
// Vercel renders in UTC: a receipt from 13:32 WIB came out "Today, 06:32", the phone then wrote "13:32" and React
// threw #418 (hydration mismatch, app_error_logs 11 Dec 2026) and drew the screen again. instrumentation-client.ts
// writes the cookie on every load, so it is there from the first screen a person opens.
export const TIME_ZONE_COOKIE = "salapi.tz";

/** The cookie's zone when this runtime knows it, else undefined (the host's zone, as before). */
export function viewerTimeZone(value: string | undefined): string | undefined {
  if (!value || value.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

/** The viewer's zone as the request tells it: the cookie, or before there is one (the very first page) the zone of the
 *  request's address, which Vercel names. The browser corrects it as it takes over (components/ViewerTimeZone.tsx). */
export const requestTimeZone = (cookie: string | undefined, address: string | null) => viewerTimeZone(cookie) ?? viewerTimeZone(address ?? undefined);
export const ADDRESS_ZONE_HEADER = "x-vercel-ip-timezone";
