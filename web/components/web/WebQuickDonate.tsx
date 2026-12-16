"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { RiCloseLine, RiStarLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import MediaImg from "@/components/ui/MediaImg";
import { homeCauseHref, homeCauseProgress, type HomeCause } from "@/lib/home-campaigns";
import { causeV2DonatePath } from "@/lib/cause-v2-route";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { localizeHomeCause } from "@/lib/i18n/cause-seed-content";
import { webCopy } from "@/lib/i18n/web-version";
import { quickDonateStep, type QuickDonateStep } from "@/lib/web-view";
import { hasAuthCookie } from "@/lib/supabase/client";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import styles from "./WebHome.module.css";

const STEPS: [QuickDonateStep, "Amount" | "Review" | "Done"][] = [["amount", "Amount"], ["review", "Review"], ["success", "Done"]];
/** How often the popup reads where its donation frame is (same origin): Amount, Review, Thank you, or out of the flow. */
const FOLLOW_MS = 250;
/** A photo's turn in the cause's story, as on the cause page (CauseV2DetailScreen). */
const STORY_MS = 5000;
/** How far a drag goes before it counts as a swipe rather than a tap. */
const SWIPE_PX = 40;
/** How long a photo takes to slide in (WebHome.module.css .quickTrack). */
const SLIDE_MS = 450;

/** Where the story's track is: `pos` counts slots of [last photo's copy, every photo, first photo's copy], so the
 *  last photo slides on to the first (its copy) and the first back to the last; `snap` puts the track back on the
 *  real photo without a slide; `far` is the furthest photo mounted. */
type Story = { pos: number; far: number; snap: boolean };
/** One step on or back over `count` photos; none while the track sits on a copy, until it snaps back. */
const storyStep = (count: number, step: number) => (current: Story): Story => {
  if (current.pos === 0 || current.pos > count) return current;
  const pos = current.pos + step;
  return { pos, far: Math.max(current.far, (pos + count - 1) % count + 1), snap: false };
};

/**
 * Quick donate on the web version's Home (owner, 16 Dec 2026: a cause opens in a popup, never the cause's page). The
 * cause and its organizer on the left; on the right the app's own donation flow, Amount → Review → Thank you, in a
 * frame of the same origin, so every gift goes through exactly the Prepare → Confirm → Reconcile path the phone uses.
 * The popup only follows where that flow is: its steps light, Back or Done closes it, and Sign in opens in the page.
 * A guest (no auth cookie) gets no frame: the cause stays readable and Sign in to donate opens sign-in in the page, with
 * this donation as where to come back to. The donate route would send them there anyway, only after a flash.
 */
export default function WebQuickDonate({ cause: given, onClose }: { cause: HomeCause; onClose: () => void }) {
  const { locale, t } = useT();
  // The title, photo and place the donate page in the frame shows (owner's QA, 16 Dec 2026: the Forest fires cause,
  // read raw from the catalog, showed its chain title "…Guiuan" and Guiuan's photo while the frame gave to West
  // Kalimantan). WebCauseLinks passes catalog rows as read; Home's rows are already localized, and twice is harmless.
  const cause = localizeHomeCause(given, locale);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const donatePath = causeV2DonatePath(cause.id);
  const [step, setStep] = useState<QuickDonateStep>("amount");
  const [loaded, setLoaded] = useState(false);
  // Mounted on a click only, so the cookie is read in the browser (lib/supabase/client.ts hasAuthCookie).
  const [guest] = useState(() => !hasAuthCookie());
  const wallet = cause.organizer?.wallet;
  const photos = usePublicAccountPhotos([wallet]);
  const ratings = usePublicOrganizerRatings([wallet], wallet);
  const rating = wallet ? ratings.get(wallet) ?? null : null;
  const progress = homeCauseProgress(cause);
  // The cause's photos play as a story (owner, 16 Dec 2026: the popup showed bars but nothing moved and no swipe):
  // a new photo every 5 s, looping; a tap on the left third goes back and elsewhere on, a drag swipes, the arrow keys
  // step, and pressing holds it. Reduced motion keeps it still. One photo shows no bars. Each photo mounts one step
  // before it shows, and the last one too for a swipe back from the first.
  // Each photo slides in like an Instagram story, on its own or by hand (owner, 16 Dec 2026 15:10 WIB: a fade read as
  // nothing moving): one track moves sideways, and the last photo slides on to the first rather than back past them all.
  const slides = [cause.coverSrc, ...(cause.morePhotos ?? [])].filter((src): src is string => Boolean(src));
  const count = slides.length;
  const track = count > 1 ? [count - 1, ...slides.map((_, index) => index), 0] : slides.map((_, index) => index);
  const [story, setStory] = useState<Story>({ pos: count > 1 ? 1 : 0, far: 1, snap: false });
  const storyAt = count > 1 ? (story.pos + count - 1) % count : 0;
  const onCopy = count > 1 && (story.pos === 0 || story.pos > count);
  const [held, setHeld] = useState(false);
  const [still] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const press = useRef<{ x: number; y: number } | null>(null);
  const storyGo = (step: number) => setStory(storyStep(count, step));
  const playing = slides.length > 1 && !held && !still;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setStory(storyStep(count, 1)), STORY_MS);
    return () => window.clearTimeout(timer);
  }, [playing, storyAt, count]);
  // Off a copy once it has slid in: the same photo, so the snap does not show.
  useEffect(() => {
    if (!onCopy) return;
    const timer = window.setTimeout(() => setStory(current => ({ ...current, pos: current.pos === 0 ? count : 1, snap: true })),
      still ? 0 : SLIDE_MS + 60);
    return () => window.clearTimeout(timer);
  }, [onCopy, still, count]);
  const onPress = (event: PointerEvent<HTMLElement>) => {
    if (slides.length < 2 || event.button !== 0 || (event.target as Element).closest("a, button")) return;
    press.current = { x: event.clientX, y: event.clientY };
    // A release outside the panel still ends the press (and the hold).
    event.currentTarget.setPointerCapture(event.pointerId);
    setHeld(true);
  };
  const onRelease = (event: PointerEvent<HTMLElement>) => {
    const from = press.current;
    press.current = null;
    setHeld(false);
    if (!from) return;
    const dx = event.clientX - from.x;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(event.clientY - from.y)) return storyGo(dx < 0 ? 1 : -1);
    const box = event.currentTarget.getBoundingClientRect();
    storyGo(event.clientX - box.left < box.width / 3 ? -1 : 1);
  };
  const onStoryKey = (event: KeyboardEvent<HTMLElement>) => {
    if (slides.length < 2 || event.target !== event.currentTarget) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); storyGo(event.key === "ArrowLeft" ? -1 : 1); }
  };
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  // On Review (and while it sends) nothing closes the popup: closing then would drop the frame in the middle of a gift.
  const stepRef = useRef<QuickDonateStep>("amount");
  useEffect(() => { stepRef.current = step; }, [step]);
  // Set when the donation itself left the popup (Done, Back, Sign in, Add money): then the close always goes through.
  const leaving = useRef(false);

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  // Every close goes through the dialog's own close (focus returns to the cause that opened it), then up to Home.
  const shut = () => dialog.current?.close();
  const onClosed = () => {
    // Chrome may close a modal on a second Esc without a cancel event: on Review it opens again at once.
    if (stepRef.current === "review" && !leaving.current) { dialog.current?.showModal(); return; }
    closeRef.current();
  };

  // Where the donation frame is (same origin). Back on Amount and Done go to the cause page: the popup closes on Home.
  // Any other page the flow opens (Sign in for a guest, Add money, Enable USDC) opens in the window itself, Sign in
  // with this donation as where to come back to. Home's figures follow a confirmed gift live (landing stats Realtime).
  useEffect(() => {
    if (guest) return;
    const timer = window.setInterval(() => {
      let at: Location | undefined;
      try { at = frame.current?.contentWindow?.location; } catch { return; }
      const path = at?.pathname ?? "";
      if (!path || path === "blank") return;
      const now = quickDonateStep(path, donatePath);
      if (now) { setStep(now); return; }
      window.clearInterval(timer);
      leaving.current = true;
      shut();
      if (path.startsWith("/signin")) router.push(`/signin?next=${encodeURIComponent(donatePath)}`);
      else if (path !== homeCauseHref(cause.id)) router.push(`${path}${at?.search ?? ""}`);
    }, FOLLOW_MS);
    return () => window.clearInterval(timer);
  }, [cause.id, donatePath, guest, router]);
  const signIn = () => { leaving.current = true; shut(); router.push(`/signin?next=${encodeURIComponent(donatePath)}`); };
  // Read full story closes the popup first, then opens the page (owner, 16 Dec 2026: the popup stayed on top for a
  // moment while the cause page loaded).
  const readStory = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || step === "review") return;
    event.preventDefault();
    leaving.current = true;
    shut();
    router.push(homeCauseHref(cause.id));
  };

  const handle = cause.organizer?.handle ?? null;
  const name = handle ? `@${handle}` : wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : null;
  const at = STEPS.findIndex(([id]) => id === step);

  return <dialog ref={dialog} className={styles.quick} aria-label={webCopy(locale, "Quick donate: {name}", { name: cause.title })}
    onCancel={event => { if (stepRef.current === "review") event.preventDefault(); }} onClose={onClosed}
    onClick={event => { if (event.target === dialog.current && step !== "review") shut(); }} data-testid="web-quick-donate">
    <div className={styles.quickBox}>
      <section className={styles.quickCause} data-story={slides.length > 1 || undefined} tabIndex={slides.length > 1 ? 0 : undefined}
        aria-label={slides.length > 1 ? t("Photo {n} of {total}", { n: storyAt + 1, total: slides.length }) : undefined}
        onPointerDown={onPress} onPointerUp={onRelease} onPointerCancel={() => { press.current = null; setHeld(false); }} onKeyDown={onStoryKey}>
        <div className={styles.quickTrack} data-snap={story.snap || undefined} aria-hidden="true"
          style={count > 1 ? { transform: `translateX(${-story.pos * 100}%)` } : undefined}>
          {track.map((index, slot) => <span key={slot}>{index <= story.far || index === count - 1
            ? <MediaImg src={slides[index]} alt="" sizes="560px" minWidth={640} className={styles.quickPhoto} draggable={false} />
            : null}</span>)}
        </div>
        <span className={styles.quickShade} aria-hidden="true" />
        {slides.length > 1 ? <div className={styles.quickBars} data-paused={!playing || undefined} aria-hidden="true">
          {slides.map((src, index) => <span key={`${src}-${index}`}><i className={index < storyAt ? styles.quickBarDone : index === storyAt ? styles.quickBarNow : undefined} /></span>)}
        </div> : null}
        <div className={styles.quickChips}><span>{homeCopy(locale, cause.category)}</span></div>
        <div className={styles.quickCopy}>
          <h2>{cause.title}</h2>
          {cause.organizer?.place ? <p>{cause.organizer.place}</p> : null}
          <span className={styles.quickFund}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, progress)}%` }} /></span>
            <b>{webCopy(locale, "{n}% of goal", { n: progress })}</b></span>
          <Link href={homeCauseHref(cause.id)} className={styles.ghost} onClick={readStory}>{webCopy(locale, "Read full story")}</Link>
        </div>
      </section>
      <section className={styles.quickFlow}>
        <div className={styles.quickHead}>
          <ol className={styles.steps} aria-label={webCopy(locale, "Steps")}>
            {STEPS.map(([id, label], index) => <li key={id} aria-current={id === step ? "step" : undefined} data-done={index < at || undefined}>
              <span aria-hidden="true">{index + 1}</span>{webCopy(locale, label)}
            </li>)}
          </ol>
          <button type="button" className={styles.close} aria-label={homeCopy(locale, "Close")} onClick={shut} disabled={step === "review"}>
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>
        {name && step !== "success" ? (() => {
          const body = <>
            <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet ?? ""} photoUrl={wallet ? photos.get(wallet) ?? null : null} size={40} alt="" />
            <span className={styles.orgCopy}>
              <small>{webCopy(locale, "Organizer")}</small>
              <strong>{name}</strong>
              {rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} />
                : <em><RiStarLine size={14} aria-hidden="true" />{webCopy(locale, "No ratings yet")}</em>}
            </span>
          </>;
          return handle ? <Link href={`/organizer/${handle}`} className={styles.org} data-testid="web-quick-organizer">
            {body}<span className={styles.orgLink}>{webCopy(locale, "View profile")}</span>
          </Link> : <div className={styles.org}>{body}</div>;
        })() : null}
        {guest ? <div className={styles.guest} data-testid="web-quick-guest">
          <h3>{webCopy(locale, "Sign in to donate")}</h3>
          <p>{webCopy(locale, "Your wallet is created when you sign in, with no seed phrase to write down. Then choose your amount.")}</p>
          <button type="button" className={styles.primary} onClick={signIn}>{webCopy(locale, "Sign in to donate")}</button>
        </div> : <div className={styles.frameBox} data-loaded={loaded || undefined}>
          {!loaded && <p className={styles.frameLoading} role="status">{webCopy(locale, "Loading donation…")}</p>}
          <iframe ref={frame} src={donatePath} className={`${styles.frame} sl-quick-frame`} title={webCopy(locale, "Donate to {name}", { name: cause.title })}
            onLoad={() => setLoaded(true)} />
        </div>}
      </section>
    </div>
  </dialog>;
}
