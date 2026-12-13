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
