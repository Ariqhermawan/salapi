// Port of src/components/SendingMark.tsx (Figma 48a, 2026-11-29): the rings, the orbiting dot and spark, the
// floating tile with the plane animation, and the three dots under the Sending lines.
import styles from "./SendingMark.module.css";

export const sendingStyles = styles;

export function SendingMark() {
  return <span className={styles.mark} aria-hidden>
    <span className={`${styles.ring} ${styles.ringOuter}`} />
    <span className={`${styles.ring} ${styles.ringInner}`} />
    <span className={styles.orbit}><span className={styles.dot} /></span>
    <span className={`${styles.orbit} ${styles.orbitOuter}`}><span className={styles.spark} /></span>
    <span className={styles.tile}>
      {/* One plane per theme, as the source (on-light / on-dark): a GIF, or the still drawing under reduced motion. */}
      <picture className={styles.onLight}>
        <source srcSet="/prototype-ui/sending-still.png" media="(prefers-reduced-motion: reduce)" />
        <img src="/prototype-ui/sending.gif" alt="" width={72} height={72} />
      </picture>
      <picture className={styles.onDark}>
        <source srcSet="/prototype-ui/sending-still-dark.png" media="(prefers-reduced-motion: reduce)" />
        <img src="/prototype-ui/sending-dark.gif" alt="" width={72} height={72} />
      </picture>
    </span>
  </span>;
}

/** The three dots under the Sending lines: they pulse in turn while the transfer is checked. */
export function SendingDots() {
  return <span className={styles.dots} aria-hidden><span /><span /><span /></span>;
}
