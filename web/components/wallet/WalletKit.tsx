"use client";

// Thin React ports of the v4.2 source pieces the wallet screens share: ScreenHeader, Button, the pinned
// .cta-bar, Card/Rows/ListRow, FieldHint, SuccessMark, SwapIcon, CopyRow, Chip, MethodCard, EmptyState,
// Doodle and BottomSheet. Markup and class names follow src/components/*; styles are WalletKit.module.css.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine, RiCloseLine, RiFileCopyLine, RiInformationFill, RiTimeLine } from "@remixicon/react";
import { useExitDelay } from "@/lib/ui/useExitDelay";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { useWebView } from "@/components/WebView";
import styles from "./WalletKit.module.css";

export { styles as walletStyles };

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const noSubscribe = () => () => {};
/** The phone's overlay layer (`#phone-layer` in app/layout.tsx), where pinned bars and sheets mount: there from a screen's first
 *  render in the browser, never on the server. */
export function usePhoneLayer() {
  return useSyncExternalStore(noSubscribe, () => document.getElementById("phone-layer"), () => null);
}

/** The web version (owner, 16 Dec 2026): a wallet screen marked with these reads in two columns on a computer
 *  (WalletKit.module.css). A phone, and a computer without the web version, get nothing and keep the app as it is. */
export function useWebMoney(): Record<string, string> | undefined {
  return useWebView() ? { "data-web-wide": "", "data-web-money": "" } : undefined;
}

/** ScreenHeader: the glass back button and the screen's 24/32 title. It floats while the page scrolls under it. */
export function WalletHeader({ title, onBack, backLabel, right }: { title: string; onBack?: () => void; backLabel: string; right?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const scroller = ref.current?.closest("#app-content");
    if (!scroller) return;
    const track = () => setScrolled(scroller.scrollTop > 2);
    track();
    scroller.addEventListener("scroll", track, { passive: true });
    return () => scroller.removeEventListener("scroll", track);
  }, []);
  // `data-top-bar`: once scrolled, the frame's TopFade grows its blur down behind this bar (globals.css).
  return <header ref={ref} className={styles.header} data-top-bar="" data-scrolled={scrolled}>
    {onBack ? <button type="button" className={styles.iconBtn} aria-label={backLabel} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden /></button> : null}
    <div style={{ minWidth: 0, flex: 1 }}><h1 className={styles.gradientTitle} title={title}>{title}</h1></div>
    {right}
  </header>;
}

type ButtonProps = {
  children: ReactNode; kind?: "primary" | "secondary"; onClick?: () => void; disabled?: boolean;
  busy?: boolean; chevron?: boolean; leading?: ReactNode; full?: boolean; label?: string;
};
/** Button (src/components/Button.tsx): 52 px capsule, primary gradient or secondary card. Busy, it answers nobody but keeps
 *  the keyboard's focus (aria-disabled): a disabled one loses it, and a sheet it opened could not give it back. */
export function WalletButton({ children, kind = "primary", onClick, disabled, busy, chevron, leading, full = true, label }: ButtonProps) {
  return <button type="button" className={cx(styles.btn, kind === "primary" ? styles.btnPrimary : styles.btnSecondary, full && styles.btnFull)}
    data-kind={kind} aria-label={label} aria-busy={busy || undefined} aria-disabled={busy || undefined} disabled={disabled} onClick={busy ? undefined : onClick}>
    {busy ? <span className={styles.busy} aria-hidden /> : leading}
    <span>{children}</span>
    {chevron && !busy ? <RiArrowRightSLine size={20} aria-hidden /> : null}
  </button>;
}

/** From when a press counts on something that was just shown: time to see that another button is under the finger now. */
const READY_MS = 700;
/**
 * A button that approves often lies where the last one was, so a second or impatient tap would approve what nobody has read.
 * On the element that holds it, only a press that began READY_MS after this `step` was shown does anything; one too soon
 * starts that wait again. `close` is a button a finger may use at once: closing approves nothing.
 * `data-ready` on the element says it (nothing is drawn differently, so nothing renders again), and the time of the press
 * itself is compared too: a page that hangs hears of an early tap late.
 */
export function usePressGuard(node: RefObject<HTMLElement | null>, on: boolean, step: string, close?: RefObject<HTMLElement | null>) {
  /** Whether the press going on began in time; null between presses. */
  const press = useRef<boolean | null>(null), timer = useRef(0), since = useRef(0);
  const wait = (open: boolean) => {
    window.clearTimeout(timer.current);
    node.current?.removeAttribute("data-ready");
    since.current = performance.now();
    if (open) timer.current = window.setTimeout(() => node.current?.setAttribute("data-ready", ""), READY_MS);
  };
  // A timer may run a hair early. A press that seems to be over 10 s old comes from a browser whose event clock is off.
  const ready = (event: SyntheticEvent) => !!node.current?.hasAttribute("data-ready")
    && (event.timeStamp - since.current > READY_MS - 50 || performance.now() - event.timeStamp > 10_000);
  const begin = (event: SyntheticEvent) => { press.current = ready(event); if (!press.current) wait(on); };
  useLayoutEffect(() => {
    if (press.current !== null) press.current = on ? false : null;
    wait(on);
    return () => wait(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what is shown starts the wait
  }, [on, step]);
  return {
    onPointerDownCapture: begin,
    onPointerCancelCapture: () => { press.current = null; },
    // A key held down since before this was shown repeats in it.
    onKeyDownCapture: (event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { if (event.repeat) press.current ??= false; else begin(event); } },
    onClickCapture: (event: MouseEvent) => {
      // A screen reader clicks without a press.
      const counts = press.current ?? ready(event);
      press.current = null;
      if (counts || event.detail > 0 && close?.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/** The pinned action bar, in the tab bar's place. One button fills it; two share it side by side. `approves` names what its
 *  button approves, for a bar that comes where another button was: it is guarded against a tap too soon (usePressGuard). */
export function CtaBar({ children, note, approves }: { children: ReactNode; note?: ReactNode; approves?: string }) {
  const layer = usePhoneLayer();
  return layer ? createPortal(<Bar note={note} approves={approves}>{children}</Bar>, layer) : null;
}
function Bar({ children, note, approves }: { children: ReactNode; note?: ReactNode; approves?: string }) {
  const bar = useRef<HTMLDivElement>(null), guard = usePressGuard(bar, approves !== undefined, approves ?? "");
  return <div ref={bar} className={styles.ctaBar} data-wallet-cta="true" {...approves === undefined ? {} : guard}>{note ? <p role="status">{note}</p> : null}{children}</div>;
}

/** The same guard for a screen's own panel. `on` is false while a sheet lies over it: a sheet that slides away lets the next
 *  tap through, and one more tap on its last button would approve what is under it. */
export function Guarded({ on = true, step = "", ...div }: { on?: boolean; step?: string } & ComponentProps<"div">) {
  const node = useRef<HTMLDivElement>(null);
  return <div {...div} {...usePressGuard(node, on, step)} ref={node} />;
}

export function Card({ children, center, className }: { children: ReactNode; center?: boolean; className?: string }) {
  return <div className={cx(styles.card, center && styles.center, className)}>{children}</div>;
}

export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return <section className={styles.rows} aria-label={label}>{children}</section>;
}

export function ListRow({ label, value, total }: { label: string; value: ReactNode; total?: boolean }) {
  return <div className={styles.row}>
    <span className={total ? styles.rowTotal : styles.rowLabel}>{label}</span>
    <span className={cx(styles.rowValue, total && styles.rowTotal)}>{value}</span>
  </div>;
}

/** The line under a field, with the small info mark. An error is announced. */
export function FieldHint({ children, tone }: { children: ReactNode; tone?: "error" }) {
  return <p className={styles.fieldHint} data-tone={tone} role={tone === "error" ? "alert" : undefined}>
    <RiInformationFill size={16} aria-hidden /><span>{children}</span>
  </p>;
}

/** The mark above a finished step: a check that draws itself, or a clock while money is on its way. */
export function SuccessMark({ pending }: { pending?: boolean }) {
  return <div className={styles.check} data-pending={pending || undefined} aria-hidden>
    {pending ? <RiTimeLine size={32} /> : <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path className={styles.checkDraw} pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>}
  </div>;
}

/** Two icons in one slot; `on` shows the second. Both stay mounted so each direction animates. */
export function SwapIcon({ on, from, to }: { on: boolean; from: ReactNode; to: ReactNode }) {
  return <span className={styles.swap} data-on={on} aria-hidden><span>{from}</span><span>{to}</span></span>;
}

export function Chip({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "success" | "faded" }) {
  return <span className={styles.chip} data-tone={tone}>{children}</span>;
}

/** A label and value row whose value copies on tap; the icon after it turns into a check. */
export function CopyRow({ label, shown, text, copyLabel, copiedLabel, failedLabel }: { label: string; shown: string; text: string; copyLabel: string; copiedLabel: string; failedLabel: string }) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), 1600);
    return () => window.clearTimeout(timer);
  }, [status]);
  return <div className={styles.row}>
    <span className={styles.rowLabel}>{label}</span>
    <button type="button" className={styles.copyValue} aria-label={copyLabel} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setStatus("copied"); }
      catch { setStatus("failed"); }
    }}>
      <span>{shown}</span>
      <SwapIcon on={status === "copied"} from={<RiFileCopyLine size={16} />} to={<RiCheckLine size={16} />} />
      <span className={styles.srOnly} aria-live="polite">{status === "copied" ? copiedLabel : status === "failed" ? failedLabel : ""}</span>
    </button>
  </div>;
}

type MethodProps = {
  badge: ReactNode; name: string; mark?: ReactNode; bare?: boolean; note?: string; extra?: ReactNode;
  tag?: string; disabled?: boolean; onClick?: () => void; href?: string; label?: string;
};
/** MethodCard: a payment or payout method row. Without an action it is a plain summary; disabled is greyed. */
export function MethodCard({ badge, name, mark, bare, note, extra, tag, disabled, onClick, href, label }: MethodProps) {
  const body = <>
    <span className={styles.methodBadge} data-bare={bare || undefined} aria-hidden>{badge}</span>
    <span className={styles.methodBody}>
      <span className={styles.methodName}>{name}{mark ? <span className={styles.marks}>{mark}</span> : null}</span>
      {note ? <span className={styles.methodNote}>{note}</span> : null}
      {extra}
    </span>
    {tag ? <Chip tone="faded">{tag}</Chip> : null}
  </>;
  if (href && !disabled) return <a className={styles.method} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>{body}</a>;
  // A method that is not live is still a button, disabled, so assistive tech and tests read its state.
  if (disabled) return <button type="button" className={styles.method} aria-disabled="true" disabled aria-label={label}>{body}</button>;
  if (!onClick) return <div className={styles.method}>{body}</div>;
  return <button type="button" className={styles.method} onClick={onClick} aria-label={label}>{body}</button>;
}

/** EmptyState: the gray drawing, what is missing, one line and at most one way out. `announce` (its title): it took the place
 *  of what the person was using, so the title takes the focus, and what changes on it later is read out. */
export function EmptyState({ art, title, line, children, small, announce }: { art?: "wallet" | "missing"; title: string; line?: string; children?: ReactNode; small?: boolean; announce?: RefObject<HTMLHeadingElement | null> }) {
  useEffect(() => { announce?.current?.focus(); }, [announce]);
  return <div className={styles.empty} role={announce ? "status" : undefined}>
    {art ? <span className={cx(styles.emptyArt, small && styles.emptyArtSm)} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/prototype-ui/empty-${art}.png`} alt="" />
    </span> : null}
    <h2 ref={announce} tabIndex={announce ? -1 : undefined}>{title}</h2>
    {line ? <p>{line}</p> : null}
    {children ? <div className={styles.emptyActions}>{children}</div> : null}
  </div>;
}

/** Doodle: the coins line drawing. `short` takes the room under a short screen; `success` sits under a receipt. */
export function Doodle({ variant = "short" }: { variant?: "short" | "success" }) {
  // eslint-disable-next-line @next/next/no-img-element
  const art = <img src="/prototype-ui/doodle-coins.png" alt="" />;
  return variant === "success"
    ? <div className={styles.successDoodle} aria-hidden>{art}</div>
    : <div className={styles.shortDoodle} data-give="" aria-hidden><div>{art}</div></div>;
}

/** BottomSheet: slides up inside the phone frame; closes on the overlay and on Escape. A modal dialog keeps focus.
 *  Closed, it stays 200 ms while it slides down, showing what it last held (source BottomSheet), then leaves.
 *  `footer` is held at the bottom while the rest scrolls, so a long sheet always shows its button; `closeLabel` adds
 *  a close button beside the title. Without them the sheet is drawn as before.
 *  Its button lies where the one that opened it was: a tap too soon does nothing (usePressGuard), also after another `step`
 *  (or title). The title takes the focus as it opens: no button does, so a second Enter neither approves nor closes.
 *  `returnTo` takes the focus after it closed when it is there (what went wrong), else the button that opened it does.
 *  Drawn in the phone's own layer, as CtaBar: a page drawn smaller to fit a short phone (useOnePageFit) shrank it too. */
export function WalletSheet({ open, title, onClose, children, closeDisabled, labelledBy, footer, closeLabel, step, returnTo }: { open: boolean; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean; labelledBy?: string; footer?: ReactNode; closeLabel?: string; step?: string; returnTo?: RefObject<HTMLElement | null> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useRef(false);
  const closer = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const layer = usePhoneLayer(), mounted = useExitDelay(open) && layer !== null;
  const [shown, setShown] = useState({ title, children, footer, step });
  if (open && (shown.title !== title || shown.children !== children || shown.footer !== footer || shown.step !== step)) setShown({ title, children, footer, step });
  const content = open ? { title, children, footer, step } : shown, page = content.step ?? content.title;
  const titleId = labelledBy ?? `wallet-sheet-${content.title.replace(/\W+/g, "-").toLowerCase()}`;
  const guard = usePressGuard(dialog, open, page, closer);
  useBackCloses(open, () => { if (!closeDisabled) onClose(); }, true);
  useEffect(() => {
    const node = dialog.current;
    if (!mounted || !node) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = node.closest(".sl-app-frame");
    const align = () => {
      const bounds = frame?.getBoundingClientRect();
      if (!bounds) return;
      node.style.setProperty("--sheet-center", `${bounds.left + bounds.width / 2}px`);
      node.style.setProperty("--sheet-bottom", `${Math.max(0, window.innerHeight - bounds.bottom)}px`);
      node.style.setProperty("--sheet-frame-width", `${bounds.width}px`);
      node.style.setProperty("--sheet-frame-height", `${bounds.height}px`);
    };
    align();
    window.addEventListener("resize", align);
    if (!node.open) node.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("resize", align);
      if (node.open) node.close();
      // eslint-disable-next-line react-hooks/exhaustive-deps -- what stands there when the sheet closes, not when it opened
      const said = returnTo?.current;
      if (said) said.focus(); else if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [mounted, returnTo]);
  if (!mounted) return null;
  return createPortal(<dialog ref={dialog} className={styles.sheetDialog} aria-labelledby={titleId} data-closing={open ? undefined : ""} {...guard}
    onCancel={event => { event.preventDefault(); if (open && !closeDisabled) onClose(); }}
    // Chrome closes a dialog on a repeated Esc without a cancel event: while a payment is on its way it opens again at once.
    onClose={() => { if (!open || dialog.current?.open !== false) return; if (closeDisabled) dialog.current.showModal(); else onClose(); }}
    onPointerDown={event => { backdrop.current = event.target === event.currentTarget; }}
    onClick={event => {
      if (open && backdrop.current && event.target === event.currentTarget && !closeDisabled) onClose();
      backdrop.current = false;
    }}>
    <div className={styles.sheetBody} data-pinned={content.footer ? "" : undefined}>
      <span className={styles.sheetHandle} aria-hidden />
      {closeLabel ? <div className={styles.sheetHead}>
        <h2 ref={heading} id={titleId} tabIndex={-1} className={styles.sheetTitle}>{content.title}</h2>
        <button ref={closer} type="button" className={styles.sheetClose} aria-label={closeLabel} disabled={closeDisabled} onClick={onClose}><RiCloseLine size={20} aria-hidden /></button>
      </div> : <h2 ref={heading} id={titleId} tabIndex={-1} className={styles.sheetTitle}>{content.title}</h2>}
      {content.footer ? <>
        {/* Another step starts at its top. */}
        <div key={page} className={styles.sheetScroll}>{content.children}</div>
        <div className={styles.sheetFoot}>{content.footer}</div>
      </> : content.children}
    </div>
  </dialog>, layer);
}

/** The numbered steps of an info sheet (.steps-list). */
export function StepsList({ items }: { items: string[] }) {
  return <ol className={styles.stepsList}>{items.map(item => <li key={item}>{item}</li>)}</ol>;
}

/** "gcub…ghy7": the short form the prototype prints for a Stellar address, in lower case. */
export function shortAddress(address: string) {
  return `${address.slice(0, 4)}…${address.slice(-4)}`.toLowerCase();
}

/** "@jamal_r" -> "JR", as ReceiptView and the recipient list draw a person without a photo. */
export function initials(name: string) {
  const words = name.replace(/^@/, "").split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

/** `icon` overrides /prototype-money/<id>.svg; `extra` (the Global row's card networks) takes the description's line. */
export type CurrencyOption<T extends string> = { id: T; name: string; description?: string; icon?: string; extra?: ReactNode };
/** CurrencyChoice: before a choice, three rows that say what each one offers; after it, the same three as a
 *  segmented control over what the choice shows, so the currency can be changed where it is read. `phone`: in place of the
 *  segmented control, for more currencies than it holds; the web version's rows then take the drawing's room. */
export function CurrencyChoice<T extends string>({ value, options, onChange, title, groupLabel, phone }: { value: T | null; options: CurrencyOption<T>[]; onChange: (next: T) => void; title: string; groupLabel: string; phone?: ReactNode }) {
  const web = useWebView();
  const list = <>
    <h2 className={styles.chooseTitle}>{title}</h2>
    <div className={styles.options} role="radiogroup" aria-label={groupLabel}>
      {options.map(option => <button key={option.id} type="button" role="radio" aria-checked={value === option.id} className={styles.option} onClick={() => onChange(option.id)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={option.icon ?? `/prototype-money/${option.id.toLowerCase()}.svg`} alt="" width={32} height={32} />
        <span className={styles.optionText}>
          <span className={`${styles.labelSm} ${styles.block}`}>{option.id === option.name ? option.id : `${option.id} · ${option.name}`}</span>
          {option.extra ?? <span className={`${styles.paraXs} ${styles.sub} ${styles.block}`}>{option.description}</span>}
        </span>
        <span className={styles.optionDot} aria-hidden />
      </button>)}
    </div>
  </>;
  if (value === null) return list;
  // The web version keeps the rows, with the drawing under them, beside what the choice shows (its segmented control
  // is hidden there, WalletKit.module.css); the phone keeps the segmented control alone.
  return <>
    {web ? <div className={styles.webChoice} data-web-only="">{list}{phone ? null : <Doodle />}</div> : null}
    {phone ?? <div className={`${styles.segmented} ${styles.curSeg}`} role="tablist" aria-label={groupLabel}>
      {options.map(option => <button key={option.id} type="button" role="tab" aria-selected={value === option.id} onClick={() => onChange(option.id)}>{option.id}</button>)}
    </div>}
  </>;
}

/** PoweredBy: "Powered by" and Stellar's logo, which follows the text colour. */
export function PoweredBy({ label = "Powered by" }: { label?: string }) {
  return <p className={styles.poweredBy} data-brand-attribution="stellar">{label}<span role="img" aria-label="Stellar" /></p>;
}
