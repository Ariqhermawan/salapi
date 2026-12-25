"use client";

import { RiArrowLeftSLine } from "@remixicon/react";
import styles from "./VaultParts.module.css";

/** Source `ScreenHeader`: a round back button and the screen title. On its own, so a screen that is not the Vault's does
 *  not download the Vault's words with it (VaultParts.tsx). */
export function ScreenHeaderBar({ title, onBack, backLabel, disabled }: { title: string; onBack: () => void; backLabel: string; disabled?: boolean }) {
  return <header className={styles.header}>
    <button type="button" className={styles.back} aria-label={backLabel} onClick={onBack} disabled={disabled}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
    <h1>{title}</h1>
  </header>;
}
