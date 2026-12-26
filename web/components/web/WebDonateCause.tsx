"use client";

import type { ReactNode } from "react";
import MediaImg from "@/components/ui/MediaImg";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import source from "@/components/cause/CauseSource.module.css";
import { causeGoalMetStillOpen, causeRaisedUnits } from "@/lib/cause-deployment";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeV2ProgressPercent, causeV2Reach } from "@/lib/cause-v2-view";
import { categorySlug } from "@/lib/donate-catalog";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { formatUsdcList } from "@/lib/usdc-money";
import styles from "./WebDonateCause.module.css";

/** The photo side on its own, or the blue Tip and Send have when the cause has no photo. `loading`: nothing is known yet. */
export function WebDonatePhoto({ cover, loading = false, label, children }: { cover: string | null; loading?: boolean; label?: string; children?: ReactNode }) {
  return <aside className={`${styles.panel} ${loading && !cover ? "sl-skel" : ""}`} data-web-only="" data-photo={cover ? "" : undefined} aria-label={label}
    aria-hidden={label ? undefined : true} data-testid="web-donate-cause">
    {/* Lazy: the web version's Donate popup hydrates this same screen in a narrow frame, where the side never shows. */}
    {cover && <MediaImg src={cover} alt="" sizes="(min-width: 1024px) 60vw, 1px" minWidth={828} loading="lazy" decoding="async" />}
    {children}
  </aside>;
}

/**
 * The web version's Donate on a computer (Ariq, 22 Dec 2026: "Dua sisi dengan foto"): the cause a guest came back to after
 * signing in, beside the form, as Send and Tip have their card. Its photo, category, title, place and figures, read with
 * the page. Shown only on a computer with the web version (data-web-only); a phone and the Donate popup never mount it.
 */
export default function WebDonateCause({ routeId, campaign, cover, place, usdc, now, open }: {
  routeId: string; campaign: CauseV2Campaign; cover: string | null; place?: string; usdc: boolean; now: string;
  /** This screen takes a gift now. The panel also stands beside "This cause has ended", paused, held and archived. */ open: boolean;
}) {
  const t = useCauseCopy();
  // The cause page's own figures ("285.12 USDC"), exact for a USDC cause; an XLM cause reads in the XLM it holds.
  const money = (units: string) => usdc ? `${formatUsdcList(units).replace("$", "")} USDC` : `${formatXlmDisplay(units)} XLM`;
  const share = causeV2ProgressPercent(campaign);
  const { donors, daysLeft } = causeV2Reach(campaign, now);
  const hasGoal = BigInt(campaign.goal) > 0n;
  const raised = money(causeRaisedUnits(campaign));
  const facts = [
    hasGoal ? t("{raised} raised of {goal}", { raised, goal: money(campaign.goal) }) : t("{amount} raised", { amount: raised }),
    open && causeGoalMetStillOpen({ ...campaign, id: routeId }) ? t("The goal is reached, and you can still give.") : "",
    donors > 0 ? donors === 1 ? t("1 donor") : t("{n} donors", { n: donors.toLocaleString("en-US") }) : t("No donors yet"),
    daysLeft ? daysLeft === 1 ? t("1 day left") : t("{n} days left", { n: daysLeft }) : "",
  ].filter(Boolean).join(" · ");
  return <WebDonatePhoto cover={cover} label={campaign.title}>
    <div className={styles.stage}>
      <span className={`${source.badge} ${source.cat}`} data-cat={categorySlug(campaign.category)}>{t.text(campaign.category)}</span>
      <h2>{campaign.title}</h2>
      {place && <p>{place}</p>}
      {hasGoal && <span className={styles.bar} role="img" aria-label={t("{n}% of goal", { n: share })}><i style={{ width: `${share}%` }} /></span>}
      <p className={styles.facts}>{facts}</p>
    </div>
  </WebDonatePhoto>;
}
