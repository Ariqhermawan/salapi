"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CampaignDonorEntry } from "@/lib/campaign-donor";
import { readPublicCampaignDonors } from "@/lib/ui/public-read";
import { activityStroopsToXlm } from "@/lib/wallet-activity";
import type { Campaign } from "@/lib/campaign";
import { useT } from "@/components/I18nProvider";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { homeDonationFeedReadStatus, homeDonationFeedStatus } from "@/lib/home-donation-feed";
import styles from "./HomeDonationTicker.module.css";

type CampaignRow = Omit<Campaign, "contribution">;
type TickerItem = { key: string; donor: string; amount: string; campaignId: string; title: string; createdAt: number };

const LOCAL_EXAMPLES = [
  { donor: "@jamal_r", amount: "$25", campaignId: "101", createdAt: 4 },
  { donor: "@ana.reyes", amount: "$5", campaignId: "101", createdAt: 3 },
  { donor: "@jamal_r", amount: "$25", campaignId: "102", createdAt: 2 },
  { donor: "@ana.reyes", amount: "$5", campaignId: "102", createdAt: 1 },
];

function fromConfirmedDonation(item: CampaignDonorEntry, campaign: CampaignRow): TickerItem {
  return {
    key: `${campaign.id}:${item.id}`,
    donor: item.anonymous ? "Anonymous" : item.donor?.handle ? `@${item.donor.handle}` : "A donor",
    amount: `${activityStroopsToXlm(item.amountStroops)} XLM`,
    campaignId: campaign.id,
    title: campaign.title,
    createdAt: Date.parse(item.createdAt),
  };
}

export default function HomeDonationTicker({ campaigns, loading, unavailable = false, localPreview = false }: { campaigns: CampaignRow[]; loading: boolean; unavailable?: boolean; localPreview: boolean }) {
  const { locale } = useT();
  const [feed, setFeed] = useState<{ key: string; items: TickerItem[]; status: "empty" | "unavailable" } | null>(null);
  const feedKey = campaigns.slice(0, 8).map(campaign => campaign.id).join(",");
  const previewItems = localPreview
    ? LOCAL_EXAMPLES.flatMap(example => {
      const campaign = campaigns.find(row => row.id === example.campaignId);
      return campaign ? [{ ...example, key: `${example.campaignId}:${example.donor}`, title: campaign.title }] : [];
    })
    : [];
  const currentFeed = feed?.key === feedKey ? feed : null;
  const items = localPreview ? previewItems : currentFeed?.items ?? [];
  const feedState = homeDonationFeedStatus({ loading, unavailable, campaignCount: campaigns.length,
    feedReady: currentFeed !== null, feedUnavailable: currentFeed?.status === "unavailable", localPreview });

  useEffect(() => {
    if (localPreview || loading || unavailable || campaigns.length === 0) return;
    let active = true;
    const current = campaigns.slice(0, 8);
    void Promise.allSettled(current.map(campaign => readPublicCampaignDonors(campaign.id))).then(results => {
      if (!active) return;
      const successfulReads = results.filter(result => result.status === "fulfilled" && result.value.ok).length;
      const donations = results.flatMap((result, index) => {
        if (result.status !== "fulfilled" || !result.value.ok || result.value.campaignId !== current[index].id) return [];
        return result.value.entries.map(entry => fromConfirmedDonation(entry, current[index]));
      });
      donations.sort((a, b) => b.createdAt - a.createdAt);
      setFeed({ key: feedKey, items: donations.slice(0, 12), status: homeDonationFeedReadStatus(successfulReads, current.length) });
    });
    return () => { active = false; };
  }, [campaigns, feedKey, loading, unavailable, localPreview]);

  const track = [...items, ...items];
  return <section className={styles.ticker} aria-label={localPreview ? "Sample donation activity" : "Recent confirmed donations"}>
    <span className={styles.live}>{localPreview ? "SAMPLE" : "LIVE"}</span>
    <div className={styles.viewport}>
      {items.length === 0 ? <span className={styles.empty} role="status">
        {feedState === "loading" ? homeCopy(locale, "Loading recent donations…")
          : feedState === "unavailable" ? homeCopy(locale, "Recent donations unavailable")
            : homeCopy(locale, "No recent confirmed donations")}
      </span> : <div className={styles.track} aria-live="off">
        {track.map((item, index) => <Link
          key={`${item.key}:${index}`}
          className={styles.item}
          href={`/campaigns?id=${encodeURIComponent(item.campaignId)}`}
          tabIndex={index >= items.length ? -1 : undefined}
          aria-hidden={index >= items.length || undefined}
        >
          <strong>{item.donor}</strong><span>gave</span><strong>{item.amount}</strong><span>to</span><span>{item.title}</span>
        </Link>)}
      </div>}
    </div>
  </section>;
}
