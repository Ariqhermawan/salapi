// Port of src/components/SendingMark.tsx (Figma 48a, 2026-11-29): the rings, the orbiting dot and spark, the
// floating tile with the plane animation, and the three dots under the Sending lines.
import { useArtAhead } from "@/lib/ui/art-ahead";
import styles from "./SendingMark.module.css";

const ART = ["/prototype-ui/sending.gif", "/prototype-ui/sending-dark.gif"], STILL = ["/prototype-ui/sending-still.png", "/prototype-ui/sending-still-dark.png"];
/** "Powered by Stellar" above it (WalletKit.module.css .poweredBy). */
const LOGO = { needed: true, mask: "/prototype-ui/stellar.png" };
/** Every form that gives way to this scene calls it, so the scene is whole in its first frame. */
export const useSendingArt = () => useArtAhead(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? STILL : ART, LOGO);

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
        <img src="/prototype-ui/sending.gif" decoding="sync" alt="" width={72} height={72} />
      </picture>
      <picture className={styles.onDark}>
        <source srcSet="/prototype-ui/sending-still-dark.png" media="(prefers-reduced-motion: reduce)" />
        <img src="/prototype-ui/sending-dark.gif" decoding="sync" alt="" width={72} height={72} />
      </picture>
    </span>
  </span>;
}

/** The three dots under the Sending lines: they pulse in turn while the transfer is checked. */
export function SendingDots() {
  return <span className={styles.dots} aria-hidden><span /><span /><span /></span>;
}
