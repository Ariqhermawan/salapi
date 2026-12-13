import { StrKey } from "@stellar/stellar-sdk";
import { moneyInputToStroops, pesosToStroopsExact } from "./money.ts";
export { formatStroops } from "./format-stroops.ts";
export { splitStroopsEqually } from "./split-stroops.ts";

export type DisasterAction = ["Disburse", string, bigint] | ["Pause"] | ["Unpause"];
export type DisasterEventKind = "contribution" | "payout" | "other";
const MAX_AMOUNT = pesosToStroopsExact("1000000000")!;
const MAX_U64 = (1n << 64n) - 1n;


export function describeDisasterEvent(action: string, value: unknown, topicParty?: unknown) {
  const isContribution = action === "contrib";
  const isPayout = action === "execute" && Array.isArray(value) && value[0] === "Disburse";
  const isPairPayout = action === "execute" && Array.isArray(value) && value[0] === "Release"
    && typeof value[2] === "string" && typeof value[3] === "bigint"
    && typeof value[4] === "string" && typeof value[5] === "bigint";
  const kind: DisasterEventKind = isContribution ? "contribution" : isPayout || isPairPayout ? "payout" : "other";
  const label = isContribution ? "Contribution" : isPairPayout ? "Pair payout" : isPayout ? "Payout"
    : action === "approve" ? "Approval" : action === "propose" ? "Payout request"
      : action === "execute" ? "Vault control" : action === "paused" ? "Pause status" : action;
  const party = isContribution ? topicParty : isPayout ? value[1] : null;
  const rawAmount = isContribution ? value : isPayout ? value[2]
    : isPairPayout ? value[3] + value[5] : null;
  return {
    action: label,
    kind,
    counterparty: typeof party === "string" ? party : null,
    amount: typeof rawAmount === "bigint" ? rawAmount.toString() : null,
    ...(isPairPayout ? { recipients: [
      { wallet: value[2] as string, amount: (value[3] as bigint).toString() },
      { wallet: value[4] as string, amount: (value[5] as bigint).toString() },
    ] } : {}),
  };
}

/** A Cause v2 `released` event reports the fee committed in the same atomic
 * transaction. Only positive, structurally valid Vault fees become activity. */
export function describeCauseVaultRelease(campaignId: unknown, stageIndex: unknown, value: unknown) {
  const id = typeof campaignId === "bigint" ? campaignId
    : typeof campaignId === "number" && Number.isSafeInteger(campaignId) ? BigInt(campaignId) : -1n;
  const stage = typeof stageIndex === "bigint" ? stageIndex
    : typeof stageIndex === "number" && Number.isSafeInteger(stageIndex) ? BigInt(stageIndex) : -1n;
  if (id < 1n || id > MAX_U64 || stage < 0n || stage > 5n || !Array.isArray(value) || value.length !== 4
    || value.some(amount => typeof amount !== "bigint" || amount < 0n)) return null;
  const vaultFee = value[1] as bigint;
  if (vaultFee <= 0n) return null;
  return {
    action: "Cause donation fee",
    kind: "contribution" as const,
    counterparty: null,
    amount: vaultFee.toString(),
    causeId: id.toString(),
    stageIndex: Number(stage),
  };
}

/** A tip router `tipped` event ((organizer, vault_fee, salapi_fee), contracts/tip-router): its 1% Disaster Vault part.
 * Counted only when the same transaction really moved it (lib/server/disasterV4Activity.ts checks the transfer). */
export function describeTipVaultFee(tipper: unknown, value: unknown) {
  if (typeof tipper !== "string" || !StrKey.isValidEd25519PublicKey(tipper) || !Array.isArray(value) || value.length !== 3
    || value.some(amount => typeof amount !== "bigint" || amount < 0n)) return null;
  const vaultFee = value[1] as bigint;
  if (vaultFee <= 0n) return null;
  return { action: "Tip fee", kind: "contribution" as const, counterparty: null, amount: vaultFee.toString(), tipFee: true as const, from: tipper };
}

export function parseDisasterAction(input: unknown): DisasterAction {
  if (!input || typeof input !== "object") throw new Error("Invalid proposal");
  const p = input as Record<string, unknown>;
  if (p.kind === "Pause" || p.kind === "Unpause") return [p.kind];
  if (p.kind !== "Disburse") throw new Error("Invalid proposal action");
  if (typeof p.recipient !== "string" || !StrKey.isValidEd25519PublicKey(p.recipient.trim()))
    throw new Error("Enter a valid Stellar recipient address (G…)");
  const amount = moneyInputToStroops(p.money);
  if (amount == null || amount <= 0n || amount > MAX_AMOUNT)
    throw new Error("Enter a valid positive amount");
  return ["Disburse", p.recipient.trim(), amount];
}

export function disasterProposalId(input: unknown, allowZero = false): bigint {
  if (typeof input !== "string" || !/^\d{1,20}$/.test(input)) throw new Error("Invalid proposal ID");
  const id = BigInt(input);
  if (id > 18_446_744_073_709_551_615n || (!allowZero && id === 0n)) throw new Error("Invalid proposal ID");
  return id;
}

export function requireDisasterMembership(publicKey: string, signers: string[], demo: boolean) {
  if (demo || !signers.includes(publicKey)) throw new Error("Only a configured signer can perform this action");
}

export const DISASTER_ERRORS: Record<string, string> = {
  "4": "This wallet is not one of the three signers.",
  "7": "Proposal unavailable. Refresh and try again.",
  "8": "This wallet has already approved this proposal.",
  "9": "This proposal has already been executed.",
  "10": "Two different signer approvals are required.",
  "11": "The 20-ledger waiting period has not finished.",
  "12": "Payouts are paused. Two signers must authorize unpause first.",
  "13": "This payout exceeds the rolling 24-hour cap at the current vault balance.",
  "14": "The vault has insufficient funds.",
  "15": "This control proposal is stale. Create a new proposal.",
  "16": "The vault is already in that state.",
  "18": "Spending history is unavailable. Execution is blocked until it is restored.",
  "19": "No partner assignment exists for this disaster reference.",
  "20": "The disaster reference or partner wallets are invalid.",
  "21": "This authenticated wallet is not an assigned partner.",
  "22": "This wallet has already accepted the assignment.",
  "23": "Both distinct partner wallets must accept before a release can be proposed.",
  "24": "A release proposal already locks this disaster's partners and amount.",
  "25": "This disaster reference has already been released.",
  "26": "This action is not supported by the v4 pair-payout contract.",
};

export function disasterError(message: string): string {
  const code = message.match(/Error\(Contract,\s*#(\d+)\)/)?.[1];
  return (code && DISASTER_ERRORS[code]) || "Transaction could not be confirmed. Refresh the proposal before retrying.";
}
