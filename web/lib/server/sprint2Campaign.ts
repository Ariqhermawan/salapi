import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { campaignId, campaignStruct, parseCampaignConfig, proofHash, publicProofUrl, type Campaign } from "@/lib/campaign";
import { creatorCutBps } from "@/lib/campaign-money";
import { isLocalPreview } from "@/lib/local-preview";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readContract, sc } from "@/lib/server/stellar";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import {
  maxOrganizerBps, settlementOwners, settlementSplit, settlementStep, settlementTime, SPRINT2_CAMPAIGN_VERSION, validSettlementFees,
} from "@/lib/sprint2-settlement";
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

const UNAVAILABLE = "The Sprint 2 Testnet pilot is unavailable.";

/** Null where the pilot is closed for everyone: no settings, or nobody allowed here (settlementOwners). */
export function settlementConfig(): SettlementDeployment | null {
  if (isLocalPreview || !settlementOwners(process.env).length) return null;
  const contractId = process.env.SPRINT2_SETTLEMENT_CONTRACT?.trim() ?? "";
  const treasury = process.env.SPRINT2_SETTLEMENT_TREASURY?.trim() ?? "";
  const platform = process.env.SPRINT2_SETTLEMENT_PLATFORM_BPS?.trim() ?? "";
  const cap = process.env.SPRINT2_SETTLEMENT_CAP_BPS?.trim() ?? "";
  if (!StrKey.isValidContract(contractId) || !StrKey.isValidEd25519PublicKey(treasury)
    || !/^\d{1,4}$/.test(platform) || !/^\d{1,4}$/.test(cap)
    || !validSettlementFees(Number(platform), Number(cap))) return null;
  return { contractId, token: USDC_TESTNET_SAC, treasury, platformBps: Number(platform), capBps: Number(cap) };
}

export function settlementOpenTo(ownerId: string): boolean {
  const owners = settlementOwners(process.env);
  return owners === "everyone" || owners.includes(ownerId);
}

/** The one gate every settlement action starts with: the pilot's settings and the signed-in wallet of an account that may
 *  use it here. Anyone else hears only that it is unavailable. */
export async function settlementSession() {
  const config = settlementConfig();
  if (!config) throw new Error(UNAVAILABLE);
  const wallet = await getConfirmationWallet();
  if (!settlementOpenTo(wallet.ownerId)) throw new Error(UNAVAILABLE);
  return { config, wallet };
}

export async function settlementDeployment() {
  const config = settlementConfig();
  if (!config) throw new Error(UNAVAILABLE);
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

/** The Testnet ledger's own time in seconds: the one the contract compares its deadlines with. */
export async function settlementClock(contractId: string): Promise<bigint> {
  const clock = await readContract(contractId, "clock");
  if (typeof clock !== "bigint" || clock <= 0n) throw new Error("The Testnet ledger clock is unavailable.");
  return clock;
}

/** The USDC a wallet can spend. Without an authorized trustline it can neither hold nor receive any, and one such
 *  recipient makes the contract's whole payout fail, so this is asked before anything is prepared. */
async function usdcAvailable(who: string, address: string): Promise<bigint> {
  let line: ReturnType<typeof testnetUsdcBalance> | null;
  try {
    const account = await readTestnetAccount(address);
    line = account && testnetUsdcBalance(account);
  } catch { throw new Error(`${who} could not be read on Stellar Testnet. Try again.`); }
  if (!line?.trustline || !line.authorized) throw new Error(`${who} can't hold USDC yet. Add its Testnet USDC trustline first.`);
  return BigInt(line.balanceUnits);
}
const requirePayoutLines = (creator: string, organizerBps: number, beneficiary: string, treasury: string) => Promise.all([
  usdcAvailable("The beneficiary wallet", beneficiary), usdcAvailable("The Salapi treasury", treasury),
  ...(organizerBps > 0 ? [usdcAvailable("The organizer wallet", creator)] : []),
]);

export async function settlementOperation(input: unknown, wallet: string, deployment: SettlementDeployment) {
  if (!input || typeof input !== "object") throw new Error("Choose a campaign action.");
  const v = input as Record<string, unknown>;
  const { contractId, token, treasury, platformBps, capBps } = deployment;
  const clock = await settlementClock(contractId);
  const method = v.kind;
  if (method === "create") {
    // Before parseCampaignConfig, whose own limit is the 10% of other contracts.
    const most = maxOrganizerBps(platformBps, capBps);
    let cut: bigint | null = null;
    try { cut = creatorCutBps(v.creatorCut); } catch { /* Told below, with this deployment's limit. */ }
    if (cut === null || cut > BigInt(most))
      throw new Error(`The organizer share must be 0% to ${share(most)}, with at most two decimals.`);
    const { title, beneficiary, approvers, funding, review } = parseCampaignConfig(v, clock);
    const organizerBps = Number(cut);
    if (new Set([wallet, beneficiary, treasury]).size !== 3) throw new Error("Choose distinct organizer, beneficiary and treasury wallets.");
    settlementSplit(0n, organizerBps, platformBps, capBps);
    if (review > BigInt(Math.floor(8.64e12))) throw new Error("The review deadline is outside the supported date range.");
    await requirePayoutLines(wallet, organizerBps, beneficiary, treasury);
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
      `Funding ends ${settlementTime(funding)}`,
      `Review ends ${settlementTime(review)}`, `Approvers · ${approvers.join(", ")}`,
    ] };
  }

  const id = campaignId(v.campaignId);
  const c = await readSettlementCampaign(deployment, id);
  const header = `Campaign #${id} · ${c.title}`;
  const request = { kind: method, campaignId: id.toString() };
  const chainId = sc.u64(id);
  const step = settlementStep(c, clock);
  const notNow = () => new Error(`Not possible now. ${step.text} The Testnet clock reads ${settlementTime(clock)}.`);
  switch (method) {
    case "donate": {
      const units = usdcToUnitsExact(v.amount);
      if (units === null || units <= 0n) throw new Error("Enter a positive USDC amount with up to seven decimals.");
      if (step.action !== "donate") throw notNow();
      const available = await usdcAvailable("Your wallet", wallet);
      if (available < units) throw new Error(`Your wallet has ${amount(available)} available.`);
      return { method, args: [chainId, sc.addr(wallet), sc.i128(units)],
        request: { ...request, amount: usdcUnitsToAmount(units) },
        expect: { credits: credit(token, contractId, units), debits: [{ token, amountUnits: units.toString() }] }, lines: [
          header, `Donate ${amount(units)} to escrow.`,
          `On release, organizer ${share(c.config.creator_cut_bps)} · ${c.config.creator}`,
          `Salapi ${share(platformBps)} · ${treasury}`, `Beneficiary receives the remainder · ${c.config.beneficiary}`,
        ] };
    }
    case "submit_proof": {
      if (step.action !== "submit_proof") throw notNow();
      if (wallet !== c.config.creator) throw new Error("Only the organizer's wallet can submit proof.");
      const hash = proofHash(v.hash);
      const url = publicProofUrl(v.url);
      return { method, args: [chainId, campaignStruct({ hash: sc.bytes(Buffer.from(hash, "hex")), url: sc.str(url) })],
        request: { ...request, hash, url }, expect: NOTHING_MOVES, lines: [header, `Submit proof ${hash}`, url] };
    }
    case "approve": {
      // The third approver may still approve after two did, so this asks the contract's own conditions, not the step.
      if (c.state[0] !== "PendingProof" || !c.proof_hash || clock >= c.config.review_deadline) throw notNow();
      if (!c.config.approvers.includes(wallet)) throw new Error("Your wallet is not one of this campaign's three approvers.");
      if (c.approvals.includes(wallet)) throw new Error("Your wallet already approved this proof. Another approver has to sign in.");
      const hash = Buffer.from(c.proof_hash).toString("hex");
      return { method, args: [chainId, sc.addr(wallet), sc.bytes(c.proof_hash)], request, expect: NOTHING_MOVES,
        lines: [header, `Approve proof ${hash} as ${wallet}.`] };
    }
    case "release": {
      if (step.action !== "release" || !c.proof_hash) throw notNow();
      await requirePayoutLines(c.config.creator, c.config.creator_cut_bps, c.config.beneficiary, treasury);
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
      if (step.action !== "refund") throw notNow();
      const contribution = await readContract(contractId, "contribution", [chainId, sc.addr(wallet)]) as
        { amount?: unknown; refunded?: unknown } | null;
      if (contribution?.refunded === true) throw new Error("Your wallet already claimed its refund.");
      if (contribution?.amount === 0n) throw new Error("Your wallet did not donate to this campaign.");
      if (!contribution || !validUnits(contribution.amount) || contribution.amount > c.escrow
        || contribution.refunded !== false) throw new Error("Your wallet's contribution could not be read.");
      await usdcAvailable("Your wallet", wallet);
      return { method, args: [chainId, sc.addr(wallet)], request,
        expect: { credits: credit(token, wallet, contribution.amount), debits: [] }, lines: [
        header, `Refund the full ${amount(contribution.amount)} to ${wallet}.`, "Organizer and Salapi allocations are 0 USDC.",
      ] };
    }
    default:
      throw new Error("Choose a supported campaign action.");
  }
}
