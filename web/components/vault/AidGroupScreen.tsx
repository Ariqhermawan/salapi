"use client";

import { RiArrowRightUpLine, RiGlobalLine, RiMapPin2Line, RiNewspaperLine } from "@remixicon/react";
import { ScreenHeaderBar } from "@/components/VaultParts";
import { useT } from "@/components/I18nProvider";
import { useGoBack } from "@/lib/ui/useGoBack";
import { AID_GROUPS, aidGroupShowcase, googleMapsUrl, showcaseLocale, type AidGroupSlug } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { AidGroupLogo, IllustrationChip } from "./DisasterShowcase";
import cause from "@/components/cause/CauseSource.module.css";
import styles from "./AidGroupScreen.module.css";

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** Board I6 (owner, 13 Dec 2026): a real aid group shown with an illustrated disaster, from its own website's facts.
 *  It is not a Salapi partner and has got nothing from Salapi; the page says so twice. */
export default function AidGroupScreen({ slug }: { slug: AidGroupSlug }) {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const back = useGoBack("/vault?tab=disasters");
  const group = AID_GROUPS[slug];
  const language = showcaseLocale(locale);
  const shownFor = aidGroupShowcase(slug);
  const disaster = shownFor ? shownFor.showcase.text[language] : null;
  return <main className={cause.screen}>
    <ScreenHeaderBar title={copy("Aid group")} backLabel={copy("Back")} onBack={back} />
    <section className={styles.head}>
      <AidGroupLogo slug={slug} size={64} />
      <span>
        <h2>{group.name}</h2>
        <IllustrationChip copy={copy} label="Illustration · not a Salapi partner" />
        {shownFor && disaster ? <small className={styles.for}>{copy("For disaster {n} · {name}, {place}").replace("{n}", String(shownFor.number))
          .replace("{name}", disaster.short).replace("{place}", disaster.location)}</small> : null}
      </span>
    </section>
    <p className={styles.about}>{group.about[language]}</p>
    <section className={`${cause.card} ${styles.details}`} aria-label={copy("Details")}>
      <ul>
        <li><RiGlobalLine size={18} aria-hidden="true" /><span><small>{copy("Website")}</small>
          <a href={group.website} target="_blank" rel="noopener noreferrer">{host(group.website)}<RiArrowRightUpLine size={14} aria-hidden="true" /></a></span></li>
        {group.work ? <li><RiNewspaperLine size={18} aria-hidden="true" /><span><small>{copy("Their work on this disaster")}</small>
          <a href={group.work.url} target="_blank" rel="noopener noreferrer">{group.work.headline} · {group.work.date}<RiArrowRightUpLine size={14} aria-hidden="true" /></a></span></li> : null}
        <li><RiMapPin2Line size={18} aria-hidden="true" /><span><small>{copy("Address")}</small><b>{group.address ?? group.city}</b></span></li>
      </ul>
      <a className={styles.map} href={googleMapsUrl(group.mapsQuery)} target="_blank" rel="noopener noreferrer">
        <RiMapPin2Line size={30} aria-hidden="true" />
        <span>{copy("Open in Google Maps")}<RiArrowRightUpLine size={14} aria-hidden="true" /></span>
      </a>
    </section>
    <section className={`${cause.card} ${styles.got}`}>
      <span><small>{copy("Got from Salapi")}</small><strong>{copy("Nothing: example only")}</strong></span>
      <small>Testnet</small>
    </section>
    <p className={styles.foot}>{copy("Facts on this page come from the group's own website. Salapi shows the group so you can picture where the 20% would go; it has not invited or paid them.")}</p>
  </main>;
}
