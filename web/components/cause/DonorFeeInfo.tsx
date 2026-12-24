"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CauseSheet } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { feeStoryCopy, type FeeStoryPhrase } from "@/lib/i18n/fee-stories";
import type { CauseV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import PrototypeFeeStory, { type FeeStorySlide } from "@/components/screens/PrototypeFeeStory";
import source from "@/components/cause/CauseSource.module.css";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";

/** What a donation's info button explains: its fee row's own story, or the sheet on its 1% for disaster relief. */
export type DonorFeeInfoKey = "organizer" | "platform" | "cause" | "vault";
type StoryKey = Exclude<DonorFeeInfoKey, "vault">;

/** One doodle story per fee row (owner decision, 19-20 Dec 2026, canvas "Donate fee stories"), each from its first
 *  slide. The cause's second slide follows the payout route; `inStages` undefined (a receipt, which does not carry the
 *  route) reads the wording true of both. Doodles: public/prototype-fee-story (the new ones from Gemini, 19 Dec).
 *  `v5` (a Cause v5) tells its own rules: one Salapi fee of 2%, fee and tip wait for photos, the tip is in the same
 *  payment, no refund slide. */
function feeStory(key: StoryKey, f: (phrase: FeeStoryPhrase) => string, t: ReturnType<typeof useCauseCopy>, inStages: boolean | undefined, v5?: CauseV5GiveCopy) {
  const slide = (art: string, title: string, body: string): FeeStorySlide => ({ art: `/prototype-fee-story/story-${art}.png`, title, body });
  if (key === "organizer") return { title: f("Why an organizer fee?"), slides: [
    slide("work", f("Helping is real work"), f("Before your gift becomes help, someone shops, packs, rides and hands it over, often after their own day's work.")),
    slide("share", f("A small share for a big effort"), v5 ? v5("The organizer set their share, at most 5%, before this cause opened, and it can never go up. It stays locked until they post photos of what the money bought.") : f("It took initiative to start this cause. Then come the hours on the road, the late nights, the fuel, the phone data and the energy they could have spent on their own family. The organizer set their share for all of it, at most 5%, before this cause opened, and it can never go up.")),
    slide("tip", f("Want to thank them more?"), v5 ? v5("An extra tip is your own thank-you, on top of your donation. It's optional and goes in the same payment: 2% keeps Salapi running, and the organizer gets the other 98% after posting photos of what the money bought.") : f("An extra tip is your own thank-you, on top of your donation. It's optional and sent as its own payment: they receive 98%, 1% goes to disaster relief and 1% keeps Salapi running.")),
    slide("inspire", f("One organizer inspires the next"), f("A fair share turns helping into work people can live on. When others see that, they start causes too, and every new organizer on Salapi means more families get help.")),
  ] };
  if (key === "platform") return { title: f("Why a platform fee?"), slides: [
    slide("team", v5 ? v5("2% keeps Salapi going") : f("1% keeps Salapi going"), f("It pays the developers and the team who build Salapi, so they can look after their own families too, and keeps the servers running so every cause stays online.")),
    slide("network-fee", f("We pay the network fee for you"), f("Every transfer on Stellar has a small network fee. Salapi pays it, so your whole gift moves, even if you hold no XLM.")),
    slide("open-books", f("Nothing hidden"), v5 ? v5("2% is all Salapi takes from your donation, and you see it before you donate. Every amount is public on Stellar.") : f("1% is all Salapi takes from your donation, and you see it before you donate. Every amount is public on Stellar.")),
  ] };
  const route = inStages === undefined ? f("It becomes what the cause needs, like books, meals or medicine, and reaches the people waiting.")
    : inStages ? f("The organizer gets it in stages, each one unlocked by receipts for the last, and turns it into what the cause needs, like books, meals or medicine.")
      : f("The family's part goes straight to them. The organizer's share waits until they prove the help arrived and donors like you rate it.");
  const slides = [
    slide("split", f("Most of it is for the cause"), v5 ? v5("After the organizer's share and 2% for Salapi, the rest of your donation is for this cause. It's recorded on Stellar, where anyone can check it.") : f("After the organizer's share, 1% for Salapi and 1% for disaster relief, the rest of your donation is for this cause. It's recorded on Stellar, where anyone can check it.")),
    slide("delivered", f("Turned into real help"), route),
    slide("difference", f("See what your gift became"), f("Proof and updates are posted on the cause page, so you can see the difference you made.")),
    slide("refund", t("Or your money comes back"), t("If the organizer can't prove delivery in time, whatever is still held, including their share, comes back to you.")),
  ];
  if (v5) {
    slides[0] = { ...slides[0], art: "/prototype-fee-story/story-split-v5.png" };
    slides[2] = { ...slides[2], body: v5("Photos of what the money bought are posted on the cause page, so you can see the difference you made.") };
    slides[3] = { art: "/prototype-fee-story/story-open-books.png", title: v5("Every withdrawal is public"),
      body: v5("Your donation waits in the cause until the organizer withdraws it. Each withdrawal is on Stellar, with a note saying what it is for.") };
  }
  return { title: t("Where your donation goes"), slides };
}

/**
 * The sheets behind a donation's info buttons, on donate Review and on the donation receipt (owner decision, 9 Dec
 * 2026: the receipt's i buttons explain the same things as Review's). `vaultAmount` is this gift's disaster relief share. The
 * sheet names and links the Disaster Vault only while it is open to everyone (lib/vault-key.ts VAULT_HIDDEN).
 */
export default function DonorFeeInfo({ open, onClose, vaultAmount, inStages, vaultLabel, vaultLink = true, escrow = true, v5 }: {
  open: DonorFeeInfoKey | null; onClose: () => void; vaultAmount: string; inStages?: boolean;
  /** The Vault row's label where the amount is not one gift's (Create's fee preview: "If the goal is reached"). */
  vaultLabel?: string;
  /** Off where leaving the page would drop unsaved input (Create saves its draft only on Continue). */
  vaultLink?: boolean;
  /** Off where the vault's part is not held in a cause's escrow (a tip moves it at once). */
  escrow?: boolean;
  /** A Cause v5's own words (lib/i18n/cause-v5-give.ts); left out for every other cause. */
  v5?: CauseV5GiveCopy;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  // The sheet keeps the last story while it slides shut, so closing never flashes another story's title.
  const [shown, setShown] = useState<StoryKey>("organizer");
  if (open && open !== "vault" && open !== shown) setShown(open);
  const story = useMemo(() => feeStory(shown, feeStoryCopy(locale), t, inStages, v5), [shown, locale, t, inStages, v5]);
  const isStoryOpen = !!open && open !== "vault";
  return <>
    <CauseSheet open={isStoryOpen} onClose={onClose} title={story.title} bare closeLabel={t("Close")}>
      {isStoryOpen && <PrototypeFeeStory key={shown} slides={story.slides} ariaLabel={story.title} onDone={onClose} />}
    </CauseSheet>
    <CauseSheet open={open === "vault"} onClose={onClose} title={t("Disaster relief")} closeLabel={t("Close")}>
      <figure className={styles.vaultStory}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's vault drawing */}
        <img src="/prototype-fee-story/illo-vault.png" alt="" /><figcaption>{t("A shared pool for the next disaster.")}</figcaption>
      </figure>
      <p className={source.sheetText}>{t("1% of every donation goes into a shared fund for disaster relief. Every amount in and out is public on Stellar.")}
        {escrow && <>{" "}{t("It stays in this cause's escrow, and can be refunded, until a payout stage is released.")}</>}</p>
      <div className={styles.vaultRows}>
        <div><span>{vaultLabel ?? t("From this donation")}</span><strong>{vaultAmount}</strong></div>
        <div><span>{t("Network")}</span><strong>Stellar Testnet</strong></div>
      </div>
      <div className={source.sheetActions} style={{ marginTop: 12 }}>
        <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={onClose}>{t("Got it")}</button>
        {vaultLink && !VAULT_HIDDEN && <Link href="/vault" className={`${source.btn} ${source.btnSecondary}`}>{t("See the vault")}</Link>}
      </div>
    </CauseSheet>
  </>;
}
