"use client";

import Link from "next/link";
import { RiImageLine } from "@remixicon/react";
import type { CSSProperties } from "react";
import { useT } from "@/components/I18nProvider";
import { formatStroops } from "@/lib/format-stroops";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { homeCauseHref } from "@/lib/home-campaigns";
import type { HomeCause } from "@/lib/home-campaigns";
import styles from "./HomeDonationTicker.module.css";

export default function HomeDonationTicker({ causes }: { causes: readonly HomeCause[] }) {
  const { locale } = useT();
  const copy = (phrase: string) => homeCopy(locale, phrase);
  const recent = causes.slice(0, 8).flatMap(cause => (cause.recentDonors ?? []).map(donation => ({ cause, donation })));
  if (!recent.length) return null;

  return <section className={styles.ticker} aria-label={copy("Live donations")}>
    <span className={styles.live}>{copy("Live")}</span>
    <div className={styles.viewport}>
      <div className={styles.track} aria-live="off" style={{ "--ticker-duration": `${Math.max(12, recent.length * 4)}s` } as CSSProperties}>
        {[...recent, ...recent].map(({ cause, donation }, index) => <Link key={`${cause.id}:${donation.id}:${index}`} className={styles.item}
          href={homeCauseHref(cause.id)} tabIndex={index >= recent.length ? -1 : undefined} aria-hidden={index >= recent.length || undefined}>
          {cause.coverSrc
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={cause.coverSrc} alt="" width="24" height="24" />
            : <RiImageLine size={24} aria-hidden="true" />}
          <span><strong>{donation.display.kind === "public_handle" ? `@${donation.display.handle}` : copy("Anonymous")}</strong>
            {" "}{copy("gave")}{` ${formatStroops(donation.amountStroops)} Testnet XLM `}{copy("to")} {cause.title}
          </span>
        </Link>)}
      </div>
    </div>
  </section>;
}
