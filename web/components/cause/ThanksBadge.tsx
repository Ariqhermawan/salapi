import { useEffect, type RefObject } from "react";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";

const HEART = "M12 21s-7.5-4.6-9.5-9.2C1 8.3 3.2 4.5 7 4.5c2.1 0 3.6 1.1 5 3 1.4-1.9 2.9-3 5-3 3.8 0 6 3.8 4.5 7.3C19.5 16.4 12 21 12 21z";
const SPARK = "M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z";
const BURST = [HEART, HEART, SPARK, SPARK, SPARK, HEART];

/** Thank you's mark (donation and tip): it draws its check, two rings spread and a few hearts and sparks burst out, then
 *  all but the pop again every 2.8 s (owner request, 13 Dec 2026; reduced motion: still). */
export default function ThanksBadge() {
  return <div className={styles.badge} aria-hidden="true">
    <span className={styles.ripple} /><span className={styles.ripple} />
    <span className={styles.burst}>{BURST.map((d, n) => <i key={n}><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d={d} /></svg></i>)}</span>
    <span className={styles.badgeCore}><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"
      strokeLinecap="round" strokeLinejoin="round"><path pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
  </div>;
}

/** "Given anonymously · others see Anonymous" in its two halves: a tight Thank you keeps the first, and the card says the other. */
export function anonymousWords(text: string) {
  const [given, seen] = text.split(" · ");
  return <span>{given}{seen && <span> · {seen}</span>}</span>;
}

/** Under this height the donor's photo, on the cover's edge, would cover Salapi's name in its corner: the name moves right. */
const SHORT_PHOTO = 60;
/**
 * A gift's Thank you never scrolls (Ariq, 20 Dec 2026: with the tip line it did). When the tip line, the comment card or a
 * longer language leave too little room, the cover photo gives it back, down to 40 px. Where even that is not enough (an
 * anonymous gift on a short phone, 25 Dec 2026) `data-tight` takes the thanks line and the anonymous line's second half,
 * then the tick (PrototypeDonationScreen.module.css). Only then does the screen scroll.
 * `shown`: falsy until Thank you is there; a new value measures again (a tip line that came or changed).
 * ponytail: measured, as PrototypeRoomFill is: CSS cannot size the photo to the room left and still let the screen
 * scroll when even that is not enough (enlarged text); a shrinking flex chain crushed the card's text instead.
 */
export function useThanksFit(ref: RefObject<HTMLElement | null>, shown: string | boolean) {
  useEffect(() => {
    const section = ref.current, photo = section?.querySelector<HTMLElement>("figure > div"), room = section?.querySelector<HTMLElement>("[data-give]");
    const main = section?.closest<HTMLElement>(".sl-main"), route = section?.closest<HTMLElement>(".sl-route");
    if (!shown || !section || !photo || !room || !main || !route) return;
    let frame = 0;
    const px = (element: Element, side: "height" | "paddingBottom") => parseFloat(getComputedStyle(element)[side]) || 0;
    // Layout heights, not scrollHeight: the rows' rise animation moves them a few pixels while it runs. The doodle
    // (data-give) holds any room left, so a screen that fits reads as negative; a fraction is a whole pixel off.
    // The doodle keeps 8 px, the one-page rule's least room above the pinned bar (MIN_ROOM in one-page-screens).
    const measure = () => px(route, "height") + px(main, "paddingBottom") - px(room, "height") + 8 - main.clientHeight;
    const reset = () => { photo.style.removeProperty("height"); section.removeAttribute("data-tight"); };
    const fit = () => {
      frame = 0;
      reset();
      let over = measure();
      for (const step of ["1", "2"]) {
        if (over <= photo.offsetHeight - 40) break;
        section.setAttribute("data-tight", step);
        over = measure();
      }
      if (over > 0) photo.style.height = `${Math.max(40, photo.offsetHeight - Math.ceil(over))}px`;
      photo.toggleAttribute("data-short", photo.offsetHeight < SHORT_PHOTO);
    };
    const observer = new ResizeObserver(() => { frame ||= requestAnimationFrame(fit); });
    for (const part of [main, ...section.children]) observer.observe(part);
    fit();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); reset(); };
  }, [ref, shown]);
}
