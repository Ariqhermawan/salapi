"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RiArrowRightLine, RiBookOpenLine, RiHeart3Fill, RiUserAddLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { useWebLayoutShown, useWebView } from "@/components/WebView";
import { useGoogleDirect, type GoogleAtSignIn } from "@/components/useGoogleDirect";
import AccountAvatar from "@/components/AccountAvatar";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import SilkDrift from "@/components/ui/SilkDrift";
import { sparkAt } from "@/components/ui/react-bits/spark";
import WebQuickDonate from "@/components/web/WebQuickDonate";
import { causeStoryPhotos, useWebStory } from "@/components/web/WebStory";
import { causeGoalMetStillOpen } from "@/lib/cause-deployment";
import { homeCauseProgress, readHomeRecentDonations, type HomeCause, type HomeCauseCatalog } from "@/lib/home-campaigns";
import { localizeHomeCause } from "@/lib/i18n/cause-seed-content";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { homeCount } from "@/lib/i18n/revamp-home";
import { webCopy } from "@/lib/i18n/web-version";
import { WELCOME_TITLE, welcomeCopy } from "@/lib/i18n/welcome";
import { entryCopy } from "@/lib/i18n/home-entry";
import { causePeekAmounts, causeTickerAmount } from "@/lib/ui/cause-amounts";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import { freshWelcomeGifts, welcomeCauses, welcomeGiftIds, WELCOME_TOAST_MS, type WelcomeGift } from "@/lib/welcome";
import { GoogleMark } from "./GoogleMark";
import { useWelcome } from "./WelcomeProvider";
import WelcomeSheet from "./WelcomeSheet";
import styles from "./Welcome.module.css";

/** How long the old photo takes to leave when the story moves to another cause (Welcome.module.css .book). */
const BOOK_MS = 820;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const onReducedMotion = (change: () => void) => {
  const query = matchMedia(REDUCED_MOTION);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

/** The welcome as Sign in's own computer layout (components/web/WebSignIn, Ariq 23 Dec 2026): Google goes on to that
 *  page's `next`, Continue as guest leaves it the way Not now does, and it says who invited the person and what failed.
 *  `appUrl`: the app's own address on the admin host, which has no cause pages, so a cause opens there; "" on the app. */
export type WelcomeAtSignIn = GoogleAtSignIn & { next: string; busy: boolean; error: string | null; onGuest(): void; appUrl: string };

type Popup = { cause: HomeCause; story: boolean; photo: number } | null;

/** A card put on screen while the page is hidden comes in still (Welcome.module.css .cause[data-calm]): a hidden page
 *  draws no frame, so its blur-in would hold the card empty, or only its title, until someone looks (19 Dec 2026). Set
 *  once, on the card's own node; the next cause's card is a new node and checks again. */
function calmIfHidden(node: HTMLDivElement | null) {
  if (node && document.hidden) node.setAttribute("data-calm", "");
}

/**
 * The guest welcome, Welcome A v2 (Ariq, 18 Dec 2026; mockup https://claude.ai/artifact/BHeCJwZTxE1uCSzSrTWKx8): Home's
 * Trending causes as one story each, over Home's door, with Continue with Google and Continue as guest. The phone layout
 * and the web version's are one screen (Welcome.module.css draws the web one on a computer). Every figure and gift is
 * the live catalog's and Stellar Testnet's: a confirmed gift shows as a toast and rolls the cause's figures; with none,
 * nothing moves. A cause's title opens Quick donate on its photos, Read full story on its story. On a computer it is also
 * the Sign in page itself (`atSignIn`).
 */
export default function Welcome({ catalog, atSignIn }: { catalog: HomeCauseCatalog | null; atSignIn?: WelcomeAtSignIn }) {
  const { locale } = useT();
  const { dismiss } = useWelcome();
  const router = useRouter();
  const pathname = usePathname();
  const web = useWebView();
  const computer = useWebLayoutShown();
  const causes = useMemo(() => catalog ? welcomeCauses(catalog).map(cause => localizeHomeCause(cause, locale)) : [], [catalog, locale]);
  const [index, setIndex] = useState(0);
  const at = causes.length ? Math.min(index, causes.length - 1) : 0;
  const cause = causes[at] ?? null;
  const [arrival, setArrival] = useState({ visit: 0, last: false });
  const [book, setBook] = useState<{ src: string; key: number } | null>(null);
  // Reduced motion (Welcome A v2 mockup, Ariq 19 Dec 2026): the story starts held, its pill reads Play, and a tap plays it.
  // Read as a store so the server's paint (no preference) hydrates, then the pill follows the setting.
  const still = useSyncExternalStore(onReducedMotion, () => matchMedia(REDUCED_MOTION).matches, () => false);
  const [held, setHeld] = useState<boolean | null>(null);
  const paused = held ?? still;
  const [popup, setPopup] = useState<Popup>(null);
  const photos = cause ? causeStoryPhotos(cause) : [];
  const show = (target: number, last: boolean, leaving: string | null) => {
    if (leaving && target !== at) setBook(current => ({ src: leaving, key: (current?.key ?? 0) + 1 }));
    setIndex(target);
    setArrival(current => ({ visit: current.visit + 1, last }));
  };
  const story = useWebStory(Math.max(1, photos.length), {
    active: !paused && !popup && causes.length > 0,
    playWhenStill: true,
    // Past a cause's last photo the next cause starts at its first; before its first the previous one at its last.
    onEdge: by => show((at + by + causes.length) % causes.length, by < 0, photos[story.at] ?? null),
    entry: arrival,
  });
  useEffect(() => {
    if (!book) return;
    const timer = window.setTimeout(() => setBook(null), BOOK_MS);
    return () => window.clearTimeout(timer);
  }, [book]);
  const next = causes.length > 1 ? causes[(at + 1) % causes.length] : null;
  const lastPhoto = story.at >= photos.length - 1;

  // Organizers: public photo and profile rating, as Quick donate's organizer card shows them.
  const wallets = causes.map(item => item.organizer?.wallet);
  const faces = usePublicAccountPhotos(wallets);
  const ratings = usePublicOrganizerRatings(wallets);

  // Confirmed gifts to these causes since the welcome opened, one toast at a time. The first read only marks what is
  // already there; a cause that joins later is marked the same way, so an old gift never toasts.
  const giftAt = useLiveGiftAt("welcome-live");
  const ids = causes.map(item => item.id).join(",");
  const known = useRef<{ seen: Set<string>; causes: Set<string> } | null>(null);
  const causesNow = useRef(causes);
  const popupNow = useRef(popup);
  useEffect(() => { causesNow.current = causes; popupNow.current = popup; });
  const [toasts, setToasts] = useState<WelcomeGift[]>([]);
  useEffect(() => {
    if (!ids) return;
    const request = new AbortController();
    readHomeRecentDonations(ids.split(",").map(id => ({ id })), request.signal, giftAt).then(found => {
      if (request.signal.aborted) return;
      const listed = causesNow.current;
      if (!known.current) { known.current = { seen: welcomeGiftIds(found), causes: new Set(listed.map(item => item.id)) }; return; }
      const { seen, causes: followed } = known.current;
      const fresh = freshWelcomeGifts(seen, found, listed.filter(item => followed.has(item.id)));
      for (const id of welcomeGiftIds(found)) seen.add(id);
      for (const item of listed) followed.add(item.id);
      // A popup shows the gift in its own feed instead.
      if (fresh.length && !popupNow.current) setToasts(queue => [...queue, ...fresh]);
    }).catch(() => {});
    return () => request.abort();
  }, [ids, giftAt]);
  const toast = popup ? null : toasts[0] ?? null;
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToasts(queue => queue.slice(1)), WELCOME_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const { prices } = useMarketPrices();
  const dollarsOnly = useCatalogDollarsOnly();
  const google = useRef<HTMLButtonElement>(null);
  const guest = useRef<HTMLButtonElement>(null);
  // On a computer and a phone Google signs in from here in one tap, with no Sign in page between (Welcome A, Ariq 20 Dec
  // 2026; components/useGoogleDirect), so email is at Sign in's own address only (/signin?email=1). In an in-app browser Google
  // goes to Sign in with the welcome still on screen (not dismiss): Home never shows in between, and nothing is marked
  // seen, so a guest who leaves Sign in without signing in gets the welcome again (WelcomeProvider).
  const direct = useGoogleDirect(atSignIn);
  const googleBusy = direct.phase !== "idle" || !!atSignIn?.busy;
  // On Sign in only: once Chrome's list was closed, failed or is slow to come up, Google's own page is one tap away.
  const sheetNote = atSignIn && !googleBusy && direct.left !== "slow" ? direct.left : null;
  const signInError = googleBusy || sheetNote ? null : atSignIn?.error;
  const otherWay = atSignIn && direct.left && (direct.left !== "slow" || direct.phase === "opening");
  const signIn = useCallback((next: string) => {
    if (direct.start(next)) return;
    router.push(`/signin?next=${encodeURIComponent(next)}`);
  }, [direct, router]);
  const signingIn = !!atSignIn;
  useEffect(() => { if (!signingIn) router.prefetch("/signin"); }, [router, signingIn]);
  // Gifts waiting to toast go with the popup open: its own feed shows them.
  const open = (mode: "photos" | "story") => {
    if (cause && atSignIn?.appUrl) return void window.open(`${atSignIn.appUrl}/cause/${cause.id}`, "_blank", "noopener");
    if (cause) { setToasts([]); setPopup({ cause, story: mode === "story", photo: story.at }); }
  };
  const close = useCallback(() => setPopup(null), []);
  const popupCause = popup ? causes.find(item => item.id === popup.cause.id) ?? null : null;

  const figures = cause ? causePeekAmounts(cause, prices, dollarsOnly) : null;
  const goal = figures?.goal?.replace(/\.00$/, "") ?? null;
  const progress = cause ? homeCauseProgress(cause) : 0;
  const wallet = cause?.organizer?.wallet;
  const rating = wallet ? ratings.get(wallet) : undefined;
  const place = cause?.organizer?.place?.split(",")[0]?.trim() ?? "";
  const donorCount = cause?.donorCount ?? 0;
  const donors = homeCount(locale, donorCount, "{count} donor", "{count} donors").replace(String(donorCount), MONEY_SLOT);
  const title = WELCOME_TITLE[locale] ?? WELCOME_TITLE.en;
  // The two photos after this one, across the causes, stacked behind the web story (the mockup's ghosts).
  const all = causes.flatMap(item => causeStoryPhotos(item));
  const offset = causes.slice(0, at).reduce((sum, item) => sum + causeStoryPhotos(item).length, 0) + story.at;
  const ahead = all.length > 1 ? [all[(offset + 1) % all.length], all[(offset + 2) % all.length]] : [];

  return <section className={styles.root} role={atSignIn ? undefined : "dialog"} aria-modal={atSignIn ? undefined : true} aria-labelledby="welcome-title" data-welcome=""
    data-web={web || undefined} data-web-wide={web || undefined} data-paused={popup ? "" : undefined}
    data-empty={catalog && !causes.length ? "" : undefined} data-testid="welcome">
    {web ? <div className={styles.silk} aria-hidden="true">
      {computer ? <SilkDrift className={styles.silkCanvas} palette="landing" paused={Boolean(popup)} /> : null}<i />
    </div> : null}
    {web && photos[story.at] ? <div className={styles.ghosts} aria-hidden="true">
      <MediaImg className={styles.glow} src={photos[story.at]} alt="" sizes="480px" minWidth={384} loading="lazy" />
      {ahead[1] ? <MediaImg className={styles.ghostFar} src={ahead[1]} alt="" sizes="760px" minWidth={828} loading="lazy" /> : null}
      {ahead[0] ? <MediaImg className={styles.ghostNear} src={ahead[0]} alt="" sizes="760px" minWidth={828} loading="lazy" /> : null}
    </div> : null}

    <section className={styles.stage} aria-label={welcomeCopy(locale, "Trending causes")}>
      <div className={styles.track} style={{ "--x": `translateX(${-story.at * 100}%)` } as CSSProperties} data-snap={story.story.snap || undefined} aria-hidden="true">
        {photos.map((src, slot) => <MediaImg key={`${cause?.id}-${slot}`} src={src} alt="" className={styles.photo} data-on={slot === story.at || undefined}
          sizes="(min-width: 1024px) 48vw, 100vw" minWidth={828} draggable={false} loading={Math.abs(slot - story.at) <= 1 ? "eager" : "lazy"}
          fetchPriority={at === 0 && slot === 0 ? "high" : undefined} />)}
      </div>
      {book && !still ? <MediaImg key={`book-${book.key}`} className={styles.book} src={book.src} alt="" sizes="(min-width: 1024px) 48vw, 100vw" minWidth={828} /> : null}
      {/* The shown photo's bar fills only while the story plays, from empty each time it starts, as its timer does (Welcome A
          v2 mockup: held, under a popup or under reduced motion until Play, it stands empty). */}
      {photos.length > 1 ? <div key={`bars-${arrival.visit}`} className={styles.bars} aria-hidden="true">
        {photos.map((src, slot) => <span key={`${src}-${slot}`}><i className={slot < story.at ? styles.done : slot === story.at && story.playing ? styles.now : undefined} /></span>)}
      </div> : <div className={styles.bars} aria-hidden="true" />}
      <div className={styles.top}>
        <span className={styles.brand}>{/* eslint-disable-next-line @next/next/no-img-element -- the app's own mark */}
          <img src="/salapi-mark-prototype.svg" width={28} height={28} alt="" />Salapi</span>
        {causes.length ? <button type="button" className={styles.play} aria-pressed={!paused} onClick={() => setHeld(!paused)}>
          {paused ? <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1.2v9.6L10.6 6 2 1.2Z" fill="currentColor" /></svg>
            : <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor" /></svg>}
          {welcomeCopy(locale, paused ? "Play" : "Pause")}</button> : null}
      </div>
      {toast ? <WelcomeToast key={`toast-${toast.cause.id}-${toast.donation.id}`} gift={toast} prices={prices} /> : null}
      {next && lastPhoto && !popup ? <button key={`next-${cause?.id}-${arrival.visit}`} type="button" className={styles.next}
        onClick={() => show((at + 1) % causes.length, false, photos[story.at] ?? null)}
        aria-label={welcomeCopy(locale, "Next campaign: {title}", { title: next.title })} data-testid="welcome-up-next">
        {next.coverSrc ? <MediaImg src={next.coverSrc} alt="" sizes="54px" minWidth={128} /> : null}
        <span className={styles.nx}><small>{welcomeCopy(locale, "Up next")}</small><b>{next.title}</b></span>
        <span className={styles.na} aria-hidden="true"><RiArrowRightLine size={16} /></span>
        <i className={styles.nb} data-run={story.playing || undefined} aria-hidden="true" />
      </button> : null}
      <div className={styles.taps}>
        {photos.length > 1 ? <>
          <button type="button" aria-label={welcomeCopy(locale, "Previous photo")} onClick={() => story.step(-1)} />
          <button type="button" aria-label={welcomeCopy(locale, "Next photo")} onClick={() => story.step(1)} />
        </> : null}
      </div>
      {cause ? <div key={`cause-${cause.id}-${arrival.visit}`} ref={calmIfHidden} className={styles.cause} data-testid="welcome-cause">
        <div className={styles.org}>
          {wallet ? <span className={styles.face}><AccountAvatar name={cause.organizer?.handle?.replaceAll("_", " ") ?? wallet}
            photoUrl={faces.get(wallet) ?? null} size={36} alt="" /></span> : null}
          <span className={styles.orgText}>
            {cause.organizer?.handle ? <b>@{cause.organizer.handle}</b> : null}
            {/* The rating and the place after it come together, so neither moves; a rating that could not be read is left out. */}
            <span className={styles.orgLine}>{webCopy(locale, "Organizer")}{rating === null || !wallet ? place ? ` · ${place}` : "" : <span className={styles.orgRated}
              data-rating-unread={rating ? undefined : ""}> · <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ffc53d"
              strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 2.8l2.84 5.75 6.35.92-4.6 4.48 1.09 6.32L12 17.29l-5.68 2.98 1.09-6.32-4.6-4.48 6.35-.92L12 2.8z" /></svg>
              {rating?.figure ? `${rating.figure}${rating.count ? ` (${rating.count.toLocaleString("en-US")})` : ""}` : webCopy(locale, "No ratings yet")}
              {place ? ` · ${place}` : ""}</span>}</span>
          </span>
        </div>
        <button type="button" className={styles.ctb} onClick={() => open("photos")} data-testid="welcome-cause-title"><span className={styles.ct}>{cause.title}</span></button>
        <div className={styles.fig}>
          {figures?.raised ? <span className={styles.big}><MoneyFlow value={figures.raised} /></span> : null}
          {/* One line also at 360 px, or the card grows under UP NEXT: a goal that is met is said in place of the goal and the donors. */}
          {causeGoalMetStillOpen(cause) ? <span>{causesCopy(locale, "Goal met, still open")}</span> : <>
            {goal ? <span>{causesCopy(locale, "raised of {goal}").replace("{goal}", goal)}</span> : null}
            <span aria-hidden="true">·</span>
            <span><MoneyLine line={donors} value={String(donorCount)} /></span></>}
        </div>
        <span className={styles.pg} role="img" aria-label={webCopy(locale, "{n}% of goal", { n: progress })}>
          <i style={{ transform: `scaleX(${Math.min(100, progress) / 100})` }} /></span>
        <button type="button" className={styles.rs} onClick={() => open("story")} data-testid="welcome-read-story">
          <RiBookOpenLine size={18} aria-hidden="true" />{webCopy(locale, "Read full story")}</button>
      </div> : catalog ? null : <div className={styles.cause} aria-busy="true"><span className={`sl-skel ${styles.skel}`} /></div>}
    </section>

    <section className={styles.panel}>
      <span className={styles.panelBrand}>{/* eslint-disable-next-line @next/next/no-img-element -- the app's own mark */}
        <img src="/salapi-mark-prototype.svg" width={40} height={40} alt="" />Salapi</span>
      <p className={styles.tk}><span className={styles.dot} aria-hidden="true" />{welcomeCopy(locale, "Live on Stellar Testnet")}</p>
      {atSignIn?.invitedBy ? <p className={styles.invited} data-testid="signin-invited"><RiUserAddLine size={16} aria-hidden="true" />
        {entryCopy(locale, "@{name} invited you", { name: atSignIn.invitedBy })}</p> : null}
      <h1 id="welcome-title" className={styles.ttl} aria-label={welcomeCopy(locale, "Community giving, traced on-chain.")}>
        <span aria-hidden="true"><span className={styles.dim}>{title[0][0]}</span>{title[0][1]}<br />
          <span className={styles.dim}>{title[1][0]}</span>{title[1][1]}</span>
      </h1>
      {signInError ? <p className={styles.alert} role="alert">{signInError}</p> : null}
      <div className={styles.btns}>
        <button ref={google} type="button" className={`${styles.btn} ${styles.pri}`} data-testid="welcome-google"
          disabled={googleBusy} aria-busy={googleBusy || undefined}
          onClick={() => { sparkAt(google.current, { color: "#fff" }); signIn(atSignIn?.next ?? (pathname || "/")); }}>
          <span className={styles.gg} aria-hidden="true"><GoogleMark size={16} /></span>{direct.phase === "signing"
            ? entryCopy(locale, "Signing you in…") : googleBusy ? entryCopy(locale, "Opening Google…")
              : welcomeCopy(locale, "Continue with Google")}</button>
        <button ref={guest} type="button" className={`${styles.btn} ${styles.gst}`} data-testid="welcome-guest"
          onClick={() => { sparkAt(guest.current, { color: "#fff" }); dismiss(); atSignIn?.onGuest(); }}>{welcomeCopy(locale, "Continue as guest")}</button>
        {sheetNote ? <p className={styles.note} role="status">{entryCopy(locale, sheetNote === "again"
          ? "Google's account list closed. Tap Continue with Google to choose an account again."
          : "Google's account list closed or didn't finish. Tap Continue with Google again to continue on Google's page.")}</p> : null}
        {otherWay ? <button type="button" className={styles.other} onClick={direct.other}
          disabled={googleBusy && direct.left !== "slow"}>{entryCopy(locale, "Other way to sign in with Google")}</button> : null}
        <p className={styles.pwr}><span>{welcomeCopy(locale, "Powered by")}</span>
          {/* eslint-disable-next-line @next/next/no-img-element -- the landing's own Stellar wordmark */}
          <img src="/landing/assets/stellar.png" width={64} height={16} alt="Stellar" /></p>
      </div>
    </section>

    {/* The cause as Home reads it again after each gift, so the popup's figures follow it. */}
    {popup && computer ? <WebQuickDonate cause={popupCause ?? popup.cause} story={popup.story} photo={popup.photo} onClose={close} atSignIn={atSignIn} /> : null}
    {popup && !computer ? <WelcomeSheet cause={popupCause ?? popup.cause} story={popup.story} photo={popup.photo} onClose={close} onSignIn={signIn} /> : null}
  </section>;
}

/** One confirmed gift: who gave how much, to which cause, for 2.8 s (Welcome.module.css .toast). */
function WelcomeToast({ gift: { donation, cause }, prices }: { gift: WelcomeGift; prices: ReturnType<typeof useMarketPrices>["prices"] }) {
  const { locale } = useT();
  const handle = donation.display.kind === "public_handle" ? donation.display.handle : null;
  const photo = donation.display.kind === "public_handle" ? donation.display.photoUrl ?? null : null;
  const amount = causeTickerAmount(donation.amountStroops, prices, /^v[345]-/.test(cause.id) ? "USDC" : "XLM").text.replace(/\.00$/, "");
  const name = handle ? `@${handle}` : welcomeCopy(locale, "A donor");
  const line = welcomeCopy(locale, "{name} just gave {amount}");
  return <div className={styles.toast} role="status" data-testid="welcome-toast">
    {/* The account's photo, else its initial in the brand circle (Welcome A v2 §6, mockup .toast .av). */}
    {handle && photo ? <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={photo} size={32} alt="" />
      : <span className={styles.av} aria-hidden="true">{handle ? handle[0].toUpperCase() : <RiHeart3Fill size={14} />}</span>}
    <span className={styles.toastText}>
      <span>{line.split(/(\{name\}|\{amount\})/).map((bit, index) => bit === "{name}" ? <b key={index}>{name}</b>
        : bit === "{amount}" ? <b key={index}>{amount}</b> : bit)}</span>
      <span className={styles.toastTo}>{welcomeCopy(locale, "to {cause}", { cause: cause.title })}</span>
    </span>
  </div>;
}
