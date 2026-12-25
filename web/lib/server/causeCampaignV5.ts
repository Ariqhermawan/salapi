import "server-only";

import { parseCauseV5Campaign, type CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { isLocalPreview } from "@/lib/local-preview";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { usdcLineState } from "@/lib/server/causeUsdcLines";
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
};

export const CAUSE_V5_UNAVAILABLE = "Cause v5 is not available.";
/** The contract's `salapi` and `vault`, which each receive 1% and must differ: two Salapi wallets (Ariq, 24 December 2026: 2%
 *  to Salapi, no Disaster Vault). Both are accounts: unlike a vault contract, each needs its own USDC trustline. */
const FEE_WALLETS = ["GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT", "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA"] as const;
const MAX_U64 = (1n << 64n) - 1n;

/** The deployment's immutable facts, checked once a minute per instance: its version, token, fee wallets and permit key. */
const verifiedRead = memoizeSuccessByKey(async (contractId: string): Promise<VerifiedCauseV5> => {
  const deployment = causeDeployment("v5");
  if (!deployment || deployment.contractId !== contractId) throw new Error(CAUSE_V5_UNAVAILABLE);
  const [version, config] = await Promise.all([readContract(contractId, "version"), readContract(contractId, "config")]);
  if (version !== deployment.version || !Array.isArray(config) || config.length !== 4) throw new Error("Cause v5 deployment is invalid.");
  const [token, vault, salapi, attestor] = config as unknown[];
  if (token !== deployment.tokenSac || salapi !== FEE_WALLETS[0] || vault !== FEE_WALLETS[1]
    || !(attestor instanceof Uint8Array) || attestor.length !== 32 || attestor.every(byte => byte === 0))
    throw new Error("Cause v5 deployment is invalid.");
  return { contractId, attestor: Buffer.from(attestor).toString("hex") };
}, 60_000);

/** The pinned contract; throws while the switch is off, before anything is read. */
function pinnedCauseV5(): string {
  const contractId = causeDeployment("v5")?.contractId;
  if (isLocalPreview || causeV5Phase() === "off" || !contractId) throw new Error(CAUSE_V5_UNAVAILABLE);
  return contractId;
}

/** The pinned deployment once its facts match the registry; throws while the switch is off or when it cannot be read. */
export async function verifiedCauseV5(): Promise<VerifiedCauseV5> {
  return verifiedRead(pinnedCauseV5());
}

/** Whether both Salapi fee wallets can take USDC now. The contract pays both in the same call, so one that cannot refuses the
 *  whole withdrawal, refund or tip, with a code it also uses for something else. Throws when Horizon cannot be read. */
export async function causeV5FeeWalletsReady(): Promise<boolean> {
  const ready = (await Promise.all(FEE_WALLETS.map(usdcLineState))).every(state => state === "ok");
  if (!ready) console.error("[cause-v5]", "A Salapi fee wallet cannot take USDC.");
  return ready;
}

/** One cause, or null when Stellar answered with a record this app does not accept. Throws when it could not be read. */
export async function readCauseV5(id: bigint): Promise<{ contractId: string; campaign: CauseV5Campaign } | null> {
  if (id < 1n || id > MAX_U64) return null;
  const contractId = pinnedCauseV5();
  // Read beside the deployment's check, not after it (as checkedCauseV2Campaign), and used only once that check passes.
  const [, raw] = await Promise.all([verifiedRead(contractId), readContract(contractId, "campaign", [sc.u64(id)])]);
  let campaign: CauseV5Campaign;
  try { campaign = parseCauseV5Campaign(raw); } catch { return null; }
  return campaign.id === id && campaign.token === causeDeployment("v5")?.tokenSac ? { contractId, campaign } : null;
}
