"use client";

import Link from "next/link";
import type { disasterLegacyArchive } from "@/app/disaster-actions";
import { useT } from "@/components/I18nProvider";
import LegacyD3Settlement from "@/components/LegacyD3Settlement";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { atTimeFigure, VALUE_UNAVAILABLE } from "@/lib/xlm-dollars";
import styles from "./legacy.module.css";

type Archive = Awaited<ReturnType<typeof disasterLegacyArchive>>;

/** The original D3 Disaster Vault, in the reader's language. The server page reads the contract and works out every
 *  dollar figure (today's, keyed by stroops, and each event's at its time); this only words them. Amounts keep the
 *  app's one number format. */
export default function LegacyD3Archive({ archive, dollarsOnly, nowValues, eventValues }: {
  archive: Archive; dollarsOnly: boolean; nowValues: Record<string, string | null>; eventValues: Record<string, string | null>;
}) {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const t = (phrase: string, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), copy(phrase));
  const unavailable = VALUE_UNAVAILABLE[locale] ?? VALUE_UNAVAILABLE.en;
  const pool = archive.state;
  const contractId = pool.ok ? pool.contractId : null;
  const open = archive.proposals.filter(proposal => !proposal.executed);
  const shownEvents = archive.events.ok ? archive.events.events.filter(event => event.kind !== "other") : [];
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees today's "≈" estimate, never the XLM.
  const money = (stroops: string) => dollarsOnly ? nowValues[stroops] ?? unavailable : `${formatStroops(stroops)} XLM`;
  // The wallet keeps its monospace face wherever the language puts it in the line.
  const toRecipient = (amount: string, recipient: string) => {
    const [before, after = ""] = copy("{amount} to {recipient}").split("{recipient}");
    return <>{before.replace("{amount}", amount)}<span className={styles.mono}>{recipient}</span>{after}</>;
  };

  return <div className={styles.page}>
    <header className={styles.header}>
      <Link href="/vault" className={styles.back} aria-label={t("Back to the v4 Disaster Vault")}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.83 12l4.95 4.95-1.41 1.41L8 12l6.37-6.36 1.41 1.41z" /></svg></Link>
      <h1>{t("Original Disaster Vault (D3)")}</h1>
    </header>
    <span className={styles.eyebrow}>{t("Legacy contract · separate from v4")}</span>
    <p className={styles.lead}>{t("This balance, its transaction history, and its proposals stay on the original D3 contract. No funds or obligations move to v4.")}</p>

    <section className={styles.card} aria-labelledby="d3-balance-title">
      <h2 id="d3-balance-title">{t("Original pool balance")}</h2>
      {pool.ok ? <>
        {dollarsOnly
          ? <p className={styles.balance}>{money(pool.status.balance)}<span className={styles.exact}>{t("Market estimate of the original Testnet pool")}</span></p>
          : <p className={styles.balance}>{formatXlmDisplay(pool.status.balance)} XLM<span className={styles.exact}>{t("{amount} XLM exactly", { amount: formatStroops(pool.status.balance) })}</span></p>}
        <p className={styles.muted}>{pool.status.paused
          ? t("Payouts paused · {spent} paid in the last 24 hours · {allowance} remaining allowance.", { spent: money(pool.status.spent_24h), allowance: money(pool.status.allowance) })
          : t("Payouts active · {spent} paid in the last 24 hours · {allowance} remaining allowance.", { spent: money(pool.status.spent_24h), allowance: money(pool.status.allowance) })}</p>
        <a className={styles.link} href={`https://stellar.expert/explorer/testnet/contract/${pool.contractId}`} target="_blank" rel="noopener noreferrer"><span>{t("Open D3 contract on Stellar Expert ↗")}<span className={`${styles.exact} ${styles.mono}`}>{pool.contractId}</span></span></a>
      </> : <p role="status" className={styles.muted}>{copy("The Vault could not be read right now. Try again in a moment.")}</p>}
    </section>

    <section className={styles.card} aria-labelledby="d3-open-title">
      <h2 id="d3-open-title">{t("Unsettled D3 proposals")}</h2>
      {archive.proposalError ? <p role="status" className={styles.muted}>{archive.proposalError}</p>
        : open.length === 0 ? <p className={styles.muted}>{t("No unexecuted proposals were found in the readable D3 history.")}</p>
          : <div className={styles.list}>{open.map(proposal => {
            const remaining = proposal.readyLedger === null || !pool.ok ? null : Math.max(0, proposal.readyLedger - pool.status.ledger);
            const stale = proposal.kind !== "Disburse" && pool.ok && proposal.epoch !== pool.status.epoch;
            const status = stale ? t("Stale control proposal") : proposal.kind === "Disburse" && pool.ok && pool.status.paused
              ? t("Blocked while D3 payouts are paused") : remaining === null ? t("Waiting for two approvals")
                : remaining > 0 ? t("Waiting {n} ledgers", { n: remaining }) : t("Unexecuted");
            const kind = proposal.kind === "Disburse" ? t("D3 payout") : t(proposal.kind);
            return <article key={proposal.id} className={styles.row}>
              <span><strong>{t("Proposal #{id} · {kind}", { id: proposal.id, kind })}</strong>
                {proposal.kind === "Disburse" ? <small>{toRecipient(proposal.amount ? money(proposal.amount) : t("Amount unavailable"),
                  proposal.recipient ?? t("recipient unavailable"))}</small> : null}
                <small>{t("{n} of 3 approvals · {status}", { n: proposal.approvals.length, status })}</small></span>
            </article>;
          })}</div>}
      {!archive.proposalsComplete && !archive.proposalError && <p className={styles.muted}>{t("The readable proposal scan reached its 200-item limit. Open the D3 contract on Stellar Expert for the full history.")}</p>}
      {contractId && <a className={styles.link} href={`https://stellar.expert/explorer/testnet/contract/${contractId}`} target="_blank" rel="noopener noreferrer">{t("Review all D3 proposals on Stellar Expert ↗")}</a>}
    </section>

    <LegacyD3Settlement pool={archive.state} proposals={archive.proposals} viewer={archive.viewer} dollarsOnly={dollarsOnly} />

    <section className={styles.card} aria-labelledby="d3-activity-title">
      <h2 id="d3-activity-title">{t("Recent D3 activity")}</h2>
      <p className={styles.muted}>{t("Recent contract events from the Testnet RPC history window. The explorer link above contains the permanent transaction record.")}</p>
      {!archive.events.ok ? <p role="status" className={styles.muted}>{archive.events.error}</p>
        : shownEvents.length === 0 ? <p className={styles.muted}>{t("No contribution or payout events were found in the current RPC history window.")}</p>
          : <div className={styles.list}>{shownEvents.map(event => <a key={event.id} href={event.link} target="_blank" rel="noopener noreferrer" className={styles.row}>
            <span><strong>{t(event.action)}</strong><small>{t("Ledger {n}", { n: event.ledger })} · <span className={styles.mono}>{event.counterparty ?? t("D3 contract")}</span></small></span>
            <span className={styles.amount}>{event.amount ? dollarsOnly ? atTimeFigure(eventValues[event.id]) ?? unavailable
              : `${formatStroops(event.amount)} XLM` : t("View receipt ↗")}</span>
          </a>)}</div>}
    </section>

    <p className={styles.muted}>{t("D3 controls write only to the original D3 contract. New contributions and pair payouts use the separate v4 contract.")}</p>
  </div>;
}
