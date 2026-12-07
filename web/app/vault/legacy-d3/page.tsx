import Link from "next/link";
import { disasterLegacyArchive } from "@/app/disaster-actions";
import LegacyD3Settlement from "@/components/LegacyD3Settlement";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { xlmValuesAtTime } from "@/lib/server/marketPriceHistory";
import { xlmDisplayFlags } from "@/lib/server/xlmDisplay";
import { atTimeFigure, VALUE_UNAVAILABLE, xlmNowFigure } from "@/lib/xlm-dollars";
import styles from "./legacy.module.css";

export const metadata = {
  title: "Original Disaster Vault · Salapi",
  description: "Separate balance, proposal, and settlement view for the original D3 contract.",
};

export const dynamic = "force-dynamic";

export default async function LegacyDisasterPage() {
  const archive = await disasterLegacyArchive();
  const pool = archive.state;
  const contractId = pool.ok ? pool.contractId : null;
  const open = archive.proposals.filter(proposal => !proposal.executed);
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM amount here. The pool and open requests are
  // today's "≈" estimate, each past event its dollars at its time ([C16]), "Value unavailable" without a price. The
  // guardian settlement below keeps the exact XLM of a D3 payout for its configured signers only (LegacyD3Settlement).
  const { viewer: dollarsOnly } = await xlmDisplayFlags();
  const shownEvents = archive.events.ok ? archive.events.events.filter(event => event.kind !== "other") : [];
  const priced = shownEvents.filter(event => event.amount && event.time);
  const [market, values] = dollarsOnly ? await Promise.all([getMarketPrices().catch(() => null),
    xlmValuesAtTime(priced.map(event => ({ stroops: event.amount!, at: event.time! }))).catch(() => null)]) : [null, null];
  const eventValues = new Map(priced.map((event, index) => [event.id, values?.[index] ?? null]));
  const now = (stroops: string) => (market ? xlmNowFigure(stroops, market, "en") : null) ?? VALUE_UNAVAILABLE.en;

  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href="/vault" className={styles.back} aria-label="Back to the v4 Disaster Vault"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.83 12l4.95 4.95-1.41 1.41L8 12l6.37-6.36 1.41 1.41z" /></svg></Link>
      <h1>Original Disaster Vault (D3)</h1>
    </header>
    <span className={styles.eyebrow}>Legacy contract · separate from v4</span>
    <p className={styles.lead}>This balance, its transaction history, and its proposals stay on the original D3 contract. No funds or obligations move to v4.</p>

    <section className={styles.card} aria-labelledby="d3-balance-title">
      <h2 id="d3-balance-title">Original pool balance</h2>
      {pool.ok ? <>
        {dollarsOnly ? <>
          <p className={styles.balance}>{now(pool.status.balance)}<span className={styles.exact}>Market estimate of the original Testnet pool</span></p>
          <p className={styles.muted}>Payouts {pool.status.paused ? "paused" : "active"} · {now(pool.status.spent_24h)} paid in the last 24 hours · {now(pool.status.allowance)} remaining allowance.</p>
        </> : <>
          <p className={styles.balance}>{formatXlmDisplay(pool.status.balance)} XLM<span className={styles.exact}>{formatStroops(pool.status.balance)} XLM exactly</span></p>
          <p className={styles.muted}>Payouts {pool.status.paused ? "paused" : "active"} · {formatStroops(pool.status.spent_24h)} XLM paid in the last 24 hours · {formatStroops(pool.status.allowance)} XLM remaining allowance.</p>
        </>}
        <a className={styles.link} href={`https://stellar.expert/explorer/testnet/contract/${pool.contractId}`} target="_blank" rel="noopener noreferrer"><span>Open D3 contract on Stellar Expert ↗<span className={`${styles.exact} ${styles.mono}`}>{pool.contractId}</span></span></a>
      </> : <p role="status" className={styles.muted}>{pool.error}</p>}
    </section>

    <section className={styles.card} aria-labelledby="d3-open-title">
      <h2 id="d3-open-title">Unsettled D3 proposals</h2>
      {archive.proposalError ? <p role="status" className={styles.muted}>{archive.proposalError}</p>
        : open.length === 0 ? <p className={styles.muted}>No unexecuted proposals were found in the readable D3 history.</p>
          : <div className={styles.list}>{open.map(proposal => {
            const remaining = proposal.readyLedger === null || !pool.ok ? null : Math.max(0, proposal.readyLedger - pool.status.ledger);
            const stale = proposal.kind !== "Disburse" && pool.ok && proposal.epoch !== pool.status.epoch;
            const status = stale ? "Stale control proposal" : proposal.kind === "Disburse" && pool.ok && pool.status.paused
              ? "Blocked while D3 payouts are paused" : remaining === null ? "Waiting for two approvals"
                : remaining > 0 ? `Waiting ${remaining} ledgers` : "Unexecuted";
            return <article key={proposal.id} className={styles.row}>
              <span><strong>Proposal #{proposal.id} · {proposal.kind === "Disburse" ? "D3 payout" : proposal.kind}</strong>
                {proposal.kind === "Disburse" ? <small>{proposal.amount ? dollarsOnly ? now(proposal.amount) : `${formatStroops(proposal.amount)} XLM` : "Amount unavailable"} to <span className={styles.mono}>{proposal.recipient ?? "recipient unavailable"}</span></small> : null}
                <small>{proposal.approvals.length} of 3 approvals · {status}</small></span>
            </article>;
          })}</div>}
      {!archive.proposalsComplete && !archive.proposalError && <p className={styles.muted}>The readable proposal scan reached its 200-item limit. Open the D3 contract on Stellar Expert for the full history.</p>}
      {contractId && <a className={styles.link} href={`https://stellar.expert/explorer/testnet/contract/${contractId}`} target="_blank" rel="noopener noreferrer">Review all D3 proposals on Stellar Expert ↗</a>}
    </section>

    <LegacyD3Settlement pool={archive.state} proposals={archive.proposals} viewer={archive.viewer} dollarsOnly={dollarsOnly} />

    <section className={styles.card} aria-labelledby="d3-activity-title">
      <h2 id="d3-activity-title">Recent D3 activity</h2>
      <p className={styles.muted}>Recent contract events from the Testnet RPC history window. The explorer link above contains the permanent transaction record.</p>
      {!archive.events.ok ? <p role="status" className={styles.muted}>{archive.events.error}</p>
        : shownEvents.length === 0 ? <p className={styles.muted}>No contribution or payout events were found in the current RPC history window.</p>
          : <div className={styles.list}>{shownEvents.map(event => <a key={event.id} href={event.link} target="_blank" rel="noopener noreferrer" className={styles.row}>
            <span><strong>{event.action}</strong><small>Ledger {event.ledger} · <span className={styles.mono}>{event.counterparty ?? "D3 contract"}</span></small></span>
            <span className={styles.amount}>{event.amount ? dollarsOnly ? atTimeFigure(eventValues.get(event.id)) ?? VALUE_UNAVAILABLE.en
              : `${formatStroops(event.amount)} XLM` : "View receipt ↗"}</span>
          </a>)}</div>}
    </section>

    <p className={styles.muted}>D3 controls write only to the original D3 contract. New contributions and pair payouts use the separate v4 contract.</p>
  </main>;
}
