"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useQuickDonateOpen } from "@/components/web/WebCauseLinks";
import { useWebStory, WebStoryPhotos, type StoryOptions } from "@/components/web/WebStory";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import type { MediaWidth } from "@/lib/ui/optimized-media";
import styles from "./WebStory.module.css";

/** Plays its story only while half of it is on screen (and Quick donate is not over it). */
function useOnScreen() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry.intersectionRatio >= 0.5), { threshold: [0, 0.5, 1] });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, seen] as const;
}

/**
 * A cause's photos on a card, the one way every card of the web version draws them (owner, 26 Dec 2026: on Home a click on
 * the photo stepped it and nothing opened the cause): Donate's cards and highlights, Home's big cause and its news card. A
 * click on the photo opens the cause at `href`, a real link to its page that WebCauseLinks turns into Quick donate; the
 * round arrows at its sides, a drag or a trackpad swipe step the photos. The card's title is the same link for a keyboard.
 * With `onEdge` the last photo hands over to the next cause; without it the story loops, and one photo has no arrows. A
 * cause with no photo never has any.
 * `eager` starts the first photo as the frame is drawn, `priority` ahead of the others; until it is there its place
 * shimmers and the next ones wait.
 */
export default function WebCauseStory({ href, photos, className, sizes, minWidth, loading = "lazy", eager = false, priority = false, paused = false, hints = false,
  onEdge, entry, barsClassName, children }: {
  /** The cause's page: where a click on the photo goes. */
  href: string; photos: readonly string[]; className: string; sizes: string; minWidth: MediaWidth;
  loading?: "eager" | "lazy"; eager?: boolean; priority?: boolean;
  /** Holds still: another cause is in view. */
  paused?: boolean;
  /** The arrows always show, and larger (Home's big cause); otherwise on hover, on focus and where nothing hovers. */
  hints?: boolean;
  onEdge?: StoryOptions["onEdge"]; entry?: StoryOptions["entry"]; barsClassName?: string;
  /** Drawn over the photo: badges, Saved's bookmark. */
  children?: ReactNode;
}) {
  const { locale } = useT();
  const [box, seen] = useOnScreen();
  const popup = useQuickDonateOpen();
  const story = useWebStory(photos.length, { tap: "opens", active: seen && !popup && !paused, onEdge, entry });
  const [waiting, setWaiting] = useState(true);
  const arrow = (by: 1 | -1) => {
    const label = webCausesCopy(locale, by < 0 ? "Previous photo" : "Next photo");
    const Icon = by < 0 ? RiArrowLeftSLine : RiArrowRightSLine;
    return <button type="button" className={styles.reelArrow} data-side={by < 0 ? "prev" : "next"} aria-label={label} title={label} onClick={() => story.step(by)}>
      <Icon size={hints ? 26 : 20} aria-hidden="true" /></button>;
  };
  return <div ref={box} className={`${styles.reel} ${className}`} data-hints={hints || undefined}>
    <div className={`${styles.reelFrame} ${story.frameClass}`} {...story.frame}>
      {/* Not on the cards still far below: their shimmer would run unseen. */}
      {photos.length && waiting && (eager || seen) ? <i className={`${styles.reelWait} sl-skel`} aria-hidden="true" /> : null}
      {photos.length ? <WebStoryPhotos story={story} photos={photos} sizes={sizes} minWidth={minWidth} loading={loading} eagerFirst={eager} priority={priority}
        onFirst={() => setWaiting(false)} ahead={seen && !waiting} barsClassName={barsClassName} />
        : <span className={styles.reelEmpty} aria-hidden="true" />}
      <Link href={href} className={styles.reelOpen} data-story-open={story.at} tabIndex={-1} aria-hidden="true" draggable={false} prefetch={false} />
      {children}
      {photos.length > (onEdge ? 0 : 1) ? <>{arrow(-1)}{arrow(1)}</> : null}
    </div>
  </div>;
}
