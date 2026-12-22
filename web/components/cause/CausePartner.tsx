"use client";

import { useRef } from "react";
import { RiArrowRightSLine, RiCloseLine } from "@remixicon/react";
import { PartnerAidGroupScreen, PartnerDetails, PartnerLogo, type AidGroupPartner } from "@/components/vault/AidGroupScreen";
import { IllustrationChip } from "@/components/vault/DisasterShowcase";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CausePartner.module.css";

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
