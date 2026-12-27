"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import MediaImg from "@/components/ui/MediaImg";
import type { MediaWidth } from "@/lib/ui/optimized-media";
import { storyAt, storyMounted, storyMove, storyOnCopy, storySnap, storyStart, storyTrack, type Story } from "@/lib/ui/web-story";
import styles from "./WebStory.module.css";

/** A photo's turn, as on the cause page (CauseV2DetailScreen); the bars fill over the same 5 s (WebStory.module.css). */
const STORY_MS = 5000;
/** How far a drag (or a trackpad swipe) goes before it counts as a swipe rather than a tap. */
const SWIPE_PX = 40;
/** A press held this long only paused the story: letting go does not step. */
const HOLD_MS = 300;
/** The same where a tap opens the cause: a slow click must still open it, so only a real long press does not. */
const OPENS_HOLD_MS = 500;
/** How far a press on a card's photo moves before it is a drag, which never opens the cause. */
const DRAG_PX = 8;
/** How long a photo takes to slide in (WebStory.module.css .track). */
const SLIDE_MS = 450;
/** A trackpad swipe steps once: its wheel events count as one gesture until they pause this long. */
const WHEEL_REST_MS = 220;

/** A cause's photos: the cover, then the rest. */
export function causeStoryPhotos(cause: { coverSrc: string | null; morePhotos?: string[] }): string[] {
  return [cause.coverSrc, ...(cause.morePhotos ?? [])].filter((src): src is string => Boolean(src));
}

/** The click that ends a drag or a long press is no tap: stopped at the window, before WebCauseLinks (it listens on the
 *  document) or the link itself opens the cause. */
function dropNextClick() {
  const drop = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  window.addEventListener("click", drop, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", drop, true));
}

export type StoryOptions = {
  /** What a tap on the photo does. "opens": the link laid over it (`data-story-open`) opens the cause, as on every card
   *  (WebCauseStory; owner, 26 Dec 2026). Without it a tap steps the photos: only where the cause is already open, in
   *  Quick donate and the welcome (scripts/web-version.test.mts lists them). */
  tap?: "opens";
  /** Plays only while true (the hero's cause in view, with no popup over it). */
  active?: boolean;
  /** A story in a row of causes: told 1 past the last photo and -1 before the first. Without it the story loops. */
  onEdge?: (by: 1 | -1) => void;
  /** A story in a row starts here on each arrival (`visit` changes): the first photo, or the last coming back. */
  entry?: { visit: number; last: boolean } | null;
  /** The photo it opens on (a popup over a story on that photo); the first by default. */
  start?: number;
  /** Plays under reduced motion too, while `active`: the welcome starts held there and its own Play starts it (Welcome A v2
   *  mockup, Ariq 19 Dec 2026). Its photos then change without sliding. */
  playWhenStill?: boolean;
};

const onVisibility = (change: () => void) => {
  document.addEventListener("visibilitychange", change);
  return () => document.removeEventListener("visibilitychange", change);
};

/**
 * A cause's photos as an Instagram-like story, the same in Quick donate's popup and Home's hero (owner, 16 Dec 2026):
 * a new photo every 5 s sliding in on one track, bars that fill as each plays, a tap on the left third back and
 * elsewhere on (on a card it opens the cause instead, `tap`), a drag or a trackpad swipe steps, and a press holds it.
 * Reduced motion keeps it still, by hand only, unless the caller plays it (`playWhenStill`).
 * One photo plays nothing in the popup. `frame` and `frameClass` go on the element the story fills; its links and buttons stay theirs.
 */
export function useWebStory(count: number, { tap, active = true, onEdge, entry = null, start = 0, playWhenStill = false }: StoryOptions = {}) {
  const loop = !onEdge;
  const opens = tap === "opens";
  const [story, setStory] = useState<Story>(() => storyStart(count, loop, entry?.last, start));
  // A row that grows past its one cause, or shrinks to it, keeps the photo in view on the other kind of track.
  const [looped, setLooped] = useState(loop);
  if (looped !== loop) {
    setLooped(loop);
    setStory({ ...storyStart(count, loop, false, storyAt(story, count, looped)), snap: true });
  }
  // Brought into view again: in place at once (off screen, so with no slide), where the visit says.
  const [visit, setVisit] = useState(entry?.visit ?? 0);
  if (entry && entry.visit !== visit) {
    setVisit(entry.visit);
    setStory({ ...storyStart(count, loop, entry.last), snap: true });
  }
  const at = storyAt(story, count, loop);
  const [held, setHeld] = useState(false);
  const [still] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  // In a row even one photo moves on, to the next cause; looping, one photo has nowhere to go.
  const movable = loop ? count > 1 : true;
  // A hidden page plays nothing: its timers still fire, slowly, while it draws no frame, so the story stepped on and
  // whoever looked next saw a slide and a card's entrance held half way (the desktop app's browser pane, 19 Dec 2026).
  const shown = useSyncExternalStore(onVisibility, () => !document.hidden, () => true);
  const playing = movable && active && !held && (!still || playWhenStill) && shown;
  const step = (by: 1 | -1) => {
    const next = storyMove(story, count, loop, by);
    if (typeof next === "number") onEdge?.(next);
    else setStory(next);
  };
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; });
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => stepRef.current(1), STORY_MS);
    return () => window.clearTimeout(timer);
  }, [playing, at, visit]);
  // Off a copy once it has slid in: the same photo, so the snap does not show.
  const onCopy = storyOnCopy(story, count, loop);
  useEffect(() => {
    if (!onCopy) return;
    const timer = window.setTimeout(() => setStory(current => storySnap(current, count)), still ? 0 : SLIDE_MS + 60);
    return () => window.clearTimeout(timer);
  }, [onCopy, still, count]);

  // A trackpad's sideways swipe steps once per gesture, and is the story's, never the browser's Back: a listener of its
  // own, since React's wheel handler cannot hold the default.
  const [node, ref] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!node || !movable) return;
    let sum = 0;
    let done = false;
    let rest = 0;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      window.clearTimeout(rest);
      rest = window.setTimeout(() => { sum = 0; done = false; }, WHEEL_REST_MS);
      if (done) return;
      sum += event.deltaX;
      if (Math.abs(sum) < SWIPE_PX) return;
      done = true;
      stepRef.current(sum > 0 ? 1 : -1);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => { node.removeEventListener("wheel", onWheel); window.clearTimeout(rest); };
  }, [node, movable]);

  const press = useRef<{ x: number; y: number; at: number; still: boolean; link: boolean } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const control = (event.target as Element).closest("a, button");
    // So is a donor's name over the photo (components/ui/PersonLink.tsx): a tap opens them, a swipe from it turns the photo.
    const person = !!control?.hasAttribute("data-name");
    const link = person || (opens && control?.hasAttribute("data-story-open"));
    // Ctrl on the photo's link is the browser's own (a new tab, a Mac's menu).
    if (event.button !== 0 || (link ? event.ctrlKey : control)) return;
    // A tap on a box over the photo (Recent donations) turns nothing; a swipe from it still does.
    press.current = { x: event.clientX, y: event.clientY, at: event.timeStamp, still: !!(event.target as Element).closest("[data-story-still]"), link: opens || person };
    // A release outside the frame still ends the press (and the hold). On a card only once it drags (onPointerMove): a
    // captured press clicks the frame, not the link in it.
    if (!press.current.link) event.currentTarget.setPointerCapture(event.pointerId);
    setHeld(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const from = press.current;
    if (from?.link && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_PX && !event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const from = press.current;
    press.current = null;
    setHeld(false);
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (from.link && (event.currentTarget.hasPointerCapture(event.pointerId) || Math.hypot(dx, dy) > DRAG_PX || (opens && event.timeStamp - from.at > OPENS_HOLD_MS))) dropNextClick();
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) return step(dx < 0 ? 1 : -1);
    if (from.still || opens || event.timeStamp - from.at > HOLD_MS) return;
    const box = event.currentTarget.getBoundingClientRect();
    step(event.clientX - box.left < box.width / 3 ? -1 : 1);
  };
  const onPointerCancel = () => { press.current = null; setHeld(false); };

  // A card's one photo turns nothing, and a drag over it must not open the cause either.
  return { story, at, count, loop, playing, round: visit, step, frameClass: movable || opens ? styles.frame : "",
    frame: movable || opens ? { ref, onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
      // A press that slips off the edge before it is a drag ends there: its release is another element's.
      onPointerLeave: onPointerCancel } : null };
}

/** The story's photos on their track, and its bars when there is more than one. */
export function WebStoryPhotos({ story: { story, at, count, loop, playing, round }, photos, sizes, minWidth, loading, priority, eagerFirst = false, onFirst, ahead = true, barsClassName }: {
  story: ReturnType<typeof useWebStory>; photos: readonly string[]; sizes: string; minWidth: MediaWidth;
  loading?: "eager" | "lazy"; priority?: boolean;
  /** The first photo loads at once, whatever `loading` says of the others. */
  eagerFirst?: boolean;
  /** Told once the first photo is there, or could not be read. */
  onFirst?: () => void;
  /** Mount the next photo before it shows (the story in view); otherwise only the photos shown so far. */
  ahead?: boolean; barsClassName?: string;
}) {
  return <>
    <div className={styles.track} data-snap={story.snap || undefined} aria-hidden="true"
      style={count > 1 ? { transform: `translateX(${-story.pos * 100}%)` } : undefined}>
      {storyTrack(count, loop).map((index, slot) => <span key={slot}>{storyMounted(story, count, loop, index, ahead)
        ? <MediaImg src={photos[index]} alt="" sizes={sizes} minWidth={minWidth} className={styles.photo} draggable={false}
          loading={eagerFirst && index === 0 ? "eager" : loading} fetchPriority={priority && index === 0 ? "high" : undefined}
          {...(onFirst && index === 0 ? { ref: (node: HTMLImageElement | null) => { if (node?.complete) onFirst(); }, onLoad: onFirst, onError: onFirst } : null)} />
        : null}</span>)}
    </div>
    {/* An arrival starts its bars afresh. */}
    {count > 1 ? <div key={round} className={barsClassName ? `${styles.bars} ${barsClassName}` : styles.bars} data-paused={!playing || undefined} aria-hidden="true">
      {photos.map((src, index) => <span key={`${src}-${index}`}><i className={index < at ? styles.done : index === at ? styles.now : undefined} /></span>)}
    </div> : null}
  </>;
}
