"use client";

// You's header (owner decision 14 Dec 2026, board Y1v2): the page title and the menu that opens the settings panel, the
// same panel Home's photo opens. Its own module, so SettingsScreen (which the panel shows) does not import the panel.
import { useState } from "react";
import { RiMenuLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import SettingsPanel from "@/components/SettingsPanel";
import { youCopy } from "@/lib/i18n/you-profile";
import styles from "./YouHeader.module.css";

export default function YouHeader() {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  return <header className={styles.top}>
    <h1>{t("settings.you")}</h1>
    <button type="button" className={styles.menu} aria-label={youCopy(locale, "Settings")} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)} data-testid="you-menu"><RiMenuLine size={22} aria-hidden="true" /></button>
    <SettingsPanel open={open} onClose={() => setOpen(false)} title={youCopy(locale, "Settings")} closeLabel={youCopy(locale, "Close")} />
  </header>;
}
