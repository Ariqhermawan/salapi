import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as money from "../lib/money.ts";
import * as accountCopy from "../lib/i18n/revamp-account.ts";
import { legacyXlmModule } from "./legacy-xlm-fixture.mts";

type Result = { ok: boolean; pending?: boolean; hash?: string; link?: string; error?: string };
type Actions = Record<string, (...args: unknown[]) => Promise<Result>>;
const hash = "a".repeat(64);
const compile = (path: string, jsx = false) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) } }).outputText;
const codes = { disaster: compile("../app/disaster-actions.ts"), campaign: compile("../app/campaign-actions.ts") };

// SDK, auth and RPC are isolated. The campaign path confirms one stored intent;
// no live transaction is submitted.
function setup(feature: keyof typeof codes, options: { preview?: boolean; result?: Result; authFail?: boolean; eventFeed?: boolean; rollout?: Record<string, string> } = {}) {
  const calls = { auth: 0, reads: 0, invokes: 0, rpc: 0, consumes: 0, preparedSubmissions: 0 };
  const sandboxModule = { exports: {} as Actions };
  const sc = new Proxy({}, { get: () => (value: unknown) => value });
  const dependencies = {
    "@stellar/stellar-sdk": { nativeToScVal: (value: unknown) => value, scValToNative: (value: unknown) => value,
      StrKey: { isValidEd25519PublicKey: () => true, isValidContract: () => true },
      xdr: { ScVal: { scvVec: (value: unknown) => value } }, rpc: { Server: class {
        constructor() {
          calls.rpc++;
          if (!options.eventFeed) throw new Error("No provider request authorized");
        }
        async getHealth() { return { oldestLedger: 950, latestLedger: 1000 }; }
        async getEvents(request: { startLedger: number; filters: { type: string; contractIds: string[] }[] }) {
          assert.equal(request.startLedger, 950);
          assert.equal(request.filters[0].type, "contract");
          assert.equal(request.filters[0].contractIds[0], feature === "disaster" ? "d3" : "d4");
          const base = { type: "contract", ledger: 951, ledgerClosedAt: "2026-11-26T00:00:00Z", topic: ["confirmed", 1], txHash: hash };
          return { events: [
            { ...base, id: "current" },
            { ...base, id: "older-accepted", inSuccessfulContractCall: true },
            { ...base, id: "older-rejected", inSuccessfulContractCall: false },
            { ...base, id: "diagnostic", type: "diagnostic" },
          ] };
        }
      } } },
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: async () => [], circleDiscoveryLinks: () => ({}) },
    "@/lib/server/stellar": { sc, CONTRACTS: { tokenXlmSac: "test-token" }, RPC_URL: "https://isolated.invalid", disasterId: () => "d3", donationCampaignId: () => "d4", txLink: (value: string) => `https://stellar.expert/explorer/testnet/tx/${value}`, stroopsToPesos: () => 5, fmtPeso: () => "PHP 5",
      readContract: async (_id: string, method: string) => { calls.reads++; if (method === "version") return feature === "disaster" ? 3 : 4; if (method === "config") return { signers: ["wallet-a", "wallet-b", "wallet-c"], token: "test-token", cap_bps: 2000, timelock_ledgers: 20 }; if (method === "token") return "test-token"; if (method === "clock") return 1000n; if (method === "campaign") return { config: { creator: "wallet-a" } }; throw new Error(`Unexpected contract read ${method}`); },
      invokeAs: async () => { calls.invokes++; return options.result ?? { ok: false, pending: true, hash, error: "Submitted status is unknown" }; },
      submitPreparedContractCallAs: async () => { calls.preparedSubmissions++; return options.result ?? { ok: false, pending: true, hash, error: "Submitted status is unknown" }; } },
    "@/lib/server/userWallet": { currentWalletPublicKey: async () => null, getSigner: async () => { calls.auth++; if (options.authFail) throw new Error("Auth denied"); return { publicKey: "wallet-a", secret: "isolated-not-a-secret", demo: false }; }, getAuthenticatedSigner: async () => { calls.auth++; if (options.authFail) throw new Error("Auth denied"); return { publicKey: "wallet-a", secret: "isolated-not-a-secret", demo: false }; }, prepareAuthenticatedWallet: async () => { calls.auth++; if (options.authFail) throw new Error("Auth denied"); return { publicKey: "wallet-a", secret: "isolated-not-a-secret", demo: false }; } },
    "@/lib/money": money,
    "@/lib/disaster": { describeDisasterEvent: (action: string) => ({ action, kind: "other", counterparty: null, amount: null }), disasterError: (value: string) => value, disasterProposalId: () => 1n, parseDisasterAction: () => ["Pause"], requireDisasterMembership: () => {} },
    "@/lib/campaign-money": { campaignAmount: () => 10n },
    "@/lib/campaign": { campaignId: () => 1n, campaignError: (error: unknown) => error instanceof Error ? error.message : String(error), campaignStruct: (value: unknown) => value, parseCampaignConfig: () => ({ beneficiary: "wallet-b", cutBps: 500n, funding: 2000n, review: 3000n, approvers: ["wallet-c", "wallet-d", "wallet-e"], title: "Example" }), proofHash: () => hash, publicProofUrl: (value: string) => value },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId: "owner", address: "wallet-a" }),
      createConfirmationIntent: async (input: unknown) => ({ ...(input as object), id: "intent-id", ownerId: "owner", walletAddress: "wallet-a", expiresAt: "2099-01-01T00:00:00.000Z" }),
      consumeConfirmationIntent: async () => { calls.consumes++; return { id: "intent-id", action: "campaign_create", ownerId: "owner", walletAddress: "wallet-a", payload: { kind: "create", title: "Example", creator: "wallet-a", beneficiary: "wallet-b", token: "test-token", creatorCutBps: "500", fundingDeadline: "2000", reviewDeadline: "3000", approvers: ["wallet-c", "wallet-d", "wallet-e"] }, transactionXdr: "isolated-xdr", feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" }; },
      cancelConfirmationIntent: async () => true,
    },
    "@/lib/format-stroops": { formatStroops: (value: string | bigint) => String(value) },
    "@/lib/server/legacyXlmDonations": legacyXlmModule(options.rollout ?? {}),
    // The Vault's switch on: what it refuses while it is off is scripts/vault-hidden.test.mts.
    "@/lib/server/vaultShown": { vaultShown: async () => true, requireVaultShown: async () => {} }, "@/lib/vault-usdc": { VAULT_CLOSED: "closed" },
  };
  // This realm's Error, so the gate's message (thrown by the real lib/server/legacyXlmDonations.ts) survives `instanceof`.
  runInNewContext(codes[feature], { module: sandboxModule, exports: sandboxModule.exports, Buffer, Error, require: (name: string) => { assert.ok(name in dependencies, `Unexpected ${name}`); return dependencies[name as keyof typeof dependencies]; }, fetch: () => { throw new Error("No network request authorized"); } });
  return { api: sandboxModule.exports, calls };
}
const mutations = {
  disaster: [["disasterContribute", { amount: "5", currency: "tl" }], ["disasterPropose", { kind: "Pause" }], ["disasterApprove", "1"], ["disasterExecute", "1"]],
  campaign: [["campaignCreate", "intent-id"], ["campaignDonate", "intent-id"], ["campaignSubmitProof", "intent-id"], ["campaignApprove", "intent-id"], ["campaignRelease", "intent-id"], ["campaignRefund", "intent-id"], ["campaignCloseEmpty", "intent-id"]],
} as const;

for (const feature of ["disaster", "campaign"] as const) {
  test(`${feature}: recent proof uses retained ledgers and accepts contract events from current RPC`, async () => {
    const env = setup(feature, { eventFeed: true });
    const result = await env.api[`${feature}Events`]() as Result & { events: { id: string }[] };
    assert.equal(result.ok, true);
    assert.deepEqual(Array.from(result.events, event => event.id), ["older-accepted", "current"]);
    assert.equal(env.calls.invokes + env.calls.preparedSubmissions, 0);
  });
  test(`${feature}: pending mutations preserve hash/error without announcing success`, async () => {
    const methods = feature === "campaign" ? [mutations.campaign[0]] : mutations.disaster;
    for (const [method, ...args] of methods) {
      const env = setup(feature); const result = await env.api[method](...args);
      assert.equal(result.ok, false, method); assert.equal(result.pending, true, method); assert.equal(result.hash, hash, method); assert.equal(result.error, "Submitted status is unknown"); assert.ok(result.link?.endsWith(hash)); assert.equal(feature === "campaign" ? env.calls.preparedSubmissions : env.calls.invokes, 1, method);
    }
  });
  if (feature === "disaster") test("[C17] disaster: the original D3 vault takes no contribution in `default`; off and preview sign as before", async () => {
    const closed = setup(feature, { rollout: { SALAPI_USDC_ROLLOUT: "default" } });
    const refused = await closed.api.disasterContribute({ amount: "5", currency: "tl" });
    assert.equal(refused.ok, false);
    assert.equal(refused.error, legacyXlmModule().LEGACY_XLM_VAULT_CLOSED);
    assert.deepEqual(closed.calls, { auth: 0, reads: 0, invokes: 0, rpc: 0, consumes: 0, preparedSubmissions: 0 }, "refused before any read or signer");
    for (const rollout of [{}, { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "11111111-1111-4111-8111-111111111111" }] as Record<string, string>[]) {
      const open = setup(feature, { rollout, result: { ok: true, hash } });
      assert.equal((await open.api.disasterContribute({ amount: "5", currency: "tl" })).ok, true, JSON.stringify(rollout));
      assert.equal(open.calls.invokes, 1);
    }
  });
  test(`${feature}: action mismatch, definitive failures and signer failures cannot submit`, async () => {
    if (feature === "campaign") {
      for (const [method, ...args] of mutations.campaign.slice(1)) {
        const mismatch = setup(feature); assert.equal((await mismatch.api[method](...args)).ok, false, method);
        assert.equal(mismatch.calls.preparedSubmissions, 0, method);
      }
    }
    const methods = feature === "campaign" ? [mutations.campaign[0]] : mutations.disaster;
    for (const [method, ...args] of methods) {
      const failed = setup(feature, { result: { ok: false, error: "Definitive failure" } }); const result = await failed.api[method](...args); assert.equal(result.ok, false); assert.notEqual(result.pending, true); assert.equal(result.hash, undefined);
      const denied = setup(feature, { authFail: true }); assert.equal((await denied.api[method](...args)).ok, false); assert.equal(feature === "campaign" ? denied.calls.preparedSubmissions : denied.calls.invokes, 0);
    }
  });
  test(`${feature}: local preview denies all reads and submissions before auth/RPC`, async () => {
    const env = setup(feature, { preview: true });
    for (const [method, ...args] of mutations[feature]) assert.equal((await env.api[method](...args)).ok, false, method);
    const reads = feature === "disaster" ? ["disasterState", "disasterProposals", "disasterEvents"] : ["campaignState", "campaignEvents"];
    for (const method of reads) assert.equal((await env.api[method]()).ok, false, method);
    assert.deepEqual(env.calls, { auth: 0, reads: 0, invokes: 0, rpc: 0, consumes: 0, preparedSubmissions: 0 });
  });
}

test("actual CampaignScreen anonymous list/create links preserve only local next targets", () => {
  type Element = { type: string; props: Record<string, unknown> };
  const code = compile("../components/screens/CampaignScreen.tsx", true);
  for (const [id, initialCreate, expected] of [["", true, "/create"], ["", false, "/campaigns?mode=testnet"]] as const) {
    let cursor = 0; const sandboxModule = { exports: {} as { default(props: { id: string; initialCreate: boolean }): Element } };
    const jsx = (type: unknown, props: Record<string, unknown>): Element => ({ type: String(type), props });
    runInNewContext(code, { module: sandboxModule, exports: sandboxModule.exports, require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "react") return { useState: (initial: unknown) => [cursor++ === 0 ? { ok: true, viewer: null, now: "1000", campaigns: [], contractId: "example" } : typeof initial === "function" ? initial() : initial, () => {}], useRef: () => ({ current: null }), useEffect: () => {}, useCallback: (fn: unknown) => fn };
      if (name === "next/link") return { default: "Link" };
      if (name === "next/image") return { default: "Image" };
      if (name === "@/components/ui/kit") return { T: {}, Ico: new Proxy({}, { get: () => () => null }), Btn: "Btn", Card: "Card", PoweredByStellar: "PoweredByStellar" };
      if (name === "@/lib/ui/useUnresolvedSubmission") return { useUnresolvedSubmission: () => ({ locked: false }) };
      if (name === "@/lib/ui/useLegacyXlmDollars") return { useLegacyXlmDollars: () => ({ dollarsOnly: false, now: (stroops: string | bigint) => String(stroops) }) };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: "en" }) };
      if (name === "@/lib/i18n/revamp-campaign-discovery") return { campaignDiscoveryCopy: () => (key: string) => key };
      if (name === "@/lib/ui/useCirclesSignupIdentity") return { useCirclesSignupIdentity: () => ({
        identity: { status: "guest" }, refresh: () => {}, captureOwnerRevision: () => 0, isCurrentOwner: () => true,
      }) };
      if (name === "@/lib/i18n/revamp-account") return accountCopy;
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => { throw Error("Navigation forbidden in isolated sign-in rendering test"); } };
      if (name === "@/lib/local-preview") return { isLocalPreview: false, PREVIEW_WALLET: { address: "example" }, PREVIEW_CAMPAIGNS: [] };
      if (name.endsWith(".module.css")) return { default: {} };
      return {};
    } });
    const tree = sandboxModule.exports.default({ id, initialCreate });
    function nodes(value: unknown): Element[] { if (Array.isArray(value)) return value.flatMap(nodes); if (!value || typeof value !== "object" || !("props" in value)) return []; const node = value as Element; return [node, ...nodes(node.props.children)]; }
    const link = nodes(tree).find(node => node.type === "Link" && String(node.props.href).startsWith("/signin?next=")); assert.ok(link);
    const href = new URL(String(link.props.href), "http://localhost:3000"); assert.equal(href.searchParams.get("next"), expected);
  }
});
