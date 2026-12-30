"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { RiArrowLeftSLine, RiBookOpenLine, RiCloseLine, RiExpandDiagonalLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import { loadCauseScreen } from "@/components/cause/CauseScreens";
import { OrganizerRatingSlot } from "@/components/ui/OrganizerRating";
import { noteLiveGift } from "@/lib/catalog-fresh";
import { homeCauseHref, homeCauseProgress, readPublicHomeCauses, type HomeCause } from "@/lib/home-campaigns";
import { causeGoalMetStillOpen, causeV5RouteId } from "@/lib/cause-deployment";
import { causeV2DonatePath } from "@/lib/cause-v2-route";
import { readWebCauseV5 } from "@/lib/web-cause-v5";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { localizeHomeCause } from "@/lib/i18n/cause-seed-content";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { webCopy } from "@/lib/i18n/web-version";
import { CAUSE_DONOR_COMMENT_MAX } from "@/lib/cause-donor-comments";
import { DONATE_COMMENT_OPEN, forwardFrameEscape, frameSending, quickDonateStep, type QuickDonateStep } from "@/lib/web-view";
import { hasAuthCookie } from "@/lib/supabase/client";
import { keepCauseCard } from "@/lib/ui/cause-card-handoff";
import { KEPT_FORM, keepForm, takeKept } from "@/lib/ui/come-back";
import { refreshMoneyReads } from "@/lib/ui/private-cache";
import { leaveFrame, READY_PATH, takeFrame } from "@/lib/ui/ready-frame";
import { useConnectionAllowsExtras } from "@/lib/ui/useConnectionAllowsExtras";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import type { AmountCarried } from "@/lib/ui/useLocalAmount";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import { QuickOrganizer, QuickRecent, QuickStoryArticle, useQuickGifts, type QuickJump, type QuickSaid } from "./WebQuickStory";
import { causeStoryPhotos, useWebStory, WebStoryPhotos } from "./WebStory";
import WebFrameSkeleton from "./WebFrameSkeleton";
import GuestDonate from "./GuestDonate";
import { useGoogleDirect, type GoogleAtSignIn } from "@/components/useGoogleDirect";
import DonateTipBody, { DONATE_TIP_OPEN, DONATE_TIP_RESULT, NO_TIP_AMOUNT, type TipWords } from "@/components/cause/DonateTipSheet";
import tipStyles from "@/components/cause/DonateTipSheet.module.css";
import { causeCopy, type CauseCopy } from "@/lib/i18n/cause-v42";
import { useClosesOnPageChange, useFrameReady, useOwnClicks } from "./useFrameReady";
import styles from "./WebHome.module.css";

/** K2 (Ariq, 19 Dec 2026): one Donate screen takes the amount and sends it, so the popup has two steps. */
const STEPS: [QuickDonateStep, "Donate" | "Done"][] = [["amount", "Donate"], ["success", "Done"]];
/** How often the popup reads where its donation frame is (same origin): Donate, Thank you, or out of the flow. */
const FOLLOW_MS = 250;
/** The popup stands this long before the cause's own page is fetched behind it, so a look from cause to cause asks for none. */
const STAY_MS = 600;
/** The longest the popup waits for the page that takes its place before it goes without it. */
const HAND_MS = 200;
/**
 * Quick donate on the web version's Home (owner, 16 Dec 2026: a cause opens in a popup, never the cause's page). The
 * cause and its organizer on the left; on the right the app's own donation flow, Donate → Thank you, in a
 * frame of the same origin, so every gift goes through exactly the Prepare → Confirm → Reconcile path the phone uses.
 * The popup only follows where that flow is: its steps light, Back or Done closes it, and Sign in opens in the page.
 * A guest (no auth cookie) gets no frame: the amount first, then a gate that opens sign-in in the page with this donation
 * and that amount as where to come back to (GuestDonate, Welcome A v2, Ariq 18 Dec 2026). Nothing is sent before sign-in.
 */
export default function WebQuickDonate({ cause: given, story: startStory = false, photo = 0, onClose, atSignIn }: {
  cause: HomeCause; /** Opened from Read story: the full story first (Galeri v2.6). */ story?: boolean;
  /** The photo the story opens on: the one on show where it was opened (the welcome, Welcome A v2 mockup). */ photo?: number;
  onClose: () => void;
  /** Opened on Sign in itself (its computer layout, components/web/WebSignIn): what cannot run there goes back to it. */
  atSignIn?: GoogleAtSignIn;
}) {
  const { locale, t } = useT();
  // The title, photo and place the donate page in the frame shows (owner's QA, 16 Dec 2026: the Forest fires cause,
  // read raw from the catalog, showed its chain title "…Guiuan" and Guiuan's photo while the frame gave to West
  // Kalimantan). WebCauseLinks passes catalog rows as read; Home's rows are already localized, and twice is harmless.
  // A gift confirmed anywhere (the landing snapshot's push) reads the cause again past the warm copies, so its figures and
  // Recent donations follow it (Galeri v2.6); a failed read keeps what shows.
  const liveAt = useLiveGiftAt("quick-live");
  // A Cause v5 is not in that snapshot while SALAPI_CAUSE_V5 is `preview`, so this popup's own gift asks for the read
  // (Ariq, 23 Dec 2026: the photo side still said 0% of goal beside Thank you).
  const [gaveV5, setGaveV5] = useState(false);
  const giftAt = gaveV5 ? `${liveAt}+` : liveAt;
  const [fresh, setFresh] = useState<HomeCause | null>(null);
  const router = useRouter();
  const counted = useRef(given.total);
  useEffect(() => {
    if (!giftAt) return;
    noteLiveGift(giftAt);
    const request = new AbortController();
    const read = causeV5RouteId(given.id) ? readWebCauseV5(given.id, giftAt)
      : readPublicHomeCauses(request.signal).then(result => result.causes.find(item => item.id === given.id));
    read.then(next => {
      if (!next || request.signal.aborted) return;
      setFresh(next);
      // The page fetched ahead (`ahead`, below) is from before this gift, its Activity too: Next drops it and fetches it again.
      if (next.total !== counted.current) { counted.current = next.total; router.refresh(); }
    }).catch(() => {});
    return () => request.abort();
  }, [giftAt, given.id, router]);
  const cause = localizeHomeCause(fresh ?? given, locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  const donatePath = causeV2DonatePath(cause.id);
  // The browser's Back from Add money leaves the page the popup was opened on: opened again, its form is as it was left.
  const [kept] = useState(() => takeKept(donatePath));
  const tipLeft = useRef<AmountCarried | null>(kept?.tip ? { amount: kept.tip, typed: kept.tipTyped } : null);
  const [step, setStep] = useState<QuickDonateStep>("amount");
  // The donate form's shape until the frame shows the form itself, then a crossfade (owner, 17 Dec 2026).
  const ready = useFrameReady(frame);
  // Mounted on a click only, so the cookie is read in the browser (lib/supabase/client.ts hasAuthCookie).
  const [guest] = useState(() => !hasAuthCookie());
  const wallet = cause.organizer?.wallet;
  const photos = usePublicAccountPhotos([wallet]);
  const ratings = usePublicOrganizerRatings([wallet], wallet);
  // Read once, for the photos and for the story, so the story opens with its gifts in place.
  const [said, setSaid] = useState<QuickSaid | null>(null);
  const { recent, comments } = useQuickGifts(cause.id, giftAt, said);
  const rating = wallet ? ratings.get(wallet) : undefined;
  const progress = homeCauseProgress(cause);
  // The cause's photos play as a story (owner, 16 Dec 2026: the popup showed bars but nothing moved and no swipe; 15:10
  // WIB, a fade read as nothing moving): WebStory.tsx, the same as Home's hero, looping here; the arrow keys step it.
  const slides = causeStoryPhotos(cause);
  // Photos or the full story (owner's Galeri v2.6): the photos never turn on their own under someone reading.
  const [mode, setMode] = useState<"photos" | "story">(startStory ? "story" : "photos");
  const reading = mode === "story";
  const story = useWebStory(slides.length, { active: !reading, start: photo });
  const ownClicks = useOwnClicks(() => story.frame?.onPointerCancel());
  const article = useRef<HTMLElement>(null);
  const readButton = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const [jump, setJump] = useState<QuickJump>(null);
  const turn = useCallback((next: "photos" | "story", at: QuickJump = null) => { toggled.current = true; setJump(at); setMode(next); }, []);
  // The story opens at its top with focus on it, or at the comments asked for (QuickStoryArticle `jump`, which has run by
  // now unless the story is still read); back on the photos, focus returns to Read full story.
  useEffect(() => {
    const node = article.current;
    if (mode === "photos") { if (toggled.current) readButton.current?.focus({ preventScroll: true }); }
    else if (node && !node.contains(document.activeElement)) { node.scrollTop = 0; node.focus({ preventScroll: true }); }
  }, [mode]);
  const onComments = (gift?: string) => turn("story", { gift });
  const onStoryKey = (event: KeyboardEvent<HTMLElement>) => {
    if (slides.length < 2 || event.target !== event.currentTarget) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); story.step(event.key === "ArrowLeft" ? -1 : 1); }
  };
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  // While a gift is on its way (Confirm pressed, lib/web-view.ts frameSending) nothing closes the popup: closing then
  // would drop the frame in the middle of it. Review itself has sent nothing, so X, Esc and a click outside close it.
  const [sending, setSending] = useState(false);
  const locked = () => frameSending(frame.current);
  // Set when the donation itself left the popup (Done, Back, Sign in, Add money): then the close always goes through.
  const leaving = useRef(false);
  // Set once the frame reaches Thank you. The page behind reads its figures again then and on close (owner's QA, 16 Dec
  // 2026: the cause page kept 92.12 USDC and 7 donors until a reload): the cause page's raised, donors and activity come
  // from its server render, the balance from this page's money reads. Home, Causes and the Vault follow the gift over
  // Realtime too. The close reads again for an activity row that lands a moment after the raised figure.
  const gave = useRef(false);

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  const onClosed = () => {
    // Chrome may close a modal on a second Esc without a cancel event: while a gift is on its way it opens again at once.
    if (locked() && !leaving.current) { dialog.current?.showModal(); return; }
    if (gave.current) { refreshMoneyReads(); router.refresh(); }
    closeRef.current();
  };
  // Every close goes through the dialog's own close (focus returns to the cause that opened it), then up to Home at once.
  // Not left to the dialog's `close` event: React hears no event while a page transition starts, so on a slow computer
  // View profile left the closed popup mounted, and its cause opened no popup again (23 Dec 2026).
  const shut = () => { dialog.current?.close(); onClosed(); };
  // X, Esc and a click outside: closed unless a gift is on its way.
  const shutIfIdle = () => { if (!locked()) shut(); };
  const shutRef = useRef(shutIfIdle);
  useEffect(() => { shutRef.current = shutIfIdle; });

  // The frame comes from lib/ui/ready-frame.ts, not from this tree: it outlives the popup, so the next cause opens at once.
  useLayoutEffect(() => {
    if (guest || !frameBox.current) return;
    const node = takeFrame(frameBox.current, causeV2DonatePath(given.id, "amount", kept && { ...kept, anonymous: kept.anonymous === "1" }));
    node.className = `${styles.frame} sl-quick-frame`;
    frame.current = node;
    let stop = forwardFrameEscape(node, () => shutRef.current());
    const loaded = () => { stop(); stop = forwardFrameEscape(node, () => shutRef.current()); };
    node.addEventListener("load", loaded);
    return () => { stop(); node.removeEventListener("load", loaded); frame.current = null; leaveFrame(node); };
  }, [given.id, guest, kept]);
  const frameTitle = webCopy(locale, "Donate to {name}", { name: cause.title });
  useEffect(() => { if (frame.current) frame.current.title = frameTitle; }, [frameTitle]);

  // Where the donation frame is (same origin). Back on Amount and Done go to the cause page: the popup closes on Home.
  // Any other page the flow opens (Sign in for a guest, Add money, Enable USDC) opens in the window itself, Sign in
  // with this donation as where to come back to. Home's figures follow a confirmed gift live (landing stats Realtime).
  useEffect(() => {
    if (guest) return;
    const timer = window.setInterval(() => {
      let at: Location | undefined;
      try { at = frame.current?.contentWindow?.location; } catch { return; }
      const path = at?.pathname ?? "";
      if (!path || path === "blank" || path === READY_PATH) return;
      const now = quickDonateStep(path, donatePath);
      if (now) {
        setStep(now);
        setSending(frameSending(frame.current));
        if (now === "success" && !gave.current) { gave.current = true; setGaveV5(!!causeV5RouteId(cause.id)); refreshMoneyReads(); router.refresh(); }
        return;
      }
      window.clearInterval(timer);
      leaving.current = true;
      shut();
      if (path !== homeCauseHref(cause.id)) router.push(`${path}${at?.search ?? ""}`);
    }, FOLLOW_MS);
    return () => window.clearInterval(timer);
  }, [cause.id, donatePath, guest, router]);
  // A guest's gate (GuestDonate): Sign in, then back to this donation with the amount they chose.
  // On a computer Google signs in from here as on a phone (components/useGoogleDirect): Chrome's account list over the
  // page, else Google in this tab, then the donation replaces the page. Elsewhere, Sign in.
  // On Sign in itself the popup closes first, so what the panel under it says is seen.
  const direct = useGoogleDirect(atSignIn && { ...atSignIn,
    redirect: next => { leaving.current = true; shut(); atSignIn.redirect(next); },
    failed: next => { leaving.current = true; shut(); atSignIn.failed(next); } });
  const signIn = (amount: AmountCarried) => {
    if (direct.start(causeV2DonatePath(cause.id, "amount", amount))) return;
    leaving.current = true;
    shut();
    router.push(`/signin?next=${encodeURIComponent(causeV2DonatePath(cause.id, "amount", amount))}`);
  };
  // The cause's page is one click away: once the popup has stood a moment it is fetched whole, its code too, as the phone's popup
  // does (components/CausePeek.tsx), so Full page and the title open it at once (Ariq, 29 Dec 2026: Donate showed for a moment,
  // then a grey frame, 0.8 s in all). Nothing with Data Saver or on a 2G/3G-class connection. Clicked before that, the page's
  // loading frame draws this cause's title, photo and organizer. What was fetched is up to five minutes old: lib/ui/useNewReads.ts.
  const [stayed, setStayed] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setStayed(true), STAY_MS); return () => window.clearTimeout(timer); }, []);
  const ahead = useConnectionAllowsExtras() && stayed;
  useEffect(() => { if (ahead) loadCauseScreen(cause.id); }, [ahead, cause.id]);
  const handle = cause.organizer?.handle ?? null;
  const name = handle ? `@${handle}` : wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : null;
  // The cause's page, fetched ahead, takes the popup's place in one change (`gone`, in the very render that draws the page):
  // closed first, the popup left Donate in view for a moment on the way. Should the page be a while yet, it goes without it.
  const pathname = usePathname();
  const [from] = useState(pathname);
  const [handing, setHanding] = useState(false);
  const late = useRef(0);
  useEffect(() => () => window.clearTimeout(late.current), []);
  const gone = handing && pathname !== from;
  // A page link in the popup (its title, Full page, See all comments, View profile) closes the popup first, then opens
  // the page (owner, 16 Dec 2026: the popup stayed on top for a moment while the cause page
  // loaded; 17 Dec: it stayed over the organizer's profile). While a gift is on its way they open nothing, like X and Esc:
  // the page would take the donation frame with it. A new tab always opens.
  const openPage = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (locked() || leaving.current) return; // a second click while the page is on its way would open it twice
    keepCauseCard(cause.id, { title: cause.title, cover: cause.coverSrc, organizer: name ?? "", thumbs: (cause.morePhotos?.length ?? 0) + (cause.video ? 1 : 0),
      shown: story.at === 0 && cause.coverSrc && dialog.current?.querySelector("img")?.currentSrc || undefined });
    leaving.current = true;
    const href = event.currentTarget.getAttribute("href") ?? homeCauseHref(cause.id);
    // After a gift the page is read again, and so is this one: the popup closes as ever.
    if (ahead && !gave.current && href === homeCauseHref(cause.id) && href !== pathname) { setHanding(true); late.current = window.setTimeout(shut, HAND_MS); }
    else shut();
    router.push(href);
  };
  // Any other way the page changes (Back, a link a later change adds) closes it too.
  useClosesOnPageChange(() => { leaving.current = true; shut(); }, locked);

  // K1 on the web (R9 web board): the frame's "Add an extra tip" asks this page, which opens the tip in a dialog in the
  // middle of the window and answers with the amount (or "" for no tip). Only this popup's own frame may ask.
  const [tipAsk, setTipAsk] = useState<TipAsk | null>(null);
  useEffect(() => {
    if (guest) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as { type?: unknown; handle?: unknown; initial?: unknown; typed?: unknown; photoUrl?: unknown; words?: { split?: unknown; whereItGoes?: unknown } | null; values?: Record<string, string>; gift?: unknown; text?: unknown } | null;
      // Add money opens in this page and comes back to this donation in it, so the form's tip and anonymity are kept here.
      if (data?.type === KEPT_FORM) {
        if (data.values) keepForm(donatePath, data.values);
        else if (tipLeft.current) { giveTip(frame.current, tipLeft.current); tipLeft.current = null; }
        return;
      }
      // Thank you's View your comment: the story opens at this gift, with the donor's words under it.
      if (data?.type === DONATE_COMMENT_OPEN) {
        const { gift, text } = data;
        if (typeof gift !== "string" || !/^[a-f0-9]{64}$/.test(gift) || typeof text !== "string" || text.length > CAUSE_DONOR_COMMENT_MAX) return;
        if (text) setSaid({ transactionHash: gift, text });
        turn("story", { gift });
        return;
      }
      if (!data || data.type !== DONATE_TIP_OPEN || typeof data.handle !== "string" || !data.handle || typeof data.initial !== "string") return;
      const { split, whereItGoes } = data.words ?? {};
      setTipAsk({ handle: data.handle, initial: data.initial, typed: typeof data.typed === "string" ? data.typed : "", photoUrl: typeof data.photoUrl === "string" ? data.photoUrl : null,
        ...(typeof split === "string" && typeof whereItGoes === "string" ? { words: { split, whereItGoes } } : {}) });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [donatePath, guest, turn]);
  const answerTip = (tip: AmountCarried | null) => {
    if (tip) giveTip(frame.current, tip);
    setTipAsk(null);
  };

  const at = STEPS.findIndex(([id]) => id === step);
  if (gone) return null;

  return <><dialog ref={dialog} className={styles.quick} style={{ viewTransitionName: "sl-quick" }} inert={handing} aria-label={webCopy(locale, "Quick donate: {name}", { name: cause.title })}
    onCancel={event => { if (locked()) event.preventDefault(); }} onClose={onClosed}
    {...ownClicks} onClick={event => { if (event.target === dialog.current && !locked()) shut(); }} data-testid="web-quick-donate">
    <div className={styles.quickBox}>
      <section className={`${styles.quickCause} ${reading ? "" : story.frameClass}`} data-mode={mode} data-story={slides.length > 1 || undefined}
        tabIndex={!reading && slides.length > 1 ? 0 : undefined}
        aria-label={!reading && slides.length > 1 ? t("Photo {n} of {total}", { n: story.at + 1, total: slides.length }) : undefined}
        {...(reading ? null : story.frame)} onKeyDown={reading ? undefined : onStoryKey}>
        <div className={styles.quickStage} aria-hidden={reading || undefined}>
          <WebStoryPhotos story={story} photos={slides} sizes="560px" minWidth={640} />
          <span className={styles.quickShade} aria-hidden="true" />
        </div>
        <div className={styles.quickChips} inert={reading}><span>{homeCopy(locale, cause.category)}</span></div>
        <div className={styles.quickCopy} inert={reading}>
          {/* Over the photo, not above the frame (owner's QA, 17 Dec 2026, 00:30 WIB): in the right column it left the frame
              457 px at 1707 × 932, under Amount's chips and Pay from. Shown on every step, so the photo side never jumps. */}
          <QuickRecent causeId={cause.id} feed={recent} fit onComments={onComments} onOpenPage={openPage} />
          <h2><Link href={homeCauseHref(cause.id)} onClick={openPage} data-testid="web-quick-title">{cause.title}</Link></h2>
          {cause.organizer?.place ? <p>{cause.organizer.place}</p> : null}
          <span className={styles.quickFund}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, progress)}%` }} /></span>
            <b>{causeGoalMetStillOpen(cause) ? causesCopy(locale, "Goal met, still open") : webCopy(locale, "{n}% of goal", { n: progress })}</b></span>
          <span className={styles.quickActions}>
            <button ref={readButton} type="button" className={styles.ghost} onClick={() => turn("story")} data-testid="web-quick-read-story">
              <RiBookOpenLine size={18} aria-hidden="true" />{webCopy(locale, "Read full story")}</button>
            <Link href={homeCauseHref(cause.id)} className={styles.quickFull} prefetch={ahead} onClick={openPage} data-testid="web-quick-full-page">
              <RiExpandDiagonalLine size={18} aria-hidden="true" />{webCausesCopy(locale, "Full page")}</Link>
          </span>
        </div>
        <article ref={article} className={styles.quickStory} inert={!reading} tabIndex={-1} aria-label={webCopy(locale, "Read full story")}
          data-testid="web-quick-story">
          <QuickStoryArticle cause={cause} recent={<QuickRecent causeId={cause.id} feed={recent} onComments={onComments} onOpenPage={openPage} />} ready={!!recent}
            comments={comments} onOpenPage={openPage} jump={jump} organizer={name ? <QuickOrganizer name={name} photoUrl={wallet ? photos.get(wallet) ?? null : null} rating={rating} /> : null}
            shot={<div className={`${styles.storyShot} ${reading ? story.frameClass : ""}`} {...(reading ? story.frame : null)}
              tabIndex={reading && slides.length > 1 ? 0 : undefined} onKeyDown={reading ? onStoryKey : undefined}
              aria-label={slides.length > 1 ? t("Photo {n} of {total}", { n: story.at + 1, total: slides.length }) : undefined}>
              {reading ? <WebStoryPhotos story={story} photos={slides} sizes="560px" minWidth={640} /> : null}
              <button type="button" className={styles.storyBack} onClick={() => turn("photos")}>
                <RiArrowLeftSLine size={18} aria-hidden="true" />{webCausesCopy(locale, "Photos")}</button>
              <Link href={homeCauseHref(cause.id)} className={styles.storyFull} onClick={openPage}>
                <RiExpandDiagonalLine size={18} aria-hidden="true" />{webCausesCopy(locale, "Full page")}</Link>
            </div>} />
        </article>
      </section>
      <section className={styles.quickFlow}>
        <div className={styles.quickHead}>
          <ol className={styles.steps} aria-label={webCopy(locale, "Steps")}>
            {STEPS.map(([id, label], index) => <li key={id} aria-current={id === step ? "step" : undefined} data-done={index < at || undefined}>
              <span aria-hidden="true">{index + 1}</span>{webCopy(locale, label)}
            </li>)}
          </ol>
          <button type="button" className={styles.close} aria-label={homeCopy(locale, "Close")} onClick={shutIfIdle} disabled={sending}>
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>
        {name && step !== "success" ? (() => {
          const body = <>
            <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet ?? ""} photoUrl={wallet ? photos.get(wallet) ?? null : null} size={40} alt="" />
            <span className={styles.orgCopy}>
              <small>{webCopy(locale, "Organizer")}</small>
              <strong>{name}</strong>
              <OrganizerRatingSlot rating={rating} />
            </span>
          </>;
          return handle ? <Link href={`/organizer/${handle}`} className={styles.org} onClick={openPage} data-testid="web-quick-organizer">
            {body}<span className={styles.orgLink}>{webCopy(locale, "View profile")}</span>
          </Link> : <div className={styles.org}>{body}</div>;
        })() : null}
        {guest ? <div className={`${styles.frameBox} ${styles.guestBox}`} data-ready="" data-testid="web-quick-guest">
          <GuestDonate cause={cause} onSignIn={signIn} photo={slides[story.at] ?? cause.coverSrc} />
        </div> : <div ref={frameBox} className={styles.frameBox} data-ready={ready || undefined}>
          <WebFrameSkeleton kind="donate" label={webCopy(locale, "Loading donation…")} ready={ready} />
        </div>}
      </section>
    </div>
  </dialog>
  {/* Beside the popup, not in it: a dialog's close and cancel would reach the popup's own handlers through React's tree. */}
  {tipAsk ? <TipDialog ask={tipAsk} t={causeCopy(locale)} onAnswer={answerTip} /> : null}
  </>;
}

const giveTip = (frame: HTMLIFrameElement | null, tip: AmountCarried) =>
  frame?.contentWindow?.postMessage({ type: DONATE_TIP_RESULT, usd: tip.amount, typed: tip.typed }, window.location.origin);

type TipAsk = { handle: string; initial: string; typed: string; photoUrl: string | null; /** Sent by a Cause v5's frame. */ words?: TipWords };

/** The tip's dialog over the Donate popup (opened later, so it sits above it in the top layer). Esc, X or a click
 *  outside keeps the tip as it was; "No tip" clears it. */
function TipDialog({ ask, t, onAnswer }: { ask: TipAsk; t: CauseCopy; onAnswer: (tip: AmountCarried | null) => void }) {
  const node = useRef<HTMLDialogElement>(null);
  const ownClicks = useOwnClicks();
  useEffect(() => {
    const box = node.current;
    if (!box || box.open) return;
    box.showModal();
    box.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  return <dialog ref={node} className={tipStyles.dialog} aria-label={t("Tip @{name}", { name: ask.handle })} data-testid="web-quick-tip"
    onClose={() => onAnswer(null)} {...ownClicks} onClick={event => { if (event.target === node.current) node.current?.close(); }}>
    <DonateTipBody t={t} handle={ask.handle} photoUrl={ask.photoUrl} initial={ask.initial} typed={ask.typed} words={ask.words}
      onAdd={onAnswer} onNoTip={() => onAnswer(NO_TIP_AMOUNT)} onClose={() => node.current?.close()} />
  </dialog>;
}
