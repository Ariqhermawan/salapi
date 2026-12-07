"use client";

import Link from "next/link";
import { useT } from "./I18nProvider";
import { useCatalogDollarsOnly } from "./XlmDisplayProvider";
import type { CampaignDiscoveryView } from "@/lib/campaign-discovery";
import { campaignDiscoveryCopy } from "@/lib/i18n/revamp-campaign-discovery";
import styles from "./CampaignDiscoveryNav.module.css";

// `examples` is true only where the fictional Circles catalog still renders
// (local preview). Elsewhere the first tab opens the live Cause catalog.
export default function CampaignDiscoveryNav({ view, examples }: { view: CampaignDiscoveryView; examples: boolean }) {
  const { locale } = useT();
  const c = campaignDiscoveryCopy(locale);
  // Once the phase is `default` no list names its XLM (owner decision, 7 Dec 2026); phase only [C8].
  const dollarsOnly = useCatalogDollarsOnly();
  return <div className={styles.discovery}>
    <nav aria-label={c("Cause discovery")} className={styles.modes}>
      {examples
        ? <Link href="/campaigns?mode=examples" aria-current={view === "examples" ? "page" : undefined}>{c("Browse examples")}</Link>
        : <Link href="/causes">{c("Current causes")}</Link>}
      <Link href="/campaigns?mode=testnet" aria-current={view === "testnet" ? "page" : undefined}>{c("Testnet causes")}</Link>
      <Link href="/campaigns?mode=recurring">{c("Recurring causes")}</Link>
    </nav>
    <p>{c(view === "examples" ? "Categories, organizer profiles and updates. Fictional examples, no payments."
      : examples ? "Separate D4 escrow in valueless Testnet XLM. Circles example totals are not contract balances."
        : dollarsOnly ? "Earlier D4 causes on Testnet, with no monetary value. Refunds and releases follow each cause's original terms."
          : "Earlier D4 causes in valueless Testnet XLM. Refunds and releases follow each cause's original terms.")}</p>
  </div>;
}
