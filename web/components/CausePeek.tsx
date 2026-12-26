"use client";

import Link from "next/link";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine, RiFireFill, RiFlag2Fill, RiSparkling2Fill } from "@remixicon/react";
import { loadDonateScreen } from "@/components/cause/CauseScreens";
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
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { useConnectionAllowsExtras } from "@/lib/ui/useConnectionAllowsExtras";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import type { PublicCauseOrganizer } from "@/lib/cause-organizer";
import { OrganizerRowView } from "@/components/ui/CauseOrganizerRow";
import MediaImg from "@/components/ui/MediaImg";
import styles from "./CausePeek.module.css";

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
export default function CausePeek({ head, causes, start, now, onClose, onMove, returnFocus }: Props) {
  const key = head?.key;
  const [shown, setShown] = useState<{ head: PeekHead; causes: HomeCause[]; start: string | null; now: string } | null>(null);
  // A cause that leaves the list while its popup is open (it filled up, or its deadline passed) does not close it.
  const open = !!head && (causes.length > 0 || shown?.head.key === key);
  const [visible, setVisible] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => { setHost(document.getElementById("phone-layer")); }, []);
  useEffect(() => {
    if (open && head) {
      // One opening keeps its row: each cause takes its new figures, and one that has left stays as it last was, so the cause
      // in view, and the one Donate gives to, never becomes the next in line.
      setShown(current => current && current.head.key === key ? { ...current, causes: current.causes.map(was => causes.find(cause => cause.id === was.id) ?? was), now: causes.length ? now : current.now }
        : { head, causes, start, now });
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setShown(null), 200);
    return () => window.clearTimeout(timer);
    // `start` and the heading are read once per opening: Home's address follows the cause in view while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key, causes, now]);

  if (!shown || !host) return null;
  return createPortal(<Sheet key={shown.head.key} {...shown} visible={visible && open} onClose={onClose} onMove={onMove} returnFocus={returnFocus} />, host);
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

function Sheet({ head, causes, start, now, visible, onClose, onMove, returnFocus }: {
  head: PeekHead; causes: HomeCause[]; start: string | null; now: string; visible: boolean;
  onClose: () => void; onMove?: (id: string) => void; returnFocus: () => HTMLElement | null | undefined;
}) {
  const { locale } = useT();
  const { label } = head;
  const sheet = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  // Read once: the address follows the cause in view, and the track must not jump back to it mid-swipe.
  const [first] = useState(() => Math.max(0, causes.findIndex(cause => cause.id === start)));
  const [at, setAt] = useState(first);
  const [drag, setDrag] = useState(0);
  const dragFrom = useRef<number | null>(null);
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
  // It opens on the tapped card's cause, with no cause before it flashing by.
  useLayoutEffect(() => { if (track.current) track.current.scrollLeft = left(first); }, [first]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    return () => { (focusBack.current() ?? opener)?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => { if (cause) onMove?.(cause.id); }, [cause, onMove]);
  // Donate is one tap away: its code is asked for now, as the cause's page does. With Data Saver or on a 2G/3G-class connection
  // neither that nor the two pages' loading frames are fetched ahead, as the cards' own are not.
  const id = cause?.id, ahead = useConnectionAllowsExtras();
  useEffect(() => { if (id && ahead) loadDonateScreen(id); }, [id, ahead]);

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
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href], button")].filter(node => !node.closest("[inert]"));
    const from = document.activeElement, to = event.shiftKey ? stops.at(-1) : stops[0];
    if (from !== (event.shiftKey ? stops[0] : stops.at(-1)) && !(event.shiftKey && from === event.currentTarget)) return;
    event.preventDefault();
    to?.focus({ preventScroll: true });
  };

  // The handle and the head row drag the sheet down; past a third of a hand's width it closes.
  const grab = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    dragFrom.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => { if (dragFrom.current !== null) setDrag(Math.max(0, event.clientY - dragFrom.current)); };
  const release = () => {
    if (dragFrom.current === null) return;
    dragFrom.current = null;
    if (drag > 96) onClose();
    setDrag(0);
  };
  // The next page's loading frame draws this cause at once (components/route-loading).
  const keep = () => keepCauseCard(cause.id, { title: cause.title, cover: cause.coverSrc ?? null, organizer: !cause.organizer ? ""
    : cause.organizer.handle ? `@${cause.organizer.handle}` : `${cause.organizer.wallet.slice(0, 6)}…${cause.organizer.wallet.slice(-4)}`,
    shown: cause.coverSrc && track.current?.children[at]?.querySelector("img")?.currentSrc || undefined });
  // Donate opens Donate, not the cause page on the way to it; a Cause v1 donates on its own page.
  const page = homeCauseHref(cause.id), donate = page.startsWith("/cause/") ? `/donate/${cause.id}` : `${page}?donate=1`;
  const grabProps = { onPointerDown: grab, onPointerMove: move, onPointerUp: release, onPointerCancel: release, "data-sheet-grab": "" };

  return <div className={styles.layer} data-open={visible}>
    <button type="button" className={styles.overlay} aria-label={entryCopy(locale, "Close")} tabIndex={-1} onClick={onClose} />
    {/* A link to the page behind it, the organizer's name on the organizer's own page, only closes it: stopped before the
        link opens that page again. */}
    <div ref={sheet} className={styles.sheet} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} data-testid="cause-peek"
      onKeyDown={keepTab}
      onClickCapture={event => { if ((event.target as HTMLElement).closest("a")?.pathname === window.location.pathname) { event.preventDefault(); onClose(); } }}
      style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}>
      <div className={styles.handle} aria-hidden="true" {...grabProps} />
      <div className={styles.head} {...grabProps}>
        <div className={styles.title}>
          <p className={styles.name} aria-hidden="true">{head.icon}{label}</p>
          {count > 1 && <p className={styles.count} aria-live="polite">{entryCopy(locale, "{n} of {count}", { n: at + 1, count })}</p>}
        </div>
        <button type="button" className={styles.close} aria-label={entryCopy(locale, "Close")} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
      </div>
      {count > 1 && <div className={styles.dots} role="group" aria-label={homeCopy(locale, "Causes")} {...grabProps}>
        {causes.map((item, i) => <button key={item.id} type="button" aria-label={entryCopy(locale, "{n} of {count}", { n: i + 1, count })}
          aria-current={i === at || undefined} onClick={() => go(i)} />)}
      </div>}
      <div ref={track} className={styles.track} role="group" aria-roledescription="carousel" aria-label={label} onScroll={onScroll}>
        {causes.map((item, i) => <section key={item.id} className={styles.page} role="group" aria-roledescription="slide" aria-label={item.title} inert={i !== at}>
          {/* Two swipes each way are drawn: a tag can hold dozens, and the tap waited for all of them and their photos. */}
          {Math.abs(i - at) <= 2 && <PeekCause cause={item} now={now} photoUrl={item.organizer ? photos.get(item.organizer.wallet) ?? null : null}
            rating={item.organizer ? ratings.get(item.organizer.wallet) ?? null : null} />}
        </section>)}
      </div>
      {/* Donate for the cause in view, where the cause page keeps it: the pinned glass bar. */}
      <div className={styles.actions}>
        <Link className={styles.full} href={page} prefetch={ahead ? undefined : false} onClick={keep}>{entryCopy(locale, "Full page")}</Link>
        <Link className={styles.donate} href={donate} prefetch={ahead ? undefined : false} onClick={keep} data-testid="cause-peek-donate" data-quick-donate="">
          {entryCopy(locale, "Donate")}
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m13.17 12-4.95-4.95 1.41-1.41L16 12l-6.37 6.36-1.41-1.41z" /></svg>
        </Link>
      </div>
    </div>
  </div>;
}

/** One cause from the verified catalog: the cover with its category, the title, the organizer (prototype
 *  `CauseOrganizer`) and what it has raised toward its goal, as the cause page shows them. The story, Activity and
 *  Proof are on the cause's full page. */
function PeekCause({ cause, now, photoUrl, rating }: {
  cause: HomeCause; now: string; photoUrl: string | null; rating: PublicCauseOrganizer["rating"];
}) {
  const { locale } = useT();
  // The tapped card's own photo until this wider one is here, as the cause's page has it.
  const [shown] = useState(() => shownCover(cause.id));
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
  const art = Object.hasOwn(PROTOTYPE_CATEGORY_ASSETS, cause.category) ? PROTOTYPE_CATEGORY_ASSETS[cause.category] : undefined;
  return <>
    <div className={styles.hero} style={shown} data-photo={cause.coverSrc ? undefined : "none"}>
      {/* Catalog covers are validated public media on the configured origin. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {cause.coverSrc ? <MediaImg src={cause.coverSrc} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} /> : art ? <img className={styles.art} src={art} alt="" /> : null}
      <span className={styles.chip}>{homeCopy(locale, cause.category)}</span>
    </div>
    <h3 className={styles.causeTitle}>{cause.title}</h3>
    {cause.organizer && <div className={styles.organizer} data-testid="cause-peek-organizer">
      <OrganizerRowView wallet={cause.organizer.wallet} handle={cause.organizer.handle} place={cause.organizer.place} photoUrl={photoUrl}
        rating={rating} />
    </div>}
    <div className={styles.funding}>
      {amounts.unit === "XLM" ? <>
        <p className={styles.raised}>{entryCopy(locale, "{amount} XLM raised", { amount: amounts.raised })}</p>
        <p className={styles.goal}>{entryCopy(locale, "Goal {amount} XLM", { amount: amounts.goal })}</p>
      </> : <>
        <p className={styles.raised}>{amounts.raised === null ? VALUE_UNAVAILABLE[locale] : entryCopy(locale, "{amount} raised", { amount: amounts.raised })}</p>
        {amounts.goal !== null && <p className={styles.goal}>{entryCopy(locale, "Goal {amount}", { amount: amounts.goal })}</p>}
      </>}
      <span className={styles.progress} role="img" aria-label={homeCopy(locale, "{percent} of goal").replace("{percent}", percent)}>
        <span style={{ width: `${Math.min(100, progress)}%` }} />
      </span>
      <p className={styles.meta}><span>{deadline}</span>{donors && <><span aria-hidden="true">·</span><span>{donors}</span></>}<span className={styles.share}>{percent}</span></p>
      {causeGoalMetStillOpen(cause) && <p className={styles.meta}>{causesCopy(locale, "Goal met, still open")}</p>}
    </div>
  </>;
}
