"use client";

// The blue side of Add money, Withdraw and Receive in the web version (owner, 25 Dec 2026: beside a list and a pale drawing
// "they feel empty"), in the family of Send's share card (WebSendPreview): a white card on the left that follows the form
// on the right. Only a computer with the web version draws it; a phone keeps its one column.
import type { ReactNode } from "react";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown } from "@/components/WebView";
import { walletStyles as kit } from "@/components/wallet/WalletKit";
import { walletCopy } from "@/lib/i18n/wallet-parity";
import side from "./WebSendPreview.module.css";
import styles from "./WebMoneyPanel.module.css";

/** The root of a money screen: the blue side and the form beside it on a computer, the phone's column elsewhere. The pinned
 *  bar follows the form by `data-web-send`, as Send's does (WalletKit.module.css). */
export function useWebSides() {
  const web = useWebLayoutShown();
  return { web, root: web ? { className: `${kit.screen} ${styles.sides}`, "data-web-wide": "", "data-web-send": "form" } : { className: kit.screen } };
}

/** The panel. `say` stands under the card, for what has to be plain (a simulation). */
export default function WebMoneyPanel({ title, say, children }: { title: string; say?: string; children: ReactNode }) {
  return <aside className={side.panel} data-web-only="" aria-label={title}>
    <div className={side.stage}>
      <p className={side.eyebrow}>{title}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={side.brand} src="/salapi-mark-prototype.svg" alt="Salapi" width={28} height={28} />
      {/* White in both themes, so what stands on it reads the Light tokens and drawings. */}
      <article className={`${side.card} ${styles.card}`} data-theme="light">{children}</article>
      {say ? <p className={styles.say}>{say}</p> : null}
    </div>
  </aside>;
}

/** The coins, a headline and its line; `children` are rows under them. */
export function WebMoneyCover({ title, headline, line, say, children }: { title: string; headline: string; line: string; say?: string; children?: ReactNode }) {
  return <WebMoneyPanel title={title} say={say}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={side.doodle} src="/prototype-ui/doodle-coins.png" alt="" width={180} height={180} />
    <h2 className={side.headline}>{headline}</h2>
    <p className={side.date}>{line}</p>
    {children ? <div className={styles.order}>{children}</div> : null}
  </WebMoneyPanel>;
}

/** USDC's own screens of Add money: the coin and its network. */
export function WebUsdcCover() {
  const w = walletCopy(useT().locale);
  return <WebMoneyCover title={w("Add money")} headline="USDC" line={w("Circle-issued USDC · Stellar Testnet")} />;
}
