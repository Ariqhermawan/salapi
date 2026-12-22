import type { Locale } from "./i18n/config.ts";

/** Date formats follow the app language, not the host default. */
export const CAUSE_DATE_LOCALES: Record<Locale, string> = { en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" };

/**
 * A ledger time ("1 Dec 2026") in the viewer's own time zone. No zone is pinned: a cause created at 05:54 WIB on
 * 1 December (22:54 UTC on 30 November) reads "1 Dec" in Jakarta and Manila, as every other date in the app does.
 * `timeZone` exists for tests; the page leaves it unset so the browser's zone applies.
 */
export function formatCauseDate(seconds: string | number, locale: Locale, options: { withYear?: boolean; timeZone?: string } = {}) {
  const value = typeof seconds === "string" ? Number(seconds) : seconds;
  if (!Number.isFinite(value) || value <= 0) return "";
  const date = new Date(value * 1000);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleDateString(CAUSE_DATE_LOCALES[locale], {
    day: "numeric", month: "short", ...(options.withYear === false ? {} : { year: "numeric" }),
    ...(options.timeZone ? { timeZone: options.timeZone } : {}),
  });
}

/** A calendar day kept as ISO ("2026-08-10"), the same day in every time zone. */
export function formatDay(day: string, locale: Locale) {
  return formatCauseDate(Date.parse(day) / 1000, locale, { timeZone: "UTC" });
}
