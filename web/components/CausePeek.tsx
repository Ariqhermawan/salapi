"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type CSSProperties, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine, RiFireFill, RiFlag2Fill, RiPlayFill, RiSparkling2Fill } from "@remixicon/react";
import { loadCauseScreen, loadDonateScreen } from "@/components/cause/CauseScreens";
import { hasAuthCookie } from "@/lib/supabase/client";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown } from "@/components/WebView";
import { causeGoalMetStillOpen } from "@/lib/cause-deployment";
import { homeCauseHref, homeCauseProgress, type HomeCause, type HomePickKind } from "@/lib/home-campaigns";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { validateMarketPrices } from "@/lib/market-prices";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { causeDaysLeft } from "@/lib/cause-v2-view";
import { VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { homeCopy, homeCount } from "@/lib/i18n/revamp-home";
import { entryCopy } from "@/lib/i18n/home-entry";
import { PROTOTYPE_CATEGORY_ASSETS, type PrototypeCause } from "@/lib/prototype-causes";
import { keepCauseCard, shownCover } from "@/lib/ui/cause-card-handoff";
import { flyPhoto } from "@/lib/ui/fly-photo";
import { whenScreenSettled } from "@/lib/ui/screen-settled";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { useConnectionAllowsExtras } from "@/lib/ui/useConnectionAllowsExtras";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";
import { OrganizerRowView } from "@/components/ui/CauseOrganizerRow";
import MediaImg from "@/components/ui/MediaImg";
import { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import { pullDown } from "@/lib/ui/pull-down";
import styles from "./CausePeek.module.css";

/** The story and the gifts under the figures: a download of its own, asked for once the screen behind has settled. When it cannot
 *  be fetched the popup stays as it is, with Full page and Donate. */
const loadDetails = () => import("@/components/CausePeekDetails").catch(() => ({ default: () => null }));
const CausePeekDetails = dynamic(loadDetails, { ssr: false });
/** How long the popup takes to rise and to go (CausePeek.module.css), in ms. */
const OPEN_MS = 320, CLOSE_MS = 220;

export const PICK_LABEL: Record<HomePickKind, string> = { trending: "Trending", new: "New", almost: "Almost there" };
const PICK_ICON = { trending: RiFireFill, new: RiSparkling2Fill, almost: RiFlag2Fill };

/** What the popup's causes stand under, its heading: the tag, tab or category. `key` names one opening of it. */
type PeekHead = { key: string; label: string; icon?: ReactNode };
/** A Home tag's heading. */
export function pickHead(kind: HomePickKind, locale: ReturnType<typeof useT>["locale"]): PeekHead {
  const Icon = PICK_ICON[kind];
  return { key: kind, label: homeCopy(locale, PICK_LABEL[kind]), icon: <Icon size={20} data-pick={kind} /> };
}

type Props = {
  head: PeekHead | null;
  causes: HomeCause[];
  start: string | null;
  now: string;
  /** No tap opened it: the address holds it (Back from the cause's full page, or a link). It stands there as it was left and does
   *  not open again (owner's recording, 28 Dec 2026: the sheet rose and the amount rolled from $0 once more). */
  stands?: boolean;
  onClose: () => void;
  /** The cause in view changed. */
  onMove?: (id: string) => void;
  returnFocus: () => HTMLElement | null | undefined;
};

/** The popup a cause card opens (source `CausePeek.tsx`; Ariq, 2026-11-30: "jangan pindah halaman tapi jadi popup
 *  yg bisa di swipe gitu sesuai kategori yg dia klik"). It lies over Home, which does not move, and holds only the
 *  causes of the tag that was tapped, opening on that card's cause. A swipe sideways moves between them; Donate
 *  stays at the bottom for the cause in view, and "Full page" opens the cause page. Home keeps it in the address
 *  (`?pick=…&cause=…`), so the phone's back closes it. Donate, Saved causes and an organizer's page open it from their
 *  cards too (`CardPeek` below). */
export default function CausePeek({ head, causes, start, now, stands = false, onClose, onMove, returnFocus }: Props) {
  const key = head?.key;
  const [shown, setShown] = useState<{ head: PeekHead; causes: HomeCause[]; start: string | null; now: string; from: HomeCause[]; back: boolean } | null>(null);
  // A cause that leaves the list while its popup is open (it filled up, or its deadline passed) does not close it.
  const open = !!head && (causes.length > 0 || shown?.head.key === key);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => { setHost(document.getElementById("phone-layer")); }, []);
  const extras = useConnectionAllowsExtras();
  useEffect(() => extras ? whenScreenSettled(() => { void loadDetails(); }) : undefined, [extras]);
  // Taken over while drawing, not in an effect after it, so the tap's own frame already has the popup (27 Dec 2026: 0.2 s from
  // the finger to the first frame). One opening keeps its row: each cause takes its new figures, and one that has left stays as
  // it last was, so the cause in view, and the one Donate gives to, never becomes the next in line. `start` and the heading are
  // read once per opening: Home's address follows the cause in view while it is open.
  if (open && head && (shown?.head.key !== key || shown?.from !== causes)) setShown(shown?.head.key === key && shown
    ? { ...shown, causes: shown.causes.map(was => causes.find(cause => cause.id === was.id) ?? was), now: causes.length ? now : shown.now, from: causes }
    : { head, causes, start, now, from: causes, back: stands });
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => setShown(null), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!shown || !host) return null;
  return createPortal(<Sheet key={shown.head.key} head={shown.head} causes={shown.causes} start={shown.start} now={shown.now} back={shown.back} visible={open} onClose={onClose} onMove={onMove} returnFocus={returnFocus} />, host);
}

/** Donate, Saved causes and an organizer's page: what a tap on a card passes on, and the causes its popup swipes between. */
export type PeekGroup = { label: string; icon?: ReactNode; causes: readonly PrototypeCause[] };
export type OpenPeek = (event: ReactMouseEvent<HTMLElement>, id: string, group: PeekGroup) => void;

/**
 * The same popup from the cards of Donate, Saved causes and an organizer's page (owner, 26 Dec 2026: a tap on a cause's
 * photo or title opens the popup everywhere, as on Home; until then those cards left for the cause's page). The card stays a
 * link to that page, for a long press, a new tab, and a tap before the app's code is in; a cause that takes no gifts now, or an
 * earlier one (v1 or v2), has no `peek` (lib/home-campaigns.ts cardPeek) and opens it as before. Drawn from what the card was drawn from,
 * so the tap waits for no read. On a computer the web version has its own popup (components/web/WebCauseLinks).
 * The phone's Back closes it as it does every sheet of these screens (lib/ui/useBackCloses.ts), and the page behind never moves.
 * It holds its own state, so opening it does not draw the whole list again.
 */
export function CardPeek({ ref, cards }: { ref: Ref<OpenPeek>; /** The screen's causes as they are now: a new gift moves the popup's figures too. */ cards: readonly PrototypeCause[] }) {
  const web = useWebLayoutShown();
  const [opened, setOpened] = useState<{ head: PeekHead; ids: string[]; start: string } | null>(null);
  const card = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setOpened(null), []);
  useImperativeHandle(ref, () => (event, id, { causes, ...head }) => {
    if (web || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !causes.some(cause => cause.id === id && cause.peek)) return;
    event.preventDefault();
    card.current = event.currentTarget;
    setOpened({ head: { ...head, key: id }, ids: causes.map(cause => cause.id), start: id });
  }, [web]);
  const peeks = opened ? opened.ids.flatMap(id => cards.find(cause => cause.id === id)?.peek ?? []) : [];
  useBackCloses(opened !== null, close);
  return <CausePeek head={opened?.head ?? null} causes={peeks.map(peek => peek.cause)} start={opened?.start ?? null} now={peeks[0]?.now ?? "0"}
    onClose={close} returnFocus={() => card.current} />;
}

function Sheet({ head, causes, start, now, back, visible, onClose, onMove, returnFocus }: {
  head: PeekHead; causes: HomeCause[]; start: string | null; now: string; /** Come back to, not opened. */ back: boolean; visible: boolean;
  onClose: () => void; onMove?: (id: string) => void; returnFocus: () => HTMLElement | null | undefined;
}) {
  const { locale } = useT();
  const { label } = head;
  const sheet = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  // Read once: the address follows the cause in view, and the track must not jump back to it mid-swipe.
  const [first] = useState(() => Math.max(0, causes.findIndex(cause => cause.id === start)));
  const [opened] = useState(() => causes[first] && homeCauseHref(causes[first].id));
  const [at, setAt] = useState(first);
  const count = causes.length;
  const cause = causes[Math.min(at, count - 1)];
  // The organizers' profile photos, read when the peek opens (never on Home's first load).
  const photos = usePublicAccountPhotos(causes.map(item => item.organizer?.wallet));
  // Their ratings as their profile computes them (finished causes included), read when the peek opens, the cause in
  // view first [C1].
  const ratings = usePublicOrganizerRatings(causes.map(item => item.organizer?.wallet), cause?.organizer?.wallet);
  const focusBack = useRef(returnFocus);
  useEffect(() => { focusBack.current = returnFocus; }, [returnFocus]);

  const left = (i: number) => (track.current?.children[i] as HTMLElement | undefined)?.offsetLeft ?? 0;
  // The tap's own frame draws the sheet, the photo and the title: what the eye gets first. The rest is drawn, and the focus moved
  // (which lays the page out once more), a frame later, while the sheet is already rising.
  const [begun, setBegun] = useState(back);
  useEffect(() => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setBegun(true)); });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!begun) return;
    const opener = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    return () => { (focusBack.current() ?? opener)?.focus?.({ preventScroll: true }); };
  }, [begun]);
  // It opens on the tapped card's cause, with no cause before it flashing by, and that card's photo grows into the popup's.
  const land = useRef(() => {});
  useLayoutEffect(() => {
    if (!track.current || !sheet.current) return;
    if (first) track.current.scrollLeft = left(first);
    if (back) return;
    // Reopened on another cause than the card shows (a swipe, its full page, then Back): the sheet rises alone.
    const card = focusBack.current(), shows = card?.dataset.causeHref;
    return land.current = flyPhoto(shows && shows !== opened ? null : card, track.current.children[first]?.querySelector<HTMLElement>("[data-peek-photo]") ?? null, sheet.current);
  }, [first, opened, back]);
  useEffect(() => { if (cause) onMove?.(cause.id); }, [cause, onMove]);
  // The causes beside it are drawn once the sheet has risen, so the tap's own frame draws one cause only.
  const [risen, setRisen] = useState(back);
  useEffect(() => { const timer = window.setTimeout(() => setRisen(true), OPEN_MS); return () => window.clearTimeout(timer); }, []);
  // The cause's page and Donate are one tap away: both are fetched whole, their code too, for the cause the popup stays on, so the
  // tap opens them at once (27 Dec 2026: a second of loading frame each), and so is its organizer's (PeekCause; two seconds of it).
  // One reached by a swipe waits a second, so a look through the row does not ask the server for every page in it; nothing with
  // Data Saver or on a 2G/3G-class connection. Its loading frame is the first part of the page's own answer, so a tap in between
  // shows it; asked for by itself it waits for the page's title too. A guest's Donate is a way to Sign in, so only its frame is
  // fetched. What was fetched is up to five minutes old at the tap: lib/ui/useNewReads.ts.
  const [stayed, setStayed] = useState<{ on: string; signedIn: boolean } | null>(null);
  const id = cause?.id, tapped = at === first, extras = useConnectionAllowsExtras(), ahead = extras && stayed?.on === id;
  useEffect(() => {
    if (!id) return;
    const timer = window.setTimeout(() => setStayed({ on: id, signedIn: hasAuthCookie() }), tapped ? OPEN_MS : 1_000);
    return () => window.clearTimeout(timer);
  }, [id, tapped]);
  useEffect(() => { if (id && ahead) loadDonateScreen(id); }, [id, ahead]);
  useEffect(() => { if (id && ahead) loadCauseScreen(id); }, [id, ahead]);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!visible || !sheet.current) return;
    const letGo = pullDown(sheet.current, () => close.current());
    // Closed while the photo is still on its way: it goes with the sheet.
    return () => { letGo(); land.current(); };
  }, [visible]);

  // A tap on a dot glides there; a key jumps (and nothing glides under reduced motion).
  const go = useCallback((i: number, glide = true) => {
    const to = Math.max(0, Math.min(count - 1, i));
    const calm = !glide || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.current?.scrollTo({ left: left(to), behavior: calm ? "auto" : "smooth" });
  }, [count]);
  const onScroll = () => {
    const element = track.current;
    if (!element) return;
    let near = 0;
    for (let i = 1; i < element.children.length; i++) if (Math.abs(left(i) - element.scrollLeft) < Math.abs(left(near) - element.scrollLeft)) near = i;
    if (near !== at) setAt(near);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if ((event.target as HTMLElement).closest?.("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      go(at + (event.key === "ArrowRight" ? 1 : -1), false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, go, onClose]);

  // Tab goes round inside the popup, never on to the page behind it.
  const keepTab = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Tab") return;
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href]:not([tabindex='-1']), button")].filter(node => !node.closest("[inert]"));
    const from = document.activeElement, to = event.shiftKey ? stops.at(-1) : stops[0];
    if (from !== (event.shiftKey ? stops[0] : stops.at(-1)) && !(event.shiftKey && from === event.currentTarget)) return;
    event.preventDefault();
    to?.focus({ preventScroll: true });
  };

  // The next page's loading frame draws this cause at once (components/route-loading).
  const keep = () => keepCauseCard(cause.id, { title: cause.title, cover: cause.coverSrc ?? null, organizer: !cause.organizer ? ""
    : cause.organizer.handle ? `@${cause.organizer.handle}` : `${cause.organizer.wallet.slice(0, 6)}…${cause.organizer.wallet.slice(-4)}`,
    shown: cause.coverSrc && track.current?.children[at]?.querySelector("img")?.currentSrc || undefined, thumbs: (cause.morePhotos?.length ?? 0) + (cause.video ? 1 : 0) });
  // The tapped link lets go of the focus while its page is on the way: a page taken out with the focus still in it is worked out
  // once more just before it goes (a seventh of a second on a phone). Pressed with a key (detail 0), the focus stays in the popup.
  const leave = (event: ReactMouseEvent) => { keep(); if (event.detail && !event.metaKey && !event.ctrlKey && !event.shiftKey) (document.activeElement as HTMLElement | null)?.blur(); };
  // Donate opens Donate, not the cause page on the way to it; a Cause v1 donates on its own page.
  const page = homeCauseHref(cause.id), donate = page.startsWith("/cause/") ? `/donate/${cause.id}` : `${page}?donate=1`;

  return <div className={styles.layer} data-open={visible} data-back={back || undefined}>
    <button type="button" className={styles.overlay} aria-label={entryCopy(locale, "Close")} tabIndex={-1} onClick={onClose} />
    {/* A link to the page behind it, the organizer's name on the organizer's own page, only closes it: stopped before the
        link opens that page again. */}
    <div ref={sheet} className={styles.sheet} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} data-testid="cause-peek"
      onKeyDown={keepTab}
      onClickCapture={event => { if ((event.target as HTMLElement).closest("a")?.pathname === window.location.pathname) { event.preventDefault(); onClose(); } }}>
      <div className={styles.handle} aria-hidden="true" data-sheet-grab="" />
      <div className={styles.head} data-sheet-grab="">
        <div className={styles.title}>
          <p className={styles.name} aria-hidden="true">{head.icon}{label}</p>
          {count > 1 && <p className={styles.count} aria-live="polite">{entryCopy(locale, "{n} of {count}", { n: at + 1, count })}</p>}
        </div>
        <button type="button" className={styles.close} aria-label={entryCopy(locale, "Close")} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
      </div>
      {count > 1 && <div className={styles.dots} role="group" aria-label={homeCopy(locale, "Causes")} data-sheet-grab="">
        {causes.map((item, i) => <button key={item.id} type="button" aria-label={entryCopy(locale, "{n} of {count}", { n: i + 1, count })}
          aria-current={i === at || undefined} onClick={() => go(i)} />)}
      </div>}
      <div ref={track} className={styles.track} role="group" aria-roledescription="carousel" aria-label={label} onScroll={onScroll}>
        {causes.map((item, i) => <section key={item.id} className={styles.page} role="group" aria-roledescription="slide" aria-label={item.title} inert={i !== at} data-sheet-scroll="">
          {/* Two swipes each way are drawn: a tag can hold dozens, and the tap waited for all of them and their photos. */}
          {Math.abs(i - at) <= (risen ? 2 : 0) && <PeekCause cause={item} now={now} photoUrl={item.organizer ? photos.get(item.organizer.wallet) ?? null : null}
            rating={item.organizer ? ratings.get(item.organizer.wallet) ?? null : null} inView={i === at} more={extras && risen} ahead={ahead && i === at} arrives={i === first && !back} back={back} begun={begun} closing={!visible} onOpenPage={keep} />}
        </section>)}
      </div>
      {/* Donate for the cause in view, where the cause page keeps it: the pinned glass bar. */}
      <div className={styles.actions}>
        <Link className={styles.full} href={page} prefetch={ahead} onClick={leave}>{entryCopy(locale, "Full page")}</Link>
        <Link className={styles.donate} href={donate} prefetch={ahead && (stayed?.signedIn || undefined)} onClick={leave} data-testid="cause-peek-donate" data-quick-donate="">
          {entryCopy(locale, "Donate")}
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m13.17 12-4.95-4.95 1.41-1.41L16 12l-6.37 6.36-1.41-1.41z" /></svg>
        </Link>
      </div>
    </div>
  </div>;
}

/** The strip moved aside by itself once since the app opened, to show that there are more photos. */
let nudged = false;

/** The cause's photos, then its video, side by side in one frame that keeps its size (owner, 27 Dec 2026: "gambar nya gabisa di
 *  slide"). A plain sideways scroller, so a finger that goes on past the last photo, or before the first, moves the row of causes
 *  behind it, and one that goes up or down is the popup's as anywhere else. A tap on any of them opens the full page. The second
 *  photo is asked for as this cause is in view with the sheet in its place (`next`), each one after it when a swipe gets there. */
function PeekPhotos({ cause, next, page, onOpenPage }: { cause: HomeCause; next: boolean; page: string; onOpenPage: () => void }) {
  const { locale } = useT();
  // The tapped card's own photo until this wider one is here, as the cause's page has it.
  const [shown] = useState(() => shownCover(cause.id));
  const [at, setAt] = useState(0), [far, setFar] = useState(0), [settled, setSettled] = useState(next);
  if (next && !settled) setSettled(true);
  const photos = cause.coverSrc ? [cause.coverSrc, ...cause.morePhotos ?? []] : [], video = cause.coverSrc ? cause.video : undefined;
  const total = photos.length + (video ? 1 : 0), drawn = (i: number) => i <= far + (settled ? 1 : 0);
  const art = Object.hasOwn(PROTOTYPE_CATEGORY_ASSETS, cause.category) ? PROTOTYPE_CATEGORY_ASSETS[cause.category] : undefined;
  // The title under them is the same link by name, so a keyboard meets it once, and a screen reader too when there is one photo.
  const link = { href: page, prefetch: false, onClick: onOpenPage, tabIndex: -1, className: styles.hero };
  const onScroll = ({ currentTarget: strip }: { currentTarget: HTMLElement }) => {
    const place = strip.scrollLeft / (strip.clientWidth || 1);
    delete strip.dataset.nudge;
    setAt(Math.round(place));
    setFar(was => Math.max(was, Math.ceil(place - 0.01)));
  };
  const onNext = (event: { currentTarget: HTMLElement }) => {
    event.currentTarget.dataset.in = "";
    const strip = event.currentTarget.closest<HTMLElement>("[data-peek-strip]");
    if (nudged || !strip || strip.scrollLeft) return;
    nudged = true;
    strip.dataset.nudge = "";
  };
  // For whoever has no swipe (a keyboard, a mouse, a switch): round again after the last. Nothing glides under reduced motion.
  const strip = useRef<HTMLDivElement>(null);
  const turn = () => strip.current?.scrollTo({ left: ((at + 1) % total) * strip.current.clientWidth,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return <div className={styles.photos} data-peek-photo="" data-photo={photos.length ? undefined : "none"}>
    <div ref={strip} className={styles.strip} tabIndex={-1} data-peek-strip="" onScroll={total > 1 ? onScroll : undefined}>
      {!photos.length && <Link {...link} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {art ? <img className={styles.art} src={art} alt="" /> : null}
      </Link>}
      {/* Catalog photos are validated public media on the configured origin. */}
      {photos.map((src, i) => <Link key={src} {...link} style={i ? undefined : shown}
        {...(total > 1 ? { "aria-label": entryCopy(locale, "Photo {n} of {total}", { n: i + 1, total }) } : { "aria-hidden": true })}>
        {drawn(i) && <MediaImg src={src} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} onLoad={i ? onNext : undefined} data-later={i ? "" : undefined} />}
      </Link>)}
      {/* Its first frame under a play mark, as the cause's page draws it: no poster is made for the video. */}
      {video && <Link {...link} aria-label={entryCopy(locale, "Video, {n} of {total}", { n: total, total })}>
        {drawn(total - 1) && <video src={`${video}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />}
        <span className={styles.play}><RiPlayFill size={24} aria-hidden="true" /></span>
      </Link>}
    </div>
    <span className={styles.chip}>{homeCopy(locale, cause.category)}</span>
    {total > 1 && <button type="button" className={styles.nth} aria-label={`${entryCopy(locale, "Next photo")}, ${at + 1}/${total}`} onClick={turn} data-testid="cause-peek-nth">{at + 1}/{total}</button>}
  </div>;
}

/** One cause from the verified catalog: its photos with its category, the title, the organizer (prototype
 *  `CauseOrganizer`) and what it has raised toward its goal, as the cause page shows them, then its story and newest gifts for
 *  whoever scrolls on. The photos and the title open the cause's full page, as "Full page" does (Ariq, 27 Dec 2026). */
function PeekCause({ cause, now, photoUrl, rating, inView, more, ahead, arrives, back, begun, closing, onOpenPage }: {
  cause: HomeCause; now: string; photoUrl: string | null; rating: PublicCauseOrganizer["rating"]; inView: boolean;
  /** The sheet is in its place and the connection takes photos nobody has swiped to yet. */ more: boolean; /** The popup stayed on it: its organizer's page is fetched. */ ahead: boolean;
  /** The cause it opened on: its parts rise in after one another, once. */ arrives: boolean; /** The popup was come back to: its figures stand. */ back: boolean; /** The popup's first frame is out. */ begun: boolean; closing: boolean; onOpenPage: () => void;
}) {
  const { locale } = useT();
  // Come into view once: only then is the story read, does the bar fill and does the amount roll (Ariq, 27 Dec 2026), so a swipe
  // shows each cause arriving and nothing is spent on one that was never seen. Both wait for the sheet to be in its place.
  // Under reduced motion the amount and the bar stand there from the start; a popup that is going away starts nothing.
  const [seen, setSeen] = useState(false), [arrived, setArrived] = useState(() => back && inView || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (!inView || closing) return;
    setSeen(true);
    const timer = window.setTimeout(() => setArrived(true), arrives ? OPEN_MS : 60);
    return () => window.clearTimeout(timer);
  }, [inView, arrives, closing]);
  const { prices: marketPrices } = useMarketPrices();
  const checked = validateMarketPrices(marketPrices);
  // A v3 cause is USDC; an earlier XLM cause reads in dollars once the phase is `default` ([C8]; owner decision 7 Dec 2026).
  const amounts = causePeekAmounts(cause, checked.status === "unavailable" ? null : checked, useCatalogDollarsOnly());
  const progress = homeCauseProgress(cause);
  const percent = `${progress}%`;
  const daysLeft = causeDaysLeft(cause.fundingDeadline, now);
  const deadline = daysLeft < 1 ? entryCopy(locale, "Ends today") : homeCount(locale, daysLeft, "{count} day left", "{count} days left");
  const donors = cause.recentDonorCount ? cause.recentDonorCount === 1 ? entryCopy(locale, "1 donor this week")
    : entryCopy(locale, "{count} donors this week", { count: cause.recentDonorCount }) : null;
  const page = homeCauseHref(cause.id);
  const rise = (i: number) => arrives ? { className: styles.rise, style: { "--i": i } as CSSProperties } : {};
  return <>
    <PeekPhotos cause={cause} next={inView && more} page={page} onOpenPage={onOpenPage} />
    <div {...rise(0)}><h3 className={styles.causeTitle}><Link href={page} prefetch={false} onClick={onOpenPage}>{cause.title}</Link></h3></div>
    {begun && <>
    {cause.organizer && <div {...rise(1)}><div className={styles.organizer} data-testid="cause-peek-organizer">
      <OrganizerRowView wallet={cause.organizer.wallet} handle={cause.organizer.handle} place={cause.organizer.place} photoUrl={photoUrl}
        rating={rating} prefetch={ahead && window.location.pathname !== `/organizer/${cause.organizer.handle}` || undefined} />
    </div></div>}
    <div {...rise(2)}><div className={styles.funding}>
      {amounts.unit === "XLM" ? <>
        <p className={styles.raised} data-waits={!arrived || undefined}><MoneyLine line={entryCopy(locale, "{amount} XLM raised", { amount: MONEY_SLOT })} value={amounts.raised} arrived={arrived} /></p>
        <p className={styles.goal}>{entryCopy(locale, "Goal {amount} XLM", { amount: amounts.goal })}</p>
      </> : <>
        <p className={styles.raised} data-waits={!arrived || undefined}>{amounts.raised === null ? VALUE_UNAVAILABLE[locale] : <MoneyLine line={entryCopy(locale, "{amount} raised", { amount: MONEY_SLOT })} value={amounts.raised} arrived={arrived} />}</p>
        {amounts.goal !== null && <p className={styles.goal}>{entryCopy(locale, "Goal {amount}", { amount: amounts.goal })}</p>}
      </>}
      <span className={styles.progress} role="img" aria-label={homeCopy(locale, "{percent} of goal").replace("{percent}", percent)}>
        <span style={{ translate: `${(arrived ? Math.min(100, progress) : 0) - 100}% 0` }} />
      </span>
      <p className={styles.meta}><span><span>{deadline}</span>{donors && <>{" "}<span aria-hidden="true">·</span>{" "}<span>{donors}</span></>}</span><span className={styles.share}>{percent}</span></p>
      {causeGoalMetStillOpen(cause) && <p className={styles.meta}>{causesCopy(locale, "Goal met, still open")}</p>}
    </div></div>
    {seen && <div {...rise(3)}><CausePeekDetails cause={cause} inView={inView} closing={closing} onOpenPage={onOpenPage} /></div>}
    </>}
  </>;
}
