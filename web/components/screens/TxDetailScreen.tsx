"use client";

import { Fragment, useEffect, useState } from "react";
import { useT } from "@/components/I18nProvider";
import { receiptCopy } from "@/lib/i18n/activity-receipts";
import { moneyCopy } from "@/lib/i18n/revamp-money";
import { activityDayLabel } from "@/lib/i18n/wallet-activity";
import { activityAmountText, publicTransaction, type PublicTransaction } from "@/lib/wallet-activity";
import { SALAPI_FORMER_FEE_WALLET, SALAPI_SECOND_FEE_WALLET, USDC_WITHDRAWAL_FEE_WALLET } from "@/lib/usdc";
import { useGoBack } from "@/lib/ui/useGoBack";
import { T, Card, Ico, Chip, PoweredByStellar } from "@/components/ui/kit";
import { ScreenHeader } from "./AccountKit";
import { CopyRow } from "./TransferActivityDetail";
import styles from "./TransferActivityDetail.module.css";

/** The public Stellar record of the transaction, read by the viewer's own browser; null when it has no figure to show. */
async function readTransaction(hash: string, signal: AbortSignal): Promise<PublicTransaction | null> {
  try {
    const response = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}/operations?limit=100&join=transactions`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]), headers: { Accept: "application/json" } });
    return response.ok ? publicTransaction((await response.json())?._embedded?.records, hash) : null;
  } catch { return null; }
}

const SALAPI_WALLETS = new Set([USDC_WITHDRAWAL_FEE_WALLET, SALAPI_SECOND_FEE_WALLET, SALAPI_FORMER_FEE_WALLET]);
/** The transfers largest first, and what went to Salapi beside the largest as its one fee (a contract pays it in halves). */
function movesAndFee(tx: PublicTransaction) {
  const [main, ...rest] = [...tx.moves].sort((a, b) => Number(BigInt(b.amountStroops) - BigInt(a.amountStroops)));
  const toSalapi = rest.filter(move => SALAPI_WALLETS.has(move.to) && move.asset.code === main.asset.code);
  return { moves: [main, ...rest.filter(move => !toSalapi.includes(move))],
    fee: toSalapi.length ? { ...main, amountStroops: String(toSalapi.reduce((sum, move) => sum + BigInt(move.amountStroops), 0n)) } : null };
}

// Standalone deep-link route for a single transaction receipt. Composes the
// design-system primitives (T tokens + Card) so it matches the Receive screen
// it sits beside, and routes every string through the dictionary. A withdrawal to an exchange, a refund and a reward open
// here: what moved, from where to where, and the memo the exchange matches (Ariq, 23 Dec 2026: it showed only the hash).
export default function TxDetailScreen({ hash }: { hash: string }) {
  const { t, locale } = useT();
  const m = moneyCopy(locale);
  // The page that opened it (Notifications, a refund, Manage), or Activity when the link was opened by itself.
  const goBack = useGoBack("/activity");
  const valid = /^[a-fA-F0-9]{64}$/.test(hash);
  const explorer = `https://stellar.expert/explorer/testnet/tx/${hash}`;
  const r = receiptCopy(locale);
  // undefined while it is read.
  const [tx, setTx] = useState<PublicTransaction | null | undefined>(undefined);
  useEffect(() => {
    if (!valid) return;
    const request = new AbortController();
    void readTransaction(hash.toLowerCase(), request.signal).then(found => { if (!request.signal.aborted) setTx(found); });
    return () => request.abort();
  }, [hash, valid]);
  const shown = tx ? movesAndFee(tx) : null;
  // Read in the browser only, so this is the viewer's own zone.
  const timeZone = tx ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  // Every figure reads to the cent, as the list it was opened from; one with smaller units is written out in its own row.
  const exactRow = (move: PublicTransaction["moves"][number]) => {
    const exact = activityAmountText(move, "exact");
    return exact === activityAmountText(move) ? null
      : <div className={styles.row}><span className={styles.label}>{r("exactAmount")}</span><span>{exact}</span></div>;
  };
  const wallet = (label: "from" | "to", address: string) => <CopyRow label={r(label)} value={address}
    copyLabel={r("copy", { what: r(label === "from" ? "senderWallet" : "recipientWallet") })} copiedLabel={r("copied")} failedLabel={r("copyFailed")} />;

  return (
    <div data-web-wide="" data-web-receipt="" className={styles.tx} style={{ fontFamily: T.fontSans, color: T.ink }}>
      <ScreenHeader title={t("send.receipt")} backLabel={m("Back")} onBack={goBack} />
      {/* The kit's card: the cream box here kept its colour in Dark, under white figures. */}
      <Card>
      <Chip kind="warn">{m("STELLAR TESTNET")}</Chip>
      <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.035em", marginTop: 12 }}>
        {shown ? activityAmountText(shown.moves[0]) : t("tx.title")}
      </div>
      <p style={{ fontSize: 13, color: T.slate, margin: !valid || tx === null ? "4px 0 14px" : "4px 0 0" }}>
        {t("tx.sub")}
      </p>
      {(!valid || tx === null) && <p style={{ color: T.slate, fontSize: 12, lineHeight: 1.5 }}>{m("The explorer provides transaction status, token amounts and network fees. This page identifies the receipt; it does not independently decode or validate it.")}</p>}
      </Card>

      {valid && tx === undefined && <div className="sl-skel" aria-hidden="true" style={{ height: 146, borderRadius: 20 }} />}
      {tx && shown && <section className={styles.rows} data-testid="tx-moves">
        {shown.moves.map((move, index) => <Fragment key={index}>
          {shown.moves.length > 1 && <div className={styles.row}><span className={styles.label}>{r("amount")}</span><span>{activityAmountText(move)}</span></div>}
          {exactRow(move)}
          {wallet("from", move.from)}
          {wallet("to", move.to)}
        </Fragment>)}
        {shown.fee && <div className={styles.row}><span className={styles.label}>{r("platformFee")}</span><span>{activityAmountText(shown.fee)}</span></div>}
        {tx.memo && <CopyRow whole label={r("memo")} value={tx.memo} copyLabel={r("copy", { what: r("memo") })} copiedLabel={r("copied")} failedLabel={r("copyFailed")} />}
        <div className={styles.row}><span className={styles.label}>{r("date")}</span>
          <time dateTime={tx.createdAt}>{activityDayLabel(tx.createdAt, locale, undefined, timeZone)}, {new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(new Date(tx.createdAt))}</time></div>
      </section>}

      <Card p={16}>
        <CopyRow label={t("tx.hashLabel")} value={hash} copyLabel={r("copy", { what: t("tx.hashLabel") })} copiedLabel={r("copied")} failedLabel={r("copyFailed")} />
        {valid ? <a
          href={explorer}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            marginTop: 14,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 14,
            fontWeight: 600,
            color: T.action,
          }}
        >
          {t("tx.openExplorer")} {Ico.link({ size: 14, c: T.action })}
        </a> : <p role="alert" style={{ color: T.danger, fontSize: 13 }}>{m("This is not a valid Stellar transaction hash.")}</p>}
      </Card>

      <div style={{ textAlign: "center" }}>
        <PoweredByStellar />
      </div>
    </div>
  );
}
