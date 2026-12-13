"use client";

import Link from "next/link";
import { useMemo } from "react";
import { CauseSheet } from "@/components/cause/CauseParts";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import type { CauseCopyKey } from "@/lib/i18n/cause-v42";
import PrototypeFeeStory, { type FeeStorySlide } from "@/components/screens/PrototypeFeeStory";
import source from "@/components/cause/CauseSource.module.css";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";

/** What a donation's info button explains: one of the donor story's slides, or the Disaster Vault sheet. */
export type DonorFeeInfoKey = "organizer" | "platform" | "cause" | "vault";

type Slide = FeeStorySlide & { name: string };

/** Ariq's board "pov donatur", one story in seven slides (prototype `donorStory`); the fifth follows the payout route.
 *  `inStages` undefined (a receipt, which does not carry the cause's payout route) leaves that slide out. */
function donorStory(t: ReturnType<typeof useCauseCopy>, inStages: boolean | undefined): Slide[] {
  const slide = (name: string, title: CauseCopyKey, body: CauseCopyKey) => ({ name, art: `/prototype-fee-story/story-${name}.png`, title: t(title), body: t(body) });
  return [
    slide("work", "Helping takes real work", "The organizer shops, travels, delivers the help and posts proof, often over many days."),
    slide("share", "So they set a small share", "Up to 5%, set before the cause opens and never raised later. It covers their fuel, phone data and time. Some organizers choose 0%."),
    slide("split", "Where your $10 goes", "At least $9.30 reaches the people in need. Up to $0.50 goes to the organizer, $0.10 keeps Salapi going and $0.10 goes to the Disaster Vault."),
    slide("vault", "What's the Disaster Vault?", "A shared emergency fund. Every donation adds 1%, and when a flood, typhoon or earthquake strikes, 20% of the fund goes to two NGOs working on that disaster."),
    ...inStages === undefined ? [] : [inStages
      ? slide("stages", "Paid in stages", "The need is checked before the cause opens. The organizer gets the family's part in stages, each unlocked by receipts for the last. Their own share waits for proof of delivery and your rating.")
      : slide("two-steps", "Paid in two steps", "The need is checked before the cause opens, and the family's part goes straight to them. The organizer's share waits until they prove delivery and donors like you rate it.")],
    slide("refund", "Or your money comes back", "If the organizer can't prove delivery in time, whatever is still held, including their share, comes back to you."),
    slide("helpers", "Fair pay keeps helpers going", "For many organizers, helping is their daily work. A small, visible share lets them support their own families while they help others, and inspires more people to start."),
  ];
}

/** Where each info button opens the donor story (prototype `DONOR_AT`): the organizer at its work, the platform at the
 *  split, the cause at its payout route, or at the split when that route is unknown. */
function storyStart(slides: Slide[], key: Exclude<DonorFeeInfoKey, "vault">, inStages: boolean | undefined) {
  const name = key === "organizer" ? "work" : key === "cause" && inStages !== undefined ? inStages ? "stages" : "two-steps" : "split";
  return Math.max(0, slides.findIndex(slide => slide.name === name));
}

/**
 * The sheets behind a donation's info buttons, on donate Review and on the donation receipt (owner decision, 9 Dec
 * 2026: the receipt's i buttons explain the same things as Review's). `vaultAmount` is this gift's Disaster Vault share.
 */
export default function DonorFeeInfo({ open, onClose, vaultAmount, inStages, vaultLabel, vaultLink = true, escrow = true }: {
  open: DonorFeeInfoKey | null; onClose: () => void; vaultAmount: string; inStages?: boolean;
  /** The Vault row's label where the amount is not one gift's (Create's fee preview: "If the goal is reached"). */
  vaultLabel?: string;
  /** Off where leaving the page would drop unsaved input (Create saves its draft only on Continue). */
  vaultLink?: boolean;
  /** Off where the vault's part is not held in a cause's escrow (a tip moves it at once). */
  escrow?: boolean;
}) {
  const t = useCauseCopy();
  const slides = useMemo(() => donorStory(t, inStages), [t, inStages]);
  const story = open && open !== "vault" ? open : null;
  return <>
    <CauseSheet open={story !== null} onClose={onClose} title={t("Where your donation goes")} bare closeLabel={t("Close")}>
      {story && <PrototypeFeeStory key={story} slides={slides} start={storyStart(slides, story, inStages)} ariaLabel={t("Where your donation goes")} onDone={onClose} />}
    </CauseSheet>
    <CauseSheet open={open === "vault"} onClose={onClose} title={t("Disaster Vault")} closeLabel={t("Close")}>
      <figure className={styles.vaultStory}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's vault drawing */}
        <img src="/prototype-fee-story/illo-vault.png" alt="" /><figcaption>{t("A shared pool for the next disaster.")}</figcaption>
      </figure>
      <p className={source.sheetText}>{t("1% of every donation goes into the Disaster Vault, a shared pool for disaster relief. Every amount in and out is public on Stellar.")}
        {escrow && <>{" "}{t("It stays in this cause's escrow, and can be refunded, until a payout stage is released.")}</>}</p>
      <div className={styles.vaultRows}>
        <div><span>{vaultLabel ?? t("From this donation")}</span><strong>{vaultAmount}</strong></div>
        <div><span>{t("Network")}</span><strong>Stellar Testnet</strong></div>
      </div>
      <div className={source.sheetActions} style={{ marginTop: 12 }}>
        <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={onClose}>{t("Got it")}</button>
        {vaultLink && <Link href="/vault" className={`${source.btn} ${source.btnSecondary}`}>{t("See the vault")}</Link>}
      </div>
    </CauseSheet>
  </>;
}
