"use client";

// The parts of Add money and Withdraw with local money, from the approved mockup (option A, 24 Dec 2026). BlurText, ShinyText
// and the stepper follow React Bits (https://github.com/DavidHDev/react-bits, MIT + Commons Clause) in CSS and React only.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { RiAlertLine, RiBankCardLine, RiBankLine, RiInformationLine, RiQrCodeLine, RiTimeLine, RiWallet3Line } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { CurrencyChoice, walletStyles as kit } from "@/components/wallet/WalletKit";
import { RAMP_CURRENCY_NAME, RAMP_PARTNER, RAMP_PROBLEM_TEXT, rampCopy, rampMethodName, type RampText } from "@/lib/i18n/ramp";
import { ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import { RAMP_CURRENCIES, RAMP_METHODS, type RampCurrency, type RampKind, type RampOrder, type RampProblem } from "@/lib/ramp";
import { isRampOpen, rampCurrencyOrder, rampOrderPath, rampView, type RampLook } from "@/lib/ramp-view";
import { isRampOrderSettled, readStandingRampOrders } from "@/lib/ui/useRampOrder";
import { wasChosen } from "./useRampNav";
import css from "./Ramp.module.css";

export type RampChoice = RampCurrency | "USDC";
const icon = (id: string) => `/prototype-money/${id.toLowerCase()}.svg`;

/** BlurText: the words come into focus one after another. */
export const BlurText = ({ text }: { text: string }) => <>
  <span className={css.sr}>{text}</span>
  <span aria-hidden>{text.split(" ").map((word, i) => <span key={i}><span className={css.word} style={{ "--i": i } as CSSProperties}>{word}</span>{" "}</span>)}</span>
</>;
/** ShinyText: a light passes over words that say something is still going on. */
export const ShinyText = ({ children }: { children: ReactNode }) => <span className={css.shiny}>{children}</span>;

const Stroke = ({ size, width = 2.6, children }: { size: number; width?: number; children: ReactNode }) =>
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
const CHECK = "M5 12.5l4.5 4.5L19 7.5", BANG = "M12 6v7.5M12 17.6v.4";

/** Stepper, laid flat. `at` is the stage going on now; the line fills up to it. */
export function Track({ steps, at, look }: { steps: readonly RampText[]; at: number; look: RampLook }) {
  const c = rampCopy(useT().locale), fail = look === "fail";
  return <ol className={css.track} aria-label={c("Progress")}>{steps.map((name, i) => <li key={name} data-s={i < at ? "done" : i > at ? "next" : fail ? "fail" : "now"}
    aria-current={i === at ? "step" : undefined}>
    <span className={css.dot} aria-hidden><Stroke size={16}><path pathLength={1} d={i === at && fail ? BANG : CHECK} /></Stroke></span>{c(name)}
    <span className={css.sr}>{c(i < at ? "done" : i > at ? "next" : fail ? "not finished" : "in progress")}</span>
  </li>)}</ol>;
}

export type Side = { label: string; value: string; unit: string; net: string; mark: ReactNode };
/** The two boxes: what goes out, what comes in, the rate, and who does it. */
export function Pair({ from, to, rate, look }: { from: Side; to: Side; rate: string | null; look: RampLook }) {
  const c = rampCopy(useT().locale);
  const box = (side: Side, foot?: ReactNode) => <div className={css.box}>
    <div className={css.row}><span className={css.label}>{side.label}</span><span className={css.net}>{side.mark}{side.net}</span></div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <div className={css.row}><span className={css.value}><MoneyFlow value={side.value} point={side.unit === "IDR" || side.unit === "VND"} /></span><span className={css.unit}><img src={icon(side.unit)} alt="" />{side.unit}</span></div>{foot}
  </div>;
  return <div className={css.pair} data-s={look}>
    {box(from)}
    <span className={css.seam} data-s={look} aria-hidden><span><Stroke size={20} width={2.4}>{look === "done" ? <path d={CHECK} /> : look === "fail" ? <path d={BANG} />
      : look === "wait" ? <><path d="M7 4l5 4 5-4" /><path d="M7 10l5 4 5-4" /><path d="M7 16l5 4 5-4" /></> : <path d="M12 5v14M6.5 13.5L12 19l5.5-5.5" />}</Stroke></span></span>
    {box(to, <div className={css.foot}>{rate ? <span>{rate}</span> : null}<span className={css.by}><b>{c("through {partner}", { partner: RAMP_PARTNER })}</b></span></div>)}
  </div>;
}

/** What is going on right now, in one tinted note. */
export function Call({ state, title, children }: { state: "wait" | "fail" | "tip"; title: ReactNode; children?: ReactNode }) {
  const Mark = state === "wait" ? RiTimeLine : state === "fail" ? RiAlertLine : RiInformationLine;
  return <div className={css.call} data-s={state}><Mark size={20} aria-hidden /><div><strong>{title}</strong>{children}</div></div>;
}

export function MethodIcon({ method, size = 18 }: { method: string; size?: number }) {
  if (["qris", "qrph", "vietqr"].includes(method)) return <RiQrCodeLine size={size} aria-hidden />;
  if (method === "card") return <RiBankCardLine size={size} aria-hidden />;
  return ["bank", "sepa"].includes(method) ? <RiBankLine size={size} aria-hidden /> : <RiWallet3Line size={size} aria-hidden />;
}

/** The ways to pay or be paid: one is always chosen. A radio group, so the arrow keys move the choice. `still`: not now. */
export function Ways({ kind, currency, value, onChange, still }: { kind: RampKind; currency: RampCurrency; value: string; onChange: (method: string) => void; still?: boolean }) {
  const { locale } = useT(), c = rampCopy(locale), title = c(kind === "deposit" ? "Pay with" : "Send it to"), ways = RAMP_METHODS[kind][currency];
  return <>
    <h2 className={css.lead}>{title}</h2>
    <div className={css.ways} role="radiogroup" aria-label={title} inert={still} onKeyDown={event => {
      const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = (ways.indexOf(value) + step + ways.length) % ways.length;
      onChange(ways[next]);
      (event.currentTarget.children[next] as HTMLElement | undefined)?.focus();
    }}>
      {ways.map(method => <button key={method} type="button" role="radio" aria-checked={method === value} tabIndex={method === value ? 0 : -1} className={`${kit.method} ${css.pick}`}
        onClick={(event: MouseEvent<HTMLButtonElement>) => { if (method !== value) sparkAt(event.currentTarget.lastElementChild); onChange(method); }}>
        <span className={`${kit.methodBadge} ${css.badge}`} aria-hidden><MethodIcon method={method} size={20} /></span>
        <span className={`${kit.methodBody} ${css.says}`}>
          <span className={`${kit.methodName} ${css.wayText}`}>{rampMethodName(locale, kind, method)}</span>
          {kind === "withdraw" ? <span className={`${kit.methodNote} ${css.wayText}`}>{c("Sample account •••• 0000")}</span> : null}
        </span>
        <span className={css.radio} aria-hidden />
      </button>)}
    </div>
  </>;
}

/** The currencies: rows before a choice; after it the chosen one with "Change" (a computer keeps the rows beside it). */
export function RampCurrencies({ kind, value, onChange, onList }: { kind: RampKind; value: RampChoice | null; onChange: (next: RampChoice) => void; onList: () => void }) {
  const { locale } = useT(), c = rampCopy(locale);
  const options = [...rampCurrencyOrder(locale).map(id => ({ id: id as RampChoice, name: c(RAMP_CURRENCY_NAME[id]), description: RAMP_METHODS[kind][id].map(method => rampMethodName(locale, kind, method)).join(" · ") })),
    { id: "USDC" as const, name: "USDC", description: c(kind === "deposit" ? "From another wallet or the Testnet faucet" : "To another Stellar wallet") }];
  const chosen = options.find(option => option.id === value), change = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!wasChosen() || document.activeElement !== document.body) return;
    // A computer keeps the rows, with the chosen one checked, and hides "Change".
    if (change.current?.offsetParent) change.current.focus();
    else (document.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? document.querySelector<HTMLElement>('[role="radio"]'))?.focus();
  }, [value]);
  // The one already chosen is not chosen again: that would call back a screen that is on its way.
  return <CurrencyChoice value={value} options={options} onChange={id => { if (id !== value) onChange(id); }} groupLabel={c("Currency")}
    title={c(kind === "deposit" ? "Which currency will you pay with?" : "Which currency do you want to get?")}
    phone={chosen ? <section className={css.cur}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={icon(chosen.id)} alt="" /><strong>{chosen.id === chosen.name ? chosen.id : `${chosen.id} · ${chosen.name}`}</strong><button ref={change} type="button" onClick={onList}>{c("Change")}</button>
    </section> : undefined} />;
}

/** Something still going on, as a small card on top of the screens that start a new one. `refused`: a new one was asked for,
 *  and this one has to end first; then the card takes the focus through `ref`. */
export function OpenCard({ of, label, title, onView, refused, ref }: { of: "order" | "usdc"; label: string; title: string; onView: () => void; refused?: boolean; ref?: RefObject<HTMLDivElement | null> }) {
  return <section ref={refused ? ref : undefined} tabIndex={-1} className={css.open} aria-label={label} data-ramp-open={refused ? "refused" : of}>
    <RiTimeLine size={20} aria-hidden />
    <span><strong>{title}</strong></span>
    <button type="button" className={css.act} onClick={onView}>{rampCopy(useT().locale)("View status")}</button>
  </section>;
}

/** The order of this kind to lead back to (readStandingRampOrders), asked when the currencies or an amount open. It shows at
 *  once, because a partner that is slow to answer is just when orders get lost, and goes only once its page says it is settled. */
export function useOpenOrder(kind: RampKind, currency: RampCurrency | null): RampOrder | null {
  const [order, setOrder] = useState<RampOrder | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    // Without an answer there is no card: starting a new order still says when one is open.
    (async () => {
      for (const next of await readStandingRampOrders(kind, stop.signal)) {
        setOrder(next);
        if (!await isRampOrderSettled(next, stop.signal)) return;
      }
      setOrder(null);
    })().catch(() => {});
    return () => stop.abort();
  }, [kind, currency]);
  return order;
}

/** That order as a small card that leads to it, going on or failed after its USDC left. `refused`: a new one was asked for,
 *  and this one has to end first. */
export function OpenOrder({ order, next, refused, ref }: { order: RampOrder | null; next?: string; refused?: boolean; ref?: RefObject<HTMLDivElement | null> }) {
  const router = useRouter(), c = rampCopy(useT().locale);
  if (!order) return null;
  return <OpenCard of="order" label={c("Order")} title={c(refused ? RAMP_PROBLEM_TEXT.open_order : order.stage === "review" ? "Waiting for your approval" : isRampOpen(order.stage) ? rampView(order).title : "Problem with a withdrawal")}
    refused={refused} ref={ref} onView={() => router.replace(rampOrderPath(order, next))} />;
}

/** Why it did not go on, and the way out of it. It takes the focus; `say` is for a reason that means something else here. */
export function Problem({ problem, say = RAMP_PROBLEM_TEXT[problem], order, path, next, onUsdc, onLook, ref }: { problem: RampProblem; say?: RampText; order?: RampOrder; path: string; next?: string; onUsdc?: () => void; onLook?: () => void; ref?: RefObject<HTMLDivElement | null> }) {
  const router = useRouter(), c = rampCopy(useT().locale), own = useRef<HTMLDivElement>(null), box = ref ?? own;
  useEffect(() => { box.current?.focus(); }, [box]);
  const go = (label: RampText, onClick: () => void) => <button type="button" className={css.act} onClick={onClick}>{c(label)}</button>;
  return <div ref={box} tabIndex={-1} className={css.problem} role="alert" data-ramp-problem={problem}>
    <Call state="fail" title={c(say)}>
      {problem === "trustline" ? go("Turn on USDC", () => router.push(`${ENABLE_USDC_HREF}${next ? `&next=${encodeURIComponent(next)}` : ""}`))
        : problem === "signin" ? go("Sign in", () => router.push(`/signin?${new URLSearchParams({ next: path })}`))
          : (problem === "off" || problem === "passkey") && onUsdc ? go("Use USDC", onUsdc)
            : order && (problem === "open_order" || problem === "unknown") ? go("View status", () => router.replace(rampOrderPath(order, next)))
              : problem === "unknown" && onLook ? go("View status", onLook) : null}
    </Call>
  </div>;
}

export const isRampCurrency = (value: RampChoice | null): value is RampCurrency => RAMP_CURRENCIES.includes(value as RampCurrency);
