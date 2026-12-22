"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCalendarLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { INTL } from "@/components/WhatsNewSheet";
import { BottomSheet } from "@/components/screens/AccountKit";
import { Btn } from "@/components/ui/kit";
import { shellCopy, type ShellPhrase } from "@/lib/i18n/app-shell";
import { addDays, addMonths, historyDays, historyRange, joinNotes, monthCells, readArchive, type HistoryNote } from "@/lib/release-history";
import { RELEASE_NOTES } from "@/lib/release-notes";
import { releaseVersion } from "@/lib/whats-new";
import styles from "./WhatsNewSheet.module.css";

const SHOWN_PER_DAY = 5;
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const at = (date: string) => new Date(`${date}T00:00:00Z`);

/** Settings > What's new (Ariq, 23 Dec 2026): the last 30 days of release notes by date. The date being read stays on top
 *  while the list scrolls, and the calendar goes straight to a day that has notes. On a phone the calendar takes the
 *  list's place while a date is picked; on a computer it stands beside the list. */
export function WhatsNewHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { locale } = useT();
  return <BottomSheet open={open} onClose={onClose} title={shellCopy(locale, "What's new in Salapi")} closeLabel={shellCopy(locale, "Close")}>
    <History />
    <div className={styles.actions}><Btn onClick={onClose}>{shellCopy(locale, "Got it")}</Btn></div>
  </BottomSheet>;
}

/** Mounted each time the sheet opens, so "today" and the older notes are always this opening's. */
function History() {
  const { locale } = useT();
  const copy = (phrase: ShellPhrase, vars?: Record<string, number>) => shellCopy(locale, phrase, vars);
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(INTL[locale] ?? "en", { ...options, timeZone: "UTC" });
  const calendarId = useId();
  const list = useRef<HTMLDivElement>(null);
  const pickButton = useRef<HTMLButtonElement>(null);
  const [now] = useState(() => Date.now());
  const [archive, setArchive] = useState<readonly HistoryNote[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  const [picking, setPicking] = useState(false);
  const [scrolledTo, setScrolledTo] = useState("");
  const [turnedTo, setTurnedTo] = useState("");

  useEffect(() => {
    let live = true;
    readArchive(locale).then(notes => { if (live) setArchive(notes); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [locale, attempt]);

  // Without the archive the newest notes, which came with the app, still show.
  const notes = joinNotes(RELEASE_NOTES, archive ?? [], locale);
  const range = historyRange(notes, now);
  const days = historyDays(notes, now);
  const dates = days.map(day => day.date);
  const reading = scrolledTo || dates[0] || range.to;
  const month = turnedTo || reading.slice(0, 7);
  const monthTitle = format({ month: "long", year: "numeric" }).format(at(`${month}-01`));
  const cells = monthCells(month);
  const atFirstMonth = month <= range.from.slice(0, 7), atLastMonth = month >= range.to.slice(0, 7);
  // One day of the month is a Tab stop; the arrow keys reach the others.
  const tabStop = cells.includes(reading) ? reading : dates.find(date => date.startsWith(month));

  const readDay = (date: string) => {
    const day = list.current?.querySelector<HTMLElement>(`[data-date="${date}"]`);
    if (!day || !list.current) return;
    list.current.scrollTop = day.offsetTop;
    day.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
  };
  const pick = (date: string) => {
    flushSync(() => { setPicking(false); setScrolledTo(date); setTurnedTo(""); });
    readDay(date);
  };
  const showAll = (date: string) => {
    flushSync(() => setExpanded(current => [...current, date]));
    list.current?.querySelector<HTMLElement>(`[data-date="${date}"] h3`)?.focus({ preventScroll: true });
  };
  const retry = () => {
    setFailed(false);
    setAttempt(current => current + 1);
    (picking ? pickButton : list).current?.focus({ preventScroll: true });
  };
  const followScroll = () => {
    const box = list.current;
    if (!box) return;
    const above = [...box.querySelectorAll<HTMLElement>("[data-date]")].filter(day => day.offsetTop <= box.scrollTop + 1);
    const date = above.at(-1)?.dataset.date ?? "";
    if (date && date !== reading) { setScrolledTo(date); setTurnedTo(""); }
  };
  const moveByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROWS[event.key], from = (event.target as HTMLButtonElement).value;
    if (!step || !from) return;
    event.preventDefault();
    const wanted = addDays(from, step);
    const open = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    (step < 0 ? open.filter(day => day.value <= wanted).at(-1) : open.find(day => day.value >= wanted))?.focus();
  };

  return <div className={styles.history} data-testid="whats-new" data-picking={picking}
    onKeyDown={event => {
      if (event.key !== "Escape" || !picking) return;
      event.preventDefault();
      setPicking(false);
      pickButton.current?.focus();
    }}>
    <div className={styles.range}>
      <p role="status">{copy(archive || failed ? "Last 30 days" : "Loading older notes…")}</p>
      <button ref={pickButton} type="button" className={styles.pick} aria-expanded={picking} aria-controls={calendarId} onClick={() => setPicking(!picking)}>
        <RiCalendarLine size={18} aria-hidden="true" />{copy("Pick a date")}
      </button>
    </div>
    {failed ? <div className={styles.failed} role="alert">
      <p>{copy("Could not load older notes.")}</p>
      <button type="button" onClick={retry}>{copy("Try again")}</button>
    </div> : null}
    <div id={calendarId} className={styles.calendar}>
      <div className={styles.month}>
        <p aria-live="polite">{monthTitle}</p>
        {/* aria-disabled, not disabled: the last turn must not drop the focus out of the sheet. */}
        <button type="button" aria-label={copy("Previous month")} aria-disabled={atFirstMonth} onClick={() => { if (!atFirstMonth) setTurnedTo(addMonths(month, -1)); }}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
        <button type="button" aria-label={copy("Next month")} aria-disabled={atLastMonth} onClick={() => { if (!atLastMonth) setTurnedTo(addMonths(month, 1)); }}><RiArrowRightSLine size={20} aria-hidden="true" /></button>
      </div>
      <div className={styles.grid} role="group" aria-label={monthTitle} onKeyDown={moveByKey}>
        {/* 1 Nov 2026 is a Sunday, where the app's calendars start their week. */}
        {Array.from({ length: 7 }, (_, day) => <span key={day} className={styles.weekday} aria-hidden="true">{format({ weekday: "short" }).format(at(addDays("2026-11-01", day)))}</span>)}
        {cells.map((date, i) => date
          ? <button key={date} type="button" value={date} disabled={!dates.includes(date)} tabIndex={date === tabStop ? 0 : -1}
            aria-label={format({ dateStyle: "full" }).format(at(date))} aria-current={date === reading ? "true" : undefined} onClick={() => pick(date)}>{Number(date.slice(8))}</button>
          : <span key={`before-${i}`} />)}
      </div>
    </div>
    <div ref={list} className={styles.days} role="region" aria-label={copy("What's new")} tabIndex={0} onScroll={followScroll}>
      {days.map(({ date, id, items }) => {
        const shown = expanded.includes(date) ? items : items.slice(0, SHOWN_PER_DAY);
        return <section key={date} className={styles.day} data-date={date}>
          <h3 tabIndex={-1}>{format({ day: "numeric", month: "long", year: "numeric" }).format(at(date))} <span>· {releaseVersion(id)}</span></h3>
          <ul className={styles.items}>{shown.map((item, i) => <li key={i}>{item}</li>)}</ul>
          {shown.length < items.length ? <button type="button" className={styles.more} onClick={() => showAll(date)}>{copy("Show all {n}", { n: items.length })}</button> : null}
        </section>;
      })}
      {days.length ? null : <p className={styles.hint}>{copy("No updates in the last 30 days.")}</p>}
    </div>
  </div>;
}
