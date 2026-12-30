"use client";

import { useRef } from "react";
import { RiArrowRightSLine, RiArrowRightUpLine, RiCloseLine, RiGlobalLine } from "@remixicon/react";
import { ScreenHeaderBar } from "@/components/ScreenHeaderBar";
import { IllustrationChip } from "@/components/vault/DisasterShowcase";
import { causePartnerHost, type CausePartner } from "@/lib/cause-partner";
import { useCauseCopy } from "./useCauseCopy";
import cause from "./CauseSource.module.css";
import aid from "@/components/vault/AidGroupScreen.module.css";
import { noWait } from "@/lib/ui/no-wait";
import styles from "./CausePartner.module.css";

type AidGroupPartner = CausePartner & { cause: string };

/** K7 (Ariq, 20 Dec 2026, board r2-ngo-*): the partner NGO the organizer named in Create, under the organizer. A tap
 *  opens its page in the Vault aid group's layout: full page on a phone, a side sheet on a computer (as the web Vault
 *  opens an aid group). Both are a modal <dialog>, so Esc closes them and the cause page stays put underneath. */
export default function CausePartnerCard({ partner, web }: { partner: AidGroupPartner; web: boolean }) {
  const t = useCauseCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className={styles.card} data-web={web ? "" : undefined} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()} data-testid="cause-partner">
      <PartnerLogo partner={partner} size={web ? 36 : 56} className={styles.logo} />
      <span className={styles.copy}>
        <span className={styles.eyebrow}><small>{t("Partner NGO")}</small>
          {web ? <IllustrationChip copy={t.text} label="Named by the organizer" className={styles.chip} /> : null}</span>
        <strong>{partner.name}</strong>
        {partner.line ? <span className={styles.line}>{partner.line}</span> : null}
        {web ? null : <IllustrationChip copy={t.text} label="Named by the organizer" className={styles.chip} />}
      </span>
      <RiArrowRightSLine size={20} aria-hidden="true" />
    </button>
    <dialog ref={dialog} className={web ? styles.sheet : styles.page} aria-labelledby="cause-partner-name"
      onClick={event => { if (web && event.target === event.currentTarget) close(); }}>
      {web ? <div className={styles.sheetBody}>
        <header>
          <h2>{t("Partner NGO")}</h2>
          <button type="button" aria-label={t("Close")} onClick={close}><RiCloseLine size={20} aria-hidden="true" /></button>
        </header>
        <PartnerDetails partner={partner} />
      </div> : <PartnerAidGroupScreen partner={partner} onBack={close} />}
    </dialog>
  </>;
}

/** K7 (Ariq, 20 Dec 2026): a cause's partner NGO, as its organizer named it, in this page's layout. The cause page opens
 *  it full page on a phone and as a side sheet on a computer (above). It has only what the
 *  organizer wrote: no map, no address and no "Got from" row, and it says Salapi has not checked it. */
function PartnerAidGroupScreen({ partner, onBack }: { partner: AidGroupPartner; onBack: () => void }) {
  const t = useCauseCopy();
  // A <div>: it opens inside the cause page, whose <main> it sits in.
  return <div className={aid.screen}>
    <ScreenHeaderBar title={t("Partner NGO")} backLabel={t("Back")} onBack={onBack} />
    <PartnerDetails partner={partner} />
  </div>;
}

function PartnerLogo({ partner, size, className }: { partner: CausePartner; size: number; className?: string }) {
  // The logo Salapi re-encoded when the organizer picked it; without one, the name's first letter.
  // eslint-disable-next-line @next/next/no-img-element -- a 256 px logo from the cause media bucket, drawn as is
  if (partner.logo) return <img className={className} src={partner.logo} onLoad={noWait} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  return <b className={className} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{partner.name.slice(0, 1).toUpperCase()}</b>;
}

function PartnerDetails({ partner }: { partner: AidGroupPartner }) {
  const t = useCauseCopy();
  return <>
    <section className={aid.head}>
      <PartnerLogo partner={partner} size={64} className={aid.partnerLogo} />
      <span>
        <h2 id="cause-partner-name">{partner.name}</h2>
        <IllustrationChip copy={t.text} label="Named by the organizer" />
        <small className={aid.for}>{t("Partner of the cause: {title}", { title: partner.cause })}</small>
      </span>
    </section>
    {partner.line ? <p className={aid.about}>{partner.line}</p> : null}
    {partner.website ? <section className={`${cause.card} ${aid.details}`} aria-label={t("Website")}>
      <ul>
        <li><RiGlobalLine size={18} aria-hidden="true" /><span><small>{t("Website")}</small>
          <a href={partner.website} target="_blank" rel="noopener noreferrer nofollow">{causePartnerHost(partner.website)}<RiArrowRightUpLine size={14} aria-hidden="true" /></a></span></li>
      </ul>
    </section> : null}
    <p className={aid.foot}>{t("The organizer named this NGO and wrote this page. Salapi has not checked the link between them, and pays the NGO nothing.")}</p>
  </>;
}
