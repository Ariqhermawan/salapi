"use client";

// Small pieces the Cause v5 organizer screens share.
import { useSyncExternalStore } from "react";
import { useT } from "@/components/I18nProvider";
import { causeV5Copy } from "@/lib/i18n/cause-v5";
import type { CauseV5Exchange } from "@/lib/cause-v5-view";
import styles from "./CauseV5.module.css";

export const never = () => () => {};
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
/** "GD7Q…K4ZP": the two ends people compare, in the case the exchange prints. */
export const ends = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
export const lastFour = (address: string) => address.trim().slice(-4);
export const receiptHref = (hash: string) => `/tx/${hash}`;

export function useCauseV5() {
  const { locale } = useT();
  // The server does not know the reader's clock: it draws in WIB, and the browser corrects it as it takes over.
  const timeZone = useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "Asia/Jakarta");
  const format = (at: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale === "tl" ? "en-PH" : locale, { timeZone, ...options }).format(at);
  return {
    t: causeV5Copy(locale),
    locale,
    day: (at: number) => format(at, { day: "numeric", month: "short", year: "numeric" }),
    moment: (at: number) => `${format(at, { day: "numeric", month: "short" })} ${format(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`,
    clock: (at: number) => format(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  };
}

/** The exchange's mark: Binance's own logo, or a plain exchange mark (also for the practice exchange, never Binance's). */
export function ExchangeMark({ exchange, practice, size = 40 }: { exchange: CauseV5Exchange; practice: boolean; size?: number }) {
  if (exchange === "binance" && !practice) return <span className={styles.exchangeMark} data-brand="binance" style={{ width: size, height: size }} aria-hidden>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/brands/binance.svg" alt="" width={size * .6} height={size * .6} />
  </span>;
  return <span className={styles.exchangeMark} style={{ width: size, height: size }} aria-hidden>
    <svg width={size * .55} height={size * .55} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h13M13 5l4 4-4 4M20 15H7M11 11l-4 4 4 4" /></svg>
  </span>;
}
