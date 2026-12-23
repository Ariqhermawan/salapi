"use client";

// Thank you after a tip (owner pick, POV 7 board G4, 13 Dec 2026): the donation's Thank you template (badge, gift card,
// Stellar link, doodle, Share and Done), worded for a tip. A USDC tip goes through the tip router (owner decision, 13 Dec
// 2026): the organizer's 98% and the Disaster Vault's column, as on the donation's card. An XLM tip went whole.

/** The Disaster Vault's piggy bank, as on the donation's Thank you (CauseV2DonationScreen). */
const VAULT_PIG = "/prototype-ui/disaster-vault-funded-288.webp";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { RiShareLine } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import ThanksBadge from "@/components/cause/ThanksBadge";
import { useAppFrame } from "@/components/cause/CauseParts";
import type { OrganizerTipCopy } from "@/lib/i18n/organizer-tip";
import source from "@/components/cause/CauseSource.module.css";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";

/** `text` with `amount` in the gift card's chip. */
function withChip(text: string, amount: string) {
  const at = text.indexOf(amount);
  return at < 0 ? text : <>{text.slice(0, at)}<span className={styles.giftChip}>{amount}</span>{text.slice(at + amount.length)}</>;
}

export default function TipThanks({ c, handle, mine, myPhoto, organizerPhoto, amount, organizerGets = null, anonymous, listed, link, onShare, onDone, children }: {
  c: OrganizerTipCopy; handle: string;
  /** The tipper's own @username and photo (their screen thanks them by name even when the tip is Anonymous to others). */
  mine: string | null; myPhoto: string | null; organizerPhoto: string | null;
  /** "$5.00", or null for a tip confirmed by "Check submitted tip", whose amount this tab never saw. */
  amount: string | null; anonymous: boolean;
  /** Through the tip router: the organizer's 98% ("$4.90"); null for a tip that went whole. */
  organizerGets?: string | null;
  /** Whether the tip is on the organizer's profile list (organizer_tips) yet. */
  listed: boolean; link: string; onShare: (() => void) | null; onDone: () => void; children?: ReactNode;
}) {
  const frame = useAppFrame();
  const thankYou = c("Thank you, @{name}", { name: "\u0000" }).split("@\u0000");
  const shownName = mine && !anonymous ? `@${mine}` : null;
  return <div className={`${styles.screen} ${styles.successScreen}`} data-tip-screen="done">
    <section className={styles.success} data-testid="tip-thanks">
      <ThanksBadge />
      <h2>{mine ? <>{thankYou[0]}<span className={styles.thanksName}>@{mine}</span>{thankYou[1]}</> : c("Thank you")}</h2>
      <p>{listed ? c("Your tip helps @{handle} keep running causes and posting proof.", { handle })
        : c("Thank you. It moved on Stellar; the profile list could not be updated yet.")}</p>
      <figure className={styles.gift}>
        <div className={styles.giftPhoto} data-bare="" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
          <span className={styles.giftBrand}><img src="/salapi-mark-prototype.svg" alt="" width={24} height={24} />Salapi</span>
          {shownName && <span className={styles.giftAvatar}><AccountAvatar name={mine!} photoUrl={myPhoto} size={40} alt="" /></span>}
        </div>
        <figcaption className={styles.giftBody}>
          <p className={styles.giftName}>{shownName ?? c("Anonymous")}</p>
          {amount && <p className={styles.giftAmount}>{withChip(c("tipped {amount}", { amount }), amount)}</p>}
          <p className={styles.giftTitle}>{c("to @{handle} as a thank-you", { handle })}</p>
          <div className={styles.giftFoot}>
            <div><small>{organizerGets ? c("Organizer · 98%") : c("Organizer · 100%")}</small><span><AccountAvatar name={handle} photoUrl={organizerPhoto} size={28} alt="" />
              <b>{organizerGets ? c("Gets {amount}", { amount: organizerGets }) : amount ? c("Gets {amount}", { amount }) : `@${handle}`}</b></span></div>
            {organizerGets && <div><small>{c("Disaster relief")}</small><span><i aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element -- the vault's own drawing, as on Home */}
              <img src={VAULT_PIG} alt="" width={42} height={28} /></i><b>{c("Gets 1% of this tip")}</b></span></div>}
          </div>
        </figcaption>
      </figure>
      <a className={styles.txLink} href={link} target="_blank" rel="noopener noreferrer">{c("View transaction on Stellar")}</a>
      {/* Two people passing a heart (Gemini doodle, owner pick 13 Dec 2026), centred in the room between the link and the bar. */}
      <div className={styles.successDoodle} aria-hidden="true" data-give="">
        {/* eslint-disable-next-line @next/next/no-img-element -- light art */}
        <img className={styles.lightArt} src="/prototype-causes/doodle-tip-thanks.png" alt="" width={480} height={565} loading="lazy" />
        {/* eslint-disable-next-line @next/next/no-img-element -- dark art */}
        <img className={styles.darkArt} src="/prototype-causes/doodle-tip-thanks-dark.png" alt="" width={480} height={565} loading="lazy" />
      </div>
    </section>
    {frame && createPortal(<div className={source.ctaBar} data-solo="">
      {onShare && <button type="button" className={`${source.btn} ${source.btnSecondary}`} onClick={onShare}>
        <RiShareLine size={18} aria-hidden="true" /> {c("Share")}</button>}
      <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="tip-done" onClick={onDone}>{c("Done")}</button>
    </div>, frame)}
    {children}
  </div>;
}
