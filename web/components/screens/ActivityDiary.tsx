"use client";

import { useT } from "@/components/I18nProvider";
import { activityCopy } from "@/lib/i18n/wallet-activity";
import { useActivityMonth } from "@/lib/ui/useActivityMonth";
import { formatUsdcList } from "@/lib/usdc-money";
import type { WalletActivityItem } from "@/lib/wallet-activity";
import { activityTotals, monthRange } from "@/lib/web-activity";
import styles from "./ActivityDiary.module.css";

// The phone's Activity as a diary (owner pick "Geser", 23 Dec 2026): months, then days; a gift keeps its cause's photo and
// any other movement is one quiet line. The order in time never changes. The web version keeps its table.

// `key` never changes when a newer movement joins at the top, so the rows on screen (and an open receipt in one) stay.
export type DiaryRun = { key: string; gifts: boolean; items: WalletActivityItem[] };
export type DiaryDay = { key: string; at: string; items: WalletActivityItem[]; runs: DiaryRun[] };
export type DiaryMonth = { key: number; at: string; days: DiaryDay[] };

/** The rows (newest first) by month and day in this phone's time zone, gifts next to each other as one run. */
export function activityDiary(items: readonly WalletActivityItem[], isGift: (item: WalletActivityItem) => boolean): DiaryMonth[] {
  const months: DiaryMonth[] = [];
  for (const item of items) {
    const monthKey = monthRange(item.createdAt).from, dayKey = new Date(item.createdAt).toDateString();
    let month = months.at(-1);
    if (month?.key !== monthKey) months.push(month = { key: monthKey, at: item.createdAt, days: [] });
    let day = month.days.at(-1);
    if (day?.key !== dayKey) month.days.push(day = { key: dayKey, at: item.createdAt, items: [], runs: [] });
    day.items.push(item);
    const gifts = isGift(item), run = day.runs.at(-1);
    // A run is known by its oldest row.
    if (run?.gifts === gifts) { run.items.push(item); run.key = item.id; }
    else day.runs.push({ key: item.id, gifts, items: [item] });
  }
  return months;
}

/** "$9.00 given" with its figure in the ink colour. */
function Given({ line, amount }: { line: string; amount: string }) {
  const [before, after] = line.split("{amount}");
  return <p className={styles.given}>{before}<b>{amount}</b>{after}</p>;
}

/** A month's name, and what was given in it to how many causes. The rows on screen answer when they hold the whole month
 *  (`whole`); otherwise the server totals it (`owner`, `refreshKey`), and a total that would leave a gift out is not shown. */
export function ActivityMonthHead({ at, items, whole, given, owner, refreshKey }: {
  at: string; items: readonly WalletActivityItem[]; whole: boolean; given: boolean; owner: string | null; refreshKey: string | null;
}) {
  const { locale } = useT();
  const h = activityCopy(locale);
  const { from, to } = monthRange(at);
  const read = useActivityMonth(given && !whole && owner ? `${owner}:${from}:${to}` : "", refreshKey);
  const totals = whole ? activityTotals([...items], from, to) : read && read !== "failed" && read.complete ? read.totals : null;
  const shown = given && totals && totals.causes && totals.xlmGifts === 0 && totals.out.donated > 0n ? totals : null;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const thisYear = new Date(at).getFullYear() === new Date().getFullYear();
  return <header className={styles.monthHead}>
    <h2>{new Intl.DateTimeFormat(locale, { timeZone, month: "long", ...(thisYear ? {} : { year: "numeric" }) }).format(new Date(at))}</h2>
    {shown && <Given line={h(shown.causes === 1 ? "givenToCause" : "givenToCauses", { n: String(shown.causes) })} amount={formatUsdcList(shown.out.donated)} />}
  </header>;
}

/** "Today", "Yesterday" or "Sunday, Dec 20" (`label` is lib/i18n activityDayLabel's), and the day's gifts together when
 *  there are several, all in USDC, and none of them waits on an earlier page (`whole`). */
export function ActivityDayHead({ at, label, gifts, whole }: { at: string; label: string; gifts: readonly WalletActivityItem[]; whole: boolean }) {
  const { locale } = useT();
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  // A label with a figure in it is a date: the weekday joins it. "Today" and "Yesterday" stand alone.
  const day = /\d/.test(label) ? `${new Intl.DateTimeFormat(locale, { timeZone, weekday: "long" }).format(new Date(at))}, ${label}` : label;
  const total = whole && gifts.length > 1 && gifts.every(item => item.asset.code === "USDC") ? gifts.reduce((sum, item) => sum + BigInt(item.amountStroops), 0n) : null;
  return <header className={styles.dayHead}><h3>{day}</h3>{total !== null && <Given line={activityCopy(locale)("given")} amount={formatUsdcList(total)} />}</header>;
}

/** The diary's own shape while the first rows are read, with one spoken line. */
export function ActivityDiaryLoading({ label }: { label: string }) {
  const line = (key: number) => <div key={key} className={styles.line}>
    <span className={`${styles.mark} ${styles.bone} sl-skel`} /><span className={styles.lineText}><span className={`${styles.boneLine} sl-skel`} /><span className={`${styles.boneLine} sl-skel`} /></span>
  </div>;
  return <div role="status" aria-busy="true" data-testid="activity-loading">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true">
      <div className={styles.monthHead}><span className={`${styles.boneHead} sl-skel`} /></div>
      <div className={styles.day}>
        <div className={styles.dayHead}><span className={`${styles.boneLine} sl-skel`} /></div>
        <div className={styles.gifts} data-n={2}>{[0, 1].map(key => <div key={key} className={styles.gift}>
          <span className={`${styles.photo} sl-skel`} /><span className={styles.text}><span className={`${styles.boneLine} sl-skel`} /><span className={`${styles.boneLine} sl-skel`} /></span>
        </div>)}</div>
      </div>
      <div className={styles.day}>
        <div className={styles.dayHead}><span className={`${styles.boneLine} sl-skel`} /></div>
        {[0, 1, 2].map(line)}
      </div>
    </div>
  </div>;
}
