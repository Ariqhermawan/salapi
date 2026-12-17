export const LOCALES = ["en", "tl", "id", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "salapi_locale";
/** The display currency's cookie (the same name as its localStorage key). With the language's, the root layout reads it
 *  so the server's HTML is already in the viewer's language and currency, and hydration changes no text. */
export const CURRENCY_COOKIE = "salapi_currency";

export const LOCALE_META: Record<
  Locale,
  { native: string; english: string; flag: string }
> = {
  en: { native: "English", english: "English", flag: "🇬🇧" },
  tl: { native: "Tagalog", english: "Filipino", flag: "🇵🇭" },
  id: { native: "Bahasa Indonesia", english: "Indonesian", flag: "🇮🇩" },
  vi: { native: "Tiếng Việt", english: "Vietnamese", flag: "🇻🇳" },
};

export function isLocale(v: string | undefined | null): v is Locale {
  return !!v && (LOCALES as readonly string[]).includes(v);
}

/** The preferences I18nProvider draws, "<locale>:<currency, or empty for the default>", from the request's cookies. */
export function preferencesFromCookies(locale: string | undefined, currency: string | undefined): string {
  return `${isLocale(locale) ? locale : DEFAULT_LOCALE}:${isLocale(currency) ? currency : ""}`;
}
