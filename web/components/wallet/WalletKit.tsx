"use client";

// Thin React ports of the v4.2 source pieces the wallet screens share: ScreenHeader, Button, the pinned
// .cta-bar, Card/Rows/ListRow, FieldHint, SuccessMark, SwapIcon, CopyRow, Chip, MethodCard, EmptyState,
// Doodle and BottomSheet. Markup and class names follow src/components/*; styles are WalletKit.module.css.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine, RiCloseLine, RiFileCopyLine, RiInformationFill, RiTimeLine } from "@remixicon/react";
import { useExitDelay } from "@/lib/ui/useExitDelay";
import { useWebView } from "@/components/WebView";
import styles from "./WalletKit.module.css";

export { styles as walletStyles };

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** The phone's overlay layer (`#phone-layer` in app/layout.tsx), where pinned bars mount. */
export function usePhoneLayer() {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setLayer(document.getElementById("phone-layer")));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return layer;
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
/** Button (src/components/Button.tsx): 52 px capsule, primary gradient or secondary card. */
export function WalletButton({ children, kind = "primary", onClick, disabled, busy, chevron, leading, full = true, label }: ButtonProps) {
  return <button type="button" className={cx(styles.btn, kind === "primary" ? styles.btnPrimary : styles.btnSecondary, full && styles.btnFull)}
    data-kind={kind} aria-label={label} aria-busy={busy || undefined} disabled={disabled || busy} onClick={onClick}>
    {busy ? <span className={styles.busy} aria-hidden /> : leading}
    <span>{children}</span>
    {chevron && !busy ? <RiArrowRightSLine size={20} aria-hidden /> : null}
  </button>;
}

/** The pinned action bar, in the tab bar's place. One button fills it; two share it side by side. */
export function CtaBar({ children, note }: { children: ReactNode; note?: ReactNode }) {
  const layer = usePhoneLayer();
  if (!layer) return null;
  return createPortal(<div className={styles.ctaBar} data-wallet-cta="true">{note ? <p role="status">{note}</p> : null}{children}</div>, layer);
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

/** EmptyState: the gray drawing, what is missing, one line and at most one way out. */
export function EmptyState({ art, title, line, children, small }: { art?: "wallet" | "missing"; title: string; line?: string; children?: ReactNode; small?: boolean }) {
  return <div className={styles.empty}>
    {art ? <span className={cx(styles.emptyArt, small && styles.emptyArtSm)} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/prototype-ui/empty-${art}.png`} alt="" />
    </span> : null}
    <h2>{title}</h2>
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
 *  a close button beside the title. Without them the sheet is drawn as before. */
export function WalletSheet({ open, title, onClose, children, closeDisabled, labelledBy, footer, closeLabel, step }: { open: boolean; title: string; onClose: () => void; children: ReactNode; closeDisabled?: boolean; labelledBy?: string; footer?: ReactNode; closeLabel?: string; step?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useRef(false);
  const mounted = useExitDelay(open);
  const [shown, setShown] = useState({ title, children, footer });
  if (open && (shown.title !== title || shown.children !== children || shown.footer !== footer)) setShown({ title, children, footer });
  const content = open ? { title, children, footer } : shown;
  const titleId = labelledBy ?? `wallet-sheet-${content.title.replace(/\W+/g, "-").toLowerCase()}`;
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
    return () => {
      window.removeEventListener("resize", align);
      if (node.open) node.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [mounted]);
  if (!mounted) return null;
  return <dialog ref={dialog} className={styles.sheetDialog} aria-labelledby={titleId} data-closing={open ? undefined : ""}
    onCancel={event => { event.preventDefault(); if (open && !closeDisabled) onClose(); }}
    onPointerDown={event => { backdrop.current = event.target === event.currentTarget; }}
    onClick={event => {
      if (open && backdrop.current && event.target === event.currentTarget && !closeDisabled) onClose();
      backdrop.current = false;
    }}>
    <div className={styles.sheetBody} data-pinned={content.footer ? "" : undefined}>
      <span className={styles.sheetHandle} aria-hidden />
      {closeLabel ? <div className={styles.sheetHead}>
        <h2 id={titleId} className={styles.sheetTitle}>{content.title}</h2>
        <button type="button" className={styles.sheetClose} aria-label={closeLabel} disabled={closeDisabled} onClick={onClose}><RiCloseLine size={20} aria-hidden /></button>
      </div> : <h2 id={titleId} className={styles.sheetTitle}>{content.title}</h2>}
      {content.footer ? <>
        {/* Another step starts at its top. */}
        <div key={step ?? content.title} className={styles.sheetScroll}>{content.children}</div>
        <div className={styles.sheetFoot}>{content.footer}</div>
      </> : content.children}
    </div>
  </dialog>;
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
 *  segmented control over what the choice shows, so the currency can be changed where it is read. */
export function CurrencyChoice<T extends string>({ value, options, onChange, title, groupLabel }: { value: T | null; options: CurrencyOption<T>[]; onChange: (next: T) => void; title: string; groupLabel: string }) {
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
    {web ? <div className={styles.webChoice} data-web-only="">{list}<Doodle /></div> : null}
    <div className={`${styles.segmented} ${styles.curSeg}`} role="tablist" aria-label={groupLabel}>
      {options.map(option => <button key={option.id} type="button" role="tab" aria-selected={value === option.id} onClick={() => onChange(option.id)}>{option.id}</button>)}
    </div>
  </>;
}

/** PoweredBy: "Powered by" and Stellar's logo, which follows the text colour. */
export function PoweredBy({ label = "Powered by" }: { label?: string }) {
  return <p className={styles.poweredBy} data-brand-attribution="stellar">{label}<span role="img" aria-label="Stellar" /></p>;
}
