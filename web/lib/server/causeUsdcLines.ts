import "server-only";

import { Address, rpc, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import {
  CAUSE_USDC_LINE_MESSAGES, type CauseUsdcLineMessage, type CauseUsdcLineReason, type CauseUsdcRecipient,
} from "@/lib/cause-usdc-lines";
import type { CauseDeployment } from "@/lib/server/causeDeployments";
import { memoizeSuccessByKey } from "@/lib/server/memoize-success";
import { RPC_URL } from "@/lib/server/stellar";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";

/*
 * USDC trustline pre-checks for the USDC cause deployment (DESIGN.md §1.5, PR-09). A transfer to a `G…` account with
 * no USDC trustline traps with SAC #13 and a frozen one with #11; inside the cause contract those codes collide with its
 * own errors (#13 is BelowThreshold), so they are never decoded after the fact. Instead every recipient of a payout is
 * read on Horizon before anything is prepared or signed, and a missing line gets its own sentence, so no transaction
 * traps. Contracts (`C…`, the vault) need no trustline. Only USDC deployments are checked: Cause v2 (XLM) pays native
 * XLM, which needs none, so its release and refund are exactly as before.
 */

export type UsdcLineState = "ok" | "no_account" | "no_trustline" | "unauthorized";

/** One account's Circle USDC line on Horizon: 404 is `no_account` (it never existed on chain, [C26]). Throws when unreadable. */
export async function usdcLineState(address: string): Promise<UsdcLineState> {
  const account = await readTestnetAccount(address);
  if (!account) return "no_account";
  const line = testnetUsdcBalance(account);
  return !line.trustline ? "no_trustline" : line.authorized ? "ok" : "unauthorized";
}

export type CauseUsdcLineRefusal = { ok: false; code: "usdc_recipient"; asset: "USDC"; who: CauseUsdcRecipient;
  reason: CauseUsdcLineReason; error: CauseUsdcLineMessage };

function refusal(who: CauseUsdcRecipient, reason: CauseUsdcLineReason): CauseUsdcLineRefusal {
  return { ok: false, code: "usdc_recipient", asset: "USDC", who, reason, error: CAUSE_USDC_LINE_MESSAGES[who][reason] };
}

/** A failed pre-check as an Error the actions' `fail()` passes on: its message is the typed sentence (4 locales). */
export class CauseUsdcLineError extends Error {
  readonly refusal: CauseUsdcLineRefusal;
  constructor(value: CauseUsdcLineRefusal) { super(value.error); this.refusal = value; }
}

/**
 * The Salapi 1% fee receiver of a cause contract. Cause v2 has no `salapi()` getter, so it is read from the contract's
 * instance storage (`DataKey::Salapi`), the way scripts/verify-usdc-deployments.mts reads it back. Immutable.
 */
async function readSalapiReceiver(contractId: string): Promise<string> {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contractId).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));
  const response = await new rpc.Server(RPC_URL, { timeout: 4_000 }).getLedgerEntries(key);
  const entry = response.entries[0];
  if (!entry || entry.val.type !== "contractData" || entry.val.contractData.val.type !== "scvContractInstance")
    throw new Error("The cause contract could not be read.");
  for (const item of entry.val.contractData.val.instance.storage ?? []) {
    const name = scValToNative(item.key);
    if (Array.isArray(name) && name.length === 1 && name[0] === "Salapi") {
      const value = scValToNative(item.val);
      if (typeof value === "string" && StrKey.isValidEd25519PublicKey(value)) return value;
    }
  }
  throw new Error("The cause contract's fee receiver could not be read.");
}

/**
 * The fee receiver's line, kept for 10 minutes once it reads authorized (DESIGN PR-09 "cached 10 min"). A receiver
 * without an authorized line is never kept, so the next claim reads it again; a failure is never kept either.
 */
const salapiReceiverReady = memoizeSuccessByKey(async (contractId: string) => {
  const receiver = await readSalapiReceiver(contractId);
  const state = await usdcLineState(receiver);
  if (state !== "ok") throw new CauseUsdcLineError(refusal("salapi", state === "unauthorized" ? "unauthorized" : "no_trustline"));
  return receiver;
}, 10 * 60_000);

async function lineRefusal(who: CauseUsdcRecipient, address: string): Promise<CauseUsdcLineRefusal | null> {
  let state: UsdcLineState;
  try { state = await usdcLineState(address); }
  catch { return refusal(who, "unavailable"); }
  if (state === "ok") return null;
  return refusal(who, state === "unauthorized" ? "unauthorized" : "no_trustline");
}

/**
 * Release pays the stage's net to the beneficiary, the organizer fee to the creator, 1% to the Salapi receiver and 1%
 * to the vault (a contract). Each `G…` recipient with something to receive must hold an authorized USDC line first.
 * Null when the claim can go ahead, or for an XLM deployment (nothing to check).
 */
export async function causeReleaseLineRefusal(deployment: CauseDeployment, contractId: string, campaign: CauseV2Campaign,
  stageIndex: number): Promise<CauseUsdcLineRefusal | null> {
  if (deployment.asset !== "USDC") return null;
  const stage = campaign.stages[stageIndex];
  if (!stage) return null;
  const checked = new Set<string>();
  if (BigInt(stage.funded) > 0n) {
    const beneficiary = await lineRefusal("beneficiary", campaign.config.beneficiary);
    if (beneficiary) return beneficiary;
    checked.add(campaign.config.beneficiary);
  }
  // The organizer fee goes to the creator; when the creator is the beneficiary, that line was just read. The K14
  // contract (version 3) pays it later, through claim_fee (causeClaimFeeLineRefusal).
  if (BigInt(stage.organizerFee) > 0n && deployment.version !== 3 && !checked.has(campaign.config.creator)) {
    const organizer = await lineRefusal("organizer", campaign.config.creator);
    if (organizer) return organizer;
  }
  if (BigInt(stage.salapiFee) > 0n) {
    try { await salapiReceiverReady(contractId); }
    catch (error) { return error instanceof CauseUsdcLineError ? error.refusal : refusal("salapi", "unavailable"); }
  }
  return null;
}

/** K14 claim_fee pays the stage's organizer fee to the creator: their USDC line must be authorized. Null for XLM. */
export async function causeClaimFeeLineRefusal(deployment: CauseDeployment, campaign: CauseV2Campaign): Promise<CauseUsdcLineRefusal | null> {
  return deployment.asset === "USDC" ? lineRefusal("organizer", campaign.config.creator) : null;
}

/** Refund pays the donor back: their own USDC line must be authorized. Null for an XLM deployment. */
export async function causeRefundLineRefusal(deployment: CauseDeployment, donor: string): Promise<CauseUsdcLineRefusal | null> {
  return deployment.asset === "USDC" ? lineRefusal("donor", donor) : null;
}

/**
 * Manage's early warning (not a block): whether the creator or the beneficiary of a USDC cause cannot receive USDC yet
 * (no account, no line, or a frozen line). Null when both can, when it could not be read, or for an XLM cause.
 */
export async function causePayoutLineWarning(deployment: CauseDeployment, campaign: CauseV2Campaign): Promise<boolean> {
  if (deployment.asset !== "USDC") return false;
  try {
    const wallets = [...new Set([campaign.config.beneficiary, campaign.config.creator])];
    const states = await Promise.all(wallets.map(usdcLineState));
    return states.some(state => state !== "ok");
  } catch { return false; }
}
