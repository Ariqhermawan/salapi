"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { RiArrowRightSLine, RiFireFill, RiSmartphoneLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import MediaImg from "@/components/ui/MediaImg";
import VaultPiggyScene from "@/components/vault/VaultPiggyScene";
import WebQuickDonate from "@/components/web/WebQuickDonate";
import { homeCausePickLists, homeCauseHref, homeCauseProgress, type HomeCause } from "@/lib/home-campaigns";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { validateMarketPrices } from "@/lib/market-prices";
import { lastFeaturedDisaster, readFeaturedDisaster } from "@/lib/featured-disaster";
import { disasterShowcase } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { entryCopy } from "@/lib/i18n/home-entry";
import { webCopy } from "@/lib/i18n/web-version";
import styles from "./WebHome.module.css";

/** How many causes "This week on Salapi" lists under the lead (canvas board C-Home: two columns of three). */
const WEEK_ROWS = 6;

/** The lead cause, then the week's list: Trending first, then the rest of the open causes in Home's own order. */
export function webHomeCauses(causes: HomeCause[], now: string): { lead: HomeCause | null; week: HomeCause[]; trending: ReadonlySet<string> } {
  const ranked = homeCausePickLists(causes, now);
  const order = [...ranked.trending, ...ranked.almost, ...ranked.new, ...causes];
  const unique = order.filter((cause, index) => order.findIndex(other => other.id === cause.id) === index);
  return { lead: unique[0] ?? null, week: unique.slice(1, 1 + WEEK_ROWS), trending: new Set(ranked.trending.map(cause => cause.id)) };
}

/** The first running disaster that has news (lib/disaster-showcase.ts), for the card under the Vault (board C-Home):
 *  undefined while the vault's cause line or the disasters are read, null when none is illustrated or the read failed. */
function useDisasterNews(causeKey: "v2" | "v3" | null) {
  const [answer, setAnswer] = useState(() => causeKey ? lastFeaturedDisaster(causeKey) : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!causeKey) return;
    const request = new AbortController();
    void readFeaturedDisaster(causeKey, request.signal).then(result => {
      if (request.signal.aborted) return;
      if (result.ok) setAnswer(result);
      else setFailed(true);
    });
    return () => request.abort();
  }, [causeKey]);
  if (!causeKey || (!answer && !failed)) return undefined;
  for (const disaster of answer?.disasters ?? []) {
    const showcase = disasterShowcase({ routeId: `${causeKey}-${disaster.id}` }, disaster.title);
    if (showcase) return { showcase, href: `/cause/${causeKey}-${disaster.id}` };
  }
  return null;
}

/** Only a Cause v2/v3 donates in the app's own flow (the frame Quick donate shows); an earlier cause opens its page. */
const quick = (cause: HomeCause) => /^v[23]-/.test(cause.id);

/**
 * Home's own parts in the web version (owner decision 16 Dec 2026, canvas board C-Home): the lead cause, the Disaster
 * Vault with its moving piggy, the week's causes and the way back to the phone version. Home draws them inside its own
 * box (PrototypeHomeScreen `web`), beside its wallet card, actions and LIVE strip; CSS shows them on a computer only.
 * A cause opens Quick donate, a popup over Home, never the cause's page.
 */
export default function WebHome({ causes, now, vault, causeKey }: { causes: HomeCause[]; now: string; vault: ReactNode;
  /** The Vault's cause line, from its asset (USDC: Cause v3); null while the Vault is read. */
  causeKey: "v2" | "v3" | null }) {
  const { locale } = useT();
  const news = useDisasterNews(causeKey);
  const vaultCopy = disasterVaultCopy(locale);
  const { prices } = useMarketPrices();
  const checked = validateMarketPrices(prices);
  const dollarsOnly = useCatalogDollarsOnly();
  const [open, setOpen] = useState<HomeCause | null>(null);
  const { lead, week, trending } = webHomeCauses(causes, now);
  const amounts = (cause: HomeCause) => causePeekAmounts(cause, checked.status === "unavailable" ? null : checked, dollarsOnly);
  const raisedLine = (cause: HomeCause) => {
    const figures = amounts(cause);
    const raised = figures.unit === "XLM" ? `${figures.raised} XLM` : figures.raised;
    const goal = figures.unit === "XLM" ? `${figures.goal} XLM` : figures.goal;
    return raised && goal ? `${entryCopy(locale, "{amount} raised", { amount: raised })} · ${entryCopy(locale, "Goal {amount}", { amount: goal })}` : null;
  };
  const daysLine = (cause: HomeCause) => {
    const days = causeDaysLeft(cause.fundingDeadline, now);
    return days < 1 ? webCopy(locale, "Ends today") : webCopy(locale, "{n} days left", { n: days });
  };
  const opener = (cause: HomeCause) => quick(cause) ? { onClick: () => setOpen(cause) } : null;

  return <>
    {lead ? <section className={styles.lead} data-web-only aria-label={lead.title}>
      {lead.coverSrc ? <MediaImg src={lead.coverSrc} alt="" sizes="760px" minWidth={828} className={styles.leadPhoto} /> : null}
      <span className={styles.leadShade} aria-hidden="true" />
      <div className={styles.leadCopy}>
        <p className={styles.chips}>
          {trending.has(lead.id) ? <span className={styles.chipTrend}><RiFireFill size={14} aria-hidden="true" />{homeCopy(locale, "Trending")}</span> : null}
          <span className={styles.chipCat}>{homeCopy(locale, lead.category)}</span>
        </p>
        <h2>{lead.title}</h2>
        <p className={styles.leadBy}>{[lead.organizer?.handle ? `@${lead.organizer.handle}` : null, lead.organizer?.place || null].filter(Boolean).join(" · ")}</p>
        <div className={styles.leadMoney}>
          <span className={styles.bar} role="img" aria-label={webCopy(locale, "{n}% of goal", { n: homeCauseProgress(lead) })}><i style={{ width: `${Math.min(100, homeCauseProgress(lead))}%` }} /></span>
          <span>{raisedLine(lead)} · {daysLine(lead)}</span>
        </div>
        <div className={styles.leadActions}>
          <Link href={homeCauseHref(lead.id)} className={styles.ghost} data-full-story>{webCopy(locale, "Read story")}</Link>
          {quick(lead) ? <button type="button" className={styles.primary} aria-haspopup="dialog" onClick={() => setOpen(lead)} data-testid="web-lead-donate">
            {entryCopy(locale, "Donate")}<RiArrowRightSLine size={20} aria-hidden="true" />
          </button> : <Link href={homeCauseHref(lead.id)} className={styles.primary}>{entryCopy(locale, "Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>}
        </div>
      </div>
    </section> : null}

    {/* With no news to show, the Vault takes the news card's place too, so the column under the wallet is not left empty. */}
    <Link href="/vault" className={`${styles.vault}${news === null ? ` ${styles.vaultFill}` : ""}`} data-web-only data-web-wide>
      <span className={styles.vaultCopy}>
        <strong>{homeCopy(locale, "Disaster Vault")}</strong>
        <span><span className={styles.vaultValue}>{vault}</span><small>{webCopy(locale, "Shared pool · Testnet USDC")}</small></span>
      </span>
      <VaultPiggyScene funded className={` ${styles.vaultPig}`} />
    </Link>

    {news ? <Link href={news.href} className={styles.news} data-web-only data-testid="web-home-news">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={news.showcase.photos[0]?.src ?? news.showcase.video.poster} alt="" width={128} height={96} loading="lazy" />
      <span>
        <small>{vaultCopy("In the news")} · {news.showcase.news[0].outlet} · {news.showcase.news[0].date}</small>
        <b>{news.showcase.news[0].headline}</b>
        <span>{vaultCopy("Donate straight to this disaster")}<RiArrowRightSLine size={16} aria-hidden="true" /></span>
      </span>
    </Link> : news === undefined ? <span className={`${styles.news} ${styles.newsWait} sl-skel`} data-web-only aria-hidden="true" /> : null}

    {week.length > 0 ? <section className={styles.week} data-web-only aria-labelledby="web-week-title">
      <div className={styles.weekHead}>
        <h2 id="web-week-title">{webCopy(locale, "This week on Salapi")}</h2>
        <Link href="/causes">{homeCopy(locale, "See all")}</Link>
      </div>
      <ol className={styles.weekList}>
        {week.map((cause, index) => {
          const progress = homeCauseProgress(cause);
          const body = <>
            <span className={styles.rank} aria-hidden="true">{String(index + 2).padStart(2, "0")}</span>
            <span className={styles.thumb}>{cause.coverSrc ? <MediaImg src={cause.coverSrc} alt="" sizes="112px" minWidth={128} /> : null}</span>
            <span className={styles.rowCopy}>
              <strong>{cause.title}</strong>
              <small>{[cause.organizer?.handle ? `@${cause.organizer.handle}` : null, homeCopy(locale, cause.category)].filter(Boolean).join(" · ")}</small>
              <span className={styles.rowBar}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, progress)}%` }} /></span><b>{progress}%</b></span>
            </span>
          </>;
          const action = opener(cause);
          return <li key={cause.id}>
            {action ? <button type="button" className={styles.row} aria-haspopup="dialog" aria-label={`${webCopy(locale, "Quick donate")}: ${cause.title}`} {...action} data-testid="web-week-row">{body}</button>
              : <Link href={homeCauseHref(cause.id)} className={styles.row}>{body}</Link>}
          </li>;
        })}
      </ol>
    </section> : null}

    <a href="/web?version=phone" className={styles.phoneSwitch} data-web-only data-testid="web-phone-version">
      <RiSmartphoneLine size={18} aria-hidden="true" />{webCopy(locale, "Phone version")}
    </a>

    {open ? <WebQuickDonate key={open.id} cause={open} onClose={() => setOpen(null)} /> : null}
  </>;
}
