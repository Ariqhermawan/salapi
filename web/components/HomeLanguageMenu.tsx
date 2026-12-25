"use client";

import { useEffect, useRef, useState } from "react";
import { RiArrowDownSLine, RiCheckLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { homeCopy } from "@/lib/i18n/revamp-home";
import type { Locale } from "@/lib/i18n/config";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import styles from "./HomeLanguageMenu.module.css";

/** The four languages in the K8 board's order, named as the board names them, with the landing's short codes (its
 *  `.lp-lang` pill: EN, ID, PH; VN added for the fourth). */
export const HOME_LANGUAGES: readonly { code: Locale; name: string; short: string }[] = [
  { code: "en", name: "English", short: "EN" },
  { code: "id", name: "Bahasa Indonesia", short: "ID" },
  { code: "tl", name: "Filipino", short: "PH" },
  { code: "vi", name: "Tiếng Việt", short: "VN" },
];

/** Round flags, the landing's own SVGs (public/landing/index.html) plus Viet Nam's, drawn the same way. */
function Flag({ code, size }: { code: Locale; size: number }) {
  return <span className={styles.flag} style={{ width: size, height: size }} aria-hidden="true">
    <svg viewBox="0 0 20 20" width={size} height={size}>
      {code === "en" ? <>
        <rect width="20" height="20" fill="#fff" />
        <path fill="#b22234" d="M0 0h20v1.54H0zM0 3.08h20v1.54H0zM0 6.15h20v1.54H0zM0 9.23h20v1.54H0zM0 12.31h20v1.54H0zM0 15.38h20v1.54H0zM0 18.46h20V20H0z" />
        <rect width="10" height="10.77" fill="#3c3b6e" />
        <g fill="#fff"><circle cx="2" cy="2.2" r=".65" /><circle cx="5" cy="2.2" r=".65" /><circle cx="8" cy="2.2" r=".65" /><circle cx="3.5" cy="5.4" r=".65" />
          <circle cx="6.5" cy="5.4" r=".65" /><circle cx="2" cy="8.6" r=".65" /><circle cx="5" cy="8.6" r=".65" /><circle cx="8" cy="8.6" r=".65" /></g>
      </> : code === "id" ? <>
        <rect width="20" height="10" fill="#e70011" /><rect y="10" width="20" height="10" fill="#fff" />
      </> : code === "tl" ? <>
        <rect width="20" height="10" fill="#0038a8" /><rect y="10" width="20" height="10" fill="#ce1126" />
        <path fill="#fff" d="M0 0l13 10L0 20z" /><circle cx="4.4" cy="10" r="1.9" fill="#fcd116" />
        <g fill="#fcd116"><circle cx="1.6" cy="2.9" r=".75" /><circle cx="1.6" cy="17.1" r=".75" /><circle cx="10" cy="10" r=".75" /></g>
      </> : <>
        <rect width="20" height="20" fill="#da251d" />
        <path fill="#ffcd00" d="M10 4.9L11.23 8.7L15.23 8.7L12 11.05L13.23 14.85L10 12.5L6.77 14.85L8 11.05L4.77 8.7L8.77 8.7Z" />
      </>}
    </svg>
  </span>;
}

/**
 * K8 (owner pick, 20 Dec 2026, his image of the phone Home header; not in source Home08): the current language's flag
 * and code in a pill on Home's header, phone and web, opening a small list of the four. A pick is the same switch as
 * You › Settings › Language and the landing's (I18nProvider's setLocale: localStorage and the cookie the server reads).
 * The list hangs under the header's right end (`.greeting` is its positioned box).
 */
export default function HomeLanguageMenu() {
  const { locale, setLocale } = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const current = HOME_LANGUAGES.find(language => language.code === locale) ?? HOME_LANGUAGES[0];
  const title = accountParityCopy(locale).language;
  useBackCloses(open, () => { setOpen(false); pill.current?.focus({ preventScroll: true }); });

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      pill.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  return <div ref={root} className={styles.root}>
    <button ref={pill} type="button" className={styles.pill} aria-haspopup="menu" aria-expanded={open} aria-label={`${title}: ${current.name}`}
      onClick={() => setOpen(value => !value)} data-testid="home-language">
      <Flag code={current.code} size={22} /><span>{current.short}</span><RiArrowDownSLine size={16} aria-hidden="true" />
    </button>
    {open ? <div className={styles.menu} role="menu" aria-label={title} data-testid="home-language-menu">
      <p className={styles.title} aria-hidden="true">{title}</p>
      {HOME_LANGUAGES.map(language => {
        const on = language.code === locale;
        return <button key={language.code} type="button" role="menuitemradio" aria-checked={on} className={styles.option}
          lang={language.code === "tl" ? "fil" : language.code} onClick={() => { setLocale(language.code); setOpen(false); pill.current?.focus({ preventScroll: true }); }}>
          <Flag code={language.code} size={28} /><span>{language.name}</span>{on ? <RiCheckLine size={20} aria-hidden="true" /> : null}
        </button>;
      })}
      <p className={styles.note}>{homeCopy(locale, "Same switch as the landing page. Also in Settings.")}</p>
    </div> : null}
  </div>;
}
