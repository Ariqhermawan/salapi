import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { campaignId, campaignStruct, parseCampaignConfig, proofHash, publicProofUrl, type Campaign } from "@/lib/campaign";
import { isLocalPreview } from "@/lib/local-preview";
import { readContract, sc } from "@/lib/server/stellar";
import { settlementPreviewAllowed, settlementSplit, SPRINT2_CAMPAIGN_VERSION, validSettlementFees } from "@/lib/sprint2-settlement";
import { USDC_TESTNET_SAC, usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";

/** D4: what an action must move, fixed at review time and checked against the confirmed Testnet result
 *  (lib/transaction-receipt.ts). Integer USDC units as text. */
export type SettlementExpectation = {
  credits: Array<{ token: string; to: string; amountUnits: string }>;
  debits: Array<{ token: string; amountUnits: string }>;
};
const NOTHING_MOVES: SettlementExpectation = { credits: [], debits: [] };
const credit = (token: string, to: string, units: bigint) => units > 0n ? [{ token, to, amountUnits: units.toString() }] : [];

export type SettlementDeployment = {
  contractId: string;
  token: string;
  treasury: string;
  platformBps: number;
  capBps: number;
};

export function settlementConfig(): SettlementDeployment | null {
  if (isLocalPreview || !settlementPreviewAllowed(process.env.VERCEL_ENV, process.env.NODE_ENV)) return null;
  const contractId = process.env.SPRINT2_SETTLEMENT_CONTRACT?.trim() ?? "";
  const treasury = process.env.SPRINT2_SETTLEMENT_TREASURY?.trim() ?? "";
  const platform = process.env.SPRINT2_SETTLEMENT_PLATFORM_BPS?.trim() ?? "";
  const cap = process.env.SPRINT2_SETTLEMENT_CAP_BPS?.trim() ?? "";
  if (!StrKey.isValidContract(contractId) || !StrKey.isValidEd25519PublicKey(treasury)
    || !/^\d{1,4}$/.test(platform) || !/^\d{1,4}$/.test(cap)
    || !validSettlementFees(Number(platform), Number(cap))) return null;
  return { contractId, token: USDC_TESTNET_SAC, treasury, platformBps: Number(platform), capBps: Number(cap) };
}

export async function settlementDeployment() {
  const config = settlementConfig();
  if (!config) throw new Error("The Sprint 2 Testnet preview is unavailable.");
  const [version, raw] = await Promise.all([
    readContract(config.contractId, "version"), readContract(config.contractId, "settings"),
  ]);
  const settings = raw as Record<string, unknown> | null;
  if (version !== SPRINT2_CAMPAIGN_VERSION || settings?.token !== config.token || settings?.treasury !== config.treasury
    || settings?.platform_fee_bps !== config.platformBps || settings?.combined_cap_bps !== config.capBps)
    throw new Error("The configured contract does not match the approved USDC settlement settings.");
  return config;
}

type RawCampaign = {
  id: bigint; title: string; state: [Campaign["state"]]; total: bigint; escrow: bigint;
  config: Omit<Campaign["config"], "funding_deadline" | "review_deadline"> & {
    funding_deadline: bigint; review_deadline: bigint;
  };
  proof_hash: Uint8Array | null; proof_url: string; approvals: string[];
};

const amount = (value: bigint) => `${usdcUnitsToAmount(value)} USDC`;
const share = (bps: number) => `${bps / 100}%`;
const validUnits = (value: unknown): value is bigint => typeof value === "bigint" && value >= 0n && value <= (1n << 63n) - 1n;
const validWallet = (value: unknown): value is string => typeof value === "string" && StrKey.isValidEd25519PublicKey(value);

export async function readSettlementCampaign(deployment: SettlementDeployment, id: bigint) {
  const c = await readContract(deployment.contractId, "campaign", [sc.u64(id)]) as RawCampaign | null;
  if (!c || c.id !== id || typeof c.title !== "string" || !Array.isArray(c.state) || c.state.length !== 1
    || !["Funding", "PendingProof", "Refundable", "Released", "Closed"].includes(c.state[0])
    || !validUnits(c.total) || !validUnits(c.escrow) || c.escrow > c.total
    || !c.config || c.config.token !== deployment.token || !validWallet(c.config.creator) || !validWallet(c.config.beneficiary)
    || new Set([c.config.creator, c.config.beneficiary, deployment.treasury]).size !== 3
    || typeof c.config.funding_deadline !== "bigint" || typeof c.config.review_deadline !== "bigint"
    || c.config.funding_deadline <= 0n || c.config.review_deadline <= c.config.funding_deadline
    || !Array.isArray(c.config.approvers) || c.config.approvers.length !== 3 || !c.config.approvers.every(validWallet)
    || new Set(c.config.approvers).size !== 3 || !Array.isArray(c.approvals) || new Set(c.approvals).size !== c.approvals.length
    || !c.approvals.every(approver => c.config.approvers.includes(approver))
    || !(c.proof_hash === null || c.proof_hash instanceof Uint8Array && c.proof_hash.length === 32))
    throw new Error("Invalid USDC campaign state.");
  settlementSplit(c.escrow, c.config.creator_cut_bps, deployment.platformBps, deployment.capBps);
  return c;
}

export async function settlementOperation(input: unknown, wallet: string, deployment: SettlementDeployment) {
  if (!input || typeof input !== "object") throw new Error("Choose a campaign action.");
  const v = input as Record<string, unknown>;
  const { contractId, token, treasury, platformBps, capBps } = deployment;
  const clock = await readContract(contractId, "clock");
  if (typeof clock !== "bigint" || clock <= 0n) throw new Error("The Testnet ledger clock is unavailable.");
  const method = v.kind;
  if (method === "create") {
    const { title, beneficiary, approvers, funding, review, cutBps } = parseCampaignConfig(v, clock);
    const organizerBps = Number(cutBps);
    if (new Set([wallet, beneficiary, treasury]).size !== 3) throw new Error("Choose distinct organizer, beneficiary and treasury wallets.");
    settlementSplit(0n, organizerBps, platformBps, capBps);
    if (review > BigInt(Math.floor(8.64e12))) throw new Error("The review deadline is outside the supported date range.");
    const request = { kind: method, title, beneficiary, approvers, fundingDeadline: funding.toString(),
      reviewDeadline: review.toString(), creatorCut: (organizerBps / 100).toString() };
    const args = [campaignStruct({
      creator: sc.addr(wallet), beneficiary: sc.addr(beneficiary), token: sc.addr(token),
      creator_cut_bps: sc.u32(organizerBps), funding_deadline: sc.u64(funding),
      review_deadline: sc.u64(review), approvers: approvers.map(sc.addr),
    }), sc.str(title)];
    return { method, args, request, expect: NOTHING_MOVES, lines: [
      `Create “${title}” with Circle USDC on Stellar Testnet.`,
      `Organizer ${share(organizerBps)} · ${wallet}`, `Salapi ${share(platformBps)} · ${treasury}`,
      `Beneficiary receives the remainder · ${beneficiary}`,
      `Funding closes ${new Date(Number(funding) * 1000).toISOString()}`,
      `Review closes ${new Date(Number(review) * 1000).toISOString()}`, `Approvers · ${approvers.join(", ")}`,
    ] };
  }

  const id = campaignId(v.campaignId);
  const c = await readSettlementCampaign(deployment, id);
  const header = `Campaign #${id} · ${c.title}`;
  const request = { kind: method, campaignId: id.toString() };
  const chainId = sc.u64(id);
  const reviewEnd = c.config.review_deadline;
  switch (method) {
    case "donate": {
      const units = usdcToUnitsExact(v.amount);
      if (units === null || units <= 0n) throw new Error("Enter a positive USDC amount with up to seven decimals.");
      if (c.state[0] !== "Funding" || clock >= c.config.funding_deadline) throw new Error("Campaign funding is closed.");
      return { method, args: [chainId, sc.addr(wallet), sc.i128(units)],
        request: { ...request, amount: usdcUnitsToAmount(units) },
        expect: { credits: credit(token, contractId, units), debits: [{ token, amountUnits: units.toString() }] }, lines: [
          header, `Donate ${amount(units)} to escrow.`,
          `On release, organizer ${share(c.config.creator_cut_bps)} · ${c.config.creator}`,
          `Salapi ${share(platformBps)} · ${treasury}`, `Beneficiary receives the remainder · ${c.config.beneficiary}`,
        ] };
    }
    case "submit_proof": {
      const hash = proofHash(v.hash);
      const url = publicProofUrl(v.url);
      if (wallet !== c.config.creator || c.state[0] !== "Funding" || c.proof_hash
        || clock < c.config.funding_deadline || clock >= reviewEnd) throw new Error("This wallet cannot submit proof now.");
      return { method, args: [chainId, campaignStruct({ hash: sc.bytes(Buffer.from(hash, "hex")), url: sc.str(url) })],
        request: { ...request, hash, url }, expect: NOTHING_MOVES, lines: [header, `Submit proof ${hash}`, url] };
    }
    case "approve": {
      if (c.state[0] !== "PendingProof" || !c.proof_hash || clock >= reviewEnd
        || !c.config.approvers.includes(wallet) || c.approvals.includes(wallet)) throw new Error("This wallet cannot approve the current proof.");
      const hash = Buffer.from(c.proof_hash).toString("hex");
      return { method, args: [chainId, sc.addr(wallet), sc.bytes(c.proof_hash)], request, expect: NOTHING_MOVES,
        lines: [header, `Approve proof ${hash} as ${wallet}.`] };
    }
    case "release": {
      if (c.state[0] !== "PendingProof" || !c.proof_hash || c.approvals.length < 2 || c.escrow <= 0n)
        throw new Error("A funded campaign needs two approvals on the same proof before release.");
      const split = settlementSplit(c.escrow, c.config.creator_cut_bps, platformBps, capBps);
      return { method, args: [chainId], request, expect: { debits: [], credits: [
        ...credit(token, c.config.beneficiary, split.beneficiary), ...credit(token, c.config.creator, split.organizer),
        ...credit(token, treasury, split.platform)] }, lines: [
        header, `Release ${amount(c.escrow)} approved for proof ${Buffer.from(c.proof_hash).toString("hex")}.`,
        `Beneficiary ${amount(split.beneficiary)} · ${c.config.beneficiary}`,
        `Organizer ${amount(split.organizer)} · ${c.config.creator}`,
        `Salapi treasury ${amount(split.platform)} · ${treasury}`,
      ] };
    }
    case "refund": {
      if (clock < reviewEnd || c.approvals.length >= 2 || c.state[0] === "Released" || c.state[0] === "Closed")
        throw new Error("This campaign is not eligible for refunds.");
      const contribution = await readContract(contractId, "contribution", [chainId, sc.addr(wallet)]) as
        { amount?: unknown; refunded?: unknown } | null;
      if (!contribution || !validUnits(contribution.amount) || contribution.amount === 0n || contribution.amount > c.escrow
        || contribution.refunded !== false) throw new Error("This wallet has no refundable contribution.");
      return { method, args: [chainId, sc.addr(wallet)], request,
        expect: { credits: credit(token, wallet, contribution.amount), debits: [] }, lines: [
        header, `Refund the full ${amount(contribution.amount)} to ${wallet}.`, "Organizer and Salapi allocations are 0 USDC.",
      ] };
    }
    default:
      throw new Error("Choose a supported campaign action.");
  }
}
