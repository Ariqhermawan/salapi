"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  CURRENCY_COOKIE,
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  isLocale,
  type Locale,
} from "@/lib/i18n/config";
import { DICTS } from "@/lib/i18n/dictionaries";

// Display-currency preference, stored apart from the language. null defaults
// to USD while existing explicit choices remain intact.
const CURRENCY_PREF_KEY = CURRENCY_COOKIE;
const YEAR = 31536000;
// Home's balance pill kept its own currency until 23 Dec 2026, so a person who picked IDR there still saw USD in Settings,
// Send and Donate. It now reads and writes the Currency here; its last pick becomes the Currency once (see the provider).
const OLD_PILL_KEY = "salapi_home_balance_currency.v1";
const OLD_PILL_CURRENCY: Readonly<Record<string, Locale>> = { PHP: "tl", IDR: "id", VND: "vi" };

// Primitive snapshots stay referentially stable, including during hydration.
// Browser preferences are an external store, not a mount-time state effect.
const SERVER_PREFERENCES = `${DEFAULT_LOCALE}:`;
function readCookie(name: string): string | undefined {
  try {
    return document.cookie.split(";").map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1);
  } catch { return undefined; /* Cookies can be unavailable independently of storage. */ }
}
function writeCookie(name: string, value: string | null) {
  try { document.cookie = `${name}=${value ?? ""}; path=/; max-age=${value ? YEAR : 0}`; } catch { /* Optional preference. */ }
}
function preferencesSnapshot() {
  let storedLocale: string | null = null;
  let storedCurrency: string | null = null;
  let oldPill = "";
  try { storedLocale = localStorage.getItem(LOCALE_COOKIE); } catch { /* Optional preference. */ }
  try { storedCurrency = localStorage.getItem(CURRENCY_PREF_KEY); } catch { /* Optional preference. */ }
  try { oldPill = OLD_PILL_CURRENCY[localStorage.getItem(OLD_PILL_KEY) ?? ""] ?? ""; } catch { /* Optional preference. */ }
  const cookieLocale = readCookie(LOCALE_COOKIE);
  const cookieCurrency = readCookie(CURRENCY_COOKIE);
  const locale = isLocale(storedLocale) ? storedLocale : isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  const currency = isLocale(storedCurrency) ? storedCurrency : storedCurrency === null && isLocale(cookieCurrency) ? cookieCurrency : oldPill;
  return `${locale}:${currency}`;
}
function subscribePreferences(notify: (event: StorageEvent) => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === LOCALE_COOKIE || event.key === CURRENCY_PREF_KEY) notify(event);
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
function serverPreferencesSnapshot() { return SERVER_PREFERENCES; }

type Ctx = {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  // Resolved display currency (currencyPref ?? USD) and its controls.
  currency: Locale;
  currencyPref: Locale | null;
  setCurrency: (c: Locale | null) => void;
};

const I18nContext = createContext<Ctx | null>(null);

function resolve(obj: unknown, path: string): string | undefined {
  return path
    .split(".")
    .reduce<unknown>(
      (acc, k) =>
        acc && typeof acc === "object"
          ? (acc as Record<string, unknown>)[k]
          : undefined,
      obj
    ) as string | undefined;
}

/** `serverPreferences`: what the root layout read from the request's cookies (preferencesFromCookies), so the server's
 *  HTML and hydration are already in the viewer's language and currency. Without it, English and the default currency. */
export function I18nProvider({ children, serverPreferences }: { children: React.ReactNode; serverPreferences?: string }) {
  const snapshot = useSyncExternalStore(subscribePreferences, preferencesSnapshot,
    serverPreferences === undefined ? serverPreferencesSnapshot : () => serverPreferences);
  const [storedLocale, storedCurrency] = snapshot.split(":");
  // Explicit changes remain usable for this provider even if persistence fails.
  const [localeOverride, setLocaleState] = useState<Locale | null>(null);
  const [currencyOverride, setCurrencyPrefState] = useState<Locale | null | undefined>(undefined);
  const locale = localeOverride ?? (isLocale(storedLocale) ? storedLocale : DEFAULT_LOCALE);
  const currencyPref = currencyOverride === undefined ? (isLocale(storedCurrency) ? storedCurrency : null) : currencyOverride;

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  // The server draws from the cookies (17 Dec 2026: an Indonesian viewer's page came in English, then switched at
  // hydration). A choice kept only in localStorage, from before these cookies, is copied to them once.
  useEffect(() => {
    if ((readCookie(LOCALE_COOKIE) ?? DEFAULT_LOCALE) !== storedLocale && isLocale(storedLocale)) writeCookie(LOCALE_COOKIE, storedLocale);
    if ((readCookie(CURRENCY_COOKIE) ?? "") !== storedCurrency) writeCookie(CURRENCY_COOKIE, isLocale(storedCurrency) ? storedCurrency : null);
  }, [storedLocale, storedCurrency]);
  // The pill's old pick moves here once, when no Currency was ever chosen; an explicit Currency wins. The old key goes
  // either way. The choice is read afresh: at hydration `storedCurrency` is still what the server read.
  useEffect(() => {
    try {
      if (localStorage.getItem(OLD_PILL_KEY) === null) return;
      const chosen = preferencesSnapshot().split(":")[1];
      if (chosen) localStorage.setItem(CURRENCY_PREF_KEY, chosen);
      localStorage.removeItem(OLD_PILL_KEY);
    } catch { /* Optional preference. */ }
  }, []);
  // Another tab's newer choice wins over one made here, so every open tab shows the same currency and language.
  useEffect(() => subscribePreferences(({ key }) => {
    if (key !== CURRENCY_PREF_KEY) setLocaleState(null);
    if (key !== LOCALE_COOKIE) setCurrencyPrefState(undefined);
  }), []);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try { localStorage.setItem(LOCALE_COOKIE, l); } catch { /* Optional preference. */ }
    writeCookie(LOCALE_COOKIE, l);
  }, [setLocaleState]);

  const setCurrency = useCallback((c: Locale | null) => {
    setCurrencyPrefState(c);
    try {
      if (c) localStorage.setItem(CURRENCY_PREF_KEY, c);
      else localStorage.removeItem(CURRENCY_PREF_KEY);
    } catch {
      /* storage may be unavailable */
    }
    writeCookie(CURRENCY_COOKIE, c);
  }, [setCurrencyPrefState]);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const raw =
        resolve(DICTS[locale], key) ?? resolve(DICTS.en, key) ?? key;
      if (!vars) return raw;
      return raw.replace(/\{(\w+)\}/g, (_, k) =>
        k in vars ? String(vars[k]) : `{${k}}`
      );
    },
    [locale]
  );

  // Display currency: an explicit pick, otherwise USD across all languages.
  const currency: Locale = currencyPref ?? "en";

  const value = useMemo(
    () => ({ locale, setLocale, t, currency, currencyPref, setCurrency }),
    [locale, setLocale, t, currency, currencyPref, setCurrency]
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useT() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useT must be used within I18nProvider");
  return ctx;
}
