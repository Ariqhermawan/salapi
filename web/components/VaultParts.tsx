"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine, RiExternalLinkLine, RiFileCopyLine, RiInformationFill, RiShareLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue } from "@/lib/market-prices";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { VaultGiftShareSheet } from "@/components/ui/VaultGift";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable, xlmNowFigure } from "@/lib/xlm-dollars";
import styles from "./VaultParts.module.css";

export { styles as vaultPartStyles };

const noSubscribe = () => () => {};
/** The phone frame's overlay layer, read once the browser has mounted. */
export function usePhoneLayer() {
  return useSyncExternalStore(noSubscribe,
    () => typeof document === "undefined" ? null : document.getElementById("phone-layer"),
    () => null);
}

/** Source `CtaBar`: the step's one action, pinned where the tab bar sits. */
export function PinnedBar({ children }: { children: ReactNode }) {
  const layer = usePhoneLayer();
  return layer ? createPortal(<div className={styles.cta} data-dock>{children}</div>, layer) : null;
}

/** Source `ScreenHeader`: a round back button and the screen title. */
export function ScreenHeaderBar({ title, onBack, backLabel, disabled }: { title: string; onBack: () => void; backLabel: string; disabled?: boolean }) {
  return <header className={styles.header}>
    <button type="button" className={styles.back} aria-label={backLabel} onClick={onBack} disabled={disabled}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
    <h1>{title}</h1>
  </header>;
}

/** Source `BottomSheet`: slides up inside the phone frame, closes on the overlay and on Escape,
 * stays mounted while it slides out, and returns focus to the control that opened it. */
export function VaultSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const layer = usePhoneLayer();
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    if (!open) { const closing = requestAnimationFrame(() => setShown(false)); return () => cancelAnimationFrame(closing); }
    opener.current = document.activeElement;
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (open) {
      sheet.current?.focus({ preventScroll: true });
      const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) onClose(); };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }
    const timer = window.setTimeout(() => setMounted(false), 200);
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true });
    return () => window.clearTimeout(timer);
  }, [open, onClose]);

  if (!mounted) return null;
  const body = <div className={styles.sheetLayer} data-open={open && shown}>
    <button type="button" className={styles.sheetOverlay} aria-label="Close" tabIndex={open ? 0 : -1} onClick={onClose} />
    <div ref={sheet} className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} aria-hidden={!open} tabIndex={-1}>
      <div className={styles.sheetHandle} aria-hidden="true" />
      <h2>{title}</h2>
      {children}
    </div>
  </div>;
  return layer ? createPortal(body, layer) : body;
}

/** Source `Rows` and `ListRow`. */
export function Rows({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return <section className={`${styles.rows} ${className}`.trim()}>
    {title ? <h2 className={styles.rowsTitle}>{title}</h2> : null}
    {children}
  </section>;
}
export function ListRow({ label, value, total = false, large = false }: { label: string; value: ReactNode; total?: boolean; large?: boolean }) {
  return <div className={`${styles.row} ${total ? styles.rowTotal : ""}`}>
    <span className={styles.rowLabel}>{label}</span>
    <span className={`${styles.rowValue} ${large ? styles.rowValueLarge : ""}`}>{value}</span>
  </div>;
}
export function TwoLine({ main, sub }: { main: ReactNode; sub?: ReactNode }) {
  return <span className={styles.rowTwo}><span>{main}</span>{sub ? <small>{sub}</small> : null}</span>;
}

/** Source `FieldHint`: an info line, or an error line in the error colour. */
export function FieldHint({ children, tone }: { children: ReactNode; tone?: "error" }) {
  return <p className={`${styles.hint} ${tone === "error" ? styles.hintError : ""}`} role={tone === "error" ? "alert" : undefined}>
    {tone === "error" ? null : <RiInformationFill size={16} aria-hidden="true" />}<span>{children}</span>
  </p>;
}

/** Source `Doodle` on a short screen: the line drawing takes the room under the content. */
export function ShortDoodle({ kind }: { kind: "vault" | "people" | "coins" }) {
  const src = kind === "people" ? "/prototype-causes/doodle-people.png" : kind === "coins" ? "/prototype-ui/doodle-coins.png" : "/prototype-ui/doodle-vault.png";
  // eslint-disable-next-line @next/next/no-img-element
  return <div className={styles.shortDoodle} aria-hidden="true"><div><img src={src} alt="" /></div></div>;
}

function CopyRow({ label, shown, text, copyLabel, copiedLabel }: { label: string; shown: string; text: string; copyLabel: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  return <div className={styles.row}>
    <span className={styles.rowLabel}>{label}</span>
    <button type="button" className={styles.copyValue} aria-label={copyLabel} onClick={() => {
      void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); }).catch(() => {});
    }}>
      <span>{shown}</span>{copied ? <RiCheckLine size={16} aria-hidden="true" /> : <RiFileCopyLine size={16} aria-hidden="true" />}
      <span className={styles.srOnly} aria-live="polite">{copied ? copiedLabel : ""}</span>
    </button>
  </div>;
}

/** "$5" for a whole dollar amount, "$5.50" otherwise, as the source's `usdShort`. */
export function usdShortLabel(amountUsd: string) {
  const [whole, fraction = ""] = amountUsd.split(".");
  const cents = fraction.padEnd(2, "0").slice(0, 2);
  const grouped = BigInt(whole || "0").toLocaleString("en-US");
  return cents === "00" ? `$${grouped}` : `$${grouped}.${cents}`;
}
export function usdLabel(amountUsd: string) {
  const [whole, fraction = ""] = amountUsd.split(".");
  return `$${BigInt(whole || "0").toLocaleString("en-US")}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

/**
 * Owner decision (9 Dec 2026): the success fits one screen with its pinned bar, so its heading and the gift poster are
 * one blue card, the vault's piggy bank with the check on it (Share still draws the full poster), and the doodle is gone.
 */
function SuccessHero({ title, line }: { title: string; line: string | null }) {
  return <div className={styles.successHero}>
    <span className={styles.successArt} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- the vault's own drawing, as on Home */}
      <img src="/prototype-ui/disaster-vault-funded-288.webp" alt="" width={120} height={80} />
      <span className={styles.successMark}><RiCheckLine size={20} /></span>
    </span>
    <h1>{title}</h1>
    {line ? <p>{line}</p> : null}
  </div>;
}

/**
 * The end of a Vault contribution (source ReceiptView success mode for
 * "Vault contribution"): one card with the check, the heading and the vault's new
 * balance, the receipt rows, then Share beside Done on the pinned bar. Shown only
 * for a confirmed Testnet transaction: the caller passes its verified hash.
 * `asset` is the vault's token: the USDC vault's receipt is dollars, exactly (every unit, no "≈", no XLM line, no
 * quote); the XLM vault's is unchanged, except for a viewer whose money is USDC (owner decision, 7 Dec 2026): an XLM
 * receipt then reads its dollars at the time (`time`, the ledger close in seconds) or "Value unavailable", and the vault
 * today as the "≈" estimate, never an XLM amount.
 */
export function VaultContributionReceipt({ hash, link, amountStroops, amountUsd, vaultBalanceStroops, onDone, asset = "XLM", time = null }: {
  // undefined while the pool read after the write runs: the line keeps its place, so nothing below it moves.
  hash: string; link: string; amountStroops: string; amountUsd?: string | null; vaultBalanceStroops: string | null | undefined; onDone: () => void;
  asset?: "XLM" | "USDC"; time?: number | null;
}) {
  const { locale, currency } = useT();
  const copy = disasterVaultCopy(locale);
  const { prices } = useMarketPrices();
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const dollarsOnly = useXlmDollarsOnly() && asset !== "USDC";
  const atTime = useXlmValuesAtTime(dollarsOnly && !amountUsd
    ? [{ key: hash, stroops: amountStroops, at: typeof time === "number" && Number.isFinite(time) ? time * 1000 : null }] : [], dollarsOnly && !amountUsd);
  if (asset === "USDC") return <UsdcContributionReceipt hash={hash} link={link} amountUnits={amountStroops} amountUsd={amountUsd}
    vaultBalanceUnits={vaultBalanceStroops} onDone={onDone} shareUrl={shareUrl} setShareUrl={setShareUrl} copy={copy} />;
  const exactXlm = `${formatStroops(amountStroops)} XLM`;
  const roundedXlm = `${formatXlmDisplay(amountStroops)} XLM`;
  // A dollars-only viewer's XLM gift: the dollars chosen, else its dollars at its time, never its XLM.
  const giftDollars = dollarsOnly && !amountUsd ? dollarsOrUnavailable(atTime.figure(hash), locale) : null;
  const amountLabel = amountUsd ? usdShortLabel(amountUsd) : giftDollars ?? roundedXlm;
  const usdEstimate = formatMarketValue(amountStroops, prices, "en");
  const vaultEstimate = vaultBalanceStroops ? formatMarketValue(vaultBalanceStroops, prices, currency) : null;
  const vaultLine = vaultBalanceStroops == null ? null
    : copy("The vault now holds {amount}").replace("{amount}", vaultEstimate ? `≈ ${vaultEstimate}`
      : dollarsOnly ? xlmNowFigure(vaultBalanceStroops, prices, currency) ?? copy("Value unavailable") : `${formatXlmDisplay(vaultBalanceStroops)} XLM`);
  return <div className={styles.success}>
    <SuccessHero title={copy("You gave {amount} to the Disaster Vault").replace("{amount}", amountLabel)} line={vaultLine} />
    <Rows>
      <ListRow label={copy("To")} value={copy("Disaster Vault")} />
      <ListRow label={copy("Amount")} value={dollarsOnly ? <TwoLine main={amountUsd ? usdLabel(amountUsd) : giftDollars ?? ""} />
        : <TwoLine main={amountUsd ? usdLabel(amountUsd) : exactXlm} sub={amountUsd ? exactXlm : usdEstimate ? `≈ ${usdEstimate}` : undefined} />} />
      <ListRow label={copy("Network")} value="Stellar Testnet" />
      <ListRow label={copy("Status")} value={copy("Confirmed")} />
      <CopyRow label={copy("Receipt ID")} shown={`${hash.slice(0, 8)}…${hash.slice(-4)}`} text={hash} copyLabel={copy("Copy receipt ID")} copiedLabel={copy("Copied")} />
      <a className={styles.row} href={link} target="_blank" rel="noopener noreferrer">
        <span className={styles.rowValue} style={{ color: "var(--sl-primary)" }}>{copy("View on Stellar")}</span>
        <RiExternalLinkLine size={18} color="var(--sl-primary)" aria-hidden="true" />
      </a>
    </Rows>
    <PinnedBar>
      <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={() => setShareUrl(`${window.location.origin}/vault`)}><RiShareLine size={18} aria-hidden="true" />{copy("Share")}</button>
      <button type="button" className={`${styles.button} ${styles.primary}`} onClick={onDone}>{copy("Done")}</button>
    </PinnedBar>
    {shareUrl ? <VaultGiftShareSheet amount={amountLabel} url={shareUrl} onClose={() => setShareUrl(null)} /> : null}
  </div>;
}

/** The USDC vault's receipt: the same rows as the XLM one, every figure in exact dollars of Testnet USDC. */
function UsdcContributionReceipt({ hash, link, amountUnits, amountUsd, vaultBalanceUnits, onDone, shareUrl, setShareUrl, copy }: {
  hash: string; link: string; amountUnits: string; amountUsd?: string | null; vaultBalanceUnits: string | null | undefined; onDone: () => void;
  shareUrl: string | null; setShareUrl: (url: string | null) => void; copy: (phrase: string) => string;
}) {
  const amountLabel = amountUsd ? usdShortLabel(amountUsd) : formatUsdcList(amountUnits);
  const vaultLine = vaultBalanceUnits === undefined ? "\u00a0" : vaultBalanceUnits === null ? null
    : copy("The vault now holds {amount}").replace("{amount}", formatUsdcList(vaultBalanceUnits));
  return <div className={styles.success}>
    <SuccessHero title={copy("You gave {amount} to the Disaster Vault").replace("{amount}", amountLabel)} line={vaultLine} />
    <Rows>
      <ListRow label={copy("To")} value={copy("Disaster Vault")} />
      <ListRow label={copy("Amount")} value={<TwoLine main={formatUsdcExact(amountUnits)} sub={copy("Testnet USDC")} />} />
      <ListRow label={copy("Network")} value="Stellar Testnet" />
      <ListRow label={copy("Status")} value={copy("Confirmed")} />
      <CopyRow label={copy("Receipt ID")} shown={`${hash.slice(0, 8)}…${hash.slice(-4)}`} text={hash} copyLabel={copy("Copy receipt ID")} copiedLabel={copy("Copied")} />
      <a className={styles.row} href={link} target="_blank" rel="noopener noreferrer">
        <span className={styles.rowValue} style={{ color: "var(--sl-primary)" }}>{copy("View on Stellar")}</span>
        <RiExternalLinkLine size={18} color="var(--sl-primary)" aria-hidden="true" />
      </a>
    </Rows>
    <PinnedBar>
      <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={() => setShareUrl(`${window.location.origin}/vault`)}><RiShareLine size={18} aria-hidden="true" />{copy("Share")}</button>
      <button type="button" className={`${styles.button} ${styles.primary}`} onClick={onDone}>{copy("Done")}</button>
    </PinnedBar>
    {shareUrl ? <VaultGiftShareSheet amount={amountLabel} url={shareUrl} onClose={() => setShareUrl(null)} /> : null}
  </div>;
}

export function VaultReceiptMissing({ title, line, action, onAction }: { title: string; line: string; action: string; onAction: () => void }) {
  return <div className={styles.missing}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={styles.emptyArt} src="/illustrations/empty-missing.png" alt="" onError={event => { event.currentTarget.style.display = "none"; }} />
    <h1>{title}</h1><p>{line}</p>
    <button type="button" className={`${styles.button} ${styles.secondary} ${styles.compact}`} onClick={onAction}>{action}</button>
  </div>;
}

export { RiArrowRightSLine };
