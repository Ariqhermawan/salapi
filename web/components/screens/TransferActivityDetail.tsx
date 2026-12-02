"use client";

import { RiArrowDownLine, RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine, RiExternalLinkLine, RiFileCopyLine, RiShareLine, RiUser3Line } from "@remixicon/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import AccountAvatar from "@/components/AccountAvatar";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useGoBack } from "@/lib/ui/useGoBack";
import { activityCopy, activityDayLabel } from "@/lib/i18n/wallet-activity";
import { moneyCopy } from "@/lib/i18n/revamp-money";
import { activityStroopsToXlm, activityUsdcEquivalent, type WalletActivityIdentity, type WalletActivityItem } from "@/lib/wallet-activity";
import styles from "./TransferActivityDetail.module.css";

function shortened(value: string) {
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}

function initials(handle: string) {
  const words = handle.replace(/^@/, "").split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(null), 1600);
    return () => window.clearTimeout(id);
  }, [status]);
  return <div className={styles.row}>
    <span className={styles.label}>{label}</span>
    <button type="button" className={styles.copy} aria-label={`Copy ${label.toLowerCase()}`} onClick={async () => {
      try { await navigator.clipboard.writeText(value); setStatus("copied"); }
      catch { setStatus("failed"); }
    }}>
      <span>{shortened(value)}</span>{status === "copied" ? <RiCheckLine size={16} aria-hidden /> : <RiFileCopyLine size={16} aria-hidden />}
    </button>
    <span className="sr-only" aria-live="polite">{status === "copied" ? "Copied" : status === "failed" ? "Could not copy" : ""}</span>
  </div>;
}

// Detail mode of the v4.2 ReceiptView, using the authenticated Stellar movement in place of the prototype store.
export default function TransferActivityDetail({ receipt, address, identities, unavailable }: {
  receipt: WalletActivityItem | null;
  address: string | null;
  identities: WalletActivityIdentity[];
  unavailable: boolean;
}) {
  const { locale } = useT();
  const { prices } = useMarketPrices();
  const m = moneyCopy(locale);
  const activity = activityCopy(locale);
  const goBack = useGoBack("/activity");
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [shareStatus, setShareStatus] = useState("");
  useEffect(() => {
    const scroller = document.getElementById("app-content");
    const track = () => setScrolled((scroller?.scrollTop ?? 0) > 2);
    const frame = window.requestAnimationFrame(() => {
      setLayer(document.getElementById("phone-layer"));
      track();
    });
    scroller?.addEventListener("scroll", track, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      scroller?.removeEventListener("scroll", track);
    };
  }, []);

  const header = <header className={styles.header} data-scrolled={scrolled}>
    <button type="button" className={styles.back} aria-label={m("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden /></button>
    <h1>{receipt ? "Transfer" : "Receipt"}</h1>
  </header>;
  if (!receipt) return <div className={styles.screen}>{header}<section className={styles.rows} role="status"><p className={styles.empty}>
    {unavailable ? "This receipt is temporarily unavailable." : "This receipt is not available in your Activity."}
  </p></section></div>;

  const incoming = receipt.direction === "received";
  const self = identities.find(identity => identity.address === address);
  const other = identities.find(identity => identity.address === receipt.counterparty);
  const peer = other?.handle ? `@${other.handle}` : receipt.counterparty ? shortened(receipt.counterparty) : "Stellar wallet";
  const me = self?.handle ? `@${self.handle}` : m("Your wallet");
  const sign = incoming ? "+" : "−";
  const native = `${activityStroopsToXlm(receipt.amountStroops)} ${receipt.asset.code}`;
  const equivalent = activityUsdcEquivalent(receipt.amountStroops, receipt.asset, prices);
  const marketAmount = equivalent?.status === "fresh" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(equivalent.amount) : null;
  const signedAmount = marketAmount ? `≈ ${sign}${marketAmount}` : `${sign}${native}`;
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(new Date(receipt.createdAt));
  const date = `${activityDayLabel(receipt.createdAt, locale)}, ${time}`;
  const stellar = `https://stellar.expert/explorer/testnet/tx/${receipt.hash}`;
  const sendAgain = other?.handle ? `/send?${new URLSearchParams({ to: other.handle })}` : null;

  function end(side: "From" | "To", own: boolean) {
    const identity = own ? self : other;
    const name = own ? me : peer;
    return <div className={`${styles.row} ${styles.end}`}>
      {identity?.photoUrl ? <AccountAvatar name={identity.handle ?? name} photoUrl={identity.photoUrl} size={32} alt="" />
        : <span className={styles.endMark} aria-hidden>{identity?.handle ? initials(identity.handle) : <RiUser3Line size={16} />}</span>}
      <span className={styles.participant}>
        <span className={styles.endLabel}>{m(side)}</span>
        <span className={styles.endName}><span>{name}</span>{own && self?.handle && <span className={styles.you}>You</span>}</span>
      </span>
    </div>;
  }

  async function share() {
    try {
      if (navigator.share) await navigator.share({ text: `Transfer · ${sign}${native} · Salapi`, url: stellar });
      else { await navigator.clipboard.writeText(stellar); setShareStatus("Link copied"); }
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "AbortError") setShareStatus("Could not share this receipt");
    }
  }

  return <div className={styles.screen}>
    {header}
    <section className={styles.hero} aria-label={m("Amount")}>
      <div className={styles.checkCircle} aria-hidden>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path className={styles.drawCheck} pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </div>
      <p className={styles.amount} title={`${native} · Stellar Testnet`}>{signedAmount}</p>
      <p className={styles.heroLine}>{peer}</p>
      <span className={styles.confirmed}>Confirmed</span>
    </section>
    <section className={styles.rows} aria-label="Receipt details">
      <div className={styles.route}>
        {end("From", !incoming)}
        <span className={styles.routeArrow} aria-hidden><RiArrowDownLine size={14} /></span>
        {end("To", incoming)}
      </div>
      <div className={styles.row}><span className={styles.label}>{m("Date")}</span><time dateTime={receipt.createdAt}>{date}</time></div>
      {receipt.counterparty && <CopyRow label={incoming ? "Sender wallet" : "Recipient wallet"} value={receipt.counterparty} />}
      {receipt.counterpartyMuxedId !== undefined && <CopyRow label={activity("contractRoutingId")} value={receipt.counterpartyMuxedId} />}
      <CopyRow label={m("Receipt ID")} value={receipt.hash} />
    </section>
    <section className={`${styles.rows} ${styles.links}`}>
      {sendAgain && <Link href={sendAgain} className={styles.row}>{incoming ? `Send to ${peer}` : "Send again"}<RiArrowRightSLine size={20} aria-hidden /></Link>}
      <a className={`${styles.row} ${styles.stellar}`} href={stellar} target="_blank" rel="noreferrer">View on Stellar<RiExternalLinkLine size={18} aria-hidden /></a>
      <Link className={styles.row} href="/learn">Get help<RiArrowRightSLine size={20} aria-hidden /></Link>
    </section>
    {layer && createPortal(<div className={styles.dock}>
      {shareStatus && <p className={styles.toast} role="status">{shareStatus}</p>}
      <button type="button" onClick={goBack}>{m("Done")}</button>
      <button type="button" onClick={() => void share()} className={styles.primary}><RiShareLine size={18} aria-hidden />{m("Share")}</button>
    </div>, layer)}
  </div>;
}
