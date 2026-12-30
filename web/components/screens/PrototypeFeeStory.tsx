"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Btn } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import type { CauseOrganizerCopy, CauseOrganizerPhrase } from "@/lib/i18n/cause-organizer";
import { feeStoryCopy } from "@/lib/i18n/fee-stories";
import { useArtAhead } from "@/lib/ui/art-ahead";
import styles from "./PrototypeFeeStory.module.css";

export type FeeStorySlide = { title: string; body: string; art: string };
const art = (name: string) => `/prototype-fee-story/story-${name}.png`;

/** The fee, told to the person who opens a cause: source `ORGANIZER_STORY` (lib/feeStories.ts), Ariq's
 *  board "pov organizer", word for word. Causes v2 to v4 run these terms: 0–5% organizer share and
 *  Salapi's 2%, half of it for its disaster aid fund (Ariq, 25 Dec 2026), released after three donors rate the proof. */
const ORGANIZER_SLIDES = [
  { art: "work", title: "Helping is real work", body: "Shopping, packing, riding, delivering, posting proof. Running a cause takes your time, your energy and your money." },
  { art: "split-v5", title: "Where every donation goes", body: "At least 93% goes to the people you help. Up to 5% is your share, and Salapi's fee is 2%." },
  { art: "share", title: "Your share covers your work", body: "Set up to 5% for fuel, phone data and your days of work. Donors see it before they give, and you receive it after your proof is confirmed." },
  { art: "gift", title: "Or make it 0%", body: "If your costs are covered, or you'd like to give your time as a gift, set it to 0%. Both choices are welcome." },
  { art: "salapi", title: "Half of the 2% keeps Salapi going", body: "It pays for the servers that keep your cause online and the salaries of the Salapi team, so they can look after their own families too." },
  { art: "vault", title: "The other half is for disaster aid", body: "On this kind of cause, half of Salapi's 2% goes to a shared emergency fund. When a disaster strikes, 20% of the fund goes to two NGOs working on that disaster." },
  { art: "helpers", title: "One helper inspires the next", body: "When helping pays fairly, more people can make it their work, and more families get help." },
] as const;
/** Where each i in Create's fee preview opens the organizer story: the fee header at the start, each row at its own slide. */
export const organizerStoryStart = { story: 0, cause: 1, organizer: 2, platform: 4 } as const;
const organizerArt = Object.values(organizerStoryStart).map(at => art(ORGANIZER_SLIDES[at].art));
/** The drawings those starts open on, before one is tapped: once Create shows its fees. */
export const useOrganizerArt = (shown: boolean) => useArtAhead(shown ? organizerArt : null);

/** A drawing shows whole: one that is not here yet stays clear until it is, then fades in. */
const whole = (image: HTMLImageElement | null) => {
  if (!image || image.complete) return;
  image.dataset.coming = "";
  void image.decode().catch(() => {}).finally(() => { delete image.dataset.coming; });
};
const ORGANIZER_STORY: FeeStorySlide[] = ORGANIZER_SLIDES.map(slide => ({ title: slide.title, body: slide.body, art: art(slide.art) }));

/** Cause v5's own terms: all of the 2% is Salapi's and no half is for disaster aid (Ariq, 24 Dec 2026), and the organizer's fee
 *  opens with proof photos, not with a donor rating. The slide left out comes after every start above. */
const V5_WORDS: Partial<Record<(typeof ORGANIZER_SLIDES)[number]["art"], { title?: CauseOrganizerPhrase; body?: CauseOrganizerPhrase }>> = {
  "split-v5": { body: "At least 93% goes to the people you help. Up to 5% is your share, and 2% keeps Salapi going." },
  share: { body: "Set up to 5% for fuel, phone data and your days of work. Donors see it before they give, and it opens after you add photos of what the money bought." },
  salapi: { title: "2% keeps Salapi going" },
};

/** The organizer story in the reader's language. */
export function organizerFeeStory(c: CauseOrganizerCopy, v5 = false): FeeStorySlide[] {
  return ORGANIZER_SLIDES.filter(slide => !v5 || slide.art !== "vault").map(slide => {
    const { title, body } = { ...slide, ...(v5 ? V5_WORDS[slide.art] : null) };
    return { title: c(title), art: art(slide.art), body: c(body) };
  });
}

const DONOR_START = { organizer: 0, platform: 3, cause: 5 } as const;
export type DonorStoryKey = keyof typeof DONOR_START;
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const donorFeeStory = (amountCents: number, creatorShareBps: number): FeeStorySlide[] => {
  const creatorShare = Math.round(amountCents * creatorShareBps / 10_000);
  const beneficiaryShare = amountCents - creatorShare;
  const percent = (creatorShareBps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return [
    { art: art("work"), title: "Helping takes real work", body: "The organizer shops, travels, delivers the help and posts proof, often over many days." },
    { art: art("share"), title: "The creator share is set first", body: "Each D4 cause fixes its creator share from 0–10% before funding opens. The share cannot be raised later." },
    { art: art("split"), title: `Where your ${usd(amountCents)} goes`, body: `${usd(amountCents)} is held in this cause's D4 escrow. These example terms set a ${percent}% creator share (${usd(creatorShare)}). If proof is approved, ${usd(beneficiaryShare)} goes to the fixed beneficiary and ${usd(creatorShare)} to the creator.` },
    { art: art("salapi"), title: "No platform fee in D4", body: "The D4 contract does not deduct a Salapi platform fee. This preview does not add one either." },
    { art: art("vault"), title: "Disaster Vault is separate", body: "D3 has a separate shared pool and approval process. D4 cause donations do not automatically fund it; a Vault contribution is a separate action." },
    { art: art("two-steps"), title: "Two of three wallets approve proof", body: "After funding closes, the organizer submits proof. Two of the three wallets fixed at cause creation must approve the same proof before the deadline. This is not a donor rating." },
    { art: art("refund"), title: "You can claim a refund", body: "If two timely approvals are not recorded, each donor can claim their full contribution after the review deadline. Refunds are not automatic and network fees are not returned." },
    { art: art("helpers"), title: "Fair pay keeps helpers going", body: "For many organizers, helping is their daily work. A small, visible share lets them support their own families while they help others, and inspires more people to start." },
  ];
};

export default function PrototypeFeeStory({ onDone, slides = ORGANIZER_STORY, start = 0, ariaLabel = "Organizer fee story" }: {
  onDone: () => void;
  slides?: FeeStorySlide[];
  start?: number;
  ariaLabel?: string;
}) {
  const { locale } = useT();
  const c = feeStoryCopy(locale);
  const track = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState(start);
  const last = at === slides.length - 1;
  const left = (index: number) => (track.current?.children[index] as HTMLElement | undefined)?.offsetLeft ?? 0;
  useLayoutEffect(() => { if (track.current) track.current.scrollLeft = left(start); }, [start]);
  useLayoutEffect(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);
  const go = (index: number) => {
    const target = Math.max(0, Math.min(slides.length - 1, index));
    track.current?.scrollTo({ left: left(target), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const onScroll = () => {
    const element = track.current;
    if (!element) return;
    let nearest = 0;
    for (let index = 1; index < element.children.length; index++) if (Math.abs(left(index) - element.scrollLeft) < Math.abs(left(nearest) - element.scrollLeft)) nearest = index;
    if (nearest !== at) setAt(nearest);
  };
  const finish = () => {
    onDone();
    window.requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true }));
  };

  return <div className={styles.slider}>
    <div ref={track} className={styles.track} role="group" aria-roledescription="carousel" aria-label={ariaLabel} tabIndex={0} onScroll={onScroll} onKeyDown={event => { if (event.key === "ArrowRight") go(at + 1); if (event.key === "ArrowLeft") go(at - 1); }}>
      {slides.map((slide, index) => <figure key={slide.title} className={styles.slide} role="group" aria-roledescription="slide" aria-label={c("{n} of {total}", { n: index + 1, total: slides.length })} aria-hidden={index !== at}>
        <img ref={whole} decoding="sync" fetchPriority={index === start ? "high" : "low"} src={slide.art} alt="" width="400" height="300" draggable={false} />
        <figcaption><span className={styles.count}>{index + 1} / {slides.length}</span><strong>{slide.title}</strong><p>{slide.body}</p></figcaption>
      </figure>)}
    </div>
    <div className={styles.dots} role="group" aria-label={c("Slide {n} of {total}", { n: at + 1, total: slides.length })}>
      {slides.map((slide, index) => <button key={slide.title} type="button" aria-label={c("Slide {n}", { n: index + 1 })} aria-current={index === at || undefined} onClick={() => go(index)} />)}
    </div>
    <Btn onClick={() => last ? finish() : go(at + 1)}>{last ? c("Got it") : c("Next")}</Btn>
  </div>;
}

export const donorStoryStart = DONOR_START;
