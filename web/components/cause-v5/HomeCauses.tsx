"use client";

// "Money for your causes" on an organizer's Home (canvas X1-Home), in compact rows: every cause's money apart from the
// Personal wallet, the ones with money to withdraw first. Home draws it through its `organizer` slot.
import Link from "next/link";
import { RiHeart3Line } from "@remixicon/react";
import MediaImage from "@/components/ui/MediaImage";
import { withdrawSplit } from "@/lib/cause-v5-money";
import type { CauseV5HomeRow } from "@/lib/cause-v5-view";
import { formatUsdcAvailable } from "@/lib/usdc-money";
import { useCauseV5 } from "./parts";
import styles from "./HomeCauses.module.css";

/** The organizer's fee turns the pool into what reaches the exchange, the figure the cause page shows too. */
export type Row = CauseV5HomeRow & { organizerFeeBps: number };
/** Three rows fit a short phone above the tab bar; the rest is one tap away on Your causes. */
const SHOWN = 3;

/** `rows` is null while they are read: its places shimmer and no $0.00 is drawn. `total` counts every cause of this
 *  organizer, the earlier kinds too, so "See all" shows whenever Your causes holds more than this list. */
export default function HomeCauses({ rows, total }: { rows: Row[] | null; total: number }) {
  const { t } = useCauseV5();
  const has = (row: Row) => BigInt(row.poolUnits) > 0n;
  const shown = rows && [...rows.filter(has), ...rows.filter(row => !has(row))].slice(0, SHOWN);
  return <section className={styles.causes} aria-labelledby="home-your-causes" aria-busy={rows === null || undefined} data-testid="home-your-causes">
    <div className={styles.heading}>
      <h2 id="home-your-causes">{t("Money for your causes")}</h2>
      {shown && total > shown.length ? <Link prefetch={false} href="/manage">{t("See all")}</Link>
        : shown ? <span>{total === 1 ? t("1 cause") : t("{count} causes", { count: String(total) })}</span> : null}
    </div>
    {shown ? <ul>
      {shown.map(row => <li key={row.routeId}><Link prefetch={false} href={`/manage/${row.routeId}`} className={styles.row}>
        <span className={styles.photo}>{row.photoUrl ? <MediaImage src={row.photoUrl} alt="" width={44} height={44} /> : <RiHeart3Line size={20} aria-hidden="true" />}</span>
        <span className={styles.words}>
          <b>{row.title}</b>
          <span className={styles.money}>
            <span>{t("To withdraw")} <strong data-zero={has(row) ? undefined : ""}>{formatUsdcAvailable(has(row) ? withdrawSplit(BigInt(row.poolUnits), row.organizerFeeBps).toCause : 0n)}</strong></span>
            <span className={styles.withdrawn}>{t("Withdrawn")} <strong data-zero={BigInt(row.withdrawnUnits) > 0n ? undefined : ""}>{formatUsdcAvailable(row.withdrawnUnits)}</strong></span>
          </span>
        </span>
      </Link></li>)}
    </ul> : <div className={styles.loading} aria-hidden="true"><i className="sl-skel" /><i className="sl-skel" /></div>}
  </section>;
}
