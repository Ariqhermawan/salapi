import Link from "next/link";
import { notFound } from "next/navigation";
import { campaignId, publicProofUrl } from "@/lib/campaign";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { readSettlementCampaign, settlementClock, settlementConfig, settlementDeployment, settlementOpenTo } from "@/lib/server/sprint2Campaign";
import { maxOrganizerBps, settlementStep, settlementTime } from "@/lib/sprint2-settlement";
import { usdcUnitsToAmount } from "@/lib/usdc";
import { SettlementForm, SettlementReceipts } from "./SettlementForm";
import styles from "./settlement.module.css";

export const metadata = { title: "Sprint 2 USDC settlement · Salapi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
// Confirm waits up to 30 seconds for the ledger, after its own reads.
export const maxDuration = 60;

export default async function SettlementPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  if (!settlementConfig()) notFound();
  const { id } = await searchParams;
  const path = "/sprint-2/settlement";
  const viewer = await readAccountWallet();
  // Production: an account that is not listed sees no pilot at all. The actions refuse it on their own (settlementSession).
  if (viewer.ownerId && !settlementOpenTo(viewer.ownerId)) notFound();
  return <main className={styles.page}>
    <header><h1>USDC campaign settlement</h1><p>Stellar Testnet pilot</p></header>
    {!viewer.ok ? <section className={styles.card}>
      {viewer.code === "guest"
        ? <Link href={`/signin?next=${encodeURIComponent(id ? `${path}?id=${encodeURIComponent(id)}` : path)}`}>Sign in to continue</Link>
        : viewer.code === "no_wallet" ? <p>Set up your personal Testnet wallet to continue.</p>
        : <p>Your account could not be read. Reload the page to try again.</p>}
    </section> : <SettlementContent id={id} address={viewer.address} />}
  </main>;
}

async function readCampaign(contract: Awaited<ReturnType<typeof settlementDeployment>>, id: string) {
  const [campaign, clock] = await Promise.all([readSettlementCampaign(contract, campaignId(id)), settlementClock(contract.contractId)]);
  let proofUrl: string | null = null;
  if (campaign.proof_url) {
    try { proofUrl = publicProofUrl(campaign.proof_url); } catch { /* Show the hash for proofs without a safe URL. */ }
  }
  return { campaign, clock, proofUrl, step: settlementStep(campaign, clock) };
}

/** A deadline with how far it is from the ledger's clock, so nobody has to work out UTC to know how long to wait. */
function deadline(seconds: bigint, clock: bigint) {
  const left = seconds - clock;
  return `${settlementTime(seconds)} · ${left <= 0n ? "passed" : left < 3600n ? `in ${left / 60n} min ${left % 60n} s`
    : `in ${left / 3600n} h ${left % 3600n / 60n} min`}`;
}

async function SettlementContent({ id, address }: { id?: string; address: string }) {
  const deployment = await settlementDeployment().catch(() => null);
  if (!deployment) return <div className={styles.card} role="alert">
    <p>The pilot contract could not be read, or its settings are not the ones configured here.</p>
    <Link href="/sprint-2/settlement">Try again</Link>
  </div>;
  const read = id ? await readCampaign(deployment, id).catch(() => null) : undefined;
  if (read === null) return <div className={styles.card} role="alert">
    <p>Campaign #{id} was not found, or Stellar Testnet could not be read.</p>
    <Link href="/sprint-2/settlement">Open settlement</Link>
  </div>;
  const campaign = read?.campaign;
  return <>
    <form className={styles.search}>
      <label>Campaign ID <input name="id" inputMode="numeric" pattern="[0-9]+" defaultValue={id} required /></label>
      <button>Open campaign</button>
      {campaign && <Link href="/sprint-2/settlement">Create campaign</Link>}
    </form>
    <p>Your wallet · {address}</p>
    {read && campaign && <section className={styles.card}>
      <h2>#{campaign.id.toString()} · {campaign.title}</h2>
      <dl>
        <dt>Status</dt><dd>{campaign.state[0]} · {read.step.text}</dd>
        <dt>Testnet clock</dt><dd>{settlementTime(read.clock)} when this page loaded. Reload it after a deadline passes.</dd>
        <dt>Funding ends</dt><dd>{deadline(campaign.config.funding_deadline, read.clock)}</dd>
        <dt>Review ends</dt><dd>{deadline(campaign.config.review_deadline, read.clock)}</dd>
        <dt>Donated in total</dt><dd>{usdcUnitsToAmount(campaign.total)} USDC</dd>
        <dt>Recorded escrow</dt><dd>{usdcUnitsToAmount(campaign.escrow)} USDC</dd>
        <dt>Approvals</dt><dd>{campaign.approvals.length} given, 2 needed
          <ul>{campaign.config.approvers.map(approver => <li key={approver}>
            {approver} · {campaign.approvals.includes(approver) ? "approved" : "not yet"}</li>)}</ul></dd>
        <dt>Organizer</dt><dd>{campaign.config.creator_cut_bps / 100}% · {campaign.config.creator}</dd>
        <dt>Salapi treasury</dt><dd>{deployment.platformBps / 100}% · {deployment.treasury}</dd>
        <dt>Beneficiary</dt><dd>{campaign.config.beneficiary}</dd>
        {campaign.proof_hash && <>
          <dt>Proof</dt><dd>{read.proofUrl && <a href={read.proofUrl} target="_blank" rel="noopener noreferrer">Public proof </a>}
            {Buffer.from(campaign.proof_hash).toString("hex")}</dd>
        </>}
      </dl>
    </section>}
    <SettlementForm key={campaign?.id.toString() ?? "create"} campaignId={campaign?.id.toString()} next={read ? read.step.action : "create"}
      maxShare={maxOrganizerBps(deployment.platformBps, deployment.capBps) / 100} />
    <SettlementReceipts />
    <p><a href={`https://stellar.expert/explorer/testnet/contract/${deployment.contractId}`}>Testnet contract</a></p>
  </>;
}
