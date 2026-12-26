"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine, RiBookOpenLine, RiCloseLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import { OrganizerRatingSlot } from "@/components/ui/OrganizerRating";
import GuestDonate from "@/components/web/GuestDonate";
import { QuickOrganizer, QuickRecent, QuickStoryArticle, useQuickRecent } from "@/components/web/WebQuickStory";
import { causeStoryPhotos, useWebStory, WebStoryPhotos } from "@/components/web/WebStory";
import { causeGoalMetStillOpen } from "@/lib/cause-deployment";
import { shareCauseText } from "@/lib/cause-poster";
import { causeV2DonatePath } from "@/lib/cause-v2-route";
import { homeCauseHref, homeCauseProgress, type HomeCause } from "@/lib/home-campaigns";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import webStyles from "@/components/web/WebHome.module.css";
import styles from "./WelcomeSheet.module.css";

// K2 (Ariq, 19 Dec 2026): one Donate screen takes the amount and sends it, as the web popup's steps say (WebQuickDonate).
const STEPS = ["Donate", "Done"] as const;

/**
 * Quick donate on the phone, from the welcome (Welcome A v2): a sheet 92% of the screen tall, with what the web popup
 * holds stacked. On the photos: the cause's story, its category, Recent donations (live), title, place and % of goal,
 * and Read full story; on the story: the full article (WebQuickStory), with Recent donations under its figures. Under
 * either, the organizer. Share and Donate float at the sheet's foot as on the cause page; Donate raises the guest's
 * donation column (GuestDonate) as its own sheet over the story (Ariq's Usulan C, Opsi 2, 20 Dec 2026): the amount, then
 * the sign-in gate. Nothing is sent before sign-in.
 */
export default function WelcomeSheet({ cause, story: startStory, photo = 0, onClose, onSignIn }: {
  cause: HomeCause; story: boolean; /** The photo on show in the welcome: the sheet's story opens on it. */ photo?: number;
  onClose: () => void; onSignIn: (next: string) => void;
}) {
  const { locale, t } = useT();
  const giftAt = useLiveGiftAt("welcome-sheet");
  const [mode, setMode] = useState<"photos" | "story">(startStory ? "story" : "photos");
  const reading = mode === "story";
  const slides = causeStoryPhotos(cause);
  const story = useWebStory(slides.length, { active: !reading, start: photo });
  const sheet = useRef<HTMLDivElement>(null);
  const wallet = cause.organizer?.wallet;
  const photos = usePublicAccountPhotos([wallet]);
  const ratings = usePublicOrganizerRatings([wallet], wallet);
  const rating = wallet ? ratings.get(wallet) : undefined;
  const recent = useQuickRecent(cause.id, giftAt);
  const handle = cause.organizer?.handle ?? null;
  const name = handle ? `@${handle}` : wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : null;
  const progress = homeCauseProgress(cause);
  const [donating, setDonating] = useState(false);
  const [shared, setShared] = useState<"copied" | "failed" | null>(null);
  const donate = useRef<HTMLButtonElement>(null);
  const amountSheet = useRef<HTMLElement>(null);
  useBackCloses(true, onClose);
  useBackCloses(donating, () => setDonating(false)); // over the sheet, so Back closes it first

  // Focus moves into the sheet, back to what opened it on close; the story opens at its top.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => { sheet.current?.scrollTo({ top: 0 }); }, [mode]);
  // Escape closes the Amount sheet wherever focus is (the sign-in gate takes the column's place, and its focus with it).
  // Focus goes back to Donate once the sheet under it is no longer inert.
  const raised = useRef(false);
  useEffect(() => {
    if (!donating) {
      if (raised.current) donate.current?.focus({ preventScroll: true });
      raised.current = false;
      return;
    }
    raised.current = true;
    amountSheet.current?.focus({ preventScroll: true });
    const onEscape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); setDonating(false); } };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [donating]);
  useEffect(() => {
    if (!shared) return;
    const timer = setTimeout(() => setShared(null), 2000);
    return () => clearTimeout(timer);
  }, [shared]);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); }
  };
  const closeAmount = () => setDonating(false);
  const share = async () => {
    const result = await shareCauseText(`${cause.title} · ${window.location.origin}${homeCauseHref(cause.id)}`);
    setShared(result === "shared" ? null : result);
  };
  const c = causeCopy(locale);
  const shot = <div className={`${webStyles.storyShot} ${story.frameClass}`} {...story.frame}
    aria-label={slides.length > 1 ? t("Photo {n} of {total}", { n: story.at + 1, total: slides.length }) : undefined}>
    {reading ? <WebStoryPhotos story={story} photos={slides} sizes="390px" minWidth={640} /> : null}
    <button type="button" className={webStyles.storyBack} onClick={() => setMode("photos")}>
      <RiArrowLeftSLine size={18} aria-hidden="true" />{webCausesCopy(locale, "Photos")}</button>
    <Link href={homeCauseHref(cause.id)} className={webStyles.storyFull}>{webCausesCopy(locale, "Full page")}</Link>
  </div>;

  return <>
    <button type="button" className={styles.back} aria-label={homeCopy(locale, "Close")} onClick={onClose} tabIndex={-1} inert={donating} />
    <div ref={sheet} className={styles.sheet} role="dialog" aria-modal="true" tabIndex={-1} onKeyDown={onKey} inert={donating}
      aria-label={webCopy(locale, "Quick donate: {name}", { name: cause.title })} data-testid="welcome-sheet">
      {reading ? <article className={`${styles.story} ${webStyles.sheetStory}`} aria-label={webCopy(locale, "Read full story")} data-testid="welcome-sheet-story">
        <QuickStoryArticle cause={cause} recent={<QuickRecent causeId={cause.id} feed={recent} />} ready={!!recent} shot={shot}
          organizer={name ? <QuickOrganizer name={name} photoUrl={wallet ? photos.get(wallet) ?? null : null}
            rating={rating} /> : null} />
      </article> : <section className={`${styles.photos} ${story.frameClass}`} {...story.frame}
        aria-label={slides.length > 1 ? t("Photo {n} of {total}", { n: story.at + 1, total: slides.length }) : undefined}>
        <div className={styles.stage} aria-hidden="true">
          <WebStoryPhotos story={story} photos={slides} sizes="390px" minWidth={640} />
          <span className={styles.shade} />
        </div>
        <div className={styles.chips}><span>{homeCopy(locale, cause.category)}</span></div>
        <div className={`${styles.copy} ${webStyles.sheetCopy}`}>
          <QuickRecent causeId={cause.id} feed={recent} />
          <h2>{cause.title}</h2>
          {cause.organizer?.place ? <p>{cause.organizer.place}</p> : null}
          <span className={styles.fund}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, progress)}%` }} /></span>
            <b>{causeGoalMetStillOpen(cause) ? causesCopy(locale, "Goal met, still open") : webCopy(locale, "{n}% of goal", { n: progress })}</b></span>
          <button type="button" className={styles.ghost} onClick={() => setMode("story")} data-testid="welcome-sheet-read-story">
            <RiBookOpenLine size={18} aria-hidden="true" />{webCopy(locale, "Read full story")}</button>
        </div>
      </section>}
      {name ? <section className={styles.flow}>
        <div className={styles.org}>
          <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet ?? ""} photoUrl={wallet ? photos.get(wallet) ?? null : null} size={40} alt="" />
          <span className={styles.orgCopy}><small>{webCopy(locale, "Organizer")}</small><strong>{name}</strong>
            <OrganizerRatingSlot rating={rating} /></span>
          {handle ? <Link href={`/organizer/${handle}`} className={styles.orgLink}>{webCopy(locale, "View profile")}</Link> : null}
        </div>
      </section> : null}
      <div className={styles.cta}>
        <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={() => void share()} aria-live="polite">
          {shared ? causeOrganizerText(locale, shared === "copied" ? "Link copied" : "Couldn't copy the link") : c("Share")}</button>
        <button ref={donate} type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setDonating(true)}
          aria-haspopup="dialog" data-testid="welcome-sheet-donate">{c("Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
      </div>
    </div>
    {donating ? <>
      <button type="button" className={styles.amountBack} aria-label={homeCopy(locale, "Close")} onClick={closeAmount} tabIndex={-1} />
      <section ref={amountSheet} className={styles.amount} role="dialog" aria-modal="true" tabIndex={-1} aria-label={webCopy(locale, "Amount")}
        data-testid="welcome-sheet-amount">
        <span className={styles.grabber} aria-hidden="true" />
        <div className={styles.head}>
          <ol className={styles.steps} aria-label={webCopy(locale, "Steps")}>
            {STEPS.map((label, index) => <li key={label} aria-current={index === 0 ? "step" : undefined}><span aria-hidden="true">{index + 1}</span>{webCopy(locale, label)}</li>)}
          </ol>
          <button type="button" className={styles.close} aria-label={homeCopy(locale, "Close")} onClick={closeAmount}><RiCloseLine size={20} aria-hidden="true" /></button>
        </div>
        <div className={styles.frame}>
          <GuestDonate cause={cause} mini={false} heading={false} onSignIn={amount => onSignIn(causeV2DonatePath(cause.id, "amount", amount))} />
        </div>
      </section>
    </> : null}
  </>;
}
