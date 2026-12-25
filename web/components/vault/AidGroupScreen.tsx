"use client";

import { RiArrowRightUpLine, RiGlobalLine, RiMapPin2Fill, RiMapPin2Line, RiNewspaperLine } from "@remixicon/react";
import { ScreenHeaderBar } from "@/components/ScreenHeaderBar";
import { useT } from "@/components/I18nProvider";
import { useGoBack } from "@/lib/ui/useGoBack";
import { VAULT_HIDDEN, VAULT_HIDDEN_HOME } from "@/lib/vault-key";
import { AID_GROUPS, aidGroupShowcase, googleMapsUrl, showcaseLocale, type AidGroupSlug } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { AidGroupLogo, IllustrationChip, NewsDay } from "./DisasterShowcase";
import cause from "@/components/cause/CauseSource.module.css";
import styles from "./AidGroupScreen.module.css";

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** Board I6 (owner, 13 Dec 2026): a real aid group shown with an illustrated disaster, from its own website's facts.
 *  It is not a Salapi partner and has got nothing from Salapi; the page says so twice. It is one page (owner, 13 Dec
 *  2026; data-one-page, app/globals.css): the map tile gives way first on a short phone, so the address is the link. */
export default function AidGroupScreen({ slug }: { slug: AidGroupSlug }) {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const back = useGoBack(VAULT_HIDDEN ? VAULT_HIDDEN_HOME : "/vault?tab=disasters");
  return <main className={styles.screen} data-one-page="">
    <ScreenHeaderBar title={copy("Aid group")} backLabel={copy("Back")} onBack={back} />
    <AidGroupDetails slug={slug} />
  </main>;
}

/** The group's facts, under the page's header here and in the web Vault's side sheet (components/web/WebVault.tsx). */
export function AidGroupDetails({ slug }: { slug: AidGroupSlug }) {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const group = AID_GROUPS[slug];
  const language = showcaseLocale(locale);
  const shownFor = aidGroupShowcase(slug);
  const disaster = shownFor ? shownFor.showcase.text[language] : null;
  const maps = googleMapsUrl(group.mapsQuery);
  return <>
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
          <a href={group.work.url} target="_blank" rel="noopener noreferrer">{group.work.headline} · <NewsDay day={group.work.date} /><RiArrowRightUpLine size={14} aria-hidden="true" /></a></span></li> : null}
        <li><RiMapPin2Line size={18} aria-hidden="true" /><span><small>{copy("Address")}</small>
          <a href={maps} target="_blank" rel="noopener noreferrer" aria-label={`${group.address ?? group.city} · ${copy("Open in Google Maps")}`}>
            {group.address ?? group.city}<RiArrowRightUpLine size={14} aria-hidden="true" /></a></span></li>
      </ul>
    </section>
    {/* The address is the link for a screen reader and the keyboard; this tile repeats it for a tap while there is room. */}
    <a className={styles.map} href={maps} target="_blank" rel="noopener noreferrer" data-give="" aria-hidden="true" tabIndex={-1}>
      <span className={styles.mapTile}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a 33 KB snapshot from this origin, drawn as is */}
        <img src={`/aid-groups/maps/${slug}.webp`} alt="" width={720} height={225} loading="lazy" decoding="async" />
        <RiMapPin2Fill className={styles.pin} size={26} />
        <small className={styles.credit}>© OpenStreetMap</small>
        <span className={styles.go}>{copy("Open in Google Maps")}<RiArrowRightUpLine size={14} /></span>
      </span>
    </a>
    <section className={`${cause.card} ${styles.got}`}>
      <span><small>{copy("Got from Salapi")}</small><strong>{copy("Nothing: example only")}</strong></span>
      <small>Testnet</small>
    </section>
    <p className={styles.foot}>{VAULT_HIDDEN ? copy("Facts on this page come from the group's own website. Salapi shows the group as an example; it has not invited or paid them.")
      : copy("Facts on this page come from the group's own website. Salapi shows the group so you can picture where the 20% would go; it has not invited or paid them.")}</p>
  </>;
}
