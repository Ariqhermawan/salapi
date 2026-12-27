"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { collageCount } from "@/lib/cause-collage";
import styles from "./CauseCollage.module.css";

/**
 * A cause card's photo frame (Opsi 3 Kolase, lib/cause-collage.ts). The cover fills it; once the cover has loaded and
 * its shape is known, the cause's next photos join it side by side when the frame fits more than one. The cover stays
 * the same element, so it is never fetched twice, and the others are asked for only after it has loaded.
 * `draw` draws one photo filling its panel: `sizes` is null for the cover (the caller's own) and the panel's width for
 * the others.
 */
/** How each cover's frame was filled last, for as long as the app is open: a screen come back to draws its cards whole in its first
 *  frame, where they used to stand with one photo and then change to several. Never written on the server. */
const filled = new Map<string, { count: number; width: number }>();

export default function CauseCollage({ photos, draw, className }: {
  photos: string[]; draw: (src: string, sizes: string | null) => ReactNode; className?: string;
}) {
  const row = useRef<HTMLSpanElement>(null);
  const cover = photos[0];
  const [fill, setFill] = useState(() => filled.get(cover) ?? { count: 1, width: 0 });
  const available = photos.length;
  useEffect(() => {
    const box = row.current;
    const image = box?.querySelector("img");
    if (!box || !image || available < 2) return;
    const measure = () => {
      if (!image.naturalWidth || !image.naturalHeight || !box.clientWidth || !box.clientHeight) return;
      const count = collageCount(box.clientWidth / box.clientHeight, image.naturalWidth / image.naturalHeight, available);
      const width = Math.ceil(box.clientWidth / count);
      filled.set(cover, { count, width });
      setFill(now => now.count === count && now.width === width ? now : { count, width });
    };
    measure();
    image.addEventListener("load", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => { image.removeEventListener("load", measure); observer.disconnect(); };
  }, [cover, available]);
  return <span ref={row} className={className ? `${styles.row} ${className}` : styles.row} data-count={fill.count > 1 ? fill.count : undefined}>
    {photos.slice(0, fill.count).map((src, index) => <span key={src} className={styles.panel}>{draw(src, index ? `${fill.width}px` : null)}</span>)}
  </span>;
}
