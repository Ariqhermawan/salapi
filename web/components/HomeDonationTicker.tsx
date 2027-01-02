"use client";

import Link from "next/link";
import { RiImageLine, RiUser3Line } from "@remixicon/react";
import type { CSSProperties } from "react";
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/components/I18nProvider";
import MediaImg from "@/components/ui/MediaImg";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { homeCauseHref, homeTickerDonations, type HomeCause, type HomeRecentDonations } from "@/lib/home-campaigns";
import { validateMarketPrices } from "@/lib/market-prices";
import { accountPhotoSrc } from "@/lib/public-account-photo";
import { causeTickerAmount } from "@/lib/ui/cause-amounts";
import { liveTickerInSight, placeLiveTicker, watchLiveTicker } from "@/lib/ui/live-ticker";
import { noWait } from "@/lib/ui/no-wait";
import styles from "./HomeDonationTicker.module.css";

/** Prototype `initials`: the first letters of a handle's words, at most two ("@jamal_r" → "JR"). */
function initials(handle: string) {
  const words = handle.split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

/** The donor's face (prototype `.live-face`): their profile photo when they are shown by @username and have one, else
 *  their initials on the grey circle; an Anonymous gift gets the person mark. A photo that fails to load falls back. */
function TickerFace({ handle, photoUrl }: { handle: string | null; photoUrl: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  return handle && photoUrl && failed !== photoUrl
    // A same-origin public photo (lib/public-account-photo.ts), sized by the strip's own CSS.
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={accountPhotoSrc(photoUrl, 32)} alt="" className={styles.face} width={32} height={32} decoding="async" referrerPolicy="no-referrer"
      onLoad={noWait} onError={() => setFailed(photoUrl)} data-testid="home-donation-ticker-photo" />
    : <span className={styles.face} aria-hidden="true">{handle ? initials(handle) : <RiUser3Line size={16} />}</span>;
}

/** One pass as last measured, for the page's life. A Home come back to is drawn with it at once; from none, the strip was laid
 *  out a second time before Home could be seen. Its loop's copy, out of the window then, keeps its room with that width and is
 *  drawn once Home has come in: the strip's 14 donations were the most of what Home had to draw (30 Dec 2026). */
let lap: { seconds: number | null; width: number; rooms: Map<string, number> } | null = null;
const roomsOf = (track: HTMLElement) => new Map(Array.from(track.querySelectorAll<HTMLElement>("[data-live-key]"),
  item => [item.dataset.liveKey ?? "", Number.parseFloat(getComputedStyle(item).width)] as const));
const LANDED_MS = 450;
/** Px the strip slides, with room to spare, before its copy is drawn. */
const COPY_AHEAD = 96;

/**
 * Home's LIVE strip, the prototype's `LiveTicker` (Home layout C, `photos`): "Live" pinned at the left, then the
 * donations sliding past from right to left, each "<face> @name gave $5 to <cause photo> <cause title>", and a tap
 * opens that cause. The causes are Home's first eight open ones, two donations each, the newest gift first across them all;
 * with none the strip is left out. A donor reads "Anonymous" with the person mark unless they opted in to show their
 * @username (then their profile photo, or their initials on the grey circle). The list is drawn
 * twice and slides by half its width, so the loop has no seam; the copy is hidden from screen readers and the keyboard.
 * It slides at one reading speed (lib/ui/live-ticker.ts): the loop's time is that half width, measured, at 32 px a
 * second, and measured again when the donations, their language or the strip's type size change.
 */
export default function HomeDonationTicker({ causes, donations, hold = false }: {
  causes: readonly HomeCause[];
  /** The confirmed Cause v2 donations, read after Home's own data (`readHomeRecentDonations`). */
  donations?: HomeRecentDonations | null;
  /** The strip's donations are still read. With the causes drawn its row stands; before that it stands only on a page
   *  load whose device copy draws the strip at hydration (lib/home-public-copy.ts HOME_LIVE_BOOT_SCRIPT). */
  hold?: boolean;
}) {
  const { locale } = useT();
  const { prices: marketPrices } = useMarketPrices();
  const prices = useMemo(() => {
    const checked = validateMarketPrices(marketPrices);
    return checked.status === "unavailable" ? null : checked;
  }, [marketPrices]);
  const copy = (phrase: string) => homeCopy(locale, phrase);
  // Once the phase is `default` the strip reads in dollars only ([C8], phase only; owner decision 7 Dec 2026). A v3 gift
  // is USDC, exactly; an earlier XLM gift has no dollars from its own time on this public strip, so it is left out
  // (Home lists only the v3 causes then, so none is expected).
  const dollarsOnly = useCatalogDollarsOnly();
  const items = homeTickerDonations(causes, donations, dollarsOnly)
    .map(({ cause, donation }) => ({ cause, donation, handle: donation.display.kind === "public_handle" ? donation.display.handle : null,
      photoUrl: donation.display.kind === "public_handle" ? donation.display.photoUrl ?? null : null,
      amount: /^v[345]-/.test(cause.id) ? causeTickerAmount(donation.amountStroops, prices, "USDC") : causeTickerAmount(donation.amountStroops, prices) }));
  const track = useRef<HTMLDivElement>(null);
  const [seconds, setSeconds] = useState(lap?.seconds ?? null);
  const [copied, setCopied] = useState(lap === null);
  const [near] = useState(() => lap ? liveTickerInSight(items.map(({ cause, donation }) => `${cause.id}:${donation.id}`), lap.rooms, lap.seconds, window.innerWidth + COPY_AHEAD) : null);
  // Before the first paint, and again for other donations or another language; the observer catches the rest.
  const shown = items.map(({ cause, donation, amount }) => `${cause.id}:${donation.id}:${amount.text}`).join(",");
  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return;
    return watchLiveTicker(element, measured => { lap = { seconds: measured, width: element.scrollWidth / 2, rooms: roomsOf(element) }; setSeconds(measured); });
  }, [shown, locale]);
  // Leaving Home and coming back, or new donations arriving, never starts the strip over: it goes on from where it
  // would be had it kept sliding (lib/ui/live-ticker.ts), before the first paint.
  useLayoutEffect(() => {
    if (!track.current || seconds === null) return;
    const left = placeLiveTicker(track.current, seconds);
    if (left !== null && left < (track.current.parentElement?.clientWidth ?? 0) + COPY_AHEAD) setCopied(true); // its end is in sight
  }, [seconds, shown]);
  useEffect(() => {
    if (copied) return;
    const timer = setTimeout(() => startTransition(() => setCopied(true)), LANDED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const tag = <span className={styles.tag} aria-hidden="true">
    <span className={styles.dot} />
    <span className={styles.word}>{copy("Live")}</span>
  </span>;
  // The held row is the same element the strip then fills, so nothing around it moves.
  if (!items.length) return hold ? <div className={causes.length ? styles.row : `${styles.row} ${styles.hold}`} aria-hidden="true" data-live-hold={causes.length ? "drawn" : ""}>{tag}</div> : null;

  // Until it is measured the stylesheet's own time stands; the strip is drawn on the client, so that is never seen.
  const style = seconds === null ? undefined : { "--live-time": `${seconds}s` } as CSSProperties;
  return <div className={styles.row} role="group" aria-label={copy("Live donations")} data-live-ticker="" data-testid="home-donation-ticker">
    {tag}
    <div className={styles.window}>
      <div ref={track} className={styles.track} style={style} data-live-track="">
        {(copied ? [...items, ...items] : items).map(({ cause, donation, handle, photoUrl, amount }, index) => {
          const repeat = index >= items.length, key = `${cause.id}:${donation.id}`;
          const room = copied || !near || near.has(key) ? undefined : lap?.rooms.get(key);
          if (room !== undefined) return <span key={`${key}:${index}`} className={styles.item} aria-hidden="true" data-live-key={key} style={{ width: room }} />;
          return <Link prefetch={false} key={`${cause.id}:${donation.id}:${index}`} className={styles.item} href={homeCauseHref(cause.id)}
            aria-hidden={repeat || undefined} tabIndex={repeat ? -1 : undefined} data-testid={repeat ? undefined : "home-donation-ticker-item"}
            data-live-key={repeat ? undefined : `${cause.id}:${donation.id}`}>
            <TickerFace handle={handle} photoUrl={photoUrl} />
            <b>{handle ? `@${handle}` : copy("Anonymous")}</b>
            <span>{copy("gave")} {amount.text}{amount.estimate && <span className="sr-only">, {copy("market estimate")},</span>} {copy("to")}</span>
            {cause.coverSrc
              ? <MediaImg src={cause.coverSrc} alt="" className={styles.thumb} width={46} height={32} decoding="async" sizes="46px" maxWidth={256} />
              : <span className={`${styles.thumb} ${styles.thumbEmpty}`}><RiImageLine size={12} aria-hidden="true" /></span>}
            <span>{cause.title}</span>
          </Link>;
        })}
        {!copied && <span className={styles.item} aria-hidden="true" style={{ width: lap?.width }} />}
      </div>
    </div>
  </div>;
}
