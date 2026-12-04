"use client";

import Link from "next/link";
import { RiImageLine, RiUser3Line } from "@remixicon/react";
import type { CSSProperties } from "react";
import { useMemo } from "react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { homeCauseHref, homeTickerCauses, type HomeCause, type HomeRecentDonations } from "@/lib/home-campaigns";
import { validateMarketPrices } from "@/lib/market-prices";
import { causeTickerAmount } from "@/lib/ui/cause-amounts";
import styles from "./HomeDonationTicker.module.css";

/** Prototype `initials`: the first letters of a handle's words, at most two ("@jamal_r" → "JR"). */
function initials(handle: string) {
  const words = handle.split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

/**
 * Home's LIVE strip, the prototype's `LiveTicker` (Home layout C, `photos`): "Live" pinned at the left, then the
 * donations sliding past from right to left, each "<face> @name gave $5 to <cause photo> <cause title>", and a tap
 * opens that cause. The causes are Home's open ones in Home's order, eight at most, two donations each, newest first;
 * with none the strip is left out. A donor reads "Anonymous" with the person mark unless they opted in to show their
 * @username (then their initials on the grey circle: the opt-in covers the name only, not a photo). The list is drawn
 * twice and slides by half its width, so the loop has no seam; the copy is hidden from screen readers and the keyboard.
 */
export default function HomeDonationTicker({ causes, donations }: {
  causes: readonly HomeCause[];
  /** The confirmed Cause v2 donations, read after Home's own data (`readHomeRecentDonations`). */
  donations?: HomeRecentDonations | null;
}) {
  const { locale } = useT();
  const { prices: marketPrices } = useMarketPrices();
  const prices = useMemo(() => {
    const checked = validateMarketPrices(marketPrices);
    return checked.status === "unavailable" ? null : checked;
  }, [marketPrices]);
  const copy = (phrase: string) => homeCopy(locale, phrase);
  const items = homeTickerCauses(causes).flatMap(cause => (donations?.get(cause.id) ?? cause.recentDonors ?? []).slice(0, 2)
    .map(donation => ({ cause, donation, handle: donation.display.kind === "public_handle" ? donation.display.handle : null,
      amount: causeTickerAmount(donation.amountStroops, prices) })));
  if (!items.length) return null;

  const style = { "--live-time": `${Math.max(12, items.length * 4)}s` } as CSSProperties;
  return <div className={styles.row} role="group" aria-label={copy("Live donations")} data-live-ticker="" data-testid="home-donation-ticker">
    <span className={styles.tag} aria-hidden="true">
      <span className={styles.dot} />
      <span className={styles.word}>{copy("Live")}</span>
    </span>
    <div className={styles.window}>
      <div className={styles.track} style={style}>
        {[...items, ...items].map(({ cause, donation, handle, amount }, index) => {
          const repeat = index >= items.length;
          return <Link prefetch={false} key={`${cause.id}:${donation.id}:${index}`} className={styles.item} href={homeCauseHref(cause.id)}
            aria-hidden={repeat || undefined} tabIndex={repeat ? -1 : undefined} data-testid={repeat ? undefined : "home-donation-ticker-item"}>
            <span className={styles.face} aria-hidden="true">{handle ? initials(handle) : <RiUser3Line size={16} />}</span>
            <b>{handle ? `@${handle}` : copy("Anonymous")}</b>
            <span>{copy("gave")} {amount.text}{amount.estimate && <span className="sr-only">, {copy("market estimate")},</span>} {copy("to")}</span>
            {cause.coverSrc
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={cause.coverSrc} alt="" className={styles.thumb} width={46} height={32} decoding="async" />
              : <span className={`${styles.thumb} ${styles.thumbEmpty}`}><RiImageLine size={12} aria-hidden="true" /></span>}
            <span>{cause.title}</span>
          </Link>;
        })}
      </div>
    </div>
  </div>;
}
