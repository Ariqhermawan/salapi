"use client";

// The success mode of the v4.2 ReceiptView (src/components/ReceiptView.tsx, SuccessScreen): a mark, one
// heading, one line, the receipt rows, the coins drawing under them and a pinned bar with Share over Done.
// No top bar: a finished flow is not backable. Data comes from the confirmed Testnet movement only.
import type { ReactNode } from "react";
import { RiArrowDownLine, RiShareLine, RiUser3Line } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import { Chip, CtaBar, Doodle, SuccessMark, WalletButton, initials, walletStyles as styles } from "./WalletKit";

/** One end of a movement: a photo or a mark in the same 32 px circle, "From" or "To" over the name. */
export type ReceiptEnd = { side: string; name: string; photoUrl?: string | null; mark?: ReactNode; you?: string };

function End({ end }: { end: ReceiptEnd }) {
  return <div className={`${styles.row} ${styles.end}`}>
    {end.photoUrl ? <AccountAvatar name={end.name} photoUrl={end.photoUrl} size={32} alt="" />
      : <span className={`${styles.endPic} ${styles.endMark}`} aria-hidden>{end.mark ?? (end.name.startsWith("@") ? initials(end.name) : <RiUser3Line size={16} />)}</span>}
    <span className={styles.endText}>
      <span className={styles.endSide}>{end.side}</span>
      <span className={styles.endName}><span>{end.name}</span>{end.you ? <Chip tone="info">{end.you}</Chip> : null}</span>
    </span>
  </div>;
}

/** Both ends, From over To, with the small blue arrow between the two pictures. */
export function ReceiptRoute({ from, to }: { from: ReceiptEnd; to: ReceiptEnd }) {
  return <div className={styles.route}>
    <End end={from} />
    <span className={styles.routeArrow} aria-hidden><RiArrowDownLine size={14} /></span>
    <End end={to} />
  </div>;
}

type Props = {
  heading: string;
  sub?: string;
  pending?: boolean;
  rowsLabel: string;
  children: ReactNode;
  shareLabel: string;
  doneLabel: string;
  onShare: () => void;
  onDone: () => void;
  status?: string;
};

export default function WalletReceipt({ heading, sub, pending, rowsLabel, children, shareLabel, doneLabel, onShare, onDone, status }: Props) {
  return <>
    <div className={`${styles.success} ${styles.entrance}`} data-wallet-receipt="success">
      <div className={styles.successHead} role="status">
        <SuccessMark pending={pending} />
        <h1 className={`${styles.h5} ${styles.gradientTitle}`} style={{ marginInline: "auto" }}>{heading}</h1>
        {sub ? <p className={`${styles.paraSm} ${styles.sub}`}>{sub}</p> : null}
      </div>
      {/* The receipt itself: the rows read as one article, so the success screen and the detail screen show the same record. */}
      <article className={styles.rows} aria-label={rowsLabel}>{children}</article>
      <Doodle variant="success" />
    </div>
    <CtaBar note={status}>
      <WalletButton kind="secondary" onClick={onShare} leading={<RiShareLine size={18} aria-hidden />}>{shareLabel}</WalletButton>
      <WalletButton onClick={onDone}>{doneLabel}</WalletButton>
    </CtaBar>
  </>;
}
