import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { campaignId, campaignStruct, parseCampaignConfig, proofHash, publicProofUrl, type Campaign } from "@/lib/campaign";
import { creatorCutBps } from "@/lib/campaign-money";
import { isLocalPreview } from "@/lib/local-preview";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { readContract, sc } from "@/lib/server/stellar";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import {
  maxOrganizerBps, settlementOwners, settlementSplit, settlementStep, settlementTime, settlementUsdc as amount, SPRINT2_CAMPAIGN_VERSION,
  validSettlementFees, type SettlementEvent,
} from "@/lib/sprint2-settlement";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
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

/** A read of the contract that gives up in time to say so: guests wait for it too. */
const read = (contractId: string, method: string, args: Parameters<typeof readContract>[2] = []) => readContract(contractId, method, args, 10_000);

export async function settlementDeployment() {
  const config = settlementConfig();
  if (!config) throw new Error(UNAVAILABLE);
  const [version, raw] = await Promise.all([
    read(config.contractId, "version"), read(config.contractId, "settings"),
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

/** One line of a review. `full`: the whole address or hash behind a short value. `at`: a time in ledger seconds, which the
 *  screen writes in the reader's own zone. */
export type SettlementRow = { label: string; value: string; full?: string; at?: number };
/** What is saved with the review and must read the same at Confirm: every row, whole. */
const lines = (rows: SettlementRow[]) => rows.map(row => `${row.label} ${row.value}${row.full ? ` · ${row.full}` : ""}`);
const short = (value: string) => `${value.slice(0, 8)}…${value.slice(-6)}`;
const until = (label: string, seconds: bigint): SettlementRow => ({ label, value: settlementTime(seconds), at: Number(seconds) });
const share = (bps: number) => `${bps / 100}%`;
const validUnits = (value: unknown): value is bigint => typeof value === "bigint" && value >= 0n && value <= (1n << 63n) - 1n;
const validWallet = (value: unknown): value is string => typeof value === "string" && StrKey.isValidEd25519PublicKey(value);

export type SettlementCampaign = RawCampaign;

export async function readSettlementCampaign(deployment: SettlementDeployment, id: bigint) {
  const c = await read(deployment.contractId, "campaign", [sc.u64(id)]) as RawCampaign | null;
  if (!c || c.id !== id || typeof c.title !== "string" || !Array.isArray(c.state) || c.state.length !== 1
    || !["Funding", "PendingProof", "Refundable", "Released", "Closed"].includes(c.state[0])
    || !validUnits(c.total) || !validUnits(c.escrow) || c.escrow > c.total
    || !c.config || c.config.token !== deployment.token || !validWallet(c.config.creator) || !validWallet(c.config.beneficiary)
    || new Set([c.config.creator, c.config.beneficiary, deployment.treasury]).size !== 3
    || typeof c.config.funding_deadline !== "bigint" || typeof c.config.review_deadline !== "bigint"
    // The contract takes any number; past the second one no date can be written.
    || c.config.funding_deadline <= 0n || c.config.review_deadline <= c.config.funding_deadline || c.config.review_deadline > 8_640_000_000_000n
    || !Array.isArray(c.config.approvers) || c.config.approvers.length !== 3 || !c.config.approvers.every(validWallet)
    || new Set(c.config.approvers).size !== 3 || !Array.isArray(c.approvals) || new Set(c.approvals).size !== c.approvals.length
    || !c.approvals.every(approver => c.config.approvers.includes(approver))
    || !(c.proof_hash === null || c.proof_hash instanceof Uint8Array && c.proof_hash.length === 32))
    throw new Error("Invalid USDC campaign state.");
  settlementSplit(c.escrow, c.config.creator_cut_bps, deployment.platformBps, deployment.capBps);
  return c;
}

const receipts = (contractId: string, columns: string) => createSupabaseAdmin().from("sprint2_settlement_receipts")
  .select(columns).eq("contract_id", contractId).eq("status", "confirmed").abortSignal(AbortSignal.timeout(4_000));

/** The newest campaigns made here. Anyone can make one on the contract itself, with a title and a proof link of their own,
 *  so its own listing is not shown on Salapi's pages. */
export async function readSettlementCampaigns(deployment: SettlementDeployment): Promise<RawCampaign[]> {
  const { data, error } = await receipts(deployment.contractId, "id:receipt->>campaignId").eq("action", "create")
    .order("updated_at", { ascending: false }).limit(10);
  if (error) throw new Error("The pilot's campaigns could not be read.");
  return Promise.all(((data ?? []) as unknown as { id: string | null }[]).filter(row => row.id).map(row => readSettlementCampaign(deployment, campaignId(row.id))));
}

/** When each step of a campaign happened and in which transaction, oldest first, from the pilot's confirmed receipts. All of
 *  it is public on Stellar Testnet; whose receipt it is, the review and the envelope are never read here. */
export async function readSettlementEvents(contractId: string, id: bigint): Promise<SettlementEvent[]> {
  // ponytail: 200 actions of one campaign; only the pilot's own accounts can add one. By name first, so that `approve` (three at
  // most) and `create`, which says the campaign is Salapi's, are never the ones left out.
  const { data, error } = await receipts(contractId, "action, hash:transaction_hash, at:receipt->closedAt")
    .or(`request->>campaignId.eq.${id},receipt->>campaignId.eq.${id}`).order("action").order("updated_at", { ascending: false }).limit(200);
  if (error) throw new Error("The campaign's receipts could not be read.");
  // The receipts of 25 Dec 2026, the pilot's own two runs, keep the time as text; later ones as a number.
  return ((data ?? []) as unknown as (Omit<SettlementEvent, "at"> & { at: number | string | null })[]).map(event => ({ ...event, at: Number(event.at) }))
    .filter(event => /^[a-f0-9]{64}$/.test(event.hash) && Number.isSafeInteger(event.at) && event.at > 0).sort((a, b) => a.at - b.at);
}

/** The Testnet ledger's own time in seconds: the one the contract compares its deadlines with. */
export async function settlementClock(contractId: string): Promise<bigint> {
  const clock = await read(contractId, "clock");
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

const reviewed = (rows: SettlementRow[]) => ({ rows, lines: lines(rows) });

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
    return { method, args, request, expect: NOTHING_MOVES, ...reviewed([
      { label: "Campaign", value: title },
      { label: "Beneficiary", value: share(10_000 - organizerBps - platformBps), full: beneficiary },
      { label: "Organizer", value: share(organizerBps), full: wallet }, { label: "Salapi", value: share(platformBps), full: treasury },
      until("Donations close", funding), until("Review ends", review),
      ...approvers.map((approver, index) => ({ label: `Approver ${index + 1}`, value: short(approver), full: approver })),
    ]) };
  }

  const id = campaignId(v.campaignId);
  const c = await readSettlementCampaign(deployment, id);
  const header: SettlementRow = { label: "Campaign", value: c.title, full: `#${id}` };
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
        expect: { credits: credit(token, contractId, units), debits: [{ token, amountUnits: units.toString() }] }, ...reviewed([
          header, { label: "You donate", value: amount(units) }, { label: "Held by", value: "The contract", full: contractId },
          { label: "Beneficiary on release", value: share(10_000 - c.config.creator_cut_bps - platformBps), full: c.config.beneficiary },
          { label: "Organizer on release", value: share(c.config.creator_cut_bps), full: c.config.creator },
          { label: "Salapi on release", value: share(platformBps), full: treasury },
        ]) };
    }
    case "submit_proof": {
      if (step.action !== "submit_proof") throw notNow();
      if (wallet !== c.config.creator) throw new Error("Only the organizer's wallet can submit proof.");
      const hash = proofHash(v.hash);
      const url = publicProofUrl(v.url);
      return { method, args: [chainId, campaignStruct({ hash: sc.bytes(Buffer.from(hash, "hex")), url: sc.str(url) })],
        request: { ...request, hash, url }, expect: NOTHING_MOVES,
        ...reviewed([header, { label: "Proof link", value: url }, { label: "Fingerprint", value: short(hash), full: hash }]) };
    }
    case "approve": {
      // The third approver may still approve after two did, so this asks the contract's own conditions, not the step.
      if (c.state[0] !== "PendingProof" || !c.proof_hash || clock >= c.config.review_deadline) throw notNow();
      if (!c.config.approvers.includes(wallet)) throw new Error("Your wallet is not one of this campaign's three approvers.");
      if (c.approvals.includes(wallet)) throw new Error("Your wallet already approved this proof. Another approver has to sign in.");
      const hash = Buffer.from(c.proof_hash).toString("hex");
      return { method, args: [chainId, sc.addr(wallet), sc.bytes(c.proof_hash)], request, expect: NOTHING_MOVES,
        ...reviewed([header, { label: "Proof", value: short(hash), full: hash }, { label: "You approve as", value: short(wallet), full: wallet },
          { label: "What happens", value: ["One more approval is needed", "The release opens"][c.approvals.length] ?? "The release is already open" }]) };
    }
    case "release": {
      if (step.action !== "release" || !c.proof_hash) throw notNow();
      await requirePayoutLines(c.config.creator, c.config.creator_cut_bps, c.config.beneficiary, treasury);
      const split = settlementSplit(c.escrow, c.config.creator_cut_bps, platformBps, capBps), proof = Buffer.from(c.proof_hash).toString("hex");
      return { method, args: [chainId], request, expect: { debits: [], credits: [
        ...credit(token, c.config.beneficiary, split.beneficiary), ...credit(token, c.config.creator, split.organizer),
        ...credit(token, treasury, split.platform)] }, ...reviewed([
        header, { label: "Leaves the contract", value: amount(c.escrow) },
        { label: "Beneficiary", value: amount(split.beneficiary), full: c.config.beneficiary },
        { label: "Organizer", value: amount(split.organizer), full: c.config.creator },
        { label: "Salapi", value: amount(split.platform), full: treasury },
        { label: "Approved proof", value: short(proof), full: proof },
      ]) };
    }
    case "refund": {
      if (step.action !== "refund") throw notNow();
      const contribution = await read(contractId, "contribution", [chainId, sc.addr(wallet)]) as
        { amount?: unknown; refunded?: unknown } | null;
      if (contribution?.refunded === true) throw new Error("Your wallet already claimed its refund.");
      if (contribution?.amount === 0n) throw new Error("Your wallet did not donate to this campaign.");
      if (!contribution || !validUnits(contribution.amount) || contribution.amount > c.escrow
        || contribution.refunded !== false) throw new Error("Your wallet's contribution could not be read.");
      await usdcAvailable("Your wallet", wallet);
      return { method, args: [chainId, sc.addr(wallet)], request,
        expect: { credits: credit(token, wallet, contribution.amount), debits: [] }, ...reviewed([
        header, { label: "You get back", value: amount(contribution.amount), full: wallet }, { label: "Fees taken", value: "None" },
      ]) };
    }
    default:
      throw new Error("Choose a supported campaign action.");
  }
}
