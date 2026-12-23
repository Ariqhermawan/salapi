"use client";

import { useEffect, useRef, type ComponentPropsWithoutRef, type RefObject } from "react";
import styles from "./SwipeStrip.module.css";

/** How far a pressed mouse moves before it drags the strip instead of clicking the card under it. */
const DRAG_FROM = 6;

/**
 * A row of cards that swipes sideways and stops on a card (owner pick "Geser", 23 Dec 2026). A finger and a
 * trackpad scroll it themselves; a mouse drags it, and a drag never opens the card it ends on.
 */
export default function SwipeStrip({ list, size, className, children, ...rest }: ComponentPropsWithoutRef<"ul"> & {
  /** Home's row fills the room it has; Donate's picks, its category rows and Activity's gifts have their own card width. */
  size: "home" | "pick" | "row" | "gift";
  /** The list element, for a caller that keeps its place. */
  list?: RefObject<HTMLUListElement | null>;
}) {
  const own = useRef<HTMLUListElement>(null);
  const strip = list ?? own;
  useEffect(() => {
    const row = strip.current;
    if (!row) return;
    let from: { x: number; left: number } | null = null;
    let dragged = false;
    const down = (event: PointerEvent) => {
      dragged = false;
      if (event.pointerType === "mouse" && event.button === 0) from = { x: event.clientX, left: row.scrollLeft };
    };
    const move = (event: PointerEvent) => {
      if (!from) return;
      const by = event.clientX - from.x;
      if (!dragged && Math.abs(by) < DRAG_FROM) return;
      dragged = true;
      row.dataset.drag = "";
      row.scrollLeft = from.left - by;
    };
    // Letting go gives the row its stops back, and it settles on the nearest card.
    const up = () => { from = null; delete row.dataset.drag; };
    const click = (event: MouseEvent) => {
      if (!dragged || event.detail === 0) return; // detail 0: Enter or Space on a card, never the end of a drag
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const still = (event: DragEvent) => event.preventDefault();
    row.addEventListener("pointerdown", down);
    row.addEventListener("click", click, true);
    row.addEventListener("dragstart", still);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      row.removeEventListener("pointerdown", down);
      row.removeEventListener("click", click, true);
      row.removeEventListener("dragstart", still);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [strip]);
  return <ul {...rest} ref={strip} className={className ? `${styles.strip} ${className}` : styles.strip} data-size={size}>{children}</ul>;
}
