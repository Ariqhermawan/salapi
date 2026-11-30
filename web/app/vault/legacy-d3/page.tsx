import Link from "next/link";
import { disasterLegacyArchive } from "@/app/disaster-actions";
import LegacyD3Settlement from "@/components/LegacyD3Settlement";
import { formatStroops } from "@/lib/format-stroops";

export const metadata = {
  title: "Original Disaster Vault · Salapi",
  description: "Separate balance, proposal, and settlement view for the original D3 contract.",
};

export const dynamic = "force-dynamic";

const card = { border: "1px solid #e6eaf0", borderRadius: 16, padding: 18, background: "#fff", marginTop: 16 };
const muted = { color: "#596579", lineHeight: 1.6, fontSize: 14 };
const mono = { overflowWrap: "anywhere" as const, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 };

export default async function LegacyDisasterPage() {
  const archive = await disasterLegacyArchive();
  const pool = archive.state;
  const contractId = pool.ok ? pool.contractId : null;
  const open = archive.proposals.filter(proposal => !proposal.executed);

  return <main style={{ maxWidth: 820, margin: "0 auto", padding: "24px 18px 64px" }}>
    <Link href="/vault" style={{ color: "#2563eb", textDecoration: "none" }}>← Back to the v4 Disaster Vault</Link>
    <header style={{ marginTop: 20 }}>
      <p style={{ ...muted, margin: 0 }}>Legacy contract · separate from v4</p>
      <h1 style={{ margin: "6px 0 0", fontSize: 28 }}>Original Disaster Vault (D3)</h1>
      <p style={muted}>This balance, its transaction history, and its proposals stay on the original D3 contract. No funds or obligations move to v4.</p>
    </header>

    <section style={card} aria-labelledby="d3-balance-title">
      <h2 id="d3-balance-title" style={{ margin: 0, fontSize: 18 }}>Original pool balance</h2>
      {pool.ok ? <>
        <p style={{ margin: "12px 0 4px", fontSize: 26, fontWeight: 700 }}>{formatStroops(pool.status.balance)} XLM</p>
        <p style={muted}>Payouts {pool.status.paused ? "paused" : "active"} · {formatStroops(pool.status.spent_24h)} XLM paid in the last 24 hours · {formatStroops(pool.status.allowance)} XLM remaining allowance.</p>
        <a href={`https://stellar.expert/explorer/testnet/contract/${pool.contractId}`} target="_blank" rel="noopener noreferrer" style={{ color: "#2563eb", ...mono }}>Open D3 contract on Stellar Expert ↗<br />{pool.contractId}</a>
      </> : <p role="status" style={muted}>{pool.error}</p>}
    </section>

    <section style={card} aria-labelledby="d3-open-title">
      <h2 id="d3-open-title" style={{ margin: 0, fontSize: 18 }}>Unsettled D3 proposals</h2>
      {archive.proposalError ? <p role="status" style={muted}>{archive.proposalError}</p>
        : open.length === 0 ? <p style={muted}>No unexecuted proposals were found in the readable D3 history.</p>
          : <div style={{ display: "grid", gap: 12, marginTop: 12 }}>{open.map(proposal => {
            const remaining = proposal.readyLedger === null || !pool.ok ? null : Math.max(0, proposal.readyLedger - pool.status.ledger);
            const stale = proposal.kind !== "Disburse" && pool.ok && proposal.epoch !== pool.status.epoch;
            const status = stale ? "Stale control proposal" : proposal.kind === "Disburse" && pool.ok && pool.status.paused
              ? "Blocked while D3 payouts are paused" : remaining === null ? "Waiting for two approvals"
                : remaining > 0 ? `Waiting ${remaining} ledgers` : "Unexecuted";
            return <article key={proposal.id} style={{ borderTop: "1px solid #e6eaf0", paddingTop: 12 }}>
              <strong>Proposal #{proposal.id} · {proposal.kind === "Disburse" ? "D3 payout" : proposal.kind}</strong>
              {proposal.kind === "Disburse" && <p style={muted}>{proposal.amount ? `${formatStroops(proposal.amount)} XLM` : "Amount unavailable"} to {proposal.recipient ?? "recipient unavailable"}</p>}
              <p style={muted}>{proposal.approvals.length} of 3 approvals · {status}</p>
            </article>;
          })}</div>}
      {!archive.proposalsComplete && !archive.proposalError && <p style={muted}>The readable proposal scan reached its 200-item limit. Open the D3 contract on Stellar Expert for the full history.</p>}
      {contractId && <a href={`https://stellar.expert/explorer/testnet/contract/${contractId}`} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 10, color: "#2563eb" }}>Review all D3 proposals on Stellar Expert ↗</a>}
    </section>

    <LegacyD3Settlement pool={archive.state} proposals={archive.proposals} viewer={archive.viewer} />

    <section style={card} aria-labelledby="d3-activity-title">
      <h2 id="d3-activity-title" style={{ margin: 0, fontSize: 18 }}>Recent D3 activity</h2>
      <p style={muted}>Recent contract events from the Testnet RPC history window. The explorer link above contains the permanent transaction record.</p>
      {!archive.events.ok ? <p role="status" style={muted}>{archive.events.error}</p>
        : archive.events.events.filter(event => event.kind !== "other").length === 0 ? <p style={muted}>No contribution or payout events were found in the current RPC history window.</p>
          : <div style={{ display: "grid", gap: 10 }}>{archive.events.events.filter(event => event.kind !== "other").map(event => <a key={event.id} href={event.link} target="_blank" rel="noopener noreferrer" style={{ display: "flex", justifyContent: "space-between", gap: 12, borderTop: "1px solid #e6eaf0", paddingTop: 10, color: "inherit", textDecoration: "none" }}>
            <span><strong>{event.action}</strong><br /><span style={{ ...muted, fontSize: 12 }}>Ledger {event.ledger} · {event.counterparty ?? "D3 contract"}</span></span>
            <strong style={{ whiteSpace: "nowrap" }}>{event.amount ? `${formatStroops(event.amount)} XLM` : "View receipt ↗"}</strong>
          </a>)}</div>}
    </section>

    <p style={{ ...muted, marginTop: 18 }}>D3 controls write only to the original D3 contract. New contributions and pair payouts use the separate v4 contract.</p>
  </main>;
}
