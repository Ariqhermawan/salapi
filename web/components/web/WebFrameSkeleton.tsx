import styles from "./WebFrameSkeleton.module.css";

/**
 * The shape of the donate or Contribute form while a popup's frame loads (owner, 17 Dec 2026: an empty panel read as a
 * cheap site): the header, the cause card (donate), the amount with its four chips, Pay from or From and To, and the
 * action pinned at the foot, laid out as the frame draws them so the form takes their place. `ready` fades it out over
 * the form (lib/web-view.ts FRAME_READY). One spoken status; the rest is decorative.
 */
export default function WebFrameSkeleton({ kind, label, ready }: { kind: "donate" | "contribute"; label: string; ready: boolean }) {
  const line = (width: string, height = 12) => <span className="sl-skel" style={{ width, height }} />;
  return <div className={styles.skeleton} data-kind={kind} data-ready={ready || undefined} data-testid="web-frame-skeleton"
    role={ready ? undefined : "status"} aria-busy={ready ? undefined : true} aria-hidden={ready || undefined}>
    <span className="sr-only">{label}</span>
    <div className={styles.head} aria-hidden="true"><span className={`${styles.back} sl-skel`} />{line(kind === "donate" ? "86px" : "112px", 22)}</div>
    {kind === "donate" ? <div className={`${styles.card} ${styles.cause}`} aria-hidden="true">
      <span className={`${styles.thumb} sl-skel`} />
      <span className={styles.lines}>{line("72%", 14)}{line("34%", 10)}{line("100%", 4)}{line("48%", 10)}</span>
    </div> : null}
    <div className={`${styles.card} ${styles.amount}`} aria-hidden="true">
      {line("96px")}
      <span className={`${styles.figure} sl-skel`} />
      <span className={styles.chips}>{[0, 1, 2, 3].map(chip => <span key={chip} className="sl-skel" />)}</span>
    </div>
    <div className={`${styles.card} ${styles.rows}`} aria-hidden="true">
      <span>{line("64px")}{line("132px", 14)}</span>
      {kind === "contribute" ? <span>{line("24px")}{line("96px", 12)}</span> : null}
    </div>
    <span className={`${styles.action} sl-skel`} aria-hidden="true" />
  </div>;
}
