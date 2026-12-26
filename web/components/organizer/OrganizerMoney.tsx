"use client";

// Money by cause, in the public profile's Trust tab: each cause opens what it raised, every withdrawal and its photos.
// The rows are read when a cause is opened, from the public answer anyone can ask for, and they are the ones its organizer
// reads in Your causes without the money that has not arrived (lib/server/causeHistory.ts).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowRightSLine, RiImageLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import CauseHistory from "@/components/cause/CauseHistory";
import { BottomSheet } from "@/components/screens/AccountKit";
import MediaImg from "@/components/ui/MediaImg";
import type { CauseHistoryItem } from "@/lib/cause-history";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { readPublicCauseHistory } from "@/lib/ui/public-read";
import { useLegacyXlmDollars } from "@/lib/ui/useLegacyXlmDollars";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable } from "@/lib/xlm-dollars";
import source from "@/components/cause/CauseSource.module.css";
import styles from "@/components/screens/OrganizerProfileScreen.module.css";

export type MoneyCause = { id: string; title: string; image?: string; href: string; asset: "XLM" | "USDC"; raised: ReactNode;
  /** False for an earlier cause, which shows its one payout on its own page: its row opens that page. */
  history: boolean };

const Cover = ({ image }: { image?: string }) => image ? <MediaImg src={image} alt="" sizes="40px" maxWidth={256} />
  : <span className={styles.thumbnail} aria-hidden="true"><RiImageLine size={18} /></span>;

function CauseMoney({ cause, onClose }: { cause: MoneyCause; onClose: () => void }) {
  const { locale } = useT();
  const c = organizerProfileCopy(locale);
  const [items, setItems] = useState<CauseHistoryItem[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let left = false;
    void readPublicCauseHistory(cause.id).then(read => read.history, () => null).then(read => { if (!left) setItems(read); });
    return () => { left = true; };
  }, [cause.id, attempt]);
  // A viewer whose money is USDC reads an XLM payout in dollars at its own time or "Value unavailable", as in Activity.
  const xlm = useLegacyXlmDollars();
  const atTime = useXlmValuesAtTime(useMemo(() => cause.asset === "XLM" ? (items ?? []).flatMap(item => [{ key: item.id, stroops: item.units ?? "", at: item.at },
    ...item.fees ? [{ key: `${item.id}:salapi`, stroops: item.fees.salapi, at: item.at }, { key: `${item.id}:organizer`, stroops: item.fees.organizer, at: item.at }] : []]) : [], [cause.asset, items]), xlm.dollarsOnly);
  const inXlm = (item: CauseHistoryItem) => xlm.dollarsOnly ? dollarsOrUnavailable(atTime.figure(item.id), locale) : `${formatXlmDisplay(item.units ?? "0")} XLM`;
  const feeInXlm = (item: CauseHistoryItem, fee: string, part: string) => !xlm.dollarsOnly ? `${formatXlmDisplay(fee)} XLM`
    : atTime.figure(`${item.id}:${part}`) === null ? null : dollarsOrUnavailable(atTime.figure(`${item.id}:${part}`), locale);
  return <div className={styles.causeMoney} data-tall>
    <p className={styles.causeMoneyOf}><Cover image={cause.image} /><strong className="sl-cause-title">{cause.title}</strong></p>
    <p className={styles.causeMoneyRaised}>{c("Total raised")}<strong>{cause.raised}</strong></p>
    <h3>{c("History")}</h3>
    <CauseHistory items={items} none={c("No money has reached the organizer yet.")} amount={cause.asset === "XLM" ? inXlm : undefined} feeAmount={cause.asset === "XLM" ? feeInXlm : undefined}
      onRetry={() => { setItems(undefined); setAttempt(value => value + 1); }} />
    <div className={`${source.sheetActions2} ${styles.causeMoneyActions}`}>
      <Link href={cause.href} className={`${source.btn} ${source.btnSecondary}`}>{c("Open cause")}</Link>
      <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={onClose}>{c("Got it")}</button>
    </div>
  </div>;
}

export default function OrganizerMoney({ causes }: { causes: readonly MoneyCause[] }) {
  const { locale } = useT();
  const c = organizerProfileCopy(locale);
  const [open, setOpen] = useState<string | null>(null);
  const shown = causes.find(cause => cause.id === open);
  const close = () => setOpen(null);
  if (!causes.length) return null;
  return <section className={styles.money} data-testid="organizer-money">
    <header className={styles.sectionHeader}><h2>{c("Money by cause")}</h2><p>{c("What each cause raised, what the organizer withdrew, and the photos.")}</p></header>
    <div className={styles.totalCard}><ul className={styles.totalRows}>
      {causes.map(cause => {
        const row = <><Cover image={cause.image} /><span className={styles.totalRowCopy}><strong className="sl-cause-title">{cause.title}</strong></span>
          <span className={styles.totalAmount}>{cause.raised}</span><RiArrowRightSLine size={20} aria-hidden="true" /></>;
        return <li key={cause.id}>{cause.history ? <button type="button" aria-haspopup="dialog" onClick={() => setOpen(cause.id)}>{row}</button> : <Link href={cause.href}>{row}</Link>}</li>;
      })}
    </ul></div>
    <BottomSheet open={!!shown} onClose={close} title={c("Money and history")} closeLabel={c("Close")}>
      {shown ? <CauseMoney key={shown.id} cause={shown} onClose={close} /> : null}
    </BottomSheet>
  </section>;
}
