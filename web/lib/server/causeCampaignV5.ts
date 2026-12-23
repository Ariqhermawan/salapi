import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import { parseCauseV5Campaign, type CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { isLocalPreview } from "@/lib/local-preview";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { memoizeSuccessByKey } from "@/lib/server/memoize-success";
import { readContract, sc } from "@/lib/server/stellar";

/*
 * Reads the pinned Cause v5 deployment. Every function here answers "not available" while SALAPI_CAUSE_V5 is `off`,
 * before it reads anything on Stellar, so no page or route has to ask the switch again.
 */

export type VerifiedCauseV5 = {
  contractId: string;
  /** The key the contract checks create and withdraw permits against, 32 raw bytes in hex. */
  attestor: string;
  /** The two accounts that each receive 1%, both Salapi's: the contract's `salapi` and its `vault`. */
  feeWallets: readonly [string, string];
};

const UNAVAILABLE = "Cause v5 is not available.";
/** The contract's `vault` (Ariq, 24 December 2026: 2% to Salapi, no Disaster Vault). It must differ from `salapi`, so it is
 *  a second Salapi wallet, and an account: unlike a vault contract it needs its own USDC trustline. */
export const CAUSE_V5_SECOND_FEE_WALLET = "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA";
const MAX_U64 = (1n << 64n) - 1n;

/** The deployment's immutable facts, checked once a minute per instance: its version, token, fee wallets and permit key. */
const verifiedRead = memoizeSuccessByKey(async (contractId: string): Promise<VerifiedCauseV5> => {
  const deployment = causeDeployment("v5");
  if (!deployment || deployment.contractId !== contractId) throw new Error(UNAVAILABLE);
  const [version, config] = await Promise.all([readContract(contractId, "version"), readContract(contractId, "config")]);
  if (version !== deployment.version || !Array.isArray(config) || config.length !== 4) throw new Error("Cause v5 deployment is invalid.");
  const [token, vault, salapi, attestor] = config as unknown[];
  if (token !== deployment.tokenSac || vault !== CAUSE_V5_SECOND_FEE_WALLET
    || typeof salapi !== "string" || !StrKey.isValidEd25519PublicKey(salapi)
    || !(attestor instanceof Uint8Array) || attestor.length !== 32 || attestor.every(byte => byte === 0))
    throw new Error("Cause v5 deployment is invalid.");
  return { contractId, attestor: Buffer.from(attestor).toString("hex"), feeWallets: [salapi, vault] };
}, 60_000);

/** The pinned deployment once its facts match the registry; throws while the switch is off or when it cannot be read. */
export async function verifiedCauseV5(): Promise<VerifiedCauseV5> {
  const contractId = causeDeployment("v5")?.contractId;
  if (isLocalPreview || causeV5Phase() === "off" || !contractId) throw new Error(UNAVAILABLE);
  return verifiedRead(contractId);
}

/** One cause, or null when Stellar answered with a record this app does not accept. Throws when it could not be read. */
export async function readCauseV5(id: bigint): Promise<{ contractId: string; campaign: CauseV5Campaign } | null> {
  if (id < 1n || id > MAX_U64) return null;
  const { contractId } = await verifiedCauseV5();
  const raw = await readContract(contractId, "campaign", [sc.u64(id)]);
  let campaign: CauseV5Campaign;
  try { campaign = parseCauseV5Campaign(raw); } catch { return null; }
  return campaign.id === id && campaign.token === causeDeployment("v5")?.tokenSac ? { contractId, campaign } : null;
}
