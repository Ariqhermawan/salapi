import styles from "./LoadingSkeleton.module.css";

/** One shimmering bar in place of a figure or a line of text that is still loading. Decorative: the section it sits in
 *  says "Loading…" (or its own loading line) to screen readers. */
export function SkeletonLine({ width = "100%", height = 12, center = false, className = "" }: {
  width?: number | string; height?: number; center?: boolean; className?: string;
}) {
  return <span className={`${styles.line}${center ? ` ${styles.center}` : ""} sl-skel${className ? ` ${className}` : ""}`} style={{ width, height }} aria-hidden="true" />;
}

/** A list that is still loading: rows shaped like its items (mark, two lines, a figure) and one spoken label, which
 *  the caller passes already translated. */
export function SkeletonRows({ label, rows = 3, testId }: { label: string; rows?: number; testId?: string }) {
  return <div className={styles.rows} role="status" aria-busy="true" data-testid={testId}>
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }, (_, index) => <div key={index} className={styles.row} aria-hidden="true">
      <span className={`${styles.dot} sl-skel`} />
      <span className={styles.text}>
        <span className={`${styles.line} sl-skel`} style={{ width: "62%", height: 12 }} />
        <span className={`${styles.line} sl-skel`} style={{ width: "38%", height: 10 }} />
      </span>
      <span className={`${styles.figure} sl-skel`} />
    </div>)}
  </div>;
}
