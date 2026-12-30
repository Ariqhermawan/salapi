"use client";

import { useMemo, useState } from "react";
import { CauseSheet } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { feeStoryCopy, type FeeStoryPhrase } from "@/lib/i18n/fee-stories";
import type { CauseV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import PrototypeFeeStory, { type FeeStorySlide } from "@/components/screens/PrototypeFeeStory";
import { useArtAhead } from "@/lib/ui/art-ahead";

/** The fee row whose story an info button opens. */
export type DonorFeeInfoKey = "organizer" | "platform" | "cause";

/** Whose fee the platform story tells when it is a tip's: `new`, all of the 2% is Salapi's; `old`, a tip before 25 Dec 2026,
 *  whose router sent half of it to the disaster aid fund. */
export type TipFee = "new" | "old";

/** One doodle story per fee row (owner decision, 19-20 Dec 2026, canvas "Donate fee stories"), each from its first
 *  slide. The cause's second slide follows the payout route; `inStages` undefined (a receipt, which does not carry the
 *  route) reads the wording true of both. Doodles: public/prototype-fee-story (the new ones from Gemini, 19 Dec).
 *  Salapi's fee is 2% on every cause and tip (Ariq, 25 Dec 2026). The contracts of the older causes
 *  send half of it to the disaster aid fund, so their platform story opens with that; `tip` is a tip's own.
 *  `v5` (a Cause v5) tells its own rules: fee and tip wait for photos, the tip is in the same payment, no refund slide. */
function feeStory(key: DonorFeeInfoKey, f: (phrase: FeeStoryPhrase) => string, t: ReturnType<typeof useCauseCopy>, inStages: boolean | undefined, tip: TipFee | undefined, v5?: CauseV5GiveCopy) {
  const slide = (art: string, title: string, body: string): FeeStorySlide => ({ art: `/prototype-fee-story/story-${art}.png`, title, body });
  if (key === "organizer") return { title: f("Why an organizer fee?"), slides: [
    slide("work", f("Helping is real work"), f("Before your gift becomes help, someone shops, packs, rides and hands it over, often after their own day's work.")),
    slide("share", f("A small share for a big effort"), v5 ? v5("The organizer set their share, at most 5%, before this cause opened, and it can never go up. It stays locked until they post photos of what the money bought.") : f("It took initiative to start this cause. Then come the hours on the road, the late nights, the fuel, the phone data and the energy they could have spent on their own family. The organizer set their share for all of it, at most 5%, before this cause opened, and it can never go up.")),
    slide("tip", f("Want to thank them more?"), v5 ? v5("An extra tip is your own thank-you, on top of your donation. It's optional and goes in the same payment: 2% keeps Salapi running, and the organizer gets the other 98% after posting photos of what the money bought.") : f("An extra tip is your own thank-you, on top of your donation. It's optional and sent as its own payment: they receive 98% and Salapi's fee is 2%.")),
    slide("inspire", f("One organizer inspires the next"), f("A fair share turns helping into work people can live on. When others see that, they start causes too, and every new organizer on Salapi means more families get help.")),
  ] };
  if (key === "platform") return { title: f("Why a platform fee?"), slides: [
    slide("team", v5 ? v5("2% keeps Salapi going") : f("Where the 2% goes"), v5 ? f("It pays the developers and the team who build Salapi, so they can look after their own families too, and keeps the servers running so every cause stays online.")
      : tip === "new" ? f("It pays the developers and the team who build Salapi, so they can look after their own families too, and keeps the servers running so every cause stays online.")
      : tip ? f("Half pays the team who build Salapi and the servers that keep every cause online. On this earlier tip, the other half goes to Salapi's disaster aid fund. The tip contract fixed that, so it can't be changed.")
        : f("Half pays the team who build Salapi and the servers that keep every cause online. On this earlier cause, the other half goes to Salapi's disaster aid fund. Its contract fixed that, so it can't be changed.")),
    slide("network-fee", f("We pay the network fee for you"), f("Every transfer on Stellar has a small network fee. Salapi pays it, so your whole gift moves, even if you hold no XLM.")),
    ...(tip ? [] : [slide("open-books", f("Nothing hidden"), f("2% is all Salapi takes from your donation, and you see it before you donate. Every amount is public on Stellar."))]),
  ] };
  const route = inStages === undefined ? f("It becomes what the cause needs, like books, meals or medicine, and reaches the people waiting.")
    : inStages ? f("The organizer gets it in stages, each one unlocked by receipts for the last, and turns it into what the cause needs, like books, meals or medicine.")
      : f("The family's part goes straight to them. The organizer's share waits until they prove the help arrived and donors like you rate it.");
  const slides = [
    slide("split-v5", f("Most of it is for the cause"), f("After the organizer's share and 2% for Salapi, the rest of your donation is for this cause. It's recorded on Stellar, where anyone can check it.")),
    slide("delivered", f("Turned into real help"), route),
    slide("difference", f("See what your gift became"), f("Proof and updates are posted on the cause page, so you can see the difference you made.")),
    slide("refund", t("Or your money comes back"), t("If the organizer can't prove delivery in time, whatever is still held, including their share, comes back to you.")),
  ];
  if (v5) {
    slides[2] = { ...slides[2], body: v5("Photos of what the money bought are posted on the cause page, so you can see the difference you made.") };
    slides[3] = { art: "/prototype-fee-story/story-open-books.png", title: v5("Every withdrawal is public"),
      body: v5("Your donation waits in the cause until the organizer withdraws it. Each withdrawal is on Stellar, with a note saying what it is for.") };
  }
  return { title: t("Where your donation goes"), slides };
}

/** The drawing each row's story opens on (feeStory's order); a tip has Salapi's row only. */
const FIRST_ART = ["work", "team", "split-v5"].map(name => `/prototype-fee-story/story-${name}.png`), TIP_FIRST_ART = [FIRST_ART[1]];
/** Fetched before an i is tapped; the rest come while the first is read. */
export const useFeeStoryArt = (tip?: TipFee) => useArtAhead(tip ? TIP_FIRST_ART : FIRST_ART);

/**
 * The sheet behind a donation's or a tip's info buttons, on Donate, on a tip's Review and on their receipts (owner
 * decision, 9 Dec 2026: the receipt's i buttons explain the same things as Review's).
 */
export default function DonorFeeInfo({ open, onClose, inStages, tip, v5 }: {
  open: DonorFeeInfoKey | null; onClose: () => void; inStages?: boolean;
  /** The fee of a tip through the tip router, not of a donation. */
  tip?: TipFee;
  /** A Cause v5's own words (lib/i18n/cause-v5-give.ts); left out for every other cause. */
  v5?: CauseV5GiveCopy;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  useFeeStoryArt(tip);
  // The sheet keeps the last story while it slides shut, so closing never flashes another story's title.
  const [shown, setShown] = useState<DonorFeeInfoKey>("organizer");
  if (open && open !== shown) setShown(open);
  const story = useMemo(() => feeStory(shown, feeStoryCopy(locale), t, inStages, tip, v5), [shown, locale, t, inStages, tip, v5]);
  return <CauseSheet open={!!open} onClose={onClose} title={story.title} bare closeLabel={t("Close")}>
    {open && <PrototypeFeeStory key={shown} slides={story.slides} ariaLabel={story.title} onDone={onClose} />}
  </CauseSheet>;
}
