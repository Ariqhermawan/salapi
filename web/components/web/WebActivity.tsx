"use client";

import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowDownLine, RiArrowLeftDownLine, RiArrowRightSLine, RiArrowUpLine, RiDoorLockBoxLine, RiHandCoinLine, RiHandHeartLine, RiListUnordered, RiSendPlaneLine } from "@remixicon/react";
import { homeWalletOverview } from "@/app/home-read-actions";
import { useT } from "@/components/I18nProvider";
import { activityCopy } from "@/lib/i18n/wallet-activity";
import { receiptCopy } from "@/lib/i18n/activity-receipts";
import { webCopy, type WebPhrase } from "@/lib/i18n/web-version";
import { PRIVATE_KEYS, readCached, revalidateCached } from "@/lib/ui/private-cache";
import { formatUsdcList } from "@/lib/usdc-money";
import { activityMonth, monthRange, outTotal, partyTotal, signedUsdcTotal, WEB_ACTIVITY_FILTERS, type WebActivityFilter, type WebActivityOutGroup } from "@/lib/web-activity";
import { useActivityMonth } from "@/lib/ui/useActivityMonth";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import type { WalletActivityItem } from "@/lib/wallet-activity";
import styles from "./WebActivity.module.css";

// The cause panel (and the Causes card it draws) loads only once a gift to a USDC cause is picked.
const WebActivityCause = lazy(() => import("./WebActivityCause"));

type HomeWallet = Awaited<ReturnType<typeof homeWalletOverview>>;
const usdcOf = (value: HomeWallet | undefined) => value && "usdcUnits" in value.wallet && typeof value.wallet.usdcUnits === "string"
  ? value.wallet.usdcUnits : null;

const FILTERS: ReadonlyArray<{ id: WebActivityFilter; icon: typeof RiListUnordered }> = [
  { id: "all", icon: RiListUnordered }, { id: "donated", icon: RiHandHeartLine }, { id: "vault", icon: RiDoorLockBoxLine },
  { id: "sent", icon: RiSendPlaneLine }, { id: "tip", icon: RiHandCoinLine }, { id: "received", icon: RiArrowLeftDownLine },
  { id: "topup", icon: RiArrowDownLine }, { id: "withdraw", icon: RiArrowUpLine },
];
const OUT: ReadonlyArray<{ id: WebActivityOutGroup; color: string }> = [
  { id: "donated", color: "#fff" }, { id: "vault", color: "#ffffffb3" }, { id: "sent", color: "#ffffff73" },
  { id: "tip", color: "#ffc24d" }, { id: "withdraw", color: "#ffffff4d" }, { id: "other", color: "#ffffff33" },
];

/** The rail: this month in USDC (in, out, where out went, the balance) and the kind filters with their counts. */
export function WebActivityRail({ items, morePages, filter, onFilter, owner, refreshKey }: {
  items: WalletActivityItem[]; morePages: boolean; filter: WebActivityFilter; onFilter: (filter: WebActivityFilter) => void;
  owner: string | null; refreshKey: string | null;
}) {
  const { locale } = useT();
  const h = activityCopy(locale);
  const r = receiptCopy(locale);
  const w = (phrase: WebPhrase, vars?: Record<string, string | number>) => webCopy(locale, phrase, vars);
  const label = (id: WebActivityFilter | WebActivityOutGroup) => id === "all" ? h("filterAll") : id === "donated" ? h("filterDonated")
    : id === "vault" ? r("disasterVault") : id === "sent" ? h("filterSent") : id === "tip" ? w("Tips") : id === "received" ? h("filterReceived")
      : id === "topup" ? h("filterTopup") : id === "withdraw" ? h("filterWithdraw") : w("Other");
  // Home's own wallet read, kept for this account (lib/ui/private-cache.ts): what was kept shows at once, then a fresh
  // read replaces it, and again whenever a new movement heads the list. No balance is shown when the read fails.
  const [balance, setBalance] = useState<{ owner: string; units: string | null } | null>(null);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    revalidateCached(owner, PRIVATE_KEYS.homeWallet, fresh => homeWalletOverview(fresh),
      value => value.ownerId === owner && !("ok" in value.wallet && value.wallet.ok === false))
      .then(value => { if (live) setBalance({ owner, units: value.ownerId === owner ? usdcOf(value) : null }); })
      .catch(() => { if (live) setBalance({ owner, units: null }); });
    return () => { live = false; };
  }, [owner, refreshKey]);
  // The whole calendar month (owner, 16 Dec 2026): the loaded rows answer when they reach past its first day; otherwise
  // it is read once here and again when a new movement heads the list. If that fails, the card shows the loaded rows' month.
  const loaded = activityMonth(items, morePages);
  const range = loaded?.partial ? monthRange(items[0].createdAt) : null;
  const key = owner && range ? `${owner}:${range.from}:${range.to}` : "";
  const read = useActivityMonth(key, refreshKey);
  const full = read !== "failed" ? read : null;
  const month = loaded && full ? { ...loaded, ...full.totals, outUnits: outTotal(full.totals.out), partial: false } : loaded;
  const readFailed = read === "failed";
  // Orchestrator's check of #498: the loaded rows' month showed first, then jumped to the whole month (like $100 coming
  // in). Until the month read answers, the card shows the month this device last read, or its figures wait; the loaded
  // rows stand in only when that read fails.
  const waiting = Boolean(key) && !full && !readFailed;
  const units = balance?.owner === owner ? balance.units : owner ? usdcOf(readCached<HomeWallet>(owner, PRIVATE_KEYS.homeWallet)?.value) : null;
  const parts = month ? OUT.filter(part => month.out[part.id] > 0n) : [];
  // While the whole month is read, a line holds each legend line the loaded rows already have, so the card keeps its height.
  const waitParts = loaded ? OUT.filter(part => loaded.out[part.id] > 0n) : [];
  return <aside className={styles.rail} data-web-rail="" aria-label={h("activityFilters")}>
    {month ? <section className={styles.month} aria-busy={waiting} aria-label={new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month.start)}>
      <p className={styles.monthHead}><b>{new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month.start)}</b><span>Testnet</span></p>
      <div className={styles.inOut}>
        <p><small>{w("Money in")}</small>{waiting ? <b data-wait="" /> : <b>+{formatUsdcList(month.inUnits)}</b>}</p>
        <p><small>{w("Money out")}</small>{waiting ? <b data-wait="" /> : <b>−{formatUsdcList(month.outUnits)}</b>}</p>
      </div>
      {waiting ? waitParts.length ? <div className={styles.monthWait} aria-hidden="true"><i />{waitParts.map(part => <i key={part.id} />)}</div> : null : parts.length ? <>
        <div className={styles.bar} role="img" aria-label={w("Where money out went")}>
          {parts.map(part => <i key={part.id} style={{ flexGrow: Number(month.out[part.id] / 10_000n), background: part.color }} />)}
        </div>
        <ul className={styles.legend}>
          {parts.map(part => <li key={part.id}><i style={{ background: part.color }} />{label(part.id)}<b>{formatUsdcList(month.out[part.id])}</b></li>)}
        </ul>
      </> : null}
      {units !== null ? <p className={styles.balance}>{w("Balance")} <b>{formatUsdcList(units)}</b> USDC</p> : null}
    </section> : null}
    <nav className={styles.filters} aria-label={h("activityFilters")}>
      {FILTERS.map(({ id, icon: Icon }) => {
        const count = items.filter(WEB_ACTIVITY_FILTERS[id]).length;
        return count || id === "all" || id === filter ? <button key={id} type="button" aria-pressed={filter === id} onClick={() => onFilter(id)}>
          <span aria-hidden="true"><Icon size={18} /></span>{label(id)}<em>{count}</em>
        </button> : null;
      })}
    </nav>
    {month ? <p className={styles.note}>
      {w("Totals count USDC only.")}
      {month.xlm && !waiting ? <> {w("{n} earlier XLM transfers this month show their value at the time and are not in these totals.", { n: month.xlm })} {w("Values at the time from")} <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a>.</> : null}
      {full && !full.complete ? <> {w("Totals cover this month's latest {n} transfers.", { n: full.totals.transfers })}</> : null}
      {readFailed && month.partial ? <> {w("Totals cover the transfers loaded so far. Load earlier transfers for the whole month.")}</> : null}
    </p> : null}
  </aside>;
}

/** The rail while a signed-in page load reads its first rows (ActivityScreen's webWaiting): the month's card as it waits
 *  for its figures, and the filters' card, in the rail's place. */
export function WebActivityRailWaiting() {
  const { locale } = useT();
  return <aside className={styles.rail} data-web-rail="" aria-hidden="true">
    <section className={styles.month}>
      <p className={styles.monthHead}><b data-wait="" /><span>Testnet</span></p>
      <div className={styles.inOut}>
        <p><small>{webCopy(locale, "Money in")}</small><b data-wait="" /></p>
        <p><small>{webCopy(locale, "Money out")}</small><b data-wait="" /></p>
      </div>
      <div className={styles.monthWait}><i /><i /><i /><i /><i /></div>
    </section>
    <div className={styles.filters}>
      {[56, 72, 48, 64].map(width => <span key={width} data-wait=""><span className="sl-skel" /><SkeletonLine width={`${width}%`} /></span>)}
    </div>
  </aside>;
}

/** The History's card while a signed-in page load reads its first rows: its title, the other side's card and the list. */
export function WebActivityHistoryWaiting() {
  const { locale } = useT();
  return <section className={styles.history}>
    <h2 className={styles.historyTitle}>{webCopy(locale, "History")}</h2>
    <div className={styles.party}>
      <span className={`${styles.partyPicture} ${styles.partyWait} sl-skel`} />
      <p><SkeletonLine width={140} height={14} /><SkeletonLine width={96} /></p>
    </div>
    <div className={`${styles.moves} ${styles.movesWait}`}>
      {[60, 44, 52].map(width => <span key={width}><SkeletonLine width={`${width}%`} /><SkeletonLine width={56} height={14} /></span>)}
    </div>
  </section>;
}

/** The History of the picked row's other side: who, their total and count, a link to them, and every movement with
 *  them; one opens its receipt. */
export function WebActivityHistory({ name, picture, href, linkLabel, items, picked, when, kind, amount, onOpen, canOpen, cause = null }: {
  name: string; picture: ReactNode; href: string | null; linkLabel: string; items: WalletActivityItem[]; picked: string;
  when: (item: WalletActivityItem) => string; kind: (item: WalletActivityItem) => string; amount: (item: WalletActivityItem) => string;
  onOpen: (id: string) => void; canOpen: (item: WalletActivityItem) => boolean;
  /** A gift to a USDC cause ("v3-14", "v4-2", "v5-1"): its card and tabs take the panel (WebActivityCause). */
  cause?: string | null;
}) {
  const { locale } = useT();
  const w = (phrase: WebPhrase, vars?: Record<string, string | number>) => webCopy(locale, phrase, vars);
  const total = partyTotal(items);
  const head = <>
    <div className={styles.party}>
      <span className={styles.partyPicture}>{picture}</span>
      <p><strong>{name}</strong><span>
        {total !== null ? <b data-in={total > 0n ? "" : undefined}>{signedUsdcTotal(total)}</b> : null}
        {total !== null ? " · " : null}{items.length === 1 ? w("1 transfer") : w("{n} transfers", { n: items.length })}
      </span></p>
    </div>
    {href ? <Link href={href} className={styles.partyLink}>{linkLabel}<RiArrowRightSLine size={20} aria-hidden="true" /></Link> : null}
  </>;
  const gifts = <ol className={styles.moves}>
    {items.map(item => <li key={item.id} data-reveal="row">
      {canOpen(item) ? <button type="button" aria-current={item.id === picked ? "true" : undefined} onClick={() => onOpen(item.id)}>
        <span><b>{when(item)}</b><small>{kind(item)}</small></span>
        <strong data-in={item.direction === "received" ? "" : undefined}>{amount(item)}</strong>
        <RiArrowRightSLine size={20} aria-hidden="true" />
      </button> : <div aria-current={item.id === picked ? "true" : undefined}>
        <span><b>{when(item)}</b><small>{kind(item)}</small></span>
        <strong data-in={item.direction === "received" ? "" : undefined}>{amount(item)}</strong>
      </div>}
    </li>)}
  </ol>;
  // Until the cause's card is read, its place alone (17 Dec 2026: the card replaced the History's head over the tabs and
  // the list, which then dropped 446 px on a signed-in hard load). Nothing is under it, so nothing moves when it fills.
  const wait = <div className={styles.causeCard} aria-hidden="true"><div className={`${styles.causeCardWait} sl-skel`} /></div>;
  return <section className={styles.history} data-cause={cause ? "" : undefined} aria-label={`${w("History")}: ${name}`}>
    {cause ? <Suspense fallback={wait}><WebActivityCause causeId={cause} head={head} gifts={gifts} wait={wait} /></Suspense>
      : <><h2 className={styles.historyTitle}>{w("History")}</h2>{head}{gifts}</>}
  </section>;
}
