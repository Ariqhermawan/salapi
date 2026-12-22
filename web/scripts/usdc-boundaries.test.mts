import test from "node:test";
import * as memoizeSuccessModule from "../lib/server/memoize-success.ts";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as sdk from "@stellar/stellar-sdk";
import * as manage from "../lib/cause-v2-manage.ts";
import * as edit from "../lib/cause-v2-edit.ts";
import * as disaster from "../lib/disaster.ts";
import * as money from "../lib/money.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import * as vaultUsdcModule from "../lib/vault-usdc.ts";
import { IDS, loadRegistry, source, strict, transpiled, type Registry } from "./usdc-registry-fixture.mts";

// DESIGN.md PR-04 boundary tests ([C31]): phase-only public routes [C8], confirm and reconcile bound to the saved data
// [C1], and vault actions bound to a named vault [C3]. Each runs the real registry; USDC is pinned here (PR-06
// simulated) and made current, so a test fails if any step picks "current" instead of the saved contract.

const ownerId = "11111111-1111-4111-8111-111111111111";
const wallet = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();
const guardians = [4, 5, 6].map(byte => sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte)).publicKey());

function walk(directory: URL): string[] {
  return readdirSync(directory).flatMap(name => {
    const entry = new URL(name, directory);
    return statSync(entry).isDirectory() ? walk(new URL(`${name}/`, directory)) : [entry.pathname];
  });
}

const WEB = new URL("../", import.meta.url);
const PER_USER = /\busdcForUser\b|\bcurrentCauseDeployment\b|\bcauseDeploymentRole\b|\bcauseV5CreateFor\b|\bcauseV5ShownTo\b|\bcurrentVaultKey\b/;
/** Where the per-user choices are defined; every module that could call them is scanned below. */
const REGISTRIES = ["lib/server/usdcRollout.ts", "lib/server/causeV5Rollout.ts", "lib/server/causeDeployments.ts", "lib/server/vaultDeployments.ts"];

function resolveImport(specifier: string, from: URL): URL | null {
  const base = specifier.startsWith("@/") ? new URL(specifier.slice(2), WEB) : new URL(specifier, from);
  for (const suffix of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const candidate = new URL(base.href + suffix);
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every file under app/api/public, and every module they load ("@/…" and relative imports, transitively). */
function publicRouteModules(): string[] {
  const queue = walk(new URL("../app/api/public/", import.meta.url)).filter(path => /\.tsx?$/.test(path))
    .map(path => new URL(`file://${path}`));
  const seen = new Set<string>();
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file.href)) continue;
    seen.add(file.href);
    for (const [, specifier] of source(file.href).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*"((?:@\/|\.{1,2}\/)[^"]+)"/g)) {
      const resolved = resolveImport(specifier, file);
      if (resolved && !seen.has(resolved.href)) queue.push(resolved);
    }
  }
  return [...seen].map(href => href.slice(WEB.href.length));
}

test("[C8] nothing a public route runs reads a per-user rollout choice; public responses depend on the phase only", () => {
  const modules = publicRouteModules();
  assert.ok(modules.filter(path => path.startsWith("app/api/public/")).length > 10);
  // The cached public routes do their work in these readers, so the scan must reach them (and what they import).
  for (const reader of ["lib/server/landingStats.ts", "lib/server/causeCampaignV2.ts", "lib/server/causeV2Ticker.ts",
    "lib/server/causeOrganizer.ts", "lib/server/disasterV4Pool.ts", "lib/server/causeV1Drafts.ts"])
    assert.ok(modules.includes(reader), `${reader} is reached from app/api/public`);
  for (const path of modules) {
    if (REGISTRIES.includes(path)) continue;
    assert.doesNotMatch(source(new URL(path, WEB).href), PER_USER, path);
  }
  // The registries keep the per-user choices apart from what public lists may read.
  const registry = source("../lib/server/causeDeployments.ts");
  assert.match(registry, /export function causeDeploymentListed\(deployment: Pick<CauseDeployment, "key">, phase: UsdcRolloutPhase = usdcRolloutPhase\(\)\): boolean \{\n\s+if \(deployment\.key === "v5"\) return false;\n\s+return !isUsdcCauseRouteKey\(deployment\.key\) \|\| usdcListedPublicly\(phase\);/);
  assert.match(registry, /export function causeDeploymentListingRole\(deployment: Pick<CauseDeployment, "key">,\n\s+phase: UsdcRolloutPhase = usdcRolloutPhase\(\)\): CauseDeploymentRole \{\n\s+return isUsdcCauseRouteKey\(deployment\.key\) \|\| !usdcListedPublicly\(phase\) \? "current" : "archive";/);
});

/** USDC pinned and current for everyone (`default`): what the flip looks like to a confirm prepared before it. */
function flipped() {
  const registry = loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "default" } });
  assert.equal(registry.causes.currentCauseDeployment(ownerId).key, "v3");
  return registry;
}

type Intent = { ownerId: string; walletAddress: string; payload: unknown; transactionXdr: string; feeStroops: string };

function causeActions(path: string, registry: Registry, intent: Intent | null, row: Record<string, unknown> | null = null,
  stellar: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const calls = { reads: [] as string[], verified: [] as string[], queries: [] as Array<[string, ...unknown[]]>, prices: 0, lines: [] as string[] };
  const query = {
    select(columns: string) { calls.queries.push(["select", columns]); return query; },
    eq(key: string, value: unknown) { calls.queries.push(["eq", key, value]); return query; },
    in(key: string, values: unknown) { calls.queries.push(["in", key, Array.from(values as string[])]); return query; },
    async maybeSingle() { return { data: row, error: null }; },
  };
  const modules: Record<string, unknown> = {
    "node:crypto": crypto, "@stellar/stellar-sdk": sdk,
    "@/lib/cause-campaign-v2": strict("campaign", {}), "@/lib/cause-v2-kyc-mode": strict("kycMode", {}),
    "@/lib/cause-v2-manage": manage, "@/lib/cause-v2-edit": edit, "@/lib/money": strict("money", {}),
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) { calls.queries.push(["from", table]); return query; } }) },
    "@/lib/server/confirmationIntent": strict("intents", {
      async consumeConfirmationIntent() { if (!intent) throw new Error("No intent."); return intent; },
      async getConfirmationWallet() { return { ownerId, address: wallet }; },
    }),
    "@/lib/server/marketPrices": strict("prices", { async getMarketPrices() { calls.prices += 1; return { status: "stale" }; } }),
    "@/lib/cause-v1-money": strict("split", {}),
    "@/lib/server/accountSpending": strict("spending", {}), "@/lib/spend-check": strict("spend", {
      NETWORK_FEE_ESTIMATE_STROOPS: 1_000_000n,
      // A prepare's catch maps its error to the same result shape.
      stellarFailure: (message: string) => ({ ok: false, error: message }) }),
    "@/lib/usdc-money": usdcMoney, "@/lib/usdc-spend-check": usdcSpend, "@/lib/server/usdcRollout": registry.rollout,
    // USDC trustline pre-checks: an XLM deployment has nothing to check (the real module returns null without a read).
    "@/lib/server/causeUsdcLines": {
      async causeReleaseLineRefusal(deployment: { asset: string; key: string }) { calls.lines.push(`release:${deployment.key}`); return null; },
      async causeRefundLineRefusal(deployment: { asset: string; key: string }) { calls.lines.push(`refund:${deployment.key}`); return null; },
      async causeClaimFeeLineRefusal(deployment: { asset: string; key: string }) { calls.lines.push(`claim_fee:${deployment.key}`); return null; },
    },
    "@/lib/server/causeV2Activity": strict("activity", { async causeV2DonorShown() { return true; } }), "@/lib/server/sumsub": strict("sumsub", {}),
    "@/lib/server/userWallet": { async getAuthenticatedSigner() { return { demo: false, publicKey: wallet, secret: "fixture" }; },
      async getConfirmSigning() { return { publicKey: wallet, signing: "fixture" }; } },
    "@/lib/server/causeV2Edit": { checkedCauseV2MetadataEdit: (payload: unknown) => payload, checkedCauseV2GoalEdit: (payload: unknown) => payload,
      causeV2SummaryText: () => "", checkedCauseV2Text: () => ({}) },
    "@/lib/server/causeV1Drafts": strict("drafts", {}),
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", {
      async verifiedCauseDeployment(deployment: { key: string; contractId: string } | null) {
        if (!deployment) throw new Error("Cause v2 is not configured.");
        calls.verified.push(deployment.key);
        return deployment.contractId;
      },
      // The campaign read is where each flow stops in these tests: it reports which deployment it was given.
      async readCauseV2Campaign(deployment: { key: string } | null) {
        calls.reads.push(deployment?.key ?? "none");
        throw new Error(`STOP:${deployment?.key ?? "none"}`);
      },
    }),
    "@/lib/server/causeDeployments": registry.causes,
    // prewarmSubmission only starts reads (lib/server/stellar.ts); it signs, writes and submits nothing.
    "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": strict("stellar", { txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
      prewarmSubmission: () => {}, ...stellar }),
    ...extra,
  };
  const exports = {} as Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>>;
  // Errors share this realm's Error, so `error instanceof Error` in the action keeps each message.
  runInNewContext(transpiled(path), { exports, Buffer, URL, Error, process: { env: { ...registry.env, NEXT_PUBLIC_SITE_URL: "https://salapi.app" } },
    require: (name: string) => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name]; } });
  return { api: exports, calls };
}

const intent = (payload: Record<string, unknown>): Intent => ({ ownerId, walletAddress: wallet, payload, transactionXdr: "AAAA", feeStroops: "100" });
const metadataJson = "{}";
const confirms: Array<{ path: string; name: string; args?: unknown[]; payload: (contractId: string, token: string) => Record<string, unknown>; invalid: RegExp;
  /** K14: exists only on the split-claims contract (route prefix v4); v2 and v3 intents are refused unread. */
  splitOnly?: true }> = [
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmRating", invalid: /The saved rating review is invalid\./,
    payload: contractId => ({ kind: "cause_v2_rate", contractId, campaignId: "5", stageIndex: 0, donor: wallet, stars: 5 }) },
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmRefund", invalid: /The saved refund review is invalid\./,
    payload: contractId => ({ kind: "cause_v2_refund", contractId, campaignId: "5", donor: wallet, amountStroops: "10", stageIndex: 0 }) },
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmRelease", invalid: /The saved claim review is invalid\./,
    payload: contractId => ({ kind: "cause_v2_release", contractId, creator: wallet, campaignId: "5", stageIndex: 0,
      amountStroops: "10", kycMode: "sumsub", testnetWaiverOptIn: false }) },
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmClaimFee", invalid: /The saved fee claim review is invalid\./, splitOnly: true,
    payload: contractId => ({ kind: "cause_v2_claim_fee", contractId, creator: wallet, campaignId: "5", stageIndex: 0, amountStroops: "10" }) },
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmProof", invalid: /The saved proof review is invalid\./,
    payload: contractId => ({ kind: "cause_v2_submit_proof", contractId, creator: wallet, campaignId: "5", stageIndex: 0,
      proofHash: crypto.createHash("sha256").update(metadataJson).digest("hex"), proofUri: "uri", storagePath: "path",
      metadataJson, proofId: "00000000-0000-4000-8000-000000000001" }) },
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmManageAction", args: ["pause"], invalid: /The saved setting could not be verified\./,
    payload: contractId => ({ kind: "cause_v2_manage", action: "pause", contractId, creator: wallet, campaignId: "5" }) },
  { path: "../app/cause-v2-actions.ts", name: "causeV2ConfirmDonation", invalid: /The saved donation review is invalid\./,
    payload: (contractId, token) => ({ kind: "cause_v2_donate", contractId, donor: wallet, token, campaignId: "5",
      ...(token === IDS.usdcSac ? { asset: "USDC" } : {}), amountStroops: "10", split: {}, organizerFeeBps: 0 }) },
  { path: "../app/cause-v2-edit-actions.ts", name: "causeV2ConfirmMetadataEdit", invalid: /The saved cause edit could not be verified\./,
    payload: contractId => ({ kind: "cause_v2_edit_metadata", contractId, creator: wallet, campaignId: "5" }) },
  { path: "../app/cause-v2-edit-actions.ts", name: "causeV2ConfirmGoalEdit", invalid: /The saved goal edit could not be verified\./,
    payload: contractId => ({ kind: "cause_v2_update_goal", contractId, creator: wallet, campaignId: "5" }) },
];
/** The launch confirm (cause-v1-actions.ts) is covered by its own run below (PR-08 moved it onto the review's contract). */
const PUBLISH_CONFIRMS = new Set(["causeV2ConfirmPublish"]);

const NEW_MONEY = new Set(["causeV2ConfirmDonation", "causeV2ConfirmMetadataEdit", "causeV2ConfirmGoalEdit"]);

test("[C1] each confirm resolves the contract its intent names (causeDeploymentByContract), never current, and refuses an unpinned one", async () => {
  for (const confirm of confirms) {
    const registry = confirm.splitOnly
      ? loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "default" } }) : flipped();
    const run = async (contractId: string, token: string) => {
      const harness = causeActions(confirm.path, registry, intent(confirm.payload(contractId, token)));
      const result = await harness.api[confirm.name]("intent-1", ...(confirm.args ?? []));
      return { result, ...harness.calls };
    };
    // A contract no registry entry pins (an old or forged intent), Cause v1, or no contract at all: refused, nothing read.
    for (const contractId of [sdk.StrKey.encodeContract(Buffer.alloc(32, 99)), IDS.v1, ""]) {
      const refused = await run(contractId, IDS.xlmSac);
      assert.equal(refused.result.ok, false, `${confirm.name} ${contractId}`);
      assert.match(String(refused.result.error), confirm.invalid, `${confirm.name} ${contractId}`);
      assert.deepEqual(refused.reads, [], `${confirm.name} reads no campaign for an unpinned contract`);
    }
    if (confirm.splitOnly) {
      for (const [contractId, token] of [[IDS.v2, IDS.xlmSac], [IDS.v3, IDS.usdcSac]]) {
        const refused = await run(contractId, token);
        assert.match(String(refused.result.error), confirm.invalid, `${confirm.name} ${contractId}`);
        assert.deepEqual(refused.reads, [], `${confirm.name} reads nothing on a contract without a separate fee`);
      }
      assert.equal((await run(IDS.v4, IDS.usdcSac)).result.error, "STOP:v4", confirm.name);
      continue;
    }
    // A v2 intent confirmed while v3 is current: refund, release, rate, proof and settings stay on v2 [C24]; new money
    // (donate, edit cause, edit goal) is refused by the archive role re-checked at confirm.
    const legacy = await run(IDS.v2, IDS.xlmSac);
    if (NEW_MONEY.has(confirm.name)) {
      assert.match(String(legacy.result.error), /This cause is archived \(Testnet XLM\)\./, confirm.name);
      assert.deepEqual(legacy.reads, [], confirm.name);
    } else {
      assert.equal(legacy.result.error, "STOP:v2", `${confirm.name} reads the v2 campaign, not the current v3 one`);
      assert.deepEqual(legacy.reads, ["v2"], confirm.name);
    }
    // A USDC intent goes to the USDC contract.
    const usdc = await run(IDS.v3, IDS.usdcSac);
    assert.equal(usdc.result.error, "STOP:v3", confirm.name);
  }
  // Statically, too: no confirm resolves a deployment from the route or from "current".
  const bodies = ["../app/cause-v2-actions.ts", "../app/cause-v2-edit-actions.ts", "../app/cause-v1-actions.ts"].flatMap(path =>
    [...source(path).matchAll(/export async function (causeV[12](?:Confirm|Reconcile)\w+)\([\s\S]*?\n\}\n/g)]
      .map(match => ({ name: match[1], body: match[0] })));
  const checked = bodies.filter(entry => entry.name.startsWith("causeV2Confirm"));
  assert.deepEqual(checked.map(entry => entry.name).filter(name => !PUBLISH_CONFIRMS.has(name)).sort(),
    confirms.map(entry => entry.name).sort(), "every confirm is covered above");
  assert.deepEqual(checked.map(entry => entry.name).filter(name => PUBLISH_CONFIRMS.has(name)), [...PUBLISH_CONFIRMS]);
  for (const { name, body } of checked) {
    assert.match(body, /causeV2DeploymentByContract\((p\?\.|intent\.payload\.)contractId\)/, name);
    assert.doesNotMatch(body, /routeDeployment\(\)|requireCauseDeployment\(|currentCauseDeployment\(|causeCampaignV2Id\(/, name);
  }
  // PR-08: the launch reconcile reads the contract from the owner's own draft row, never "current" or one pinned id.
  const reconcile = bodies.find(entry => entry.name === "causeV2ReconcilePublish");
  assert.ok(reconcile, "causeV2ReconcilePublish exists");
  assert.match(reconcile.body, /findOwnedCauseV2DraftContract\(ownerId, draftId\)/);
  assert.doesNotMatch(reconcile.body, /currentCauseDeployment\(|causeCampaignV2Id\(/);
});

test("[C1] check-operation finds a v2 hash while v3 is current, on any pinned Cause v2 contract, and uses that row's contract", async () => {
  const hash = "a".repeat(64);
  // A submitted transaction the ledger shows as successful, so a pending row goes on to reconcile.
  const landed = { async submittedTransactionStatus(value: string) { return { ok: true, hash: value, value: null }; } };
  for (const [path, name, action] of [["../app/cause-v2-actions.ts", "causeV2CheckOperation", "donate"],
    ["../app/cause-v2-actions.ts", "causeV2CheckManageAction", "set_paused"],
    ["../app/cause-v2-edit-actions.ts", "causeV2CheckEdit", "edit_metadata"]] as const) {
    for (const key of ["v2", "v3"] as const) {
      const row = { owner_id: ownerId, wallet_address: wallet, contract_id: IDS[key], campaign_id: "5", action, status: "confirmed",
        transaction_hash: hash, payload: { campaignId: "5" }, receipt: { action } };
      const { api, calls } = causeActions(path, flipped(), null, row);
      const result = await api[name](hash);
      assert.equal(result.ok, true, `${name} ${key}`);
      assert.equal(result.hash, hash, `${name} ${key}`);
      assert.deepEqual(calls.verified, [key], `${name} verifies the ${key} row's own deployment`);
      assert.deepEqual(calls.queries.find(entry => entry[0] === "in"), ["in", "contract_id", [IDS.v2, IDS.v3]], name);
      assert.ok(!calls.queries.some(entry => entry[0] === "eq" && entry[1] === "contract_id"), `${name} is not filtered by one contract`);
      assert.deepEqual(calls.queries.filter(entry => entry[0] === "eq").map(entry => entry[1]), ["owner_id", "wallet_address", "transaction_hash"], name);
      // A pending row is reconciled against the campaign on the row's contract, so a v3-N receipt is never rebuilt
      // from the v2 campaign with the same number (or the other way round).
      const reconcile = causeActions(path, flipped(), null, { ...row, status: "pending" }, landed);
      const outcome = await reconcile.api[name](hash);
      assert.equal(outcome.error, `STOP:${key}`, `${name} reconciles the ${key} row on ${key}`);
      assert.deepEqual(reconcile.calls.verified, [key], `${name} ${key}`);
      assert.deepEqual(reconcile.calls.reads, [key], `${name} ${key}`);
    }
  }
});

test("[C1] the archive role is checked at prepare too: once v3 is current a bare id (Cause v2) takes no new gift or edit", async () => {
  const gift = /This cause is archived \(Testnet XLM\)\. New gifts go to current causes\./;
  const edit = /This cause is archived \(Testnet XLM\)\. Its details and goal can no longer change\./;
  const prepares: Array<[string, string, unknown[], RegExp]> = [
    ["../app/cause-v2-actions.ts", "causeV2PrepareDonation", ["5", "5.00"], gift],
    ["../app/cause-v2-edit-actions.ts", "causeV2PrepareMetadataEdit", ["5", { title: "A new title" }], edit],
    ["../app/cause-v2-edit-actions.ts", "causeV2PrepareGoalEdit", ["5", "50.00"], edit],
    ["../app/cause-v2-edit-actions.ts", "causeV2CreateCoverEditTicket", ["5", "image/jpeg", 1024], edit],
  ];
  for (const [path, name, args, refusal] of prepares) {
    const refused = causeActions(path, flipped(), null);
    const result = await refused.api[name](...args);
    assert.equal(result.ok, false, name);
    assert.match(String(result.error), refusal, name);
    assert.deepEqual(refused.calls.reads, [], `${name} reads no campaign once refused`);
    // While the phase is off the same bare id is a current Cause v2 cause, so the prepare goes on to read it.
    const today = causeActions(path, loadRegistry(), null);
    await today.api[name](...args);
    assert.deepEqual(today.calls.reads, ["v2"], `${name} reads the Cause v2 campaign while off`);
  }
});

function vaultActions(registry: Registry, signer = guardians[0], configs: Record<string, string[]> = {}) {
  const calls = { reads: [] as Array<[string, string]>, invokes: [] as Array<[string, string]> };
  const sc = { u64: (value: bigint) => sdk.nativeToScVal(value, { type: "u64" }), u32: (value: number) => sdk.nativeToScVal(value, { type: "u32" }),
    i128: (value: bigint) => sdk.nativeToScVal(value, { type: "i128" }), addr: (value: string) => new sdk.Address(value).toScVal(),
    str: (value: string) => sdk.nativeToScVal(value, { type: "string" }), sym: (value: string) => sdk.nativeToScVal(value, { type: "symbol" }) };
  const stellar = strict("stellar", {
    sc, RPC_URL: "https://soroban-testnet.stellar.org", disasterId: () => null, stroopsToPesos: () => 0, fmtPeso: () => "₱0",
    txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    async readContract(contractId: string, method: string) {
      calls.reads.push([contractId, method]);
      if (method === "version") return 4;
      if (method === "config") return { signers: configs[contractId] ?? guardians, cap_bps: 2000, timelock_ledgers: 20,
        token: contractId === IDS.usdcVault ? IDS.usdcSac : IDS.xlmSac };
      if (method === "status") return { balance: 0n, spent_24h: 0n, cap: 0n, allowance: 0n, paused: true, epoch: 0n, ledger: 1, next_id: 1n };
      throw new Error(`Unexpected read ${method}`);
    },
    async invokeAs(_secret: string, contractId: string, method: string) { calls.invokes.push([contractId, method]); return { ok: true, hash: "b".repeat(64) }; },
  });
  const run = (path: string, modules: Record<string, unknown>) => {
    const exports = {} as Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>>;
    runInNewContext(transpiled(path), { exports, Buffer, Error, process: { env: registry.env }, require(name: string) {
      if (name === "server-only") return {};
      if (name === "@stellar/stellar-sdk") return sdk;
      if (!(name in modules)) throw new Error(`Unexpected import ${name}`);
      return modules[name];
    } });
    return exports;
  };
  const shared = { "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": stellar, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/vault-key": registry.vaultKey, "@/lib/server/vaultDeployments": registry.vaults, "@/lib/server/memoize-success": memoizeSuccessModule };
  const pool = run("../lib/server/disasterV4Pool.ts", shared);
  const api = run("../app/disaster-v4-actions.ts", { ...shared, "@/lib/server/disasterV4Pool": pool,
    "@/lib/server/userWallet": { currentWalletPublicKey: async () => signer, getAuthenticatedSigner: async () => ({ demo: false, publicKey: signer, secret: "fixture" }) },
    "@/lib/disaster": disaster, "@/lib/money": money, "@/lib/server/disasterV4Events": run("../lib/server/disasterV4Events.ts", { ...shared, "@/lib/server/disasterV4Pool": pool, "@/lib/server/causeDeployments": registry.causes, "@/lib/server/disasterV4Activity": strict("activity", {}), "@/lib/server/vaultContributors": strict("vaultContributors", {}), "@/lib/server/vaultCauseTitles": strict("vaultCauseTitles", {}) }),
    "@/lib/server/marketPrices": strict("prices", {}), "@/lib/server/accountSpending": strict("spending", {}),
    "@/lib/spend-check": strict("spend", { stellarFailure: (message: string) => ({ ok: false, error: message }) }),
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", {}), "@/lib/server/causeDeployments": registry.causes,
    // PR-10: the viewer's current vault from the real registry (no harness phase), and USDC partner lines that can receive.
    "@/lib/server/vaultViewer": { viewerVaultKey: async () => registry.vaults.currentVaultKey(ownerId) },
    "@/lib/server/vaultUsdcLines": { usdcLineState: async () => "ok", vaultOwnLineRefusal: async () => null, vaultPartnerLineRefusal: async () => null },
    "@/lib/server/vaultContributors": { withVaultContributorIdentities: async (events: unknown[]) => events },
    "@/lib/vault-usdc": vaultUsdcModule, "@/lib/usdc-money": usdcMoney, "@/lib/usdc-spend-check": usdcSpend });
  return { api, calls };
}

test("[C3] a vault action without a vault key is refused; the key resolves to a pinned vault and its own signers", async () => {
  const registry = flipped();
  const { api, calls } = vaultActions(registry);
  const missing = /Choose which Disaster Vault to use, then try again\./;
  // Reads and writes alike, before any contract is read or any transaction is sent.
  assert.match(String((await api.disasterV4State()).error), missing);
  assert.match(String((await api.disasterV4State(IDS.legacyVault)).error), missing, "a contract id is not a vault key");
  assert.match(String((await api.disasterV4Proposals("0")).error), missing);
  assert.match(String((await api.disasterV4PartnerAssignment("storm-2026")).error), missing);
  assert.match(String((await api.disasterV4Events()).error), /latest activity could not be loaded/);
  assert.match(String((await api.disasterV4Approve("1")).error), missing);
  assert.match(String((await api.disasterV4Execute("1")).error), missing);
  assert.match(String((await api.disasterV4Control("Pause")).error), missing);
  assert.match(String((await api.disasterV4ProposeRelease("storm-2026")).error), missing);
  assert.match(String((await api.disasterV4ProposeAssignment("storm-2026", guardians[1], guardians[2])).error), missing);
  assert.match(String((await api.disasterV4AcceptPartner("storm-2026")).error), missing);
  assert.match(String((await api.disasterV4Contribute({ amountUsd: "5" })).error), missing);
  assert.equal((await api.disasterV4ContributionReceipt("c".repeat(64))).code, "unavailable");
  assert.deepEqual(calls.reads, []);
  assert.deepEqual(calls.invokes, []);

  // `legacy-v4` stays the XLM vault (CB76) even while the USDC vault is current, so its guardians can still act.
  const state = await api.disasterV4State("legacy-v4");
  assert.equal(state.ok, true);
  assert.equal(state.vaultKey, "legacy-v4");
  assert.equal(state.contractId, IDS.legacyVault);
  assert.equal((await api.disasterV4Approve("1", "legacy-v4")).ok, true);
  assert.deepEqual(calls.invokes, [[IDS.legacyVault, "approve"]]);
  // [C9] Contribute names its vault: CB76 is not this viewer's current vault any more, so it is refused before any read
  // (PR-10; scripts/usdc-vault.test.mts covers the USDC contribution itself).
  const reads = calls.reads.length;
  assert.equal((await api.disasterV4Contribute({ amountUsd: "5", vaultKey: "legacy-v4" })).error, "The Disaster Vault changed. Review again.");
  assert.equal(calls.reads.length, reads, "a stale vault key reads nothing");

  // Membership is checked against the named vault's own config.
  const split = vaultActions(registry, guardians[0], { [IDS.usdcVault]: [guardians[1], guardians[2], sdk.Keypair.random().publicKey()] });
  assert.match(String((await split.api.disasterV4Approve("1", "usdc-v4")).error), /Only a configured signer can perform this action/);
  assert.equal((await split.api.disasterV4Approve("1", "legacy-v4")).ok, true);
  assert.deepEqual(split.calls.invokes, [[IDS.legacyVault, "approve"]]);

  // With no USDC id pinned (before PR-06) the USDC key resolves to nothing.
  const today = vaultActions(loadRegistry());
  assert.match(String((await today.api.disasterV4Approve("1", "usdc-v4")).error), /awaiting deployment configuration/);
  assert.deepEqual(today.calls.invokes, []);

  // Every exported vault action takes the key.
  const code = source("../app/disaster-v4-actions.ts");
  const exported = [...code.matchAll(/export async function (disasterV4\w+)\(([^)]*)\)/g)].filter(match => match[1] !== "disasterV4FeaturedResponse");
  assert.equal(exported.length, 12);
  for (const [, name, params] of exported) assert.match(params, /vaultKey: unknown/, name);
});

/** The actions that name a cause, with the arguments after the route id (DESIGN PR-05 [C2]). */
const ROUTED_ACTIONS: Array<[string, string, unknown[]]> = [
  ["../app/cause-v2-actions.ts", "causeV2ReadRatingStatus", []],
  ["../app/cause-v2-actions.ts", "causeV2PrepareRating", [5]],
  ["../app/cause-v2-actions.ts", "causeV2ReadPayout", []],
  ["../app/cause-v2-actions.ts", "causeV2IsOrganizer", []],
  ["../app/cause-v2-actions.ts", "causeV2PrepareRelease", []],
  ["../app/cause-v2-actions.ts", "causeV2PrepareRefund", []],
  ["../app/cause-v2-actions.ts", "causeV2ReadPendingOperation", ["donate"]],
  ["../app/cause-v2-actions.ts", "causeV2PendingManageAction", []],
  ["../app/cause-v2-actions.ts", "causeV2PrepareManageAction", ["pause", true]],
  ["../app/cause-v2-actions.ts", "causeV2PrepareDonation", ["5.00"]],
  ["../app/cause-v2-edit-actions.ts", "causeV2PrepareMetadataEdit", [{ title: "A new title" }]],
  ["../app/cause-v2-edit-actions.ts", "causeV2PrepareGoalEdit", ["50.00"]],
  ["../app/cause-v2-edit-actions.ts", "causeV2CreateCoverEditTicket", ["image/jpeg", 1024]],
  ["../app/cause-v2-edit-actions.ts", "causeV2PendingEdit", []],
];

test("[C2] every Cause v2/v3 action reads the deployment its full route id names, never current", async () => {
  // USDC pinned, rollout off: v2 and v3 are both addressable, so only the id can tell them apart.
  const registry = () => loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault } });
  for (const [path, name, rest] of ROUTED_ACTIONS) {
    for (const [id, key] of [["v2-5", "v2"], ["v3-5", "v3"], ["5", "v2"]] as const) {
      const { api, calls } = causeActions(path, registry(), null);
      await api[name](id, ...rest);
      // PR-08/PR-09 replaced #209's v3 refusals: a gift and a goal edit on v3 now read the USDC cause (exact amounts).
      assert.deepEqual(calls.reads, [key], `${name} ${id} reads ${key}`);
    }
    // Cause v1 ids, malformed ids and padding never reach a Cause v2 contract.
    for (const id of ["v1-5", "v4-5", "v3-05", "v2-0", "abc", "", 5, null]) {
      const { api, calls } = causeActions(path, registry(), null);
      const result = await api[name](id, ...rest);
      assert.deepEqual(calls.reads, [], `${name} ${String(id)}`);
      if (name !== "causeV2IsOrganizer") assert.equal(result.ok, false, `${name} ${String(id)}`);
    }
  }
});

test("[C2] a bare id means Cause v2 only during the grace release; afterwards it is refused, and it never means v3", async () => {
  for (const [path, name, rest] of ROUTED_ACTIONS) {
    // Even with v3 current for everyone, a bare id is Cause v2 (an archive then), never the current deployment.
    const flippedRun = causeActions(path, flipped(), null);
    await flippedRun.api[name]("5", ...rest);
    assert.ok(!flippedRun.calls.reads.includes("v3"), `${name}: a bare id never resolves to v3`);
    const after = causeActions(path, loadRegistry({ pin: { v3: IDS.v3 }, bareIdGrace: false }), null);
    const refused = await after.api[name]("5", ...rest);
    assert.deepEqual(after.calls.reads, [], `${name}: no read for a bare id after the grace release`);
    if (name !== "causeV2IsOrganizer") assert.match(String(refused.error), /Invalid cause ID\./, name);
    const full = causeActions(path, loadRegistry({ pin: { v3: IDS.v3 }, bareIdGrace: false }), null);
    await full.api[name]("v2-5", ...rest);
    assert.deepEqual(full.calls.reads, ["v2"], `${name}: the full id keeps working`);
  }
  // Statically: no action resolves a deployment without the route id; only the organizer's own list reads Cause v2.
  for (const path of ["../app/cause-v2-actions.ts", "../app/cause-v2-edit-actions.ts", "../app/cause-v2-updates-actions.ts"]) {
    const code = source(path);
    assert.doesNotMatch(code, /routeDeployment\(|currentCauseDeployment\(/, path);
    assert.ok((code.match(/requireCauseDeployment\("v2"\)/g) ?? []).length <= 1, path);
    for (const [, name, params] of code.matchAll(/export async function (causeV2\w+)\((\w+)/g))
      if (!/Confirm|Check|Cancel|ReadOwnedCauses/.test(name)) assert.equal(params, "routeIdValue", `${path} ${name} takes the route id`);
  }
  assert.match(source("../app/cause-v2-updates-actions.ts"), /const \{ deployment, id \} = causeActionDeployment\(routeIdValue\);/);
});

test("[C2] check-operation and check-manage return the row's full route id, so a screen never shows v2-5's receipt on v3-5", async () => {
  const hash = "b".repeat(64);
  for (const [name, action] of [["causeV2CheckOperation", "donate"], ["causeV2CheckManageAction", "set_paused"]] as const) {
    for (const key of ["v2", "v3"] as const) {
      const row = { owner_id: ownerId, wallet_address: wallet, contract_id: IDS[key], campaign_id: "5", action, status: "confirmed",
        transaction_hash: hash, payload: { campaignId: "5" }, receipt: { action } };
      const { api } = causeActions("../app/cause-v2-actions.ts", flipped(), null, row);
      const result = await api[name](hash);
      assert.equal(result.routeId, `${key}-5`, `${name} ${key}`);
    }
  }
  // The donation screen accepts a receipt only under its own route id.
  assert.match(source("../components/screens/CauseV2DonationScreen.tsx"),
    /result\.routeId === undefined \|\| result\.routeId === routeId \? readReceipt\(result\.receipt, campaign\.id, tx\) : null/);
});

test("no write path selects the USDC deployment while SALAPI_USDC_ROLLOUT is unset, even with it pinned", async () => {
  for (const env of [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "nonsense", SALAPI_USDC_ROLLOUT_OWNERS: ownerId },
    { SALAPI_USDC_ROLLOUT: "preview", VERCEL_ENV: "production" }]) {
    const registry = loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault }, env });
    const label = JSON.stringify(env);
    for (const user of [ownerId, null]) {
      assert.equal(registry.causes.currentCauseDeployment(user).key, "v2", `${label}: new causes stay on Cause v2`);
      assert.equal(registry.vaults.currentVaultKey(user), "legacy-v4", `${label}: contributions stay on CB76`);
      assert.equal(registry.causes.causeDeploymentRole(registry.causes.requireCauseDeployment("v2"), user), "current", label);
    }
    assert.equal(registry.causes.causeDeploymentListed(registry.causes.requireCauseDeployment("v3")), false, `${label}: v3 listed nowhere`);
    for (const key of ["v1", "v2"] as const)
      assert.equal(registry.causes.causeDeploymentListingRole(registry.causes.requireCauseDeployment(key)), "current", `${label}: one main list`);
    // [C10] A gift follows the cause, not the phase: a v3 link reads the USDC cause (no USDC cause exists while off, so
    // the read finds none), with no market quote. PR-09 replaced #209's "does not take gifts yet" refusal.
    const gift = causeActions("../app/cause-v2-actions.ts", registry, null);
    assert.equal((await gift.api.causeV2PrepareDonation("v3-1", "5.00")).error, "STOP:v3");
    assert.deepEqual(gift.calls.reads, ["v3"]);
    assert.equal(gift.calls.prices, 0, "a USDC gift reads no quote");
    // A Cause v2 gift goes on exactly as before.
    const legacy = causeActions("../app/cause-v2-actions.ts", registry, null);
    await legacy.api.causeV2PrepareDonation("v2-1", "5.00");
    assert.deepEqual(legacy.calls.reads, ["v2"]);
  }
  // Create resolves where this account creates (Cause v2 while off) and every draft write is checked against it.
  assert.match(source("../app/create/page.tsx"), /deployment = currentCauseDeployment\(ownerId\);/);
  assert.match(source("../app/cause-v1-actions.ts"), /return draftWriteRefused\(ownerId, contractId\) \?\? saveCauseV1Draft\(ownerId, draftId, form, contractId\);/);
});

test("DESIGN §1.3: a new draft write is accepted only for the deployment this account creates on (never a client-named USDC id)", async () => {
  const ownerIdOther = "22222222-2222-4222-8222-222222222222";
  const run = (registry: Registry) => {
    const writes: Array<[string, unknown]> = [];
    const drafts = new Proxy({
      saveCauseV1Draft: async (_owner: unknown, _draft: unknown, _form: unknown, contractId: unknown) => { writes.push(["save", contractId]); return { ok: true }; },
      createCauseV1UploadTickets: async (...args: unknown[]) => { writes.push(["tickets", args[5]]); return { ok: true }; },
    } as Record<string, unknown>, { get: (target, key) => typeof key === "string" && key in target ? target[key] : () => { throw new Error(`Unexpected drafts.${String(key)}`); } });
    const exports = {} as Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>>;
    runInNewContext(transpiled("../app/cause-v1-actions.ts"), { exports, Buffer, URL, Error,
      process: { env: { ...registry.env, NEXT_PUBLIC_SITE_URL: "https://salapi.app" } },
      require(name: string) {
        if (name === "node:crypto") return crypto;
        if (name === "@stellar/stellar-sdk") return sdk;
        if (name === "@/lib/server/causeDeployments") return registry.causes;
        if (name === "@/lib/server/causeV1Drafts") return drafts;
        return strict(name, {});
      } });
    return { api: exports, writes };
  };
  const pinned = () => loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault } });
  // Rollout off: Cause v2 only. The USDC contract, Cause v1 (also the default), an unknown id: refused, nothing written.
  for (const contractId of [IDS.v3, IDS.v1, undefined, sdk.StrKey.encodeContract(Buffer.alloc(32, 77)), ""]) {
    const off = run(pinned());
    const saved = await off.api.causeV1SaveDraft(ownerId, null, {}, contractId);
    const tickets = await off.api.causeV1CreateUploadTickets(ownerId, "d", [], [], true, contractId);
    for (const result of [saved, tickets]) assert.match(String(result.error), /Cause deployment is not configured\./, String(contractId));
    assert.deepEqual(off.writes, [], String(contractId));
  }
  const today = run(pinned());
  await today.api.causeV1SaveDraft(ownerId, null, {}, IDS.v2);
  await today.api.causeV1CreateUploadTickets(ownerId, "d", [], [], true, IDS.v2);
  assert.deepEqual(today.writes, [["save", IDS.v2], ["tickets", IDS.v2]], "a Cause v2 draft is written as before");
  // A preview owner creates on v3, so v2 is refused for them while everyone else keeps v2.
  const preview = () => loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: ownerId } });
  const owner = run(preview());
  assert.match(String((await owner.api.causeV1SaveDraft(ownerId, null, {}, IDS.v2)).error), /Cause deployment is not configured\./);
  await owner.api.causeV1SaveDraft(ownerId, null, {}, IDS.v3);
  assert.deepEqual(owner.writes, [["save", IDS.v3]]);
  const other = run(preview());
  assert.match(String((await other.api.causeV1SaveDraft(ownerIdOther, null, {}, IDS.v3)).error), /Cause deployment is not configured\./);
  await other.api.causeV1SaveDraft(ownerIdOther, null, {}, IDS.v2);
  assert.deepEqual(other.writes, [["save", IDS.v2]]);
});
