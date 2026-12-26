import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { campaignId, publicProofUrl } from "@/lib/campaign";
import { readAccountWallet } from "@/lib/server/accountWallet";
import {
  readSettlementCampaign, readSettlementCampaigns, readSettlementEvents, settlementClock, settlementConfig, settlementDeployment, settlementOpenTo,
} from "@/lib/server/sprint2Campaign";
import { TIME_ZONE_COOKIE, viewerTimeZone } from "@/lib/time-zone";
import { cancelSettlement, checkSettlementReceipt, confirmSettlement, listSettlementReceipts, prepareSettlement } from "./actions";
import SettlementScreen, { type SettlementContent, type SettlementViewer } from "./SettlementScreen";

export const metadata = { title: "Sprint 2 USDC settlement · Salapi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
// Confirm waits up to 30 seconds for the ledger, after its own reads.
export const maxDuration = 60;

const actions = { prepare: prepareSettlement, confirm: confirmSettlement, cancel: cancelSettlement, check: checkSettlementReceipt, list: listSettlementReceipts };

/** Anyone may read (Ariq, 26 Dec 2026): it shows only what is public on Stellar Testnet. Acting is for the pilot's own
 *  accounts; what this says about the viewer only chooses the words, each action refuses on its own (settlementSession). */
async function readViewer(): Promise<SettlementViewer> {
  const viewer = await readAccountWallet();
  if (viewer.ownerId && !settlementOpenTo(viewer.ownerId)) return { kind: "reader" };
  if (!viewer.ok) return { kind: viewer.code as "guest" | "no_wallet" | "unavailable" };
  return viewer.passkey ? { kind: "passkey" } : { kind: "member", address: viewer.address };
}

export default async function SettlementPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  if (!settlementConfig()) notFound();
  const { id, new: fresh } = await searchParams;
  const [viewer, deployment, jar] = await Promise.all([readViewer(), settlementDeployment().catch(() => null), cookies()]);

  async function read(): Promise<SettlementContent> {
    if (!deployment) return { kind: "unreadable" };
    if (id === undefined && fresh !== undefined && viewer.kind === "member") return { kind: "new" };
    try {
      const clock = settlementClock(deployment.contractId);
      if (id === undefined) return { kind: "list", campaigns: await readSettlementCampaigns(deployment), clock: await clock };
      const number = campaignId(id);
      const [campaign, events] = await Promise.all([readSettlementCampaign(deployment, number), readSettlementEvents(deployment.contractId, number).catch(() => null)]);
      // Anyone can make a campaign on the contract itself, with any title and proof link: Salapi shows a stranger only its own.
      // Without the receipts nobody can tell, so only the pilot's own accounts still get what the contract says.
      if (viewer.kind !== "member" && !events?.some(event => event.action === "create")) return { kind: events ? "missing" : "unreadable" };
      let proofUrl: string | null = null;
      if (campaign.proof_url) try { proofUrl = publicProofUrl(campaign.proof_url); } catch { /* A proof without a safe link shows its fingerprint. */ }
      return { kind: "campaign", campaign, clock: await clock, events, proofUrl };
    } catch { return id === undefined ? { kind: "unreadable" } : { kind: "missing" }; }
  }
  return <SettlementScreen viewer={viewer} deployment={deployment} content={await read()} actions={actions}
    timeZone={viewerTimeZone(jar.get(TIME_ZONE_COOKIE)?.value) ?? "UTC"} />;
}
