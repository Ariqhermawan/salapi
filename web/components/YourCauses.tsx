"use client";

// Your causes on You (owner pick A, 24 Dec 2026, canvas "Your causes di Profile"): the one list an organizer manages
// their causes from. Each cause is its photo, its figures, a Cause v5's two balances and one next step
// (lib/owned-cause-step.ts); its Manage page keeps everything else. The computer lays the same card out in a row.
import Link from "next/link";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { flushSync } from "react-dom";
import {
  RiArrowLeftRightLine, RiArrowRightSLine, RiArrowRightUpLine, RiCameraLine, RiCheckboxCircleFill, RiCloseLine, RiEyeLine, RiFileTextLine, RiForbidLine, RiHistoryLine,
  RiLock2Line, RiLockUnlockLine, RiMegaphoneLine, RiShareForwardLine, RiTimeLine,
} from "@remixicon/react";
import { readOwnedCauseHistory } from "@/app/owned-causes-actions";
import CauseHistory from "@/components/cause/CauseHistory";
import { CategoryArt } from "@/components/HomeCausePicks";
import { BottomSheet } from "@/components/screens/AccountKit";
import MediaImg from "@/components/ui/MediaImg";
import { useWebLayoutShown } from "@/components/WebView";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { formatCauseDate } from "@/lib/cause-date";
import type { CauseHistoryItem } from "@/lib/cause-history";
import { shareCauseText } from "@/lib/cause-poster";
import { causeV1ProgressPercent } from "@/lib/cause-v1-detail";
import { seedCauseTitle } from "@/lib/i18n/cause-seed-content";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { causeStatusCopy } from "@/lib/i18n/cause-status";
import type { Locale } from "@/lib/i18n/config";
import type { YouPhrase } from "@/lib/i18n/you-profile";
import { isLocalPreview } from "@/lib/local-preview";
import { HOLD_WAIT, REPORT_WAIT } from "@/lib/owned-cause-step";
import { hasOlderCauses, loadMoreOwnedCauses, type OwnedCause, type OwnedCauses } from "@/lib/owned-causes";
import { formatUsdcList, formatXlmList } from "@/lib/usdc-money";
import styles from "./YourCauses.module.css";

type Copy = (phrase: YouPhrase, vars?: Record<string, string | number>) => string;
type Say = { locale: Locale; c: Copy; toast: (text: string) => void };
type Card = Say & { cause: OwnedCause; open: () => void };
const ACTION_ICON = { check: RiTimeLine, photos: RiCameraLine, withdraw: RiArrowRightUpLine, move: RiArrowLeftRightLine, proof: RiFileTextLine, claim: RiArrowRightUpLine,
  update: RiMegaphoneLine, share: RiShareForwardLine } as const;
/** How many show before "Show more", on the phone and on a computer. */
const SHOWN = { phone: 4, computer: 5 };

const moneyOf = ({ asset }: OwnedCause) => asset === "USDC" ? formatUsdcList : formatXlmList;
const titleOf = (cause: OwnedCause, locale: Locale) => seedCauseTitle({ routeId: cause.routeId }, cause.title, locale);
const manageOf = (cause: OwnedCause) => `/manage/${cause.routeId}`;
/** The step's phrases with its amounts and its date in them. */
function stepWords({ cause, locale, c }: Pick<Card, "cause" | "locale" | "c">) {
  const { amount = "0", fee = "0", date = "0", clock } = cause.step, money = moneyOf(cause);
  const vars = { amount: money(amount), fee: money(fee), date: formatCauseDate(date, locale, { withYear: !clock, withTime: clock }) };
  return (phrase: YouPhrase) => c(phrase, vars);
}

function StepButton({ look, icon, ...card }: Card & { look: "need" | "tint" | "line"; icon?: boolean }) {
  const { cause, locale, c, toast } = card, { action } = cause.step;
  if (!action) return null;
  const Icon = ACTION_ICON[action.kind], label = stepWords(card)(action.label), title = titleOf(cause, locale);
  const own = { className: styles.button, "data-look": look, "aria-label": `${label}: ${title}`, children: <>{icon ? <Icon size={18} aria-hidden="true" /> : null}{label}</> };
  return action.href ? <Link href={action.href} prefetch={false} {...own} /> : <button type="button" {...own} onClick={async () => {
    const shared = await shareCauseText(`${title} · ${window.location.origin}/cause/${cause.routeId}`);
    if (shared !== "shared") toast(c(shared === "copied" ? "Link copied" : "Could not share. Try again."));
  }} />;
}

const Photo = ({ cause, sizes, width }: { cause: OwnedCause; sizes: string; width: 256 | 640 | 1080 }) => cause.photoUrl
  ? <MediaImg className={styles.photo} src={cause.photoUrl} alt="" loading="lazy" sizes={sizes} maxWidth={width} />
  : <span className={styles.photo} data-none="" aria-hidden="true"><CategoryArt name={cause.category} full /></span>;

const Standing = ({ cause, locale, c, children }: Pick<Card, "cause" | "locale" | "c"> & { children?: ReactNode }) => <div className={styles.meta}>
  <span className={styles.chip} data-tone={cause.tone}>{causeStatusCopy(locale, cause.status)}</span>
  <span>{cause.donorCount === 0 ? c("No donors yet") : cause.donorCount === 1 ? c("1 donor") : c("{count} donors", { count: cause.donorCount })}</span>
  {cause.onProfile === false ? <span>{c("Not on profile")}</span> : null}
  {children}
</div>;

const Bar = ({ cause, c }: { cause: OwnedCause; c: Copy }) => {
  const percent = causeV1ProgressPercent(cause.raisedUnits, cause.goalUnits);
  return <span className={styles.bar} role="img" aria-label={c("{percent}% of goal", { percent: Math.floor(percent) })}><i style={{ width: `${percent && Math.max(1.6, percent)}%` }} /></span>;
};

/** Writes the figure in its phrase in bold, wherever the language puts it. */
function bold(text: string, figure: string): ReactNode {
  const at = text.indexOf(figure);
  return at < 0 ? text : <>{text.slice(0, at)}<b>{figure}</b>{text.slice(at + figure.length)}</>;
}
function Figures({ cause, locale, c, solo = false }: Pick<Card, "cause" | "locale" | "c"> & { solo?: boolean }) {
  const money = moneyOf(cause), left = BigInt(cause.goalUnits) - BigInt(cause.raisedUnits), goal = money(cause.goalUnits);
  const going = left > 0n && !cause.step.done;
  return <div className={styles.figures}>
    <span>{solo ? c("raised of {goal}", { goal }) : bold(c("{amount} raised", { amount: money(cause.raisedUnits) }), money(cause.raisedUnits))}</span>
    {going ? <span>{bold(c("{amount} to go", { amount: money(left.toString()) }), money(left.toString()))}</span> : cause.goalMet ? <span>{causesCopy(locale, "Goal met, still open")}</span> : solo ? null : <span>{c("of {goal}", { goal })}</span>}
  </div>;
}

/** The organizer's fee and the tips: locked until photos, then open, then moved; and the figure that goes with it. Once
 *  the cause takes no photos, what is locked never opens. */
function income({ lockedUnits, openUnits, movedUnits, photosOver }: NonNullable<OwnedCause["money"]>) {
  if (openUnits !== "0") return { state: "Open now", units: openUnits } as const;
  if (lockedUnits === "0" && movedUnits !== "0") return { state: "Moved", units: movedUnits } as const;
  return { state: photosOver ? "No longer open for this cause" : "Locked", units: lockedUnits } as const;
}
const INCOME_ICON = { "Open now": RiLockUnlockLine, Locked: RiLock2Line, Moved: RiCheckboxCircleFill, "No longer open for this cause": RiForbidLine } as const;

function Balances({ cause, money, locale, c, open }: Card & { money: NonNullable<OwnedCause["money"]> }) {
  const fee = income(money), Icon = INCOME_ICON[fee.state];
  return <button type="button" className={styles.balances} aria-haspopup="dialog" onClick={open} data-testid="cause-balances"
    aria-label={`${c("Money and history: {title}", { title: titleOf(cause, locale) })}. ${c("To withdraw")} ${formatUsdcList(money.toWithdrawUnits)}. ${c("Fee and tips")} ${formatUsdcList(fee.units)}, ${c(fee.state)}`}>
    <span><small>{c("To withdraw")}</small><b>{formatUsdcList(money.toWithdrawUnits)}</b></span>
    <span><small>{c("Fee and tips")}</small><b><Icon size={16} aria-hidden="true" data-state={fee.state} />{formatUsdcList(fee.units)}</b></span>
    <RiArrowRightSLine size={18} aria-hidden="true" />
  </button>;
}

const History = ({ cause, locale, c, open }: Card) => <button type="button" className={styles.link} data-look="quiet" aria-haspopup="dialog" onClick={open}
  aria-label={c("History of {title}", { title: titleOf(cause, locale) })}><RiHistoryLine size={18} aria-hidden="true" />{c("History")}</button>;
const Manage = ({ cause, locale, c }: Pick<Card, "cause" | "locale" | "c">) => <Link className={styles.link} data-look="quiet" data-manage="" href={manageOf(cause)} prefetch={false}
  aria-label={c("Manage {title}", { title: titleOf(cause, locale) })}>{c("Manage")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>;

function PhoneCard(card: Card) {
  const { cause, locale, c } = card, { step, money } = cause, say = stepWords(card), past = cause.past !== null;
  // The step sits above the card with its sentence. So does what an earlier cause waits for, and what a report or an admin holds back:
  // History has its old place below.
  const strip = past && !step.done && (step.action !== null || !money || step.short === REPORT_WAIT || step.short === HOLD_WAIT);
  const Wait = step.done ? RiCheckboxCircleFill : RiTimeLine;
  return <article className={styles.card} data-cause={cause.routeId} tabIndex={-1}>
    {strip ? <div className={styles.strip} data-need={step.need || undefined}><p>{say(step.why)}</p><StepButton {...card} look={step.need ? "need" : "tint"} /></div> : null}
    <div className={styles.inner}>
      <div className={styles.head}><Photo cause={cause} sizes="92px" width={256} /><div><Standing cause={cause} locale={locale} c={c} /><h3>{titleOf(cause, locale)}</h3></div></div>
      <Bar cause={cause} c={c} /><Figures cause={cause} locale={locale} c={c} />
      {money ? <Balances {...card} money={money} /> : null}
      <footer>
        {past ? <History {...card} />
          : <span className={styles.wait} data-done={step.done || undefined}><Wait size={18} aria-hidden="true" />{say(step.short)}</span>}
        <Manage cause={cause} locale={locale} c={c} />
      </footer>
    </div>
  </article>;
}

function ComputerRow({ solo, ...card }: Card & { solo: boolean }) {
  const { cause, locale, c } = card, { step, money } = cause, past = cause.past !== null;
  const does = <div className={styles.do}>
    {money && !solo ? <Balances {...card} money={money} /> : null}
    <p>{stepWords(card)(step.why)}</p>
    <div><StepButton {...card} look={step.need ? "need" : solo || money ? "tint" : "line"} icon />{solo && past ? <History {...card} /> : null}<Manage cause={cause} locale={locale} c={c} /></div>
  </div>;
  return <article className={styles.row} data-cause={cause.routeId} tabIndex={-1} data-need={step.need || undefined} data-solo={solo || undefined} data-two={money ? "" : undefined}>
    <Photo cause={cause} sizes={solo ? "440px" : "200px"} width={solo ? 1080 : 640} />
    <div className={styles.info}>
      <Standing cause={cause} locale={locale} c={c}>{past && !solo ? <History {...card} /> : null}</Standing>
      <h3>{titleOf(cause, locale)}</h3>
      {solo ? <p className={styles.big}>{moneyOf(cause)(cause.raisedUnits)}</p> : null}
      <Bar cause={cause} c={c} /><Figures cause={cause} locale={locale} c={c} solo={solo} />
      {solo && money ? <Balances {...card} money={money} /> : null}
      {solo ? does : null}
    </div>
    {solo ? null : does}
  </article>;
}

/** What each balance of a Cause v5 is, and how to use it. */
function Pots({ cause, money, locale, c }: Pick<Card, "cause" | "locale" | "c"> & { money: NonNullable<OwnedCause["money"]> }) {
  const { step, status } = cause, fee = income(money), withdraw = `${manageOf(cause)}/withdraw`;
  const units = formatUsdcList, some = money.toWithdrawUnits !== "0", out = money.reachedUnits !== "0";
  const tips = (BigInt(money.lockedUnits) - BigInt(money.lockedFeeUnits)).toString();
  // The last withdrawal is not settled: its page comes first, and the withdraw page would refuse the next one. It refuses any
  // while a report is under review, too, and neither balance moves while an admin holds the cause.
  const check = step.action?.kind === "check", onHold = some && money.onHold, paused = money.onHold === CAUSE_HELD;
  const waits = check ? stepWords({ cause, locale, c })(step.why) : onHold ? c(onHold) : null;
  const donations = waits ? `${some ? `${c("To withdraw, after fees.")} ` : ""}${waits}` : some ? [c("To withdraw, after fees."), out ? c("{amount} is already withdrawn.", { amount: units(money.reachedUnits) })
    : step.why === "Ready to withdraw. The first {amount} checks your address." ? c("The first withdrawal is {amount}, to check your exchange address. Then you choose how much.", { amount: units(money.firstUnits) }) : ""].join(" ").trim()
    // Money may be left in a stopped or refunding cause, so it never says that everything is withdrawn.
    : status === "Refunds open" ? c("Refunds are open. Donors can take back what is left.") : status === "Stopped" ? c("Salapi stopped this cause and is checking it.")
      : out ? c("Everything is withdrawn. {amount} left this cause.", { amount: units(money.reachedUnits) }) : c("When someone donates, the money waits here until you withdraw it.");
  const go = (label: YouPhrase, href: string, look: "need" | "tint") => <div className={styles.go}><Link href={href} prefetch={false} className={styles.button} data-look={look}>{c(label)}</Link></div>;
  return <>
    <section className={styles.pot} data-next={check || step.action?.kind === "withdraw" || undefined}>
      <h3>{c("This cause's donations")}</h3><strong>{units(money.toWithdrawUnits)}</strong><p>{donations}</p>
      {check ? go("Check it", manageOf(cause), "need") : some && !onHold ? go("Withdraw to your exchange", withdraw, step.action?.kind === "withdraw" ? "need" : "tint") : null}
    </section>
    <section className={styles.pot} data-next={fee.state === "Open now" && !paused || undefined}>
      <h3>{c("Fee and tips")}{fee.state === "Open now" ? <span className={styles.chip} data-tone="live">{c("Open now")}</span> : null}</h3><strong>{units(fee.units)}</strong>
      {fee.state === "Open now" ? <>
        <p>{c("Donors can see the photos. Your fee and tips are open.")}{money.lockedUnits === "0" ? null : ` ${c("Another {amount} opens after your next photos.", { amount: units(money.lockedUnits) })}`}</p>
        {!paused ? go("Move to Personal", manageOf(cause), "need") : waits === null || check ? <p>{c(CAUSE_HELD)}</p> : null}
      </> : fee.state === "Moved" ? <p className={styles.lock}><RiCheckboxCircleFill size={16} aria-hidden="true" data-state="Moved" />{c("Already moved out of this cause.")}</p>
        : fee.state !== "Locked" ? <p className={styles.lock}><RiForbidLine size={16} aria-hidden="true" />{c(status === "Stopped" ? "What was still locked goes back to donors." : fee.state)}</p> : <>
        <p>{money.lockedFeeUnits !== "0" ? c("Your fee {fee} + tips from donors {tips}", { fee: units(money.lockedFeeUnits), tips: units(tips) })
          : money.feePercent ? c("Tips from donors. Your {percent}% fee is added each time you withdraw.", { percent: money.feePercent }) : c("Tips from donors collect here.")}</p>
        <p className={styles.lock}><RiLock2Line size={16} aria-hidden="true" />{c("Opens after you add photos of what you bought.")}</p>
        {step.action?.kind === "photos" ? go("Add photos", manageOf(cause), "need") : null}
      </>}
    </section>
  </>;
}

/** What the cause's money is, and what already left it. An earlier cause has no balances: its sheet says what it raised. */
function MoneySheet({ cause, locale, c, history, onRetry, onClose }: Pick<Card, "cause" | "locale" | "c"> & { history: ComponentProps<typeof CauseHistory>["items"]; onRetry: () => void; onClose: () => void }) {
  const { money } = cause, units = moneyOf(cause);
  // As tall as it gets from the start when a history is on its way, so nothing in it moves.
  return <div className={styles.sheet} data-tall={cause.past || undefined} data-testid="cause-money">
    <button type="button" className={styles.close} aria-label={c("Close")} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
    <p className={styles.of}><Photo cause={cause} sizes="44px" width={256} />{titleOf(cause, locale)}</p>
    {money ? <Pots cause={cause} money={money} locale={locale} c={c} /> : <section className={styles.pot}>
      <h3>{c("This cause's donations")}</h3><strong>{units(cause.raisedUnits)}</strong><p>{c("raised of {goal}", { goal: units(cause.goalUnits) })}{cause.goalMet ? ` · ${causesCopy(locale, "Goal met, still open")}` : ""}</p>
    </section>}
    <h3 className={styles.past}>{c("History")}</h3>
    <CauseHistory items={history} none={c("No withdrawals yet.")} onRetry={onRetry} amount={item => units(item.units ?? "0")}
      feeAmount={cause.asset === "USDC" ? undefined : (_, fee) => units(fee)} />
    {money && cause.onProfile ? <p className={styles.note}><RiEyeLine size={16} aria-hidden="true" />{c("On your profile, donors see each withdrawal that arrived and your photos, never your exchange address.")}</p> : null}
  </div>;
}

/** `rows`: the causes to draw, in order, of the `half` picked on YouTabs' Ongoing and Done switch (`head`). `owned` null:
 *  being read; `count`: how many it will hold, when known; `launched`: how many the account launched, null when unknown.
 *  `onOwned`: the list after Try again or Load older causes. */
export function YourCauses({ owned, rows, half, count, launched, head, none, onOwned, ...say }: Say & { owned: OwnedCauses | null; rows: OwnedCause[]; half: string;
  count: number | null; launched: number | null; head: ReactNode; none: ReactNode; onOwned: (next: OwnedCauses) => void }) {
  const { c, locale } = say, web = useWebLayoutShown();
  // Which half is shown whole. The switch stays the same element when it is pressed, so it keeps the keyboard's focus.
  const [whole, setWhole] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, CauseHistoryItem[] | null | undefined>>({});
  const cap = web ? SHOWN.computer : SHOWN.phone;
  if (!owned) return <div className={styles.list} data-web={web || undefined} role="status" aria-busy="true" aria-label={c("Loading…")}>
    {Array.from({ length: Math.min(count ?? 1, cap) }, (_, index) => <span key={index} className={`${styles.skeleton} sl-skel`} data-web={web || undefined} data-solo={web && count === 1 || undefined} />)}
  </div>;

  const more = async () => {
    setBusy(true);
    onOwned(await loadMoreOwnedCauses(owned, launched));
    setBusy(false);
  };
  const again = (label: YouPhrase) => <button type="button" className={styles.button} data-look="line" disabled={busy} onClick={() => void more()}>{c(busy ? "Loading…" : label)}</button>;
  const total = owned.causes.length, older = hasOlderCauses(owned);
  if (!total) return owned.problem ? <div className={styles.problem} role="status"><p>{c("These causes couldn't be loaded right now.")}</p>{again("Try again")}</div>
    : older ? <div className={styles.problem} role="status"><p>{c("Your causes may be further back.")}</p>{again("Load older causes")}</div>
    : <section className={styles.empty} data-web={web || undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small local drawing with its own Dark version (globals.css) */}
      <img src="/illustrations/empty-causes.png" alt="" width={132} height={132} />
      <div><h3>{c("No causes yet")}</h3><p>{c("Start one and manage it here.")}</p><Link href="/create" prefetch={false} className={styles.button} data-look="tint">{c("Create a cause")}</Link></div>
    </section>;

  const read = (routeId: string) => {
    setHistory(held => ({ ...held, [routeId]: undefined }));
    void (isLocalPreview ? import("@/lib/owned-causes-preview").then(({ previewHistory }) => previewHistory(routeId)) : readOwnedCauseHistory(routeId))
      .catch(() => null).then(items => setHistory(held => ({ ...held, [routeId]: items })));
  };
  const open = ({ routeId }: OwnedCause) => { setSheet(routeId); if (!history[routeId]) read(routeId); };
  // The button goes away, so the first cause it brought takes the focus.
  const showAll = () => {
    flushSync(() => setWhole(half));
    (list.current?.children[cap] as HTMLElement | undefined)?.focus();
  };
  const shown = whole === half ? rows : rows.slice(0, cap), shownIn = owned.causes.find(cause => cause.routeId === sheet) ?? null;
  // Null while one of them could not be read: then nothing is counted, and nothing says they are all public.
  const listed = owned.causes.some(cause => cause.onProfile === null) ? null : owned.causes.filter(cause => cause.onProfile).length;
  return <>
    {owned.problem ? <div className={styles.problem} role="status"><p>{c("Some of your causes couldn't be loaded right now.")}</p>{again("Try again")}</div> : null}
    {head}
    {rows.length ? <div ref={list} className={styles.list} data-web={web || undefined} data-dense={web && total > 3 || undefined}>
      {shown.map(cause => web ? <ComputerRow key={cause.routeId} {...say} cause={cause} open={() => open(cause)} solo={total === 1} />
        : <PhoneCard key={cause.routeId} {...say} cause={cause} open={() => open(cause)} />)}
    </div> : none}
    {rows.length > shown.length ? <div className={styles.more}><button type="button" className={styles.button} data-look="line" onClick={showAll}>{c("Show {count} more", { count: rows.length - shown.length })}</button></div>
      : older && !owned.problem ? <div className={styles.more}>{again("Load older causes")}</div> : null}
    <p className={styles.note}><RiEyeLine size={16} aria-hidden="true" />{listed === null ? c("Next steps show only to you.") : listed === total ? c("Your causes are public. Next steps show only to you.")
      : `${c("{count} of {total} on profile", { count: listed, total })}. ${c("Next steps show only to you.")}`}</p>
    <BottomSheet open={sheet !== null} onClose={() => setSheet(null)} title={c("Money and history")} closeLabel={c("Close")}>
      {shownIn ? <MoneySheet cause={shownIn} locale={locale} c={c} history={history[shownIn.routeId]} onRetry={() => read(shownIn.routeId)} onClose={() => setSheet(null)} /> : null}
    </BottomSheet>
  </>;
}
