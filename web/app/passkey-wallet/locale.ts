import { cookies } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "@/lib/i18n/config";

/** The language proxy.ts settled for this page of the wallet origin: the opening link's, else the browser's. */
export async function pageLocale(): Promise<Locale> {
  const locale = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}
