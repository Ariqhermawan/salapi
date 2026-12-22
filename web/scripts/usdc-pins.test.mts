import test from "node:test";
import assert from "node:assert/strict";
import { Asset, Networks, StrKey } from "@stellar/stellar-sdk";
import { DISASTER_FEEDS } from "../lib/featured-disaster.ts";
import { USDC_TESTNET_ISSUER, USDC_TESTNET_SAC } from "../lib/wallet-activity.ts";
import { CAUSE_V2_WASM_HASH, USDC_SAC, VAULT_V4_WASM_HASH } from "./usdc-deploy-args.mts";
import { IDS, loadRegistry, pinnedRegistry, pinnedUsdcIds, source } from "./usdc-registry-fixture.mts";

// DESIGN.md PR-06: the USDC deployments are pinned as code constants (read back 27 PASS before pinning, R1), in the
// style of disaster-v4-contract.test.mts, and paired with each other in the registries. Nothing changes while the
// rollout switch is unset.

const VAULT = "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75";
const CAUSE = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
const VAULT_DEPLOY_TX = "56ee5ac8f153a42ccd47a24e61de6329e7c34d35fa3a63133d91e41e8c984883";
const CAUSE_DEPLOY_TX = "cb84e9c9fdb626e5c32e2a78dc9083cf1bfa9c73d0dfdf86939f97fe658cb4ce";
const GUARDIANS = ["GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG", "GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS",
  "GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE"];
const FEE_RECEIVER = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const ATTESTOR = "72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7";
// K14's split-claims Cause contract (route prefix v4), deployed 20 Dec 2026 (PR #611).
const SPLIT_CAUSE = "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55";
// Cause v5 (withdraw anytime + admin freeze), deployed again 23 Dec 2026 with its own attestor key (first: PR #624). Registered, and hidden while SALAPI_CAUSE_V5 is off.
const CAUSE_V5 = "CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2";

test("Cause v5 is pinned once in CONTRACTS and registered with its own ABI, never as a Cause v2 or current deployment", () => {
  assert.ok(StrKey.isValidContract(CAUSE_V5));
  const stellar = source("../lib/server/stellar.ts");
  assert.equal(stellar.split(CAUSE_V5).length - 1, 1);
  assert.match(stellar, /causeCampaignV5Usdc: "CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2",/);
  const { causes } = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } });
  const v5 = causes.causeDeploymentByContract(CAUSE_V5);
  assert.deepEqual({ ...v5 }, { key: "v5", contractId: CAUSE_V5, wasm: 5, version: 5, asset: "USDC", tokenSac: IDS.usdcSac,
    apiNamespace: "cause-campaign-v5", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
    vaultKey: "usdc-v4", attestorEnv: "CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET", testnetKycWaiverDefault: true });
  assert.ok(!Array.from(causes.pinnedCauseV2ContractIds()).includes(CAUSE_V5));
  assert.equal(causes.causeV2DeploymentByContract(CAUSE_V5), null, "no Cause v2 action ever reaches it");
  assert.equal(causes.causeV2Route("v5-1"), null);
  for (const phase of ["off", "preview", "default"] as const) assert.equal(causes.causeDeploymentListed({ key: "v5" }, phase), false, phase);
  assert.equal(causes.currentCauseDeployment("11111111-1111-4111-8111-111111111111").key, "v4", "new causes still go to v4");
});

test("the USDC Cause v2 and Vault v4 deployments are pinned to the read-back-verified Testnet ids", () => {
  assert.deepEqual(pinnedUsdcIds(), { v3: CAUSE, v4: SPLIT_CAUSE, v5: CAUSE_V5, usdcVault: VAULT });
  for (const id of [CAUSE, VAULT]) assert.ok(StrKey.isValidContract(id), id);
  const stellar = source("../lib/server/stellar.ts");
  // One literal each, inside CONTRACTS; every other reader takes them from the registries.
  for (const id of [CAUSE, VAULT]) assert.equal(stellar.split(id).length - 1, 1, id);
  // Distinct from every other pinned contract and from both XLM archives.
  const literals = [...stellar.matchAll(/"(C[A-Z2-7]{55})"/g)].map(match => match[1]);
  assert.equal(new Set(literals).size, literals.length, "no contract id is pinned twice");
  for (const archive of [IDS.v1, IDS.v2, IDS.legacyVault]) assert.ok(![CAUSE, VAULT].includes(archive as typeof CAUSE));
  // The token the registries expect is the one the verifier derived from Circle's issuer.
  assert.equal(USDC_SAC, IDS.usdcSac);
  assert.match(stellar, /tokenUsdcSac: USDC_TESTNET_SAC,/);
});

test("no environment value can pin, repoint or disable a USDC deployment", () => {
  for (const path of ["../lib/server/causeDeployments.ts", "../lib/server/vaultDeployments.ts"]) {
    const code = source(path);
    assert.doesNotMatch(code, /process\.env/, path);
    assert.doesNotMatch(code, /["'`]C[A-Z2-7]{55}["'`]/, `${path}: ids are CONTRACTS.* constants`);
  }
  assert.match(source("../lib/server/causeDeployments.ts"), /\{ key: "v3", contractId: CONTRACTS\.causeCampaignV3Usdc, wasm: 2, version: 2, asset: "USDC", tokenSac: CONTRACTS\.tokenUsdcSac,/);
  assert.match(source("../lib/server/causeDeployments.ts"), /\{ key: "v4", contractId: CONTRACTS\.causeCampaignV4Usdc, wasm: 2, version: 3, asset: "USDC", tokenSac: CONTRACTS\.tokenUsdcSac,/);
  assert.match(source("../lib/server/vaultDeployments.ts"), /\{ key: "usdc-v4", contractId: CONTRACTS\.disasterV4Usdc, asset: "USDC", tokenSac: CONTRACTS\.tokenUsdcSac, causeKey: "v3", splitCauseKey: "v4", tipRouter: CONTRACTS\.tipRouterUsdc \}/);
  const registry = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default", CAUSE_CAMPAIGN_V3_CONTRACT: IDS.v2, DISASTER_V4_USDC_CONTRACT: IDS.legacyVault,
    DISASTER_V4_CONTRACT: "not-a-contract" } });
  assert.equal(registry.causes.requireCauseDeployment("v3").contractId, CAUSE);
  assert.equal(registry.vaults.vaultDeployment("usdc-v4")?.contractId, VAULT);
});

test("registry pairing: v3's 1% fee funds usdc-v4, both on the USDC SAC; v2 stays paired with CB76 on XLM", () => {
  const registry = pinnedRegistry();
  const v2 = registry.causes.requireCauseDeployment("v2");
  const v3 = registry.causes.requireCauseDeployment("v3");
  const usdcVault = registry.vaults.vaultDeployment("usdc-v4");
  const legacyVault = registry.vaults.vaultDeployment("legacy-v4");
  assert.equal(v3.vaultKey, "usdc-v4");
  assert.equal(usdcVault?.tokenSac, IDS.usdcSac);
  assert.equal(usdcVault?.tokenSac, registry.stellar.CONTRACTS && (registry.stellar.CONTRACTS as { tokenUsdcSac: string }).tokenUsdcSac);
  assert.equal(v3.tokenSac, usdcVault?.tokenSac, "fees land in a vault that accounts for that token");
  assert.equal(usdcVault?.causeKey, "v3");
  assert.equal(usdcVault?.asset, "USDC");
  assert.equal(v3.asset, "USDC");
  assert.equal(v2.vaultKey, "legacy-v4");
  assert.equal(legacyVault?.causeKey, "v2");
  assert.equal(legacyVault?.tokenSac, v2.tokenSac);
  assert.equal(v2.tokenSac, IDS.xlmSac);
  // The rest of the v3 entry: the Cause v2 WASM, its own API namespace, the shared v2 tables, the reused attestor key
  // (its constructor pins the CABBME… public key) and the Testnet waiver default of a pinned Cause v2-WASM deployment.
  assert.deepEqual({ wasm: v3.wasm, apiNamespace: v3.apiNamespace, draftsTable: v3.draftsTable, opsTable: v3.opsTable,
    attestorEnv: v3.attestorEnv, testnetKycWaiverDefault: v3.testnetKycWaiverDefault },
  { wasm: 2, apiNamespace: "cause-campaign-v3", draftsTable: "cause_campaign_v2_drafts", opsTable: "cause_campaign_v2_operations",
    attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET", testnetKycWaiverDefault: true });
  assert.equal(registry.causes.causeDeploymentByContract(CAUSE)?.key, "v3");
  assert.equal(registry.causes.causeV2DeploymentByContract(CAUSE)?.key, "v3", "confirm and reconcile resolve a v3 intent [C1]");
  assert.deepEqual(Array.from(registry.causes.pinnedCauseV2ContractIds()), [IDS.v2, CAUSE, SPLIT_CAUSE]);
  // K14: the split-claims contract pays the same vault in the same token, read beside v3.
  const v4 = registry.causes.requireCauseDeployment("v4");
  assert.deepEqual({ vaultKey: v4.vaultKey, tokenSac: v4.tokenSac, version: v4.version, split: usdcVault?.splitCauseKey },
    { vaultKey: "usdc-v4", tokenSac: IDS.usdcSac, version: 3, split: "v4" });
  // The Vault and the web Home list disasters from every cause contract that pays this vault: until 22 Dec 2026 they read
  // v3 only, so an urgent cause made on v4 never showed. A new cause contract goes into DISASTER_FEEDS too. Cause v5 is
  // listed nowhere while SALAPI_CAUSE_V5 is `off`: it joins these feeds with its lists, before that switch reaches everyone.
  assert.deepEqual([...DISASTER_FEEDS.v3], Array.from(registry.causes.pinnedCauseDeployments())
    .filter(entry => entry.vaultKey === "usdc-v4" && entry.key !== "v5").map(entry => entry.key));
  assert.equal(registry.vaults.vaultDeploymentByContract(VAULT)?.key, "usdc-v4");
  // The app's own USDC SAC (the literal CONTRACTS.tokenUsdcSac re-exports), not the fixture compared with itself:
  // Circle's Testnet USDC, recomputed from its issuer, and the token both USDC entries above were read with.
  const derived = new Asset("USDC", USDC_TESTNET_ISSUER).contractId(Networks.TESTNET);
  assert.equal(USDC_TESTNET_ISSUER, "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
  assert.equal(USDC_TESTNET_SAC, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  assert.equal(derived, USDC_TESTNET_SAC);
  assert.equal(v3.tokenSac, USDC_TESTNET_SAC);
  assert.equal(usdcVault?.tokenSac, USDC_TESTNET_SAC);
  assert.equal(registry.vaults.vaultDeploymentForAction("usdc-v4").contractId, VAULT, "guardians can name it explicitly (runbook §3.5)");
});

test("pinned, but nothing users see or do changes while SALAPI_USDC_ROLLOUT is unset", () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  for (const env of [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "on" }, { SALAPI_USDC_ROLLOUT: "preview", VERCEL_ENV: "production" },
    { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: owner }]) {
    const registry = pinnedRegistry({ env });
    const preview = env.SALAPI_USDC_ROLLOUT === "preview" && "SALAPI_USDC_ROLLOUT_OWNERS" in env;
    const label = JSON.stringify(env);
    const [v1, v2, v3] = (["v1", "v2", "v3"] as const).map(key => registry.causes.requireCauseDeployment(key));
    // Lists: v1 and v2 one main list, v3 listed nowhere (phase only, so preview owners see the same public lists).
    assert.equal(registry.causes.causeDeploymentListed(v3), false, label);
    for (const deployment of [v1, v2]) {
      assert.equal(registry.causes.causeDeploymentListed(deployment), true, label);
      assert.equal(registry.causes.causeDeploymentListingRole(deployment), "current", label);
    }
    // Writes: everyone but a preview owner creates on Cause v2 and contributes to CB76.
    for (const user of [owner, "22222222-2222-4222-8222-222222222222", null]) {
      const usdc = preview && user === owner;
      // K14 (20 Dec 2026): new USDC causes go to the split-claims contract.
      assert.equal(registry.causes.currentCauseDeployment(user).key, usdc ? "v4" : "v2", `${label} ${user}`);
      assert.equal(registry.vaults.currentVaultKey(user), usdc ? "usdc-v4" : "legacy-v4", `${label} ${user}`);
      assert.equal(registry.causes.causeDeploymentRole(v2, user), usdc ? "archive" : "current", `${label} ${user}`);
    }
  }
  // Before the pin, the same switch settings resolve to the XLM pair only (the USDC entries are unreachable).
  const unpinned = loadRegistry({ env: { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: owner } });
  assert.equal(unpinned.causes.currentCauseDeployment(owner).key, "v2");
  assert.equal(unpinned.vaults.currentVaultKey(owner), "legacy-v4");
});

test("docs/operations/deployments.md records the deploy evidence for both pins", () => {
  const doc = source("../../docs/operations/deployments.md");
  const section = doc.slice(doc.indexOf("## USDC deployments"), doc.indexOf("## Prototype-compatible full-deposit Arisan"));
  assert.match(section, /deployed 4 Dec 2026, pinned/);
  for (const fact of [VAULT, CAUSE, VAULT_DEPLOY_TX, CAUSE_DEPLOY_TX, VAULT_V4_WASM_HASH, CAUSE_V2_WASM_HASH, ...GUARDIANS, FEE_RECEIVER, ATTESTOR,
    IDS.usdcSac, "`cap_bps` = 2000", "`timelock_ledgers` = 20", "6069842", "6069852", "CONTRACTS.causeCampaignV3Usdc", "CONTRACTS.disasterV4Usdc"])
    assert.ok(section.includes(fact), fact);
  // The pre-pin read-back, pasted verbatim: every check passed.
  assert.match(section, /PASS {2}Cause storage Vault == the given vault {2}·  CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75/);
  assert.match(section, /PASS {2}Cause storage NextId == 1 \(fresh\)/);
  assert.match(section, /Summary: 27 PASS · 0 FAIL · 0 WARN · 5 INFO/);
  assert.doesNotMatch(section, /FAIL {2}/, "no failed check");
  assert.doesNotMatch(section, /\(fill in\)|template, not deployed/);
  // Storage lifetimes: the extension the lead made on 4 Dec 2026, and the note to extend again before they run out.
  for (const [ledger, tx] of [["6575455", "0093a27bfc1f3e97a3b8e1e8387485a6ed20b85aceb023ab420ea8c174c5c7f0"],
    ["6575456", "97cf84754e1cc0282f4caf67a7e7ce5c069b662022855f350bf33ae3dd08da29"],
    ["6575457", "90d86577c13391678ac7b3ee5ede0cdbada700d747d5080f006f6007197f70c4"],
    ["6575458", "eb52e008ff7331c1f6d445a214d87aacf0ecf9d9c28ca373211ecc44606e0127"]])
    assert.match(section, new RegExp(`\\| ${ledger} \\| \`${tx}\` \\|`), ledger);
  assert.match(section, /The lead\s+extends them again before then\./);
});
