import test from "node:test";
import assert from "node:assert/strict";
import { memoizeSuccessByKey } from "../lib/server/memoize-success.ts";
import { IDS, loadRegistry, source, strict, type Registry } from "./usdc-registry-fixture.mts";
import { appRequire } from "./app-require.ts";

// DESIGN.md §1.2 / PR-04: the cause and vault registries, the rollout switch, and the one keyed deployment check.
// The fixture loads the registry with no USDC id unless a test pins one (PR-06 pinned them in code: usdc-pins.test.mts),
// so these tests cover an unpinned USDC entry (unreachable) as well as a pinned one.

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const keys = (list: Array<{ key: string }>) => Array.from(list, entry => entry.key);

test("lookup: only pinned deployments resolve, by key or contract id, with their pinned facts", () => {
  const { causes } = loadRegistry();
  const v1 = causes.causeDeployment("v1"), v2 = causes.causeDeployment("v2");
  assert.equal(v1?.contractId, IDS.v1);
  assert.equal(v1?.wasm, 1);
  assert.equal(v1?.draftsTable, "cause_campaign_v1_drafts");
  assert.equal(v2?.contractId, IDS.v2);
  assert.equal(v2?.wasm, 2);
  assert.equal(v2?.asset, "XLM");
  assert.equal(v2?.tokenSac, IDS.xlmSac);
  assert.equal(v2?.apiNamespace, "cause-campaign-v2");
  assert.equal(v2?.draftsTable, "cause_campaign_v2_drafts");
  assert.equal(v2?.opsTable, "cause_campaign_v2_operations");
  assert.equal(v2?.vaultKey, "legacy-v4");
  assert.equal(v2?.attestorEnv, "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET");
  assert.equal(v2?.testnetKycWaiverDefault, true);
  assert.equal(causes.causeDeployment("v3"), null, "an unpinned v3 entry is unreachable");
  for (const key of ["v4", "", null, undefined, 2, "V2"]) assert.equal(causes.causeDeployment(key), null, String(key));
  assert.deepEqual(keys(causes.pinnedCauseDeployments()), ["v1", "v2"]);
  assert.equal(causes.causeDeploymentByContract(IDS.v2)?.key, "v2");
  assert.equal(causes.causeDeploymentByContract(IDS.v1)?.key, "v1");
  for (const id of [IDS.v3, IDS.usdcSac, IDS.legacyVault, "", null, 42]) assert.equal(causes.causeDeploymentByContract(id), null, String(id));
  // The Cause v2 actions serve only Cause v2-WASM deployments.
  assert.equal(causes.causeV2DeploymentByContract(IDS.v1), null);
  assert.equal(causes.causeV2DeploymentByContract(IDS.v2)?.key, "v2");
  assert.deepEqual(Array.from(causes.pinnedCauseV2ContractIds()), [IDS.v2]);
  assert.equal(causes.requireCauseDeployment("v2").key, "v2");
  assert.throws(() => causes.requireCauseDeployment("v3"), /Cause v3 is not configured\./);
});

test("an unset or duplicate contract id is never pinned", () => {
  assert.deepEqual(keys(loadRegistry({ v1: null }).causes.pinnedCauseDeployments()), ["v2"]);
  assert.throws(() => loadRegistry({ v2: null }).causes.requireCauseDeployment("v2"), /Cause v2 is not configured\./);
  // A USDC id that another entry already uses resolves neither of them.
  const clash = loadRegistry({ pin: { v3: IDS.v2 } }).causes;
  assert.deepEqual(keys(clash.pinnedCauseDeployments()), ["v1"]);
  assert.equal(clash.causeDeploymentByContract(IDS.v2), null);
  const invalid = loadRegistry({ pin: { v3: "not-a-contract" } }).causes;
  assert.equal(invalid.causeDeployment("v3"), null);
});

function phases(registry: Registry, phase: string | undefined, owners = "") {
  registry.env.SALAPI_USDC_ROLLOUT = phase;
  registry.env.SALAPI_USDC_ROLLOUT_OWNERS = owners;
}

test("roles per phase while v3 is unpinned: Cause v2 stays current; `default` fails closed for new causes", () => {
  const registry = loadRegistry();
  const { causes } = registry;
  const v1 = causes.requireCauseDeployment("v1"), v2 = causes.requireCauseDeployment("v2");
  for (const [phase, owners] of [[undefined, ""], ["off", owner], ["preview", owner], ["unknown", owner]] as const) {
    phases(registry, phase, owners);
    for (const user of [owner, other, null]) {
      assert.equal(causes.currentCauseDeployment(user).key, "v2", `${phase} ${user}`);
      assert.equal(causes.causeDeploymentRole(v2, user), "current", `${phase} ${user}`);
      assert.equal(causes.causeDeploymentRole(v1, user), "archive", "Cause v1 closed for new money before the registry");
    }
    assert.equal(causes.causeDeploymentListed(v2), true);
  }
  // `default` with no USDC deployment pinned: never a silent fallback to XLM for new writes.
  phases(registry, "default");
  assert.throws(() => causes.currentCauseDeployment(owner), /Causes are temporarily unavailable\./);
  assert.throws(() => causes.currentCauseDeployment(null), /Causes are temporarily unavailable\./);
  assert.equal(causes.causeDeploymentRole(v2, owner), "archive");
  assert.equal(causes.causeDeploymentRole(v2, null), "archive");
});

test("roles per phase once v3 is pinned: preview owners only, then everyone; a gift follows the cause", () => {
  const registry = loadRegistry({ pin: { v3: IDS.v3 } });
  const { causes } = registry;
  const v2 = causes.requireCauseDeployment("v2"), v3 = causes.requireCauseDeployment("v3");
  assert.equal(v3.asset, "USDC");
  assert.equal(v3.tokenSac, IDS.usdcSac);
  assert.equal(v3.wasm, 2, "v3 is a route generation; the contract still reports version() 2");
  assert.equal(v3.apiNamespace, "cause-campaign-v3");
  assert.equal(v3.draftsTable, "cause_campaign_v2_drafts");
  assert.equal(v3.vaultKey, "usdc-v4");
  assert.equal(v3.attestorEnv, "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", "the owner chose to reuse the Cause v2 attestor key");
  assert.deepEqual(Array.from(causes.pinnedCauseV2ContractIds()), [IDS.v2, IDS.v3]);

  phases(registry, "off", owner);
  assert.equal(causes.currentCauseDeployment(owner).key, "v2");
  assert.equal(causes.causeDeploymentRole(v2, owner), "current");
  assert.equal(causes.causeDeploymentRole(v3, other), "current", "[C10] a v3 cause keeps taking gifts after a rollback");
  assert.equal(causes.causeDeploymentListed(v3), false, "addressable by link, listed nowhere");

  phases(registry, "preview", ` ${owner} ,, `);
  assert.equal(causes.currentCauseDeployment(owner).key, "v3");
  assert.equal(causes.causeDeploymentRole(v2, owner), "archive");
  assert.equal(causes.currentCauseDeployment(other).key, "v2");
  assert.equal(causes.causeDeploymentRole(v2, other), "current");
  assert.equal(causes.currentCauseDeployment(null).key, "v2", "a guest is never a preview owner");
  assert.equal(causes.causeDeploymentListed(v3), false, "[C8] lists depend on the phase only, never on the viewer");

  phases(registry, "default");
  for (const user of [owner, other, null]) {
    assert.equal(causes.currentCauseDeployment(user).key, "v3");
    assert.equal(causes.causeDeploymentRole(v2, user), "archive");
  }
  assert.equal(causes.causeDeploymentListed(v3), true);
  assert.equal(causes.causeDeploymentListed(v2), true, "v2 stays listed under Earlier causes");
});

test("K14: once the split-claims contract is pinned, new USDC causes go to v4 while v3 causes keep taking gifts", () => {
  const registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "default" } });
  const { causes } = registry;
  const v3 = causes.causeDeployment("v3")!;
  const v4 = causes.causeDeployment("v4")!;
  assert.equal(v4.contractId, IDS.v4);
  assert.equal(v4.version, 3, "its version() is 3: the app compares that, not the ABI family");
  for (const user of ["owner", null]) assert.equal(causes.currentCauseDeployment(user).key, "v4");
  assert.equal(causes.causeDeploymentRole(v3, "owner"), "current", "a v3 cause still takes gifts");
  assert.equal(causes.causeDeploymentRole(v4, "owner"), "current");
  assert.equal(causes.causeDeploymentListed(v4), true);
  // XLM rollout: nothing moves to USDC, v4 included.
  registry.env.SALAPI_USDC_ROLLOUT = "off";
  assert.equal(causes.currentCauseDeployment("owner").key, "v2");
});

test("preview with an empty owners list on production resolves to off; unknown values are off", () => {
  const registry = loadRegistry();
  const { rollout, env } = registry;
  assert.equal(rollout.usdcRolloutPhase(), "off");
  env.VERCEL_ENV = "production";
  for (const owners of [undefined, "", " , ,"]) {
    env.SALAPI_USDC_ROLLOUT = "preview";
    env.SALAPI_USDC_ROLLOUT_OWNERS = owners;
    assert.equal(rollout.usdcRolloutPhase(), "off", JSON.stringify(owners));
    assert.equal(rollout.usdcForUser(owner), false);
  }
  env.SALAPI_USDC_ROLLOUT_OWNERS = owner;
  assert.equal(rollout.usdcRolloutPhase(), "preview");
  assert.equal(rollout.usdcForUser(owner), true);
  assert.equal(rollout.usdcForUser(other), false);
  assert.equal(rollout.usdcListedPublicly(), false);
  env.VERCEL_ENV = "preview";
  env.SALAPI_USDC_ROLLOUT_OWNERS = "";
  assert.equal(rollout.usdcRolloutPhase(), "preview", "outside production an empty list keeps preview, with no owners");
  assert.equal(rollout.usdcForUser(owner), false);
  for (const setting of ["DEFAULT", "on", "true", "1", IDS.v3, " default "]) {
    env.SALAPI_USDC_ROLLOUT = setting;
    assert.equal(rollout.usdcRolloutPhase(), setting.trim() === "default" ? "default" : "off", setting);
  }
});

test("no contract id ever comes from the environment: the switch only selects among pinned ids", () => {
  const registry = loadRegistry();
  Object.assign(registry.env, { SALAPI_USDC_ROLLOUT: "default", SALAPI_USDC_ROLLOUT_OWNERS: IDS.v3,
    CAUSE_CAMPAIGN_V3_CONTRACT: IDS.v3, DISASTER_V4_USDC_CONTRACT: IDS.usdcVault, CAUSE_CAMPAIGN_V2_CONTRACT: IDS.v3 });
  assert.equal(registry.causes.causeDeployment("v3"), null);
  assert.equal(registry.causes.causeDeploymentByContract(IDS.v3), null);
  assert.equal(registry.causes.causeDeployment("v2")?.contractId, IDS.v2);
  assert.equal(registry.vaults.vaultDeployment("usdc-v4"), null);
  for (const path of ["../lib/server/causeDeployments.ts", "../lib/server/vaultDeployments.ts"]) {
    const code = source(path);
    assert.doesNotMatch(code, /process\.env/, `${path} reads no environment value`);
    assert.doesNotMatch(code, /["'`]C[A-Z2-7]{55}["'`]/, `${path} has no contract literal; ids are CONTRACTS.* constants`);
  }
  const rollout = source("../lib/server/usdcRollout.ts");
  assert.deepEqual([...new Set([...rollout.matchAll(/process\.env\.(\w+)/g)].map(match => match[1]))].sort(),
    ["SALAPI_USDC_ROLLOUT", "SALAPI_USDC_ROLLOUT_OWNERS", "VERCEL_ENV"]);
  assert.doesNotMatch(rollout, /CONTRACTS|contractId|from "@\/lib\/server\/(stellar|causeDeployments|vaultDeployments)"/,
    "the rollout switch never reads or names a contract id");
});

test("vault registry: legacy-v4 honors DISASTER_V4_CONTRACT as before, an unpinned usdc-v4 resolves to nothing, a vault key is required", () => {
  const registry = loadRegistry();
  const { vaults } = registry;
  assert.equal(vaults.vaultDeployment("legacy-v4")?.contractId, IDS.legacyVault);
  assert.equal(vaults.vaultDeployment("legacy-v4")?.tokenSac, IDS.xlmSac);
  assert.equal(vaults.vaultDeployment("legacy-v4")?.causeKey, "v2");
  assert.equal(vaults.vaultDeployment("usdc-v4"), null);
  assert.equal(vaults.vaultDeploymentByContract(IDS.legacyVault)?.key, "legacy-v4");
  assert.equal(vaults.vaultDeploymentByContract(IDS.v2), null);
  for (const key of [undefined, null, "", "v4", IDS.legacyVault, "LEGACY-V4"])
    assert.throws(() => vaults.vaultDeploymentForAction(key), /Choose which Disaster Vault to use/, String(key));
  assert.throws(() => vaults.vaultDeploymentForAction("usdc-v4"), /awaiting deployment configuration/);
  assert.equal(vaults.vaultDeploymentForAction("legacy-v4").contractId, IDS.legacyVault);
  for (const phase of ["off", "preview", "default"]) {
    Object.assign(registry.env, { SALAPI_USDC_ROLLOUT: phase, SALAPI_USDC_ROLLOUT_OWNERS: owner });
    assert.equal(vaults.currentVaultKey(owner), "legacy-v4", `${phase}: the USDC vault is not pinned`);
  }
  // CI disables the XLM vault with DISASTER_V4_CONTRACT=not-a-contract (disasterV4Id() then returns null).
  const disabled = loadRegistry({ legacyVault: null }).vaults;
  assert.throws(() => disabled.vaultDeploymentForAction("legacy-v4"), /awaiting deployment configuration/);
  const pinned = loadRegistry({ pin: { usdcVault: IDS.usdcVault } });
  assert.equal(pinned.vaults.vaultDeployment("usdc-v4")?.tokenSac, IDS.usdcSac);
  assert.equal(pinned.vaults.vaultDeployment("usdc-v4")?.causeKey, "v3");
  Object.assign(pinned.env, { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: owner });
  assert.equal(pinned.vaults.currentVaultKey(owner), "usdc-v4");
  assert.equal(pinned.vaults.currentVaultKey(other), "legacy-v4");
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("memoizeSuccessByKey: one shared read per key, kept per key, a failure never kept, bounded", async () => {
  let now = 1_000;
  const reads: string[] = [];
  const gates = new Map<string, ReturnType<typeof deferred<string>>>();
  const read = (key: string) => { reads.push(key); const gate = deferred<string>(); gates.set(key, gate); return gate.promise; };
  const check = memoizeSuccessByKey(read, 60_000, () => now, 3);
  const a1 = check("A"), a2 = check("A"), b = check("B");
  assert.deepEqual(reads, ["A", "B"], "concurrent callers of one key share one read; another key reads on its own");
  gates.get("A")!.resolve("contract-A");
  gates.get("B")!.reject(new Error("RPC down"));
  assert.deepEqual(await Promise.all([a1, a2]), ["contract-A", "contract-A"]);
  await assert.rejects(b, /RPC down/);
  assert.equal(await check("A"), "contract-A");
  void check("B");
  assert.deepEqual(reads, ["A", "B", "B"], "A is kept; B's failure was not");
  gates.get("B")!.resolve("contract-B");
  now += 60_000;
  void check("A");
  assert.deepEqual(reads.slice(3), ["A"], "read again once the key's lifetime is over");
  gates.get("A")!.resolve("contract-A");
  void check("C"); void check("D");
  gates.get("C")!.resolve("C"); gates.get("D")!.resolve("D");
  await Promise.resolve();
  const before = reads.length;
  void check("A");
  assert.equal(reads.length, before + 1, "beyond maxKeys the oldest key is dropped and read again");
  check.reset();
  void check("D");
  assert.equal(reads.at(-1), "D", "reset forgets every key");
});

const UNAVAILABLE = JSON.stringify({ ok: false, error: "Cause v2 is not available." });
/** Not an answer: the page offers to try again instead of saying the cause does not exist. */
const UNREAD = JSON.stringify({ ok: false, error: "Cause v2 is not available.", unread: true });

/** causeCampaignV2.ts with the real registry, real memoizer and a stubbed Stellar read. */
function causeV2Module(registry: Registry, chain: { token?: string; version?: number; attestor?: Uint8Array; campaignToken?: string; campaignError?: string; state?: string; passed?: bigint | null }) {
  const rpc: Array<{ contractId: string; method: string }> = [];
  const api = appRequire({ globals: { process: { env: registry.env } }, stubs: {
    // The campaigns below are already in their parsed shape.
    "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/admin": strict("supabase", {}),
    "@/lib/server/causeV1Drafts": strict("drafts", {}),
    "@/lib/server/causeV2Trending": strict("trending", {}),
    "@/lib/server/causeDeployments": registry.causes,
    "@/lib/server/publicAccountPhoto": { readPublicAccountPhotos: async () => ({ complete: true, photos: new Map() }) },
    "@/lib/server/stellar": strict("stellar", {
      CONTRACTS: { usernameRegistry: "registry" }, causeCampaignV1Id: () => IDS.v1, sc: { u64: (value: bigint) => value, addr: (value: string) => value },
      async readContract(contractId: string, method: string, args: unknown[] = []) {
        rpc.push({ contractId, method });
        if (method === "version") return chain.version ?? 2;
        if (method === "token") return chain.token ?? IDS.xlmSac;
        if (method === "payout_attestation_key") return chain.attestor ?? new Uint8Array(32).fill(7);
        if (method === "clock") return 1_800_000_000n;
        if (method === "campaign" && chain.campaignError) throw new Error(chain.campaignError);
        if (method === "campaign") return { id: String(args[0]), unlisted: false, config: { token: chain.campaignToken ?? IDS.xlmSac, beneficiary: "GPAYOUT" }, ...(chain.state ? { state: chain.state } : {}) };
        if (method === "kyc_passed" && args[0] === "GPAYOUT" && chain.passed !== undefined) return chain.passed;
        throw new Error(`Unexpected read ${method}`);
      },
    }),
  } })<typeof import("../lib/server/causeCampaignV2.ts")>("@/lib/server/causeCampaignV2");
  return { api, rpc };
}

test("the keyed deployment check verifies version, token and attestor per contract and fails closed on a mismatch", async () => {
  const registry = loadRegistry();
  const v2 = registry.causes.requireCauseDeployment("v2");
  const ok = causeV2Module(registry, {});
  assert.equal(await ok.api.verifiedCauseDeployment(v2), IDS.v2);
  assert.equal(await ok.api.verifiedCauseDeployment(v2), IDS.v2);
  assert.equal(ok.rpc.length, 3, "one verification (version, token, attestor) per contract, then kept");
  await assert.rejects(ok.api.verifiedCauseDeployment(null), /Cause v2 is not configured\./);
  await assert.rejects(ok.api.verifiedCauseDeployment(registry.causes.requireCauseDeployment("v1")), /Cause v2 is not configured\./,
    "a Cause v1 (WASM 1) deployment is never verified as Cause v2");

  for (const [label, chain] of [["token", { token: IDS.usdcSac }], ["version", { version: 1 }],
    ["attestor", { attestor: new Uint8Array(32) }]] as const) {
    const bad = causeV2Module(registry, chain);
    await assert.rejects(bad.api.verifiedCauseDeployment(v2), /Cause v2 deployment is invalid\./, label);
    await assert.rejects(bad.api.verifiedCauseDeployment(v2), /Cause v2 deployment is invalid\./, `${label}: a failure is not kept`);
    assert.equal(bad.rpc.length, 6, label);
    assert.equal(JSON.stringify(await bad.api.publicCauseV2Detail("5")), UNREAD);
  }

  // A campaign whose token is not its deployment's token is refused by every reader.
  const wrongToken = causeV2Module(registry, { campaignToken: IDS.usdcSac });
  await assert.rejects(wrongToken.api.readCauseV2Campaign(v2, "5"), /Cause v2 is unavailable\./);
  assert.equal(JSON.stringify(await wrongToken.api.publicCauseV2Detail("5")), UNAVAILABLE);
  // Only Stellar's own "no such cause" is a missing one. A read that got no answer is not, and a link that names no cause is never read.
  for (const [campaignError, answer] of [["HostError: Error(Contract, #1)", UNAVAILABLE], ["fetch failed", UNREAD], ["HostError: Error(Contract, #13)", UNREAD]])
    assert.equal(JSON.stringify(await causeV2Module(registry, { campaignError }).api.publicCauseV2Detail("5")), answer, campaignError);
  const unasked = causeV2Module(registry, { campaignError: "fetch failed" });
  for (const [id, deployment] of [["05", v2], ["x", v2], ["5", null]] as const) assert.equal(JSON.stringify(await unasked.api.publicCauseV2Detail(id, { deployment })), UNAVAILABLE, id);
  assert.deepEqual(unasked.rpc, []);
  // A number no cause has is the caller's; any other contract error passes through as it is.
  for (const [campaignError, told] of [["HostError: Error(Contract, #1)", /^Error: There is no cause with this number\.$/], ["HostError: Error(Contract, #13)", /^Error: HostError: Error\(Contract, #13\)$/]] as const)
    await assert.rejects(causeV2Module(registry, { campaignError }).api.readCauseV2Campaign(v2, "5"), told);
  const detail = await ok.api.publicCauseV2Detail("5");
  assert.equal(detail.ok && detail.contractId, IDS.v2, "the cause-campaign-v2 namespace reads Cause v2");
  await assert.rejects(ok.api.readCauseV2Campaign(null, "5"), /Cause v2 is not configured\./, "no deployment, no read");
  // The payout wallet's identity check: one more read, only for an approved payout, and unknown when Stellar gave no answer.
  for (const [state, passed, known, reads] of [["Approved", 1_800_000_000n, true, 1], ["Approved", null, false, 1], ["Approved", undefined, undefined, 1], ["InReview", null, undefined, 0]] as const) {
    const chain = causeV2Module(registry, { state, passed }), read = await chain.api.publicCauseV2Detail("5");
    assert.deepEqual([read.ok && read.campaign.identityPassed, chain.rpc.filter(call => call.method === "kyc_passed").length], [known, reads], `${state} ${passed}`);
  }

  // Pinned: the USDC deployment is checked against the USDC SAC, keyed by its own contract id.
  const usdc = loadRegistry({ pin: { v3: IDS.v3 } });
  const v3 = usdc.causes.requireCauseDeployment("v3");
  const usdcChain = causeV2Module(usdc, { token: IDS.usdcSac, campaignToken: IDS.usdcSac });
  assert.equal(await usdcChain.api.verifiedCauseDeployment(v3), IDS.v3);
  await assert.rejects(usdcChain.api.verifiedCauseDeployment(usdc.causes.requireCauseDeployment("v2")), /deployment is invalid/,
    "the XLM deployment answering the USDC token fails closed");
  assert.equal((await usdcChain.api.readCauseV2Campaign(v3, "5")).contractId, IDS.v3);
});

test("the Testnet KYC waiver defaults on only for a pinned deployment that defaults it on", () => {
  const registry = loadRegistry();
  const { api } = causeV2Module(registry, {});
  const v2 = registry.causes.requireCauseDeployment("v2");
  assert.equal(api.causeV2TestnetKycWaiverEnabled(v2), true);
  assert.equal(api.causeV2TestnetKycWaiverEnabled(registry.causes.requireCauseDeployment("v1")), false);
  assert.equal(api.causeV2TestnetKycWaiverEnabled(null), false);
  registry.env.CAUSE_V2_TESTNET_KYC_WAIVER = "0";
  assert.equal(api.causeV2TestnetKycWaiverEnabled(v2), false);
  registry.env.CAUSE_V2_TESTNET_KYC_WAIVER = "1";
  assert.equal(api.causeV2TestnetKycWaiverEnabled(null), true, "an explicit 1 still enables it, as before");
});
