"use client";

// The frame and the few parts wallet.salapi.app's two pages share, in Salapi's look: its tokens (app/globals.css) and the
// wallet screens' styles, without the app's own components, so this origin loads as little code as it can.
import type { ReactNode } from "react";
import { RiArrowLeftSLine, RiErrorWarningLine } from "@remixicon/react";
import kit from "@/components/wallet/WalletKit.module.css";
import type { PasskeyIssue, PasskeyWords } from "@/lib/i18n/passkey-wallet";
import { passkeyWalletOrigins } from "@/lib/passkey-wallet";
import styles from "./PasskeyWallet.module.css";

export { kit };
export const { app: salapi } = passkeyWalletOrigins();
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** `back`: the way out at the top. `actions`: what the page asks for now, always in sight at its end. */
export function WalletPage({ t, back, title, children, actions }: { t: PasskeyWords; back?: string; title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return <main className={styles.page}><div className={styles.column}>
    <header className={styles.top}>
      {back ? <a className={kit.iconBtn} href={back} aria-label={t("back")}><RiArrowLeftSLine size={20} aria-hidden /></a> : null}
      {/* A static 28 px mark; next/image adds nothing for it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={styles.brand}><img src="/salapi-mark-prototype.svg" width={28} height={28} alt="" />Salapi</span>
    </header>
    {title ? <h1 className={styles.title}>{title}</h1> : null}
    <div className={styles.body}>{children}</div>
    {actions ? <div className={styles.actions}>{actions}</div> : null}
  </div></main>;
}

export function Loading({ t }: { t: PasskeyWords }) {
  return <WalletPage t={t}><div className={styles.waiting} role="status"><span className={kit.busy} aria-hidden /><span>{t("loading")}</span></div></WalletPage>;
}

type ActionProps = { children: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean; kind?: "primary" | "secondary"; busyLabel?: string };
export function Action({ children, onClick, busy, disabled, kind = "primary", busyLabel }: ActionProps) {
  return <button type="button" className={cx(kit.btn, kit.btnFull, kind === "primary" ? kit.btnPrimary : kit.btnSecondary)}
    aria-busy={busy || undefined} disabled={disabled || busy} onClick={onClick}>
    {busy ? <span className={kit.busy} aria-hidden /> : null}<span>{busy ? busyLabel ?? children : children}</span>
  </button>;
}
export function LinkAction({ children, href, kind = "primary" }: { children: ReactNode; href: string; kind?: "primary" | "secondary" }) {
  return <a className={cx(kit.btn, kit.btnFull, kind === "primary" ? kit.btnPrimary : kit.btnSecondary)} href={href}>{children}</a>;
}
export function TextAction({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className={styles.textAction} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function Problem({ t, issue }: { t: PasskeyWords; issue: PasskeyIssue | null }) {
  return issue ? <p className={styles.problem} role="alert"><RiErrorWarningLine size={20} aria-hidden /><span>{t(issue)}</span></p> : null;
}
