import Link from "next/link";
import type { ReactNode } from "react";
import {
  RiArrowDownSLine, RiArrowGoBackLine, RiArrowRightSLine, RiCheckLine, RiExternalLinkLine, RiFileTextLine, RiHandHeartLine, RiShieldCheckLine,
  RiTimeLine, RiUser3Line, RiWallet3Line,
} from "@remixicon/react";
import kit from "@/components/screens/AccountKit.module.css";
import type { SettlementCampaign, SettlementDeployment } from "@/lib/server/sprint2Campaign";
import {
  maxOrganizerBps, SETTLEMENT_PATH, settlementSplit, settlementStory, settlementTime, settlementUsdc, settlementWhen, type SettlementEvent,
} from "@/lib/sprint2-settlement";
import { MemberPanel, SettlementHeader, SettlementReceipts, type SettlementActions } from "./SettlementForm";
import styles from "./settlement.module.css";

export type SettlementViewer = { kind: "guest" | "reader" | "no_wallet" | "passkey" | "unavailable" } | { kind: "member"; address: string };
export type SettlementContent = { kind: "unreadable" | "missing" | "new" }
  | { kind: "list"; campaigns: SettlementCampaign[]; clock: bigint }
  | { kind: "campaign"; campaign: SettlementCampaign; clock: bigint; events: SettlementEvent[] | null; proofUrl: string | null };

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const percent = (bps: number) => `${bps / 100}%`;
const signIn = (id?: bigint) => `/signin?next=${encodeURIComponent(id ? `${SETTLEMENT_PATH}?id=${id}` : SETTLEMENT_PATH)}`;

function Card({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`${styles.card} ${className}`}><h2>{title}</h2>{children}</section>;
}
function Line({ icon, name, sub, end, tone }: { icon: ReactNode; name: string; sub: string; end?: ReactNode; tone?: "away" | "round" }) {
  return <li className={styles.line}><span className={styles.icon} data-tone={tone} aria-hidden="true">{icon}</span>
    <span className={styles.who}><b>{name}</b><small>{sub}</small></span>{end}</li>;
}

/** The Sprint 2 settlement pilot, for anyone who opens its link (mockup approved by Ariq, 26 Dec 2026). */
export default function SettlementScreen({ viewer, deployment, content, timeZone, actions }: {
  viewer: SettlementViewer; deployment: SettlementDeployment | null; content: SettlementContent; timeZone: string; actions: SettlementActions;
}) {
  const member = viewer.kind === "member" ? viewer.address : null;
  const id = content.kind === "campaign" ? content.campaign.id : undefined;
  // This wallet's own card stays right under the blue one on a phone, also after its answer: it is there in the page's order.
  const acts = content.kind === "campaign" && member !== null;
  const maxShare = deployment ? maxOrganizerBps(deployment.platformBps, deployment.capBps) / 100 : 0;
  return <div className={styles.page} lang="en" data-web-wide="" data-settlement={content.kind}>
    <header className={styles.bar} data-web-only="">
      <Link href="/app" className={styles.logo}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the local mark, as the other app marks draw it. */}
        <img src="/salapi-mark-prototype.svg" alt="" width={34} height={34} />Salapi</Link>
      {member ? <Link href="/you" className={styles.me}><RiWallet3Line size={18} aria-hidden="true" /><span className={kit.srOnly}>Your wallet </span>{short(member)}</Link>
        : viewer.kind === "guest" ? <Link href={signIn(id)} className={styles.signIn}>Sign in</Link> : null}
    </header>
    <SettlementHeader sub={id ? `Campaign #${id} · pilot contract on Stellar Testnet` : "Pilot contract on Stellar Testnet"} />
    {content.kind === "unreadable" ? <Notice title="The pilot could not be read" line="Stellar Testnet did not answer, or the contract's settings are not the ones expected here." action="Try again" href={SETTLEMENT_PATH} />
      : content.kind === "missing" ? <Notice title="This campaign could not be read" line="Its number may be wrong, or Stellar Testnet did not answer." action="See all campaigns" href={SETTLEMENT_PATH} />
      : <div className={styles.cols}>
        {acts ? <><Hero {...content} timeZone={timeZone} />
          <MemberPanel key={String(id)} campaignId={String(id)} panel={memberPanel(content, member)} proofUrl={content.proofUrl} wallet={member} maxShare={maxShare} actions={actions} /></> : null}
        <div>{content.kind === "campaign" ? <>{acts ? null : <Hero {...content} timeZone={timeZone} />}<Campaign {...content} deployment={deployment!} timeZone={timeZone} /></>
          : content.kind === "list" ? <List {...content} timeZone={timeZone} />
          : <MemberPanel panel={{ action: "create", title: "Make a new campaign", text: "It is made on Stellar Testnet and cannot be changed after that." }} wallet={member!} maxShare={maxShare} actions={actions} />}</div>
        <aside>
          {acts || content.kind === "new" ? null : <Reader viewer={viewer} id={id} />}
          {content.kind === "campaign" ? <Aside {...content} viewer={member} deployment={deployment!} timeZone={timeZone} /> : null}
          {member ? <SettlementReceipts actions={actions} /> : null}
          {content.kind === "new" ? null : <form className={`${styles.card} ${styles.find}`} action={SETTLEMENT_PATH}>
            <h2>{id ? "Another campaign" : "Open a campaign"}</h2>
            <label htmlFor="settlement-id">Campaign number</label>
            <div><input id="settlement-id" name="id" inputMode="numeric" pattern="[0-9]{1,20}" defaultValue={id?.toString()} required />
              <button className={`${kit.btn} ${kit.btnSecondary}`}>Open</button></div>
          </form>}
        </aside>
      </div>}
  </div>;
}

function Notice({ title, line, action, href }: { title: string; line: string; action: string; href: string }) {
  return <section className={`${kit.empty} ${styles.notice}`} role="alert">
    {/* eslint-disable-next-line @next/next/no-img-element -- an already-sized line drawing, as EmptyState draws it. */}
    <img className={kit.emptyArt} src="/illustrations/empty-missing.png" alt="" width={96} height={96} />
    <h2>{title}</h2><p>{line}</p>
    {/* A full load: "Try again" on the address that is already open must read again. */}
    <div className={kit.emptyActions}><a className={`${kit.btn} ${kit.btnPrimary}`} href={href}>{action}</a></div>
  </section>;
}

/** What the reader may do here, when no campaign asks this wallet for something. */
const READER: Record<SettlementViewer["kind"], [title: string, text: string]> = {
  guest: ["You are reading as a guest", "Everything here is public on Stellar Testnet. Signing in is only for the accounts that run this pilot."],
  reader: ["You can read everything here", "Everything here is public on Stellar Testnet. Only the accounts that run this pilot can act on a campaign."],
  no_wallet: ["Set up your wallet first", "This account can act here once it has its own Testnet wallet."],
  passkey: ["This wallet can only read here", "It signs with a passkey, which this pilot cannot ask for."],
  unavailable: ["Your account could not be read", "You can still read everything here. Reload the page to act on a campaign."],
  member: ["You can act here", "Open a campaign to see what it needs from you, or make a new one."],
};
function Reader({ viewer, id }: { viewer: SettlementViewer; id?: bigint }) {
  const [title, text] = READER[viewer.kind];
  const [action, href] = viewer.kind === "guest" ? ["Sign in", signIn(id)] : viewer.kind === "no_wallet" ? ["Set up wallet", "/wallet-setup"]
    : viewer.kind === "member" ? ["Make a new campaign", `${SETTLEMENT_PATH}?new=1`] : [];
  return <section className={`${styles.card} ${styles.next}`}>
    <h2>{title}</h2><p>{text}</p>
    {href ? <Link href={href} className={`${kit.btn} ${kit.btnFull} ${kit.btnPrimary}`}>{action}</Link> : null}
  </section>;
}

type CampaignProps = Extract<SettlementContent, { kind: "campaign" }>;

function memberPanel({ campaign: c, clock }: CampaignProps, wallet: string) {
  const { action, status } = settlementStory(c, clock, []);
  const wait = (title: string, text: string) => ({ action: null, title, text });
  switch (action) {
    case "donate": return { action, title: "Donate to this campaign", text: "The contract holds it until two approvers accept the proof. Without that, you can claim it back in full." };
    case "submit_proof": return wallet === c.config.creator
      ? { action, title: "Add your proof", text: "A public link and its SHA-256 fingerprint. The three approvers read it next." }
      : wait("Waiting for the organizer", "Only the wallet that made this campaign can add its proof.");
    case "approve": return c.approvals.includes(wallet) ? wait("You approved this proof", "One more approver has to sign in and approve it.")
      : c.config.approvers.includes(wallet)
        ? { action, title: "Your approval is needed", text: "Read the proof first. Without two approvals before the review ends, donors can claim a full refund." }
        : wait("Waiting for the approvers", "This wallet is not one of the three.");
    case "release": return { action, title: "Ready to release", text: "One transaction pays the beneficiary, the organizer and Salapi. Any of the pilot's accounts can send it." };
    case "refund": return { action, title: "Claim a refund", text: "Two approvals never came. A wallet that donated gets everything back, with no fee." };
    default: return { ...wait("This campaign is finished", status.tone === "done" ? "All the money left the contract. Nothing is left to do."
      : c.total > 0n ? "Every donor has everything back. Nothing is left to do." : "Nobody donated, so nothing is left to do."), finished: true };
  }
}

function Hero({ campaign: c, clock, events, timeZone }: CampaignProps & { timeZone: string }) {
  const { status } = settlementStory(c, clock, events ?? []);
  const when = status.at ? settlementWhen(status.at, timeZone, true) : status.until ? `until ${settlementWhen(status.until, timeZone)}` : status.note;
  return <section className={styles.hero} aria-label={c.title}>
    <div className={styles.heroTop}><span className={styles.testnet}>Testnet</span>
      <span className={styles.badge} data-tone={status.tone} aria-hidden="true">{status.tone === "done" ? <RiCheckLine size={26} /> : status.tone === "back" ? <RiArrowGoBackLine size={24} /> : <RiTimeLine size={26} />}</span>
      <span className={styles.stellar} role="img" aria-label="Stellar" /></div>
    <h2>{c.title}</h2>
    <p className={styles.amount}>{settlementUsdc(c.total).split(" ")[0]} <span>USDC</span></p>
    <p className={styles.status} data-tone={status.tone}>{status.text}{when ? <span> · {when}</span> : null}</p>
  </section>;
}

function Campaign({ campaign: c, clock, events, deployment, timeZone }: CampaignProps & { deployment: SettlementDeployment; timeZone: string }) {
  const { action, lines } = settlementStory(c, clock, events ?? []);
  const when = (seconds: number) => settlementWhen(seconds, timeZone);
  const back = c.total > 0n && (action === "refund" || c.state[0] === "Closed");
  const { creator_cut_bps: organizer } = c.config, { platformBps: platform } = deployment;
  const split = settlementSplit(c.total, organizer, platform, deployment.capBps);
  const amount = (units: bigint) => <strong>{settlementUsdc(units)}</strong>;
  return <>
    {back ? <Card title="Where the money goes back">
      <div className={styles.split} aria-hidden="true"><i style={{ flexGrow: Number(c.total - c.escrow) }} /><i style={{ flexGrow: Number(c.escrow) }} /></div>
      <ul>
        <Line icon={<RiHandHeartLine size={20} />} name="Back with its donors" sub="in full, each to the wallet that gave" end={amount(c.total - c.escrow)} />
        <Line icon={<RiTimeLine size={20} />} name="Still to claim" sub="held by the contract" end={amount(c.escrow)} />
        <Line icon={<RiShieldCheckLine size={20} />} tone="away" name="Fees" sub="none for the organizer or Salapi" end={amount(0n)} />
      </ul>
    </Card> : c.total > 0n || action === "donate" ? <Card title={c.state[0] === "Released" ? "Where the money went" : "Where the money will go"}>
      <div className={styles.split} aria-hidden="true"><i style={{ flexGrow: 10_000 - organizer - platform }} />{organizer ? <i style={{ flexGrow: organizer }} /> : null}<i data-tone="away" style={{ flexGrow: platform }} /></div>
      <ul>
        <Line icon={<RiHandHeartLine size={20} />} name="Beneficiary" sub={`${percent(10_000 - organizer - platform)} · after both fees`} end={amount(split.beneficiary)} />
        <Line icon={<RiUser3Line size={20} />} name="Organizer" sub={`${percent(organizer)} · set by the organizer`} end={amount(split.organizer)} />
        <Line icon={<RiShieldCheckLine size={20} />} tone="away" name="Salapi" sub={`${percent(platform)} · platform fee`} end={amount(split.platform)} />
      </ul>
    </Card> : null}
    <Card title="Step by step">
      <ol className={styles.steps}>{lines.map((line, index) => <li key={index} data-state={line.state} aria-current={line.state === "now" ? "step" : undefined}>
        <i aria-hidden="true">{line.state === "done" ? <RiCheckLine size={14} /> : null}</i>
        <span><b>{line.title}</b><small>{line.at ? `${when(line.at)} · ` : null}{line.note}{line.until ? ` · until ${when(line.until)}` : null}</small></span>
        {line.hash ? <a href={`https://stellar.expert/explorer/testnet/tx/${line.hash}`} target="_blank" rel="noopener noreferrer" aria-label={`${line.title}: view on Stellar`}>
          <span>View on Stellar</span><RiExternalLinkLine size={18} aria-hidden="true" /></a> : null}
      </li>)}</ol>
      {events ? null : <p className={styles.note}>The times and links could not be read just now. The steps come from the contract itself.</p>}
    </Card>
  </>;
}

function Aside({ campaign: c, clock, proofUrl, viewer, deployment, timeZone }: CampaignProps & { viewer: string | null; deployment: SettlementDeployment; timeZone: string }) {
  const { action } = settlementStory(c, clock, []);
  const hash = c.proof_hash ? Array.from(c.proof_hash, byte => byte.toString(16).padStart(2, "0")).join("") : null;
  const proof = hash ? <><span className={styles.icon} aria-hidden="true"><RiFileTextLine size={20} /></span>
    <span className={styles.who}><b>{proofUrl ? "Open the public proof" : "The proof has no safe link"}</b><small>Fingerprint {hash.slice(0, 8)}…{hash.slice(-6)}</small></span></> : null;
  const utc = (seconds: bigint) => settlementTime(seconds);
  const details: [string, ReactNode][] = [
    ["Contract", <a key="c" href={`https://stellar.expert/explorer/testnet/contract/${deployment.contractId}`} target="_blank" rel="noopener noreferrer">{deployment.contractId}</a>],
    ["State on the contract", c.state[0]], ["Held by the contract", settlementUsdc(c.escrow)],
    ["Donations close", utc(c.config.funding_deadline)], ["Review ends", utc(c.config.review_deadline)],
    ["Testnet clock when this page loaded", utc(clock)],
    ["Beneficiary", c.config.beneficiary], ["Organizer", c.config.creator], ["Salapi", deployment.treasury],
    ...c.config.approvers.map((approver, index): [string, ReactNode] => [`Approver ${index + 1}`, approver]),
    ...(hash ? [["Proof SHA-256", hash] as [string, ReactNode]] : []),
  ];
  return <>
    {proof ? <Card title="Proof">{proofUrl ? <a className={styles.file} href={proofUrl} target="_blank" rel="noopener noreferrer">{proof}<RiArrowRightSLine size={22} aria-hidden="true" /></a>
      : <div className={styles.file}>{proof}</div>}</Card> : null}
    <Card title="Approvers"><ul>{c.config.approvers.map((approver, index) => {
      const chip = c.approvals.includes(approver) ? "Approved" : action === "approve" && approver === viewer ? "Your turn"
        : c.approvals.length >= 2 ? "Not needed" : action === "refund" || action === null ? "Did not approve" : "Not yet";
      return <Line key={approver} icon={"ABC"[index]} tone="round" name={`Approver ${index + 1}`} sub={short(approver)}
        end={<span className={kit.chip} data-tone={chip === "Approved" ? "success" : chip === "Your turn" ? "info" : "faded"}>{chip}</span>} />;
    })}</ul></Card>
    <details className={`${styles.card} ${styles.fold}`}>
      <summary><h2>Technical details</h2><RiArrowDownSLine size={22} aria-hidden="true" /></summary>
      <dl>{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p className={styles.note}>Times above are in UTC. The rest of this page is in {timeZone === "UTC" ? "UTC too" : "your own time zone"}.</p>
    </details>
  </>;
}

function List({ campaigns, clock, timeZone }: Extract<SettlementContent, { kind: "list" }> & { timeZone: string }) {
  return <Card title="Campaigns on this contract">
    {campaigns.length ? <ul>{campaigns.map(c => {
      const { status } = settlementStory(c, clock, []);
      return <li key={String(c.id)}><Link className={styles.file} href={`${SETTLEMENT_PATH}?id=${c.id}`}>
        <span className={styles.icon} aria-hidden="true">{status.tone === "done" ? <RiCheckLine size={20} /> : status.tone === "back" ? <RiArrowGoBackLine size={20} /> : <RiTimeLine size={20} />}</span>
        <span className={styles.who}><b>{c.title}</b><small>#{String(c.id)} · {status.text}{status.until ? ` until ${settlementWhen(status.until, timeZone)}` : null}</small></span>
        <strong>{settlementUsdc(c.total)}</strong><RiArrowRightSLine size={22} aria-hidden="true" /></Link></li>;
    })}</ul> : <p className={styles.note}>No campaign has been made yet.</p>}
  </Card>;
}
