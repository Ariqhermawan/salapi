import "server-only";

import { StrKey } from "@stellar/stellar-sdk";
import type { VaultKey } from "@/lib/vault-key";
import { causeActionRouteId, causeV2RouteId, isUsdcCauseRouteKey, type CauseV2RouteId } from "@/lib/cause-deployment";
import { causeV5CreateFor } from "@/lib/server/causeV5Rollout";
import { causeCampaignV1Id, causeCampaignV2Id, CONTRACTS } from "@/lib/server/stellar";
import { usdcForUser, usdcListedPublicly, usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";

/*
 * The cause deployment registry (DESIGN.md §1.2), server-only. An immutable, code-pinned list: no contract id ever
 * comes from the rollout switch, and the only environment value read is the Cause v1 override that
 * causeCampaignV1Id() honored before this registry existed. Readers and writers take a deployment from here, never
 * "the one" Cause v2 id.
 *
 * - `v1`: CBXK… (XLM, WASM version 1).
 * - `v2`: CABBME… (XLM, WASM version 2). `v2-N` means this contract forever (saved causes, reports, proof URIs).
 * - `v3`: the USDC Cause v2 deployment CAJB74… (WASM version 2; "v3" is a route and API generation only), pinned by
 *   PR-06 after its read-back passed. Pinned means addressable by link; whether it is listed, and whether new causes
 *   and gifts go to it, is the rollout switch's choice below (all off while SALAPI_USDC_ROLLOUT is unset).
 * - `v4`: Cause v3 · USDC CAMC4N… (K14, 20 Dec 2026): the Cause v2 ABI (`wasm` 2) with the organizer fee claimed apart,
 *   `version()` 3. Listed, current and paired with the USDC vault exactly like `v3`; both are "the USDC causes".
 * - `v5`: Cause v5 · USDC CD6VO6… (withdraw anytime, 24 Dec 2026), `wasm` 5: its own ABI, read by
 *   lib/server/causeCampaignV5.ts only. Its switch is SALAPI_CAUSE_V5 (lib/server/causeV5Rollout.ts), not the rollout
 *   above: that switch alone sends new causes to it and lists it (lib/server/causeV5Catalog.ts causeV5Listing).
 */

export type CauseDeploymentKey = "v1" | "v2" | "v3" | "v4" | "v5";
export type CauseDeploymentRole = "current" | "archive";

export type CauseDeployment = Readonly<{
  /** Route prefix, saved/report id prefix and API namespace suffix. */
  key: CauseDeploymentKey;
  /** A CONTRACTS.* constant; null = not pinned yet (unreachable). */
  contractId: string | null;
  /** The ABI family the readers and actions speak: 1 = Cause v1, 2 = Cause v2 (and its fee-claim descendant), 5 = Cause v5. */
  wasm: 1 | 2 | 5;
  /** The expected `version()`. */
  version: 1 | 2 | 3 | 5;
  asset: "XLM" | "USDC";
  /** CONTRACTS.tokenXlmSac or CONTRACTS.tokenUsdcSac. */
  tokenSac: string;
  apiNamespace: "cause-campaign-v1" | "cause-campaign-v2" | "cause-campaign-v3" | "cause-campaign-v4" | "cause-campaign-v5";
  draftsTable: "cause_campaign_v1_drafts" | "cause_campaign_v2_drafts";
  opsTable: "cause_campaign_v1_operations" | "cause_campaign_v2_operations";
  /** The vault its 1% fee funds (Cause v2 has no vault() getter, so the pairing is pinned here). */
  vaultKey: VaultKey | null;
  /** The server-only seed that signs its KYC pass and Testnet waiver records. */
  attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET" | "CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET" | null;
  /** CAUSE_V2_TESTNET_KYC_WAIVER defaults on only for a deployment that sets this. */
  testnetKycWaiverDefault: boolean;
}>;

export const CAUSE_DEPLOYMENT_KEYS: readonly CauseDeploymentKey[] = ["v1", "v2", "v3", "v4", "v5"];

/** Every entry, pinned or not. Built per call so the Cause v1 override is read the way causeCampaignV1Id() reads it. */
function causeDeploymentEntries(): readonly CauseDeployment[] {
  return [
    { key: "v1", contractId: causeCampaignV1Id(), wasm: 1, version: 1, asset: "XLM", tokenSac: CONTRACTS.tokenXlmSac,
      apiNamespace: "cause-campaign-v1", draftsTable: "cause_campaign_v1_drafts", opsTable: "cause_campaign_v1_operations",
      vaultKey: null, attestorEnv: null, testnetKycWaiverDefault: false },
    { key: "v2", contractId: causeCampaignV2Id(), wasm: 2, version: 2, asset: "XLM", tokenSac: CONTRACTS.tokenXlmSac,
      apiNamespace: "cause-campaign-v2", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
      vaultKey: "legacy-v4", attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true },
    // The owner chose to reuse the Cause v2 attestor key for it (the USDC contract's constructor pins the same public
    // key), so its records are signed by the same seed. Its 1% fee funds the USDC vault (`usdc-v4`), never CB76.
    { key: "v3", contractId: CONTRACTS.causeCampaignV3Usdc, wasm: 2, version: 2, asset: "USDC", tokenSac: CONTRACTS.tokenUsdcSac,
      apiNamespace: "cause-campaign-v3", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
      vaultKey: "usdc-v4", attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true },
    // K14: the same token, vault, fee receiver and attestor as v3 (owner choice, 20 Dec 2026), so it shares v3's tables,
    // seed and vault; only the organizer fee waits for claim_fee.
    { key: "v4", contractId: CONTRACTS.causeCampaignV4Usdc, wasm: 2, version: 3, asset: "USDC", tokenSac: CONTRACTS.tokenUsdcSac,
      apiNamespace: "cause-campaign-v4", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
      vaultKey: "usdc-v4", attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true },
    // Cause v5: the same token, with its own ABI and its own permit key: Production never held a working seed for the key
    // v2 to v4 pin, and v5 cannot launch or pay out without one. It funds no vault: both of its 1% parts go to Salapi
    // (Ariq, 24 Dec 2026).
    { key: "v5", contractId: CONTRACTS.causeCampaignV5Usdc, wasm: 5, version: 5, asset: "USDC", tokenSac: CONTRACTS.tokenUsdcSac,
      apiNamespace: "cause-campaign-v5", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
      vaultKey: null, attestorEnv: "CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET", testnetKycWaiverDefault: true },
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

/** A pinned Cause v2-WASM deployment (v2, v3 or v4) by contract id: the ones the Cause v2 actions and tables serve. */
export function causeV2DeploymentByContract(contractId: unknown): CauseDeployment | null {
  const deployment = causeDeploymentByContract(contractId);
  return deployment?.wasm === 2 ? deployment : null;
}

/** The contract ids of every pinned Cause v2-WASM deployment, for lookups by saved transaction hash [C1]. */
export function pinnedCauseV2ContractIds(): string[] {
  return pinnedCauseDeployments().flatMap(entry => entry.wasm === 2 && entry.contractId ? [entry.contractId] : []);
}

/**
 * Where this user's new causes are created. v4 (K14), else v3, only when usdcForUser(userId) and it is pinned. In `default` an
 * unpinned v3 fails closed ("Causes are temporarily unavailable."); there is never a silent fallback to XLM for new
 * writes then.
 *
 * Deliberate deviation from DESIGN §1.2 ("pinned and verified"): this stays synchronous and treats pinned as verified,
 * because PR-06 pins only an id that passed its read-back (DESIGN R1). The caller verifies the deployment
 * (verifiedCauseDeployment) before it writes, so a v3 that later fails verification fails closed for that user, in
 * `preview` as in `default`, and never falls back to XLM. PR-08 and PR-09 keep that rule when they start calling this.
 *
 * Cause v5 comes first for whoever its own switch lets create there (causeV5CreateFor: nobody while it is off).
 */
export function currentCauseDeployment(userId: string | null): CauseDeployment {
  if (causeV5CreateFor(userId)) return requireCauseDeployment("v5");
  if (usdcForUser(userId)) {
    // K14 (20 Dec 2026): new causes go to the split-claims contract (route prefix v4); v3 keeps its causes and gifts.
    const usdc = causeDeployment("v4") ?? causeDeployment("v3");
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
 * only the preview owners, never the public. While the phase is `off` every Cause v2 cause is `current` for everyone
 * (the donate route asks at render, PR-05). `phase` is the switch unless the dev/CI E2E harness passes one [C21].
 */
export function causeDeploymentRole(deployment: CauseDeployment, userId: string | null,
  phase: UsdcRolloutPhase = usdcRolloutPhase()): CauseDeploymentRole {
  if (deployment.key === "v1") return "archive";
  if (isUsdcCauseRouteKey(deployment.key)) return "current";
  return usdcForUser(userId, phase) && (phase === "default" || causeDeployment("v3") !== null) ? "archive" : "current";
}

/** [C8] Whether public lists show this deployment. Phase only, never per user: v3 is listed only in `default`. Always
 *  false for Cause v5: public lists take it from its own reader and switch (causeV5Catalog.ts causeV5Listing). */
export function causeDeploymentListed(deployment: Pick<CauseDeployment, "key">, phase: UsdcRolloutPhase = usdcRolloutPhase()): boolean {
  if (deployment.key === "v5") return false;
  return !isUsdcCauseRouteKey(deployment.key) || usdcListedPublicly(phase);
}

/**
 * [C8] The section a public catalog page belongs to, by phase only (never per user), so one CDN copy serves everyone.
 * `current` is the main list (Home keeps only it); `archive` is "Earlier causes · Testnet XLM". While the USDC
 * catalog is not listed, Cause v1 and v2 stay one main list exactly as today; in `default` v3 is the main list and v1
 * and v2 are the earlier causes. Unrelated to causeDeploymentRole, which decides where new money may go.
 */
export function causeDeploymentListingRole(deployment: Pick<CauseDeployment, "key">,
  phase: UsdcRolloutPhase = usdcRolloutPhase()): CauseDeploymentRole {
  return isUsdcCauseRouteKey(deployment.key) || !usdcListedPublicly(phase) ? "current" : "archive";
}

/** A pinned deployment that must exist, e.g. Cause v2 for a bare campaign id [C2]; throws "Cause vN is not configured." */
export function requireCauseDeployment(key: CauseDeploymentKey): CauseDeployment {
  const deployment = causeDeployment(key);
  if (!deployment) throw new Error(`Cause ${key} is not configured.`);
  return deployment;
}

/** A pinned Cause v2-WASM deployment and campaign for a prefixed route id (`v2-N`, `v3-N`); null for a bare or Cause v1
 *  id, a malformed one, or a deployment that is not pinned. Pages call this after the dev/CI harness check [C21]. */
export function causeV2Route(value: unknown): (CauseV2RouteId & { deployment: CauseDeployment }) | null {
  const route = causeV2RouteId(value);
  const deployment = route ? causeDeployment(route.key) : null;
  return route && deployment?.wasm === 2 ? { ...route, deployment } : null;
}

/**
 * [C2] The deployment and campaign a Cause v2 server action names: the full route id (`v2-5`, `v3-5`), or for one grace
 * release a bare id as Cause v2. Never "current". An invalid id is refused; an unpinned deployment throws
 * "Cause vN is not configured.".
 */
export function causeActionDeployment(value: unknown): CauseV2RouteId & { deployment: CauseDeployment } {
  const route = causeActionRouteId(value);
  if (!route) throw new Error("Invalid cause ID.");
  return { ...route, deployment: requireCauseDeployment(route.key) };
}

/** What reaches Salapi's own fee wallets of a donation, in basis points, by contract: both 1% parts of Cause v5, and one of the
 *  two of the causes before it, whose other part funds their vault. It is paid when the organizer withdraws. */
export const salapiFeeBps = (): ReadonlyMap<string, number> => new Map(causeDeploymentEntries().flatMap(({ contractId, wasm }) => contractId ? [[contractId, wasm === 5 ? 200 : 100] as const] : []));
