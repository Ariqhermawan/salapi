import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { causeCampaignV1Id, causeCampaignV2Id, disasterId, disasterV4Id, donationCampaignId, recurringCampaignId } from "@/lib/server/stellar";
import { isLocalPreview } from "@/lib/local-preview";
import { PoweredByStellarV2 } from "@/components/ui/brand";
import styles from "@/components/screens/CampaignArisan.module.css";
import { arisanClosed } from "@/lib/arisan-availability";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Public documentation · Salapi",
  description:
    "A reviewer-friendly guide to Salapi's Stellar Testnet app, contracts, evidence, and current limitations.",
};

const contracts = [
  {
    name: "base-vault (fixed, Testnet smoke instance)",
    id: "CCHYLXQ7A6GC7M27GOKGTRKMOSGKCURCVGABXYDQMYJXGKHQ2UMGMJKT",
    source: "contracts/base-vault (constructor-bound admin and token)",
  },
  {
    name: "base-vault (historical, pre-fix)",
    id: "CBC6BTKW5VA6Y2XH6WP4IEPWDZ7TBPYSIIOZQMTEH62N62NFT4F4VYDD",
    source: "contracts/base-vault (pre-fix source)",
  },
  {
    name: "username-registry",
    id: "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3",
    source: "contracts/username-registry",
  },
  {
    name: "disaster (historical, single-admin)",
    id: "CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ",
    source: "contracts/disaster",
  },
  {
    name: "paluwagan",
    id: "CCXNSK6IGPSB4QGUSNB2EFZWYV53NKVX5AV3XSJANCDDD7TULGQSY37X",
    source: "contracts/paluwagan",
  },
  {
    name: "smart-savings",
    id: "CBQBUAOP3T235Q2U63XNC2NQVNAOXQL2KHWALO6FTIOJS46NTKIZJ5WI",
    source: "contracts/smart-savings",
  },
  {
    name: "arisan-rooms",
    id: "CDFIM3DPANUDSZJUMVFYOGCMMWUS545KDIZQIHBZWMWCA4THFKCPVB6N",
    source: "contracts/arisan_rooms",
  },
  {
    name: "arisan-rooms (long cadence)",
    id: "CAYJ7G3CPT5LYKV2P5E4GL7TNVDQKMMW6SA4WA4QYQZKCNLK45GE4VUL",
    source: "contracts/arisan_rooms",
  },
];

const externalLinkStyle = {
  color: "var(--sl-primary-ink)",
  fontWeight: 650,
  textDecoration: "underline",
  textUnderlineOffset: 2,
};

const cardStyle = {
  background: "var(--sl-surface)",
  border: "1px solid var(--sl-line)",
  borderRadius: 24,
  padding: 22,
};

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" style={externalLinkStyle}>
      {children}
    </a>
  );
}

export default function PublicDocsPage() {
  const d3 = disasterId();
  const disasterV4 = disasterV4Id();
  const d4 = donationCampaignId();
  const d5 = recurringCampaignId();
  const causeV1 = causeCampaignV1Id();
  const causeV2 = causeCampaignV2Id();
  const displayedContracts = [...contracts];
  if (causeV2) displayedContracts.unshift({ name: "cause-campaign-v2 (new causes)", id: causeV2, source: "contracts/cause-campaign-v2" });
  if (causeV1) displayedContracts.push({ name: "cause-campaign v1 (legacy, no new donations)", id: causeV1, source: "contracts/cause-campaign" });
  if (d3) displayedContracts.push({ name: "disaster (D3 legacy balance and history)", id: d3, source: "contracts/disaster" });
  if (disasterV4) displayedContracts.push({ name: "disaster-v4 (atomic pair releases)", id: disasterV4, source: "contracts/disaster-v4" });
  if (d4) displayedContracts.push({ name: "donation-campaign (D4, legacy archive)", id: d4, source: "contracts/donation-campaign" });
  if (d5) displayedContracts.push({ name: "recurring-campaign (D5 v5, legacy archive)", id: d5, source: "contracts/recurring-campaign" });
  const sourceRef = process.env.VERCEL_GIT_COMMIT_SHA ?? "main";
  return (
    <div
      style={{
        minHeight: "100%",
        padding: "18px 20px 45px",
        color: "var(--sl-ink)",
        fontFamily: "var(--font-geist-sans)",
      }}
    >
      <div className={styles.toolbar} style={{ marginBottom: 20 }}><Link href="/app">← Back to Salapi</Link><span className={styles.badge}>Public · No login</span></div>
      <header className={styles.hero}>
        <div>
        <div style={{ color: "var(--sl-primary-ink)", fontSize: 11, fontWeight: 750, letterSpacing: "0.12em", textTransform: "uppercase" }}>
          Salapi · public documentation
        </div>
        <h1 style={{ margin: "7px 0 0", fontSize: 30, lineHeight: 1.08, letterSpacing: "-0.035em" }}>
          Rules you can read.<br />Proof you can check.
        </h1>
        <p style={{ margin: "10px 0 0", color: "var(--sl-sub)", fontSize: 14, lineHeight: 1.55 }}>
          A guide to fundraising causes, shared money pools and public receipts.
          Check the terms, then inspect the Testnet evidence.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          <span style={{ borderRadius: 999, background: "var(--sl-warning-tint)", color: "var(--sl-warning)", padding: "5px 9px", fontSize: 11, fontWeight: 700 }}>
            STELLAR TESTNET
          </span>
        </div>
        </div><Image src="/illustrations/disaster.png" width={112} height={112} className={styles.doodle} alt="Hands supporting a community vault" />
      </header>
      {isLocalPreview && <p className={styles.notice} style={{ marginTop: 15 }}>You are viewing a local design preview. Example balances and actions do not query or update a deployed contract. The receipt links below point to archived Testnet evidence.</p>}

      <nav
        aria-label="Documentation sections"
        style={{ display: "flex", gap: 8, overflowX: "auto", padding: "20px 0", whiteSpace: "nowrap", fontSize: 12 }}
      >
        {[ ["#rules", "The rules"], ["#overview", "Overview"], ["#contracts", "Contracts"], ["#evidence", "Evidence"], ["#status", "Status"] ].map(([href,label]) => <a key={href} href={href} className={styles.filter}>{label}</a>)}
      </nav>

      <div style={{ display: "grid", gap: 16 }}>
        <section id="rules" className={styles.card}>
          <span className={styles.eyebrow}>Different pools, different rules</span><h2 style={{ fontSize: 23, letterSpacing: "-.035em", fontWeight: 750, margin: "9px 0 20px" }}>Choose the right flow.</h2>
          <div className={styles.stack}>
            <div><h3>Causes · Cause v2</h3>
              <p className={styles.muted}>New causes are created on the Cause v2 contract. Donors pay the amount they enter, from $1, converted to Testnet XLM at a fresh quote. Each donation sets aside a 1% Salapi platform fee, a 1% Disaster Vault fee and the organizer fee fixed at creation (0 to 5%, in 0.5% steps); the rest counts toward the goal. All of it stays in that cause&apos;s escrow until a stage is released.</p>
              <p className={styles.muted}>Funding closes when the goal is reached, the deadline passes or the organizer ends it early. The organizer then has 7 days to publish proof. Three different donors to that stage each rate the proof from 1 to 5 stars within 7 days of its publication; the third rating approves the stage, whatever the average. A staged cause repeats proof, rating and release for each stage in order. A stage opens for proof at its due date or after the previous stage is released, whichever is later.</p>
              <p className={styles.muted}>Only the organizer can claim an approved stage. The claim needs a KYC pass, confirmed by a signature from the attestation key fixed in the contract, or the organizer&apos;s explicit choice of the Testnet-only waiver. The contract rejects the waiver outside Testnet and records it separately from KYC; it verifies no identity. A claim pays the beneficiary, the organizer fee, Salapi and the Disaster Vault in one transaction.</p>
              <p className={styles.muted}>Donors can claim back their full allocation to unreleased stages, fees included, if proof is not published in time, the third rating does not arrive in time, or the stage has neither a KYC pass nor a waiver within 30 days of approval. After the first refund claim, that cause can no longer release. Released stages stay paid.</p>
              <p className={styles.muted}>The contract stores a SHA-256 hash of each proof record, which includes the receipt photo&apos;s own hash. A matching hash shows the record has not changed since it was published. It does not prove that aid was delivered, and donor ratings are not an audit.</p>
              <Link href="/causes" className={styles.textButton}>Explore causes →</Link></div>
            <div className={styles.terms}><h3>Legacy archive · D4 causes</h3><p className={styles.muted}>Causes on the original D4 contract keep settling under its rules. Each has its own escrow, locked recipients, a 0 to 10% creator share, three approvers, and funding/review deadlines. After funding closes, two wallets approve the same proof before the deadline. After quorum, anyone can release to the fixed recipients. If timely approval is incomplete, each donor claims their own full contribution back.</p><Link href="/campaigns?mode=testnet" className={styles.textButton}>Open D4 causes →</Link></div>
            <div className={styles.terms}><h3>Legacy archive · Recurring causes · D5</h3><p className={styles.muted}>Existing D5 causes keep their original rules. Contributions fill scheduled payout stages in order. A fully funded stage can be released after its due date only after public proof receives approval from two of its three configured reviewer wallets. After final review, donors can reclaim allocations to stages that have not released; released stages stay paid. The fixed 0 to 10% creator share is paid from each released stage and is not a platform fee.</p><Link href="/campaigns?mode=recurring" className={styles.textButton}>Open recurring causes →</Link></div>
            <div className={styles.terms}><h3>Disaster Vault · v4 pair payouts</h3>
              <p className={styles.muted}>Each released Cause v2 stage sends its 1% Vault share to this pool. Two assigned, distinct Testnet partner wallets must accept first. A guardian then creates one immutable proposal that snapshots 20% of the current pool balance and locks both amounts and both wallets. Two of three guardians approve it, then it waits 20 ledgers. Execution checks the combined amount against the rolling 24-hour cap of 20% of the current balance once, before either transfer, then pays both wallets in one transaction. Pause and unpause need quorum; contributions stay open while paused.</p>
              <p className={styles.muted}>The current contract splits the 20% evenly, with the odd stroop assigned to the second wallet. That split is not final: how the 20% is shared between the two partners is still a pending product decision, and a different split would need a new contract version.</p>
              <Link href="/vault" className={styles.textButton}>View Disaster Vault and public proof →</Link></div>
            <div className={styles.terms}><h3>Arisan Rooms</h3><p className={styles.muted}>Members fund N × their share upfront for N rounds. The draw uses participant commitments and reveals, then a finalization call pays the selected eligible member. A host still starts a full room. This is a rotating pool, with no interest or yield.</p>{arisanClosed ? null : <Link href="/arisan" className={styles.textButton}>View Arisan Rooms →</Link>}</div>
          </div>
          <p className={styles.notice} style={{ marginTop: 18 }}>The original D3 contract retains its balance and proposal history; no old funds are migrated to v4. New Cause v2 donations include a 1% Vault fee in the entered total, held in refundable cause escrow until an approved stage is released to v4. Direct Vault contributions are separate Testnet transactions. Salapi no longer prepares new donations for legacy Cause v1; its existing records and refund or payout flows remain available. Wallet approvals and public receipts do not prove real-world delivery.</p>
        </section>
        <section id="overview" style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: 18 }}>What Salapi solves</h2>
          <p style={{ margin: "9px 0 0", color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.6 }}>
            In an informal arisan or paluwagan, one person commonly holds the
            pot and runs the process. Salapi puts the pool rules and accounting
            in Soroban contracts instead. Contributions, payouts, and draws
            leave public Stellar receipts that anyone can inspect.
          </p>
          <p style={{ margin: "9px 0 0", color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.6 }}>
            The app shows familiar peso or rupiah amounts. The server validates
            the input and converts it once to an integer stroop amount before
            sending it to Stellar; no floating-point money value is passed to a
            contract.
          </p>
        </section>

        <section id="architecture" style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: 18 }}>How it works</h2>
          <ol style={{ margin: "10px 0 0", paddingLeft: 20, color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.65 }}>
            <li>The PWA collects a user-friendly amount and action.</li>
            <li>Server actions resolve the wallet, validate the request, and build the transaction.</li>
            <li>Soroban RPC submits the signed transaction to Stellar Testnet.</li>
            <li>The UI returns a receipt link so the result can be checked independently.</li>
          </ol>
          <p style={{ margin: "11px 0 0", color: "var(--sl-sub)", fontSize: 13, lineHeight: 1.55 }}>
            The web layer uses <code>@stellar/stellar-sdk</code> 15.1.0 and the
            contracts use Soroban SDK 22. The current test asset is native XLM
            through its Stellar Asset Contract; it has no real-world value.
          </p>
        </section>

        <section id="contracts" style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Testnet contracts</h2>
          <p style={{ margin: "8px 0 12px", color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.55 }}>
            These are recorded Salapi Testnet contract deployments. Cause v2
            is the contract for new causes. Cause v1, D4 and D5 are legacy
            contracts that keep settling their existing causes under their
            original rules. The fixed base-vault address is a verified smoke-test instance and is not
            configured as an application vault. The historical base-vault uses
            the pre-fix public initializer and must not be used for new flows.
            Historical single-admin Disaster and D3 deployments remain separate
            from the v4 pair-payout contract. Arisan has separate demo- and long-cadence deployments
            compiled from the same source.
          </p>
          <details><summary style={{ cursor: "pointer", fontWeight: 650, color: "var(--sl-primary-ink)", fontSize: 13 }}>Contract addresses and source packages</summary><div style={{ display: "grid", gap: 14, marginTop: 15 }}>
            {displayedContracts.map((contract) => (
              <div key={contract.name} style={{ borderTop: "1px solid var(--sl-line)", paddingTop: 9 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ fontSize: 13.5 }}>{contract.name}</strong>
                  <span style={{ color: "var(--sl-sub)", fontSize: 11 }}>{contract.source}</span>
                </div>
                <ExternalLink href={`https://stellar.expert/explorer/testnet/contract/${contract.id}`}>
                  <code style={{ display: "block", marginTop: 4, color: "var(--sl-primary-ink)", fontSize: 10.5, overflowWrap: "anywhere" }}>
                    {contract.id}
                  </code>
                </ExternalLink>
              </div>
            ))}
          </div></details>
          <p style={{ color: "var(--sl-sub)", fontSize: 12.5, lineHeight: 1.5 }}>
            {isLocalPreview ? "Local preview uses example state. These addresses and source links are reference evidence; this page does not claim a live deployment verification."
              : disasterV4 ? "The configured v4 address is the active pair-payout pool. The original D3 address remains a separate legacy pool and is not a funding fallback."
              : "This environment has no v4 pair-payout deployment configured. The original D3 address remains separate and is never used as a v4 fallback."}
          </p>
          <p style={{ margin: "12px 0 0", color: "var(--sl-sub)", fontSize: 12.5, lineHeight: 1.5 }}>
            Full deploy, initialization, and flow transaction hashes are in the
            <ExternalLink href="https://github.com/Ariqhermawan/salapi/blob/main/docs/operations/deployments.md">
              deployment evidence log
            </ExternalLink>.
          </p>
        </section>

        <section id="evidence" style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Public evidence</h2>
          <p style={{ margin: "8px 0 0", color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.55 }}>
            Start with the live app, then open the transparency page or a Stellar
            Expert link to verify the underlying network activity.
          </p>
          <ul style={{ margin: "10px 0 0", paddingLeft: 18, color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.75 }}>
            <li><Link href="/app" style={externalLinkStyle}>Open the application</Link></li>
            <li><Link href="/transparency" style={externalLinkStyle}>Open transparency</Link></li>
            <li><Link href="/causes" style={externalLinkStyle}>Current causes (Cause v2)</Link></li>
            <li><ExternalLink href={`https://github.com/Ariqhermawan/salapi/blob/${sourceRef}/docs/operations/cause-campaign-v2-attestation.md`}>Cause v2 contract, payout paths and refund boundary</ExternalLink></li>
            <li><ExternalLink href={`https://github.com/Ariqhermawan/salapi/blob/${sourceRef}/docs/evidence/cause-v2-testnet-payout-20261201.md`}>Cause v2 Testnet payout evidence: three donors, proof, three ratings and a waiver release</ExternalLink></li>
            <li><ExternalLink href="https://stellar.expert/explorer/testnet/tx/2140538af5b88b4a8f5d6b87409af6407d7e0fe9fbbf86ed90c8f11178e7faba">Cause v2 stage release: 0.279 Testnet XLM to the beneficiary, with fee shares to the organizer, Salapi and the Vault</ExternalLink></li>
            <li><ExternalLink href="https://github.com/Ariqhermawan/salapi/pull/3">Week 1 Deliverable 1 pull request</ExternalLink></li>
            <li><ExternalLink href="https://github.com/Ariqhermawan/salapi/blob/main/docs/instawards/week-1-d1.md">Week 1 D1 report</ExternalLink></li>
            <li><ExternalLink href="https://stellar.expert/explorer/testnet/tx/a670f325bce65a8ec093499cad43699269efddcd5d939a9403ca52eafcff7579">Example 6.50 PHP Testnet contribution</ExternalLink></li>
            <li><ExternalLink href="https://github.com/Ariqhermawan/salapi/blob/main/docs/instawards/week-2-d2.md">Week 2 D2 commit-reveal report</ExternalLink></li>
            <li><ExternalLink href={`https://github.com/Ariqhermawan/salapi/blob/${sourceRef}/docs/instawards/week-3-d3.md`}>D3 controls, acceptance tests, and deployment status</ExternalLink></li>
            <li><ExternalLink href="https://github.com/Ariqhermawan/salapi/pull/10">D3 implementation PR #10</ExternalLink></li>
            <li><Link href="/campaigns?mode=testnet" style={externalLinkStyle}>D4 causes (legacy archive)</Link></li>
            <li><ExternalLink href={`https://github.com/Ariqhermawan/salapi/blob/${sourceRef}/docs/instawards/week-4-d4.md`}>D4 release/refund evidence and security self-review</ExternalLink></li>
            <li><ExternalLink href="https://github.com/Ariqhermawan/salapi/pull/11">D4 implementation PR #11</ExternalLink></li>
            <li><ExternalLink href="https://github.com/Ariqhermawan/salapi/pull/13">D4 browser acceptance archive PR #13</ExternalLink></li>
            <li><Link href="/campaigns?mode=recurring" style={externalLinkStyle}>D5 recurring causes (legacy archive)</Link></li>
            <li><ExternalLink href={`https://github.com/Ariqhermawan/salapi/blob/${sourceRef}/docs/operations/deployments.md`}>D5 contract and deployment evidence</ExternalLink></li>
            <li><ExternalLink href="https://stellar.expert/explorer/testnet/tx/443a9e58e88d2758c7f74a017505c53a759c80e84692a4503037ed0011497a87">Archived D4 cause #5 payout: 0.05 + 0.95 Testnet XLM</ExternalLink></li>
            <li><ExternalLink href="https://stellar.expert/explorer/testnet/tx/f83d24369795458db27a033e921ce84c261840ca29019baaa151dcb1518e50cb">D2 normal round: three reveals</ExternalLink></li>
            <li><ExternalLink href="https://stellar.expert/explorer/testnet/tx/1fc95b8cbd2c5a3f54e5b44f0dad88aac55df5af30e5e1c7a0e9fb6ab5a7d0bc">D2 timeout round: one non-revealer</ExternalLink></li>
            <li><ExternalLink href="https://stellar.expert/explorer/testnet/tx/89734260b9a5c1bb099ed65f26a0f815059aea5d6b6fb8aa27f3c7c5c9a256b0">D2 no-reveal liveness fallback</ExternalLink></li>
          </ul>
        </section>

        <section id="status" style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Current status and boundaries</h2>
          <ul style={{ margin: "10px 0 0", paddingLeft: 18, color: "var(--sl-sub)", fontSize: 13.5, lineHeight: 1.7 }}>
            <li>Stellar Testnet only. No real donations, fiat payments or mainnet funds.</li>
            <li>The milestone reports above archive D1 integer amount handling and D2 participant commit-reveal acceptance. Historical acceptance does not verify every current session.</li>
            <li>New causes use the Cause v2 contract on Testnet XLM. Its asset, fee destinations and attestation key are fixed at deployment, and it has not had an independent security audit. KYC currently uses Sumsub Sandbox, which runs no real identity checks; neither a Sandbox pass nor the Testnet waiver verifies who receives a payout.</li>
            <li>D3 remains on its original immutable contract with its original balance and history. v4 uses a new immutable contract: partner wallet assignment needs two guardian approvals, both recipients must accept, one proposal locks 20% of the current balance and the exact split, and two guardians approve before the 20-ledger wait. One combined cap check precedes the atomic transfers. No old funds are migrated. The even split between the two partner wallets is pending a product decision.</li>
            <li>Legacy archive: D4 escrows each cause separately, fixes its three approvers and creator share at creation, requires two approvals of the same proof, and supports full donor-claimed refunds if review expires incomplete. The Testnet asset is fixed at deployment. D4 has no D3 spending cap or 20-ledger wait.</li>
            <li>Legacy archive: D5 uses the separate recurring-campaign v5 contract on Testnet XLM. Contributions fill stage targets in order; each fully funded stage requires its own proof and two of three configured reviewer approvals before release. After final review, donors can refund only their allocations to stages that have not released.</li>
            <li>Independent audit, independent signer custody, and fiat anchor integration remain outside this Testnet implementation.</li>
            <li>Current wallets are managed by Salapi. Three distinct signer wallets do not establish three independent organizations or independent key custody.</li>
            <li>Smart Savings is available on Testnet for signed-in wallet owners. One contract vault holds the on-chain balance; additional goal labels and allocation weights are saved locally per wallet in that browser. No yield or fiat withdrawal is available.</li>
          </ul>
          <p style={{ margin: "12px 0 0", color: "var(--sl-sub)", fontSize: 12.5, lineHeight: 1.5 }}>
            Security assumptions, custody trade-offs, and the mainnet checklist
            are documented in the repository&apos;s
            <ExternalLink href="https://github.com/Ariqhermawan/salapi/blob/main/SECURITY.md"> security policy</ExternalLink>.
          </p>
        </section>
      </div>

      <footer style={{ marginTop: 18, paddingBottom: 8, color: "var(--sl-sub)", fontSize: 11.5, lineHeight: 1.5 }}>
        <ExternalLink href="https://github.com/Ariqhermawan/salapi">Source code on GitHub</ExternalLink>
        <span aria-hidden> · </span>
        <Link href="/app" style={{ color: "var(--sl-sub)" }}>Back to Salapi</Link>
        <span aria-hidden> · </span><Link href="/privacy">Privacy notice</Link><span aria-hidden> · </span><Link href="/terms">Testnet terms</Link>
        <div style={{ marginTop: 20 }}><PoweredByStellarV2 size={12} /></div>
      </footer>
    </div>
  );
}
