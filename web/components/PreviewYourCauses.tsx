"use client";

// The profile's tabs over sample causes, for the test-only page app/qa-your-causes, never in production. The card beside
// them is a stand-in of its size, or with `card` its real counts and actions; the columns are the profile's own
// (components/screens/SettingsScreen.tsx).
import { RiFileCopyLine } from "@remixicon/react";
import { useState } from "react";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import { showSupportedTab, YouTabs } from "@/components/YouTabs";
import { useT } from "@/components/I18nProvider";
import { youCopyFor, YouProfileExtras } from "@/components/YouProfile";
import type { OwnedCauses } from "@/lib/owned-causes";
import { previewOwnedCauses } from "@/lib/owned-causes-preview";
import you from "./YouProfile.module.css";
import styles from "./screens/SettingsRevamp.module.css";

/** `older`: a list read to a page that holds none of this account's causes, with older pages left. */
const sample = (causes: string): OwnedCauses => {
  const list = previewOwnedCauses(causes === "older" ? "none" : causes);
  return causes === "older" ? { ...list, next: { ...list.next, v4: "21" } } : list;
};

const SUPPORTED = ["v3-1", "v3-2", "v3-3"];
const GIFTS = SUPPORTED.map(route => ({ route, asset: "USDC" as const, units: "50000000", at: "2026-12-01T03:00:00.000Z" }));
const GIVEN = SUPPORTED.map(route => ({ route, title: `Supported cause ${route}`, coverSrc: null, organizer: { wallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", handle: "ruangpeduli" } }));

export default function PreviewYourCauses({ causes, card }: { causes: string; card?: string }) {
  const web = useWebView(), webLayout = useWebLayoutShown(), { locale } = useT(), c = youCopyFor(locale);
  const [counts, setCounts] = useState(() => {
    const [followers = null, following = null] = (card ?? "").split(",").map(value => /^\d+$/.test(value) ? Number(value) : null);
    return { followers, following };
  });
  const [owned, setOwned] = useState(() => sample(causes));
  return <div className={styles.screen} data-web-wide={web ? "" : undefined} data-web-you={web ? "" : undefined}>
    {/* The page's own header row (YouHeader.tsx), which keeps the web menu off the columns. */}
    {card ? <header /> : null}
    <WebColumn className={styles.webSide}>{card ? <section className={`${styles.profile} ${you.compact}`} data-profile-state="ready">
      <span className={`${styles.profileMain} ${you.main}`}><span className={styles.profileAvatarPlaceholder} aria-hidden="true" />
        <span className={`${styles.profileCopy} ${you.copy}`}><span className={styles.profileName}>@neet</span>
          <span className={you.meta} data-testid="you-meta"><span className={styles.walletCopy}><span>GD5E…LSJG</span><RiFileCopyLine size={14} aria-hidden="true" /></span>
            <span className={`${styles.profileSub} ${you.joined}`}>{c("Joined {date}", { date: new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(Date.UTC(2026, 10, 15)) })}</span></span></span></span>
      <YouProfileExtras ownerId="qa-owner" handle="neet" {...counts} supported={SUPPORTED.length} locale={locale} c={c}
        onTotal={(kind, total) => setCounts(value => ({ ...value, [kind]: total }))} onSupported={() => showSupportedTab(webLayout)} onShare={() => {}} />
    </section> : <section data-profile-state="ready" style={{ height: 200, borderRadius: 24, background: "var(--sl-surface-alt)" }} />}</WebColumn>
    <WebColumn className={styles.webMain}>
      <YouTabs gifts={card ? GIFTS : []} tabs={{ ok: true, causes: card ? GIVEN : [], news: [], saved: [] }} owned={owned} launched={causes === "older" ? 1 : owned.causes.length} onOwned={setOwned}
        ownerId={null} shown={[]} onShown={() => {}} toast={() => {}} locale={locale} c={c} />
    </WebColumn>
  </div>;
}
