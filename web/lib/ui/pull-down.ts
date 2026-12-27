/** Past this many px a pull closes the sheet; a flick (px per ms) closes it sooner. */
const FAR = 96, FLICK = 0.45;

/** Whether letting go here closes the sheet: pulled far enough, or flicked down. */
export const pullCloses = (pulled: number, speed: number): boolean => pulled > FAR || (pulled > 24 && speed > FLICK);

/**
 * A finger pulls the sheet down to close it: by its handle rows (`data-sheet-grab`) at any time, and by its content once that
 * is scrolled to its top, as a phone's own sheets do. Any other move is left to the browser, so the content scrolls and the
 * row of causes swipes as before. A mouse pulls it by the handle rows only. The sheet's place is written straight to it, never
 * through React, so a pull draws nothing again.
 * @returns stops listening.
 */
export function pullDown(element: HTMLElement, close: () => void): () => void {
  // One closed by a pull and opened again before it went: back in its place.
  element.style.transform = ""; element.style.transition = "";
  let from: { x: number; y: number; grab: boolean; top: Element | null } | null = null, pulling = false;
  let pulled = 0, speed = 0, last = 0;
  const start = (x: number, y: number, target: EventTarget | null, now: number) => {
    const node = target as HTMLElement, grab = !!node.closest("[data-sheet-grab]");
    from = { x, y, grab, top: grab ? null : node.closest("[data-sheet-scroll]") };
    pulling = false; pulled = 0; speed = 0; last = now;
  };
  /** False: this move is not the sheet's, and neither is the rest of it. */
  const move = (x: number, y: number, now: number): boolean => {
    if (!from) return false;
    const down = y - from.y;
    if (!pulling) {
      if (!from.grab && (down <= Math.abs(x - from.x) || (from.top?.scrollTop ?? 0) > 0)) { from = null; return false; }
      pulling = true;
      element.style.transition = "none";
    }
    const next = Math.max(0, down);
    if (now > last) speed = (next - pulled) / (now - last);
    pulled = next; last = now;
    element.style.transform = `translateY(${pulled}px)`;
    return true;
  };
  const end = (now: number) => {
    if (!from || !pulling) { from = null; return; }
    from = null; pulling = false;
    // A finger that rested before it let go flicked nothing.
    const closes = pullCloses(pulled, now - last > 80 ? 0 : speed);
    element.style.transition = closes ? "transform 200ms ease-out" : "";
    element.style.transform = closes ? "translateY(100%)" : "";
    if (closes) close();
  };
  const touchStart = (event: TouchEvent) => { if (event.touches.length === 1) start(event.touches[0].clientX, event.touches[0].clientY, event.target, event.timeStamp); else end(event.timeStamp); };
  const touchMove = (event: TouchEvent) => { if (from && move(event.touches[0].clientX, event.touches[0].clientY, event.timeStamp) && event.cancelable) event.preventDefault(); };
  const touchEnd = (event: TouchEvent) => end(event.timeStamp);
  const mouseMove = (event: PointerEvent) => { move(event.clientX, event.clientY, event.timeStamp); };
  const mouseUp = (event: PointerEvent) => { window.removeEventListener("pointermove", mouseMove); window.removeEventListener("pointerup", mouseUp); end(event.timeStamp); };
  const mouseDown = (event: PointerEvent) => {
    const node = event.target as HTMLElement;
    if (event.pointerType !== "mouse" || event.button || !node.closest("[data-sheet-grab]") || node.closest("button")) return;
    start(event.clientX, event.clientY, node, event.timeStamp);
    window.addEventListener("pointermove", mouseMove);
    window.addEventListener("pointerup", mouseUp);
  };
  element.addEventListener("touchstart", touchStart, { passive: true });
  // Not passive: the sheet's own pull must keep the browser from scrolling with the same finger.
  element.addEventListener("touchmove", touchMove, { passive: false });
  element.addEventListener("touchend", touchEnd);
  element.addEventListener("touchcancel", touchEnd);
  element.addEventListener("pointerdown", mouseDown);
  return () => {
    element.removeEventListener("touchstart", touchStart);
    element.removeEventListener("touchmove", touchMove);
    element.removeEventListener("touchend", touchEnd);
    element.removeEventListener("touchcancel", touchEnd);
    element.removeEventListener("pointerdown", mouseDown);
    window.removeEventListener("pointermove", mouseMove);
    window.removeEventListener("pointerup", mouseUp);
  };
}
