/**
 * A stand-in for lib/server/causeDeployments.ts in tests that run a transpiled module with stubbed imports. It pins
 * only the ids given (v1 and/or v2, as Cause v1 and Cause v2 XLM; v3 and v5 as the USDC causes only when given) and reads the rollout as `off`,
 * which is the registry's behaviour today. The real registry is covered by cause-deployments.test.mts.
 */
type Ids = { v1?: string | null; v2?: string | null; v3?: string | null; v5?: string | null; tokenXlmSac?: string; tokenUsdcSac?: string };

export function causeDeploymentsStub({ v1 = null, v2 = null, v3 = null, v5 = null, tokenXlmSac = "token", tokenUsdcSac = "usdc-token" }: Ids) {
  const entries = [
    v1 ? { key: "v1", contractId: v1, wasm: 1, asset: "XLM", tokenSac: tokenXlmSac, apiNamespace: "cause-campaign-v1",
      draftsTable: "cause_campaign_v1_drafts", opsTable: "cause_campaign_v1_operations", vaultKey: null, attestorEnv: null,
      testnetKycWaiverDefault: false } : null,
    v2 ? { key: "v2", contractId: v2, wasm: 2, asset: "XLM", tokenSac: tokenXlmSac, apiNamespace: "cause-campaign-v2",
      draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations", vaultKey: "legacy-v4",
      attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true } : null,
    v3 ? { key: "v3", contractId: v3, wasm: 2, asset: "USDC", tokenSac: tokenUsdcSac, apiNamespace: "cause-campaign-v3",
      draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations", vaultKey: "usdc-v4",
      attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true } : null,
    v5 ? { key: "v5", contractId: v5, wasm: 5, asset: "USDC", tokenSac: tokenUsdcSac, apiNamespace: "cause-campaign-v5",
      draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations" } : null,
  ].filter(entry => entry !== null);
  const causeDeployment = (key: unknown) => entries.find(entry => entry.key === key) ?? null;
  const causeDeploymentByContract = (id: unknown) => typeof id === "string" && id ? entries.find(entry => entry.contractId === id) ?? null : null;
  return {
    pinnedCauseDeployments: () => [...entries],
    causeDeployment,
    causeDeploymentByContract,
    causeV2DeploymentByContract: (id: unknown) => { const entry = causeDeploymentByContract(id); return entry?.wasm === 2 ? entry : null; },
    pinnedCauseV2ContractIds: () => entries.filter(entry => entry.wasm === 2).map(entry => entry.contractId),
    requireCauseDeployment(key: string) {
      const entry = causeDeployment(key);
      if (!entry) throw new Error(`Cause ${key} is not configured.`);
      return entry;
    },
    currentCauseDeployment() {
      const entry = causeDeployment("v2");
      if (!entry) throw new Error("Cause v2 is not configured.");
      return entry;
    },
    causeDeploymentRole: (deployment: { key: string }) => deployment.key === "v1" ? "archive" : "current",
    causeDeploymentListed: (deployment: { key: string }) => deployment.key !== "v3" && deployment.key !== "v5",
    causeDeploymentListingRole: () => "current",
  };
}

/** lib/server/causeControls.ts with these steps on record, as ["<contract>:<id>", "hold" or "hide"]; null: the table cannot be
 *  read. The rules themselves are in cause-controls.test.mts. */
export const controlsStub = (steps: Array<[key: string, action: "hold" | "hide"]> | null) => ({ listedPage: async (read: Promise<unknown>) => read,
  readCauseControls: async () => {
    if (!steps) throw new Error("The controls are unavailable.");
    return new Map(steps.map(([key, action]) => [key, { held: action === "hold" ? {} : null, hidden: action === "hide" ? {} : null }]));
  },
  causeHeld: async (contractId: string, id: string | bigint) => {
    if (!steps) throw new Error("The controls are unavailable.");
    return steps.some(([key, action]) => action === "hold" && key === `${contractId}:${id}`);
  } });
export const noControls = controlsStub([]);
