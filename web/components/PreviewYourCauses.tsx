"use client";

// The profile's tabs over sample causes, for the test-only page app/qa-your-causes, never in production. The card beside
// them is a stand-in of its size; the columns are the profile's own (components/screens/SettingsScreen.tsx).
import { useState } from "react";
import { WebColumn, useWebView } from "@/components/WebView";
import { YouTabs } from "@/components/YouTabs";
import { useT } from "@/components/I18nProvider";
import { youCopyFor } from "@/components/YouProfile";
import type { OwnedCauses } from "@/lib/owned-causes";
import { previewOwnedCauses } from "@/lib/owned-causes-preview";
import styles from "./screens/SettingsRevamp.module.css";

/** `older`: a list read to a page that holds none of this account's causes, with older pages left. */
const sample = (causes: string): OwnedCauses => {
  const list = previewOwnedCauses(causes === "older" ? "none" : causes);
  return causes === "older" ? { ...list, next: { ...list.next, v4: "21" } } : list;
};

export default function PreviewYourCauses({ causes }: { causes: string }) {
  const web = useWebView(), { locale } = useT();
  const [owned, setOwned] = useState(() => sample(causes));
  return <div className={styles.screen} data-web-wide={web ? "" : undefined} data-web-you={web ? "" : undefined}>
    <WebColumn className={styles.webSide}><section data-profile-state="ready" style={{ height: 200, borderRadius: 24, background: "var(--sl-surface-alt)" }} /></WebColumn>
    <WebColumn className={styles.webMain}>
      <YouTabs gifts={[]} tabs={{ ok: true, causes: [], news: [], saved: [] }} owned={owned} launched={causes === "older" ? 1 : owned.causes.length} onOwned={setOwned}
        ownerId={null} shown={[]} onShown={() => {}} toast={() => {}} locale={locale} c={youCopyFor(locale)} />
    </WebColumn>
  </div>;
}
