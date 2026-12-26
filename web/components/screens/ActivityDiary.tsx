"use client";

import { useT } from "@/components/I18nProvider";
import { activityCopy } from "@/lib/i18n/wallet-activity";
import { useActivityMonth } from "@/lib/ui/useActivityMonth";
import { formatUsdcList } from "@/lib/usdc-money";
import type { GiftTipRow } from "@/lib/wallet-activity";
import { activityTotals, monthRange } from "@/lib/web-activity";
import styles from "./ActivityDiary.module.css";

// The phone's Activity as one tidy list (owner pick A, 26 Dec 2026): months, then a card per day, and in it one row shape
// for every movement. The order in time never changes. The web version keeps its table.

export type DiaryDay = { key: string; at: string; items: GiftTipRow[] };
export type DiaryMonth = { key: number; at: string; days: DiaryDay[] };

/** The rows (newest first) by month and day in this phone's time zone. */
export function activityDiary(items: readonly GiftTipRow[]): DiaryMonth[] {
  const months: DiaryMonth[] = [];
  for (const item of items) {
    const monthKey = monthRange(item.createdAt).from, dayKey = new Date(item.createdAt).toDateString();
    let month = months.at(-1);
    if (month?.key !== monthKey) months.push(month = { key: monthKey, at: item.createdAt, days: [] });
    let day = month.days.at(-1);
    if (day?.key !== dayKey) month.days.push(day = { key: dayKey, at: item.createdAt, items: [] });
    day.items.push(item);
  }
  return months;
}

/** "$9.00 given to 2 causes" with its figure in the ink colour. */
function Given({ line, amount }: { line: string; amount: string }) {
  const [before, after] = line.split("{amount}");
  return <p className={styles.given}>{before}<b>{amount}</b>{after}</p>;
}

/** A month's name, and what was given in it to how many causes. The rows on screen answer when they hold the whole month
 *  (`whole`); otherwise the server totals it (`owner`, `refreshKey`), and a total that would leave a gift out is not shown.
 *  A tip the list writes inside its gift is given with it, so the figure is always what the rows add up to. */
export function ActivityMonthHead({ at, items, whole, given, owner, refreshKey }: {
  at: string; items: readonly GiftTipRow[]; whole: boolean; given: boolean; owner: string | null; refreshKey: string | null;
}) {
  const { locale } = useT();
  const h = activityCopy(locale);
  const { from, to } = monthRange(at);
  const read = useActivityMonth(given && !whole && owner ? `${owner}:${from}:${to}` : "", refreshKey);
  const answer = read && read !== "failed" && read.complete ? read : null;
  const totals = whole ? activityTotals([...items], from, to) : answer?.totals ?? null;
  // The rows already hold their tips. The server says them apart (a tip can land in the month after its gift, so a month's
  // own tips say nothing about it); when it could not tell, no figure stands.
  const tips = whole ? 0n : answer?.giftTips ?? null;
  const shown = given && totals && tips !== null && totals.causes && totals.xlmGifts === 0 && totals.out.donated > 0n
    ? { causes: totals.causes, units: totals.out.donated + tips } : null;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const thisYear = new Date(at).getFullYear() === new Date().getFullYear();
  return <header className={styles.monthHead}>
    <h2>{new Intl.DateTimeFormat(locale, { timeZone, month: "long", ...(thisYear ? {} : { year: "numeric" }) }).format(new Date(at))}</h2>
    {shown && <Given line={h(shown.causes === 1 ? "givenToCause" : "givenToCauses", { n: String(shown.causes) })} amount={formatUsdcList(shown.units)} />}
  </header>;
}

/** "Today", "Yesterday" or "Sunday, Dec 20" (`label` is lib/i18n activityDayLabel's). */
export function ActivityDayHead({ at, label }: { at: string; label: string }) {
  const { locale } = useT();
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  // A label with a figure in it is a date: the weekday joins it. "Today" and "Yesterday" stand alone.
  return <h3 className={styles.dayHead}>{/\d/.test(label) ? `${new Intl.DateTimeFormat(locale, { timeZone, weekday: "long" }).format(new Date(at))}, ${label}` : label}</h3>;
}

/** The list's own shape while the first rows are read, with one spoken line. */
export function ActivityDiaryLoading({ label }: { label: string }) {
  const bone = `${styles.bone} sl-skel`;
  return <div role="status" aria-busy="true" data-testid="activity-loading">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true">
      <div className={styles.monthHead}><span className={bone} data-bone="month" /></div>
      <div className={styles.dayHead}><span className={bone} data-bone="day" /></div>
      <div className={styles.card}>{[0, 1, 2, 3, 4].map(key => <div key={key} className={styles.row}>
        <span className={`${styles.pic} sl-skel`} />
        <span className={styles.main}><span className={styles.words}><span className={bone} /><span className={bone} data-bone="sub" /></span><span className={bone} data-bone="amount" /></span>
      </div>)}</div>
    </div>
  </div>;
}
