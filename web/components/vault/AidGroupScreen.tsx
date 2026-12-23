"use client";

import { RiArrowRightUpLine, RiGlobalLine, RiMapPin2Fill, RiMapPin2Line, RiNewspaperLine } from "@remixicon/react";
import { ScreenHeaderBar } from "@/components/VaultParts";
import { useT } from "@/components/I18nProvider";
import { useGoBack } from "@/lib/ui/useGoBack";
import { VAULT_HIDDEN, VAULT_HIDDEN_HOME } from "@/lib/vault-key";
import { AID_GROUPS, aidGroupShowcase, googleMapsUrl, showcaseLocale, type AidGroupSlug } from "@/lib/disaster-showcase";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { AidGroupLogo, IllustrationChip, NewsDay } from "./DisasterShowcase";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import { causePartnerHost, type CausePartner } from "@/lib/cause-partner";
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

/** K7 (Ariq, 20 Dec 2026): a cause's partner NGO, as its organizer named it, in this page's layout. The cause page opens
 *  it full page on a phone and as a side sheet on a computer (components/cause/CausePartner.tsx). It has only what the
 *  organizer wrote: no map, no address and no "Got from" row, and it says Salapi has not checked it. */
export type AidGroupPartner = CausePartner & { cause: string };

export function PartnerAidGroupScreen({ partner, onBack }: { partner: AidGroupPartner; onBack: () => void }) {
  const t = useCauseCopy();
  // A <div>: it opens inside the cause page, whose <main> it sits in.
  return <div className={styles.screen}>
    <ScreenHeaderBar title={t("Partner NGO")} backLabel={t("Back")} onBack={onBack} />
    <PartnerDetails partner={partner} />
  </div>;
}

export function PartnerLogo({ partner, size, className }: { partner: CausePartner; size: number; className?: string }) {
  // The logo Salapi re-encoded when the organizer picked it; without one, the name's first letter.
  // eslint-disable-next-line @next/next/no-img-element -- a 256 px logo from the cause media bucket, drawn as is
  if (partner.logo) return <img className={className} src={partner.logo} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  return <b className={className} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{partner.name.slice(0, 1).toUpperCase()}</b>;
}

export function PartnerDetails({ partner }: { partner: AidGroupPartner }) {
  const t = useCauseCopy();
  return <>
    <section className={styles.head}>
      <PartnerLogo partner={partner} size={64} className={styles.partnerLogo} />
      <span>
        <h2 id="cause-partner-name">{partner.name}</h2>
        <IllustrationChip copy={t.text} label="Named by the organizer" />
        <small className={styles.for}>{t("Partner of the cause: {title}", { title: partner.cause })}</small>
      </span>
    </section>
    {partner.line ? <p className={styles.about}>{partner.line}</p> : null}
    {partner.website ? <section className={`${cause.card} ${styles.details}`} aria-label={t("Website")}>
      <ul>
        <li><RiGlobalLine size={18} aria-hidden="true" /><span><small>{t("Website")}</small>
          <a href={partner.website} target="_blank" rel="noopener noreferrer nofollow">{causePartnerHost(partner.website)}<RiArrowRightUpLine size={14} aria-hidden="true" /></a></span></li>
      </ul>
    </section> : null}
    <p className={styles.foot}>{t("The organizer named this NGO and wrote this page. Salapi has not checked the link between them, and pays the NGO nothing.")}</p>
  </>;
}
