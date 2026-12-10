import Link from "next/link";
import { notFound } from "next/navigation";
import { campaignId, publicProofUrl } from "@/lib/campaign";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { readSettlementCampaign, settlementConfig, settlementDeployment } from "@/lib/server/sprint2Campaign";
import { usdcUnitsToAmount } from "@/lib/usdc";
import { SettlementForm, SettlementReceipts } from "./SettlementForm";
import styles from "./settlement.module.css";

export const metadata = { title: "Sprint 2 USDC settlement · Salapi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SettlementPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  if (!settlementConfig()) notFound();
  const { id } = await searchParams;
  const path = "/sprint-2/settlement";
  const viewer = await readAccountWallet();
  return <main className={styles.page}>
    <header><h1>USDC campaign settlement</h1><p>Stellar Testnet pilot</p></header>
    {!viewer.ok ? <section className={styles.card}>
      {viewer.code === "guest"
        ? <Link href={`/signin?next=${encodeURIComponent(id ? `${path}?id=${encodeURIComponent(id)}` : path)}`}>Sign in to continue</Link>
        : <p>Set up your personal Testnet wallet to continue.</p>}
    </section> : <SettlementContent id={id} />}
  </main>;
}

async function readPageData(id?: string) {
  const deployment = await settlementDeployment();
  const campaign = id ? await readSettlementCampaign(deployment, campaignId(id)) : null;
  let proofUrl: string | null = null;
  if (campaign?.proof_url) {
    try { proofUrl = publicProofUrl(campaign.proof_url); } catch { /* Show the hash for proofs without a safe URL. */ }
  }
  return { deployment, campaign, proofUrl };
}

async function SettlementContent({ id }: { id?: string }) {
  const data = await readPageData(id).catch(() => null);
  if (!data) return <div className={styles.card} role="alert">
    <p>Campaign or Testnet settlement settings are unavailable.</p>
    <Link href="/sprint-2/settlement">Open settlement</Link>
  </div>;
  const { deployment, campaign, proofUrl } = data;
  return <>
    <form className={styles.search}>
      <label>Campaign ID <input name="id" inputMode="numeric" pattern="[0-9]+" defaultValue={id} required /></label>
      <button>Open campaign</button>
      {campaign && <Link href="/sprint-2/settlement">Create campaign</Link>}
    </form>
    {campaign && <section className={styles.card}>
      <h2>{campaign.title}</h2>
      <dl>
        <dt>Status</dt><dd>{campaign.state[0]}</dd>
        <dt>Recorded escrow</dt><dd>{usdcUnitsToAmount(campaign.escrow)} USDC</dd>
        <dt>Approvals</dt><dd>{campaign.approvals.length} of 3</dd>
        <dt>Organizer</dt><dd>{campaign.config.creator_cut_bps / 100}% · {campaign.config.creator}</dd>
        <dt>Salapi treasury</dt><dd>{deployment.platformBps / 100}% · {deployment.treasury}</dd>
        <dt>Beneficiary</dt><dd>{campaign.config.beneficiary}</dd>
        {campaign.proof_hash && <>
          <dt>Proof</dt><dd>{proofUrl && <a href={proofUrl} target="_blank" rel="noopener noreferrer">Public proof </a>}
            {Buffer.from(campaign.proof_hash).toString("hex")}</dd>
        </>}
      </dl>
    </section>}
    <SettlementForm key={campaign?.id.toString() ?? "create"} campaignId={campaign?.id.toString()} />
    <SettlementReceipts />
    <p><a href={`https://stellar.expert/explorer/testnet/contract/${deployment.contractId}`}>Testnet contract</a></p>
  </>;
}
