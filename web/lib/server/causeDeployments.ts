import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import type { VaultKey } from "@/lib/vault-key";
import { causeCampaignV1Id, causeCampaignV2Id, CONTRACTS } from "@/lib/server/stellar";
import { usdcForUser, usdcListedPublicly, usdcRolloutPhase } from "@/lib/server/usdcRollout";

/*
 * The cause deployment registry (DESIGN.md §1.2), server-only. An immutable, code-pinned list: no contract id ever
 * comes from the rollout switch, and the only environment value read is the Cause v1 override that
 * causeCampaignV1Id() honored before this registry existed. Readers and writers take a deployment from here, never
 * "the one" Cause v2 id.
 *
 * - `v1`: CBXK… (XLM, WASM version 1).
 * - `v2`: CABBME… (XLM, WASM version 2). `v2-N` means this contract forever (saved causes, reports, proof URIs).
 * - `v3`: the USDC Cause v2 deployment (WASM version 2; "v3" is a route and API generation only). Not pinned until
 *   PR-06, so it is unreachable: every lookup below returns only pinned deployments.
 */

export type CauseDeploymentKey = "v1" | "v2" | "v3";
export type CauseDeploymentRole = "current" | "archive";

export type CauseDeployment = Readonly<{
  /** Route prefix, saved/report id prefix and API namespace suffix. */
  key: CauseDeploymentKey;
  /** A CONTRACTS.* constant; null = not pinned yet (unreachable). */
  contractId: string | null;
  /** The expected `version()`. */
  wasm: 1 | 2;
  asset: "XLM" | "USDC";
  /** CONTRACTS.tokenXlmSac or CONTRACTS.tokenUsdcSac. */
  tokenSac: string;
  apiNamespace: "cause-campaign-v1" | "cause-campaign-v2" | "cause-campaign-v3";
  draftsTable: "cause_campaign_v1_drafts" | "cause_campaign_v2_drafts";
  opsTable: "cause_campaign_v1_operations" | "cause_campaign_v2_operations";
  /** The vault its 1% fee funds (Cause v2 has no vault() getter, so the pairing is pinned here). */
  vaultKey: VaultKey | null;
  /** The server-only seed that signs its KYC pass and Testnet waiver records. */
  attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET" | "CAUSE_CAMPAIGN_V3_ATTESTOR_SECRET" | null;
  /** CAUSE_V2_TESTNET_KYC_WAIVER defaults on only for a deployment that sets this. */
  testnetKycWaiverDefault: boolean;
}>;

export const CAUSE_DEPLOYMENT_KEYS: readonly CauseDeploymentKey[] = ["v1", "v2", "v3"];

/** Every entry, pinned or not. Built per call so the Cause v1 override is read the way causeCampaignV1Id() reads it. */
function causeDeploymentEntries(): readonly CauseDeployment[] {
  return [
    { key: "v1", contractId: causeCampaignV1Id(), wasm: 1, asset: "XLM", tokenSac: CONTRACTS.tokenXlmSac,
      apiNamespace: "cause-campaign-v1", draftsTable: "cause_campaign_v1_drafts", opsTable: "cause_campaign_v1_operations",
      vaultKey: null, attestorEnv: null, testnetKycWaiverDefault: false },
    { key: "v2", contractId: causeCampaignV2Id(), wasm: 2, asset: "XLM", tokenSac: CONTRACTS.tokenXlmSac,
      apiNamespace: "cause-campaign-v2", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
      vaultKey: "legacy-v4", attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true },
    // PR-06 pins CONTRACTS.causeCampaignV3Usdc here. The owner chose to reuse the Cause v2 attestor key for it
    // (the USDC contract's constructor pins the same public key), so its records are signed by the same seed.
    { key: "v3", contractId: null, wasm: 2, asset: "USDC", tokenSac: CONTRACTS.tokenUsdcSac,
      apiNamespace: "cause-campaign-v3", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
      vaultKey: "usdc-v4", attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true },
  ];
}

/** The pinned deployments only: a valid contract id that no other entry uses. */
export function pinnedCauseDeployments(): CauseDeployment[] {
  const entries = causeDeploymentEntries();
  return entries.filter(entry => typeof entry.contractId === "string" && StrKey.isValidContract(entry.contractId)
    && entries.every(other => other === entry || other.contractId !== entry.contractId));
}

/** A pinned deployment by route key, or null (unknown key, or not pinned yet). */
export function causeDeployment(key: unknown): CauseDeployment | null {
  return pinnedCauseDeployments().find(entry => entry.key === key) ?? null;
}

/** A pinned deployment by contract id, or null. Confirm and reconcile resolve saved data through this [C1]. */
export function causeDeploymentByContract(contractId: unknown): CauseDeployment | null {
  if (typeof contractId !== "string" || !contractId) return null;
  return pinnedCauseDeployments().find(entry => entry.contractId === contractId) ?? null;
}

/** A pinned Cause v2-WASM deployment (v2 or v3) by contract id: the ones the Cause v2 actions and tables serve. */
export function causeV2DeploymentByContract(contractId: unknown): CauseDeployment | null {
  const deployment = causeDeploymentByContract(contractId);
  return deployment?.wasm === 2 ? deployment : null;
}

/** The contract ids of every pinned Cause v2-WASM deployment, for lookups by saved transaction hash [C1]. */
export function pinnedCauseV2ContractIds(): string[] {
  return pinnedCauseDeployments().flatMap(entry => entry.wasm === 2 && entry.contractId ? [entry.contractId] : []);
}

/**
 * Where this user's new causes are created. v3 only when usdcForUser(userId) and v3 is pinned. In `default` an
 * unpinned v3 fails closed ("Causes are temporarily unavailable."); there is never a silent fallback to XLM for new
 * writes then.
 *
 * Deliberate deviation from DESIGN §1.2 ("pinned and verified"): this stays synchronous and treats pinned as verified,
 * because PR-06 pins only an id that passed its read-back (DESIGN R1). The caller verifies the deployment
 * (verifiedCauseDeployment) before it writes, so a v3 that later fails verification fails closed for that user, in
 * `preview` as in `default`, and never falls back to XLM. PR-08 and PR-09 keep that rule when they start calling this.
 */
export function currentCauseDeployment(userId: string | null): CauseDeployment {
  if (usdcForUser(userId)) {
    const usdc = causeDeployment("v3");
    if (usdc) return usdc;
    if (usdcRolloutPhase() === "default") throw new Error("Causes are temporarily unavailable.");
  }
  return requireCauseDeployment("v2");
}

/**
 * Whether new money (donate, create, edit goal, edit cause) may go to this deployment for this user. v1 closed for
 * new causes and gifts before this registry; v3 is always current (a gift follows the cause, [C10]); v2 becomes an
 * archive once this user's current deployment is v3. Archives keep refund, release, rate, proof, updates and the
 * settings that move no money [C24]. As in currentCauseDeployment, a pinned v3 stands for a verified one: while it
 * fails verification in `preview`, an owner's v2 causes stay archived (and creating on v3 fails closed). That reaches
 * only the preview owners, never the public, and nothing calls this while the phase is `off`.
 */
export function causeDeploymentRole(deployment: CauseDeployment, userId: string | null): CauseDeploymentRole {
  if (deployment.key === "v1") return "archive";
  if (deployment.key === "v3") return "current";
  return usdcForUser(userId) && (usdcRolloutPhase() === "default" || causeDeployment("v3") !== null) ? "archive" : "current";
}

/** [C8] Whether public lists show this deployment. Phase only, never per user: v3 is listed only in `default`. */
export function causeDeploymentListed(deployment: CauseDeployment): boolean {
  return deployment.key !== "v3" || usdcListedPublicly();
}

/** A pinned deployment that must exist, e.g. Cause v2 for a bare campaign id [C2]; throws "Cause vN is not configured." */
export function requireCauseDeployment(key: CauseDeploymentKey): CauseDeployment {
  const deployment = causeDeployment(key);
  if (!deployment) throw new Error(`Cause ${key} is not configured.`);
  return deployment;
}
