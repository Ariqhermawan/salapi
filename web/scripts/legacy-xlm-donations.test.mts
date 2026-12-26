import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { Address, Keypair, nativeToScVal, rpc, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { campaignError, campaignId, campaignStruct, parseCampaignConfig, proofHash, publicProofUrl, type Campaign } from "../lib/campaign.ts";
import * as money from "../lib/campaign-money.ts";
import { formatStroops } from "../lib/format-stroops.ts";
import { formatIllustrativeUsd } from "../lib/money.ts";
import { d4CampaignDisplayTitle } from "../lib/d4-campaign-title.ts";
import { campaignDiscoveryView, d4CampaignStatus, d4CardStatus, d4CampaignStatusFilterLabel, d4CampaignStatusPresentation } from "../lib/campaign-discovery.ts";
import { parseRecurringCampaign, parseRecurringCreateInput, parseXlmStroops, recurringCampaignId, recurringConfigArgs,
  recurringProofFileHash, recurringStageArgs, recurringStageRefundable, type RecurringCampaign } from "../lib/recurring-campaign.ts";
import { circleDonationAmount, circleDonationTerms, parseCircleDonation } from "../lib/circles/donation.ts";
import type { CircleTestnetCampaignResult } from "../lib/circles/testnet.ts";
import * as legacyXlmCopy from "../lib/i18n/legacy-xlm-donations.ts";
import * as discoveryCopy from "../lib/i18n/revamp-campaign-discovery.ts";
import * as accountCopy from "../lib/i18n/revamp-account.ts";
import * as circlesCopy from "../lib/i18n/revamp-circles.ts";
import * as balanceCopy from "../lib/i18n/insufficient-balance.ts";
import * as contentCopy from "../lib/i18n/circles-content.ts";
import { RECURRING_CAMPAIGN_TEXT } from "../lib/i18n/recurring-campaign.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { campaignDonorBadge } from "../lib/ui/testnet-donor.ts";
import { legacyXlmModule, usdcRolloutModule } from "./legacy-xlm-fixture.mts";

// [C17] DESIGN.md PR-17b (owner Q10 "close"): the earlier Testnet XLM donation flows close to new gifts at the flip, the
// Cause v1 way. Each flow runs its real action module over the real gate and rollout switch; Stellar, Supabase and the
// confirmation store are stubbed, so nothing is signed or sent. Only `default` closes them; `off` and `preview` are
// unchanged, and refund, release and close-empty stay open in every phase. Creating a new D4 or D5 cause closes with the
// donations: such a cause could never receive one.

const OWNER = "11111111-1111-4111-8111-111111111111";
const PHASES = {
  off: {},
  preview: { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: OWNER },
  default: { SALAPI_USDC_ROLLOUT: "default" },
} as const satisfies Record<string, Record<string, string>>;
type Phase = keyof typeof PHASES;
const CLOSED = legacyXlmModule().LEGACY_XLM_DONATIONS_CLOSED;
const CREATE_CLOSED = legacyXlmModule().LEGACY_XLM_CREATE_CLOSED;
const INTENT = "22222222-2222-4222-8222-222222222222";
const D4_CONTRACT = "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU";
const D5_CONTRACT = "CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const key = (seed: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, seed));
const donor = key(51).publicKey(), creator = key(52).publicKey(), beneficiary = key(53).publicKey();
const reviewers = [54, 55, 56].map(seed => key(seed).publicKey());
const sc = {
  addr: (value: string) => new Address(value).toScVal(),
  i128: (value: bigint) => nativeToScVal(value, { type: "i128" }),
  u32: (value: number) => nativeToScVal(value, { type: "u32" }),
  u64: (value: bigint | number) => nativeToScVal(BigInt(value), { type: "u64" }),
  str: (value: string) => nativeToScVal(value, { type: "string" }),
  bytes: (value: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(value)),
};
const env = (phase: Phase): Record<string, string> => ({ ...PHASES[phase] });
type Result = Record<string, unknown> & { ok: boolean; error?: unknown };
type Actions = Record<string, (...args: unknown[]) => Promise<Result>>;

function transpile(path: string, jsx = false) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
  }).outputText;
}

/** A confirmation store holding one saved review; consuming it uses it up, as the real store does. */
function confirmations(wallet: string, calls: Calls) {
  let saved: Record<string, unknown> | null = null;
  return {
    getConfirmationWallet: async () => { calls.wallets++; return { ownerId: OWNER, address: wallet }; },
    createConfirmationIntent: async (input: Record<string, unknown>) => {
      saved = { ...input, id: INTENT, ownerId: OWNER, walletAddress: wallet, expiresAt: "2099-01-01T00:00:00.000Z" };
      return saved;
    },
    consumeConfirmationIntent: async (id: string, action: string) => {
      calls.consumed.push(action);
      if (id !== INTENT || !saved || saved.action !== action) throw new Error("Confirmation expired or action changed");
      const intent = saved; saved = null; return intent;
    },
    cancelConfirmationIntent: async () => true,
  };
}

/** `wallets` counts getConfirmationWallet: a refused prepare never reads the signed-in wallet. */
type Calls = { reads: string[]; prepared: string[]; consumed: string[]; signers: number; submitted: string[]; wallets: number };
const newCalls = (): Calls => ({ reads: [], prepared: [], consumed: [], signers: 0, submitted: [], wallets: 0 });
function stellar(calls: Calls, read: (method: string) => unknown) {
  return {
    CONTRACTS: { tokenXlmSac: XLM_SAC }, RPC_URL: "https://isolated.invalid", donationCampaignId: () => D4_CONTRACT, sc,
    txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    readContract: async (_id: string, method: string) => { calls.reads.push(method); return read(method); },
    prepareContractCallAs: async (_source: string, _id: string, method: string) => {
      calls.prepared.push(method); return { transactionXdr: `prepared-${method}`, feeStroops: "100" };
    },
    submitPreparedContractCallAs: async (_secret: string, _xdr: string, expected: { method: string }) => {
      calls.submitted.push(expected.method); return { ok: true, hash: "a".repeat(64), value: "" };
    },
  };
}
const signer = (calls: Calls) => ({ currentWalletPublicKey: async () => donor,
  getAuthenticatedSigner: async () => { calls.signers++; return { publicKey: donor, secret: "isolated-not-a-secret", demo: false }; } });

test("[C17] the gate closes only in `default`: off, unknown values and preview keep today's flows", () => {
  for (const settings of [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "USDC" }, PHASES.preview,
    { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "", VERCEL_ENV: "production" }]) {
    const gate = legacyXlmModule(settings);
    assert.equal(gate.legacyXlmDonationsOpen(), true, JSON.stringify(settings));
    assert.doesNotThrow(() => gate.refuseLegacyXlmDonation(), JSON.stringify(settings));
  }
  for (const settings of [PHASES.default, { SALAPI_USDC_ROLLOUT: " default " }]) {
    const gate = legacyXlmModule(settings);
    assert.equal(gate.legacyXlmDonationsOpen(), false);
    assert.throws(() => gate.refuseLegacyXlmDonation(), { message: CLOSED });
    assert.throws(() => gate.refuseLegacyXlmCreate(), { message: CREATE_CLOSED });
  }
  assert.doesNotThrow(() => legacyXlmModule(PHASES.preview).refuseLegacyXlmCreate());
  // An explicit phase wins over the switch (the page passes the harness phase, [C21]).
  assert.equal(legacyXlmModule(PHASES.default).legacyXlmDonationsOpen("off"), true);
  assert.equal(legacyXlmModule().legacyXlmDonationsOpen("default"), false);
});

// ---------------------------------------------------------------------------------------------------------------- D4

function d4Campaign(overrides: Record<string, unknown> = {}) {
  return { id: 1n, title: "Clinic supplies", state: ["Funding"],
    config: { creator, beneficiary, token: XLM_SAC, creator_cut_bps: 500, funding_deadline: 2000n, review_deadline: 3000n, approvers: reviewers },
    total: 30_000_000n, escrow: 30_000_000n, approvals: [] as string[], proof_hash: null as Buffer | null, proof_url: "", ...overrides };
}

function d4Actions(settings: Record<string, string>, campaign = d4Campaign(), clock = 1000n) {
  const calls = newCalls();
  const modules: Record<string, unknown> = {
    "@stellar/stellar-sdk": { rpc, scValToNative, StrKey },
    "@/lib/server/stellar": stellar(calls, method => method === "version" ? 4 : method === "token" ? XLM_SAC : method === "clock" ? clock
      : method === "campaign" ? campaign : method === "contribution" ? { amount: 30_000_000n, refunded: false } : null),
    "@/lib/server/userWallet": signer(calls),
    "@/lib/campaign-money": money,
    // The action builds its struct in its own realm; it is copied into this realm's Object, as the SDK expects.
    "@/lib/campaign": { campaignId, campaignError, campaignStruct: (fields: Parameters<typeof campaignStruct>[0]) => campaignStruct({ ...fields }),
      parseCampaignConfig, proofHash, publicProofUrl },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: async () => [], circleDiscoveryLinks: () => ({}) },
    "@/lib/server/confirmationIntent": confirmations(donor, calls),
    "@/lib/format-stroops": { formatStroops },
    "@/lib/server/legacyXlmDonations": legacyXlmModule(settings),
  };
  const exports = {} as Actions;
  runInNewContext(transpile("../app/campaign-actions.ts"), { exports, Buffer, Uint8Array, TextEncoder, URL, Date, require(name: string) {
    if (!(name in modules)) throw new Error(`Unexpected D4 dependency ${name}`);
    return modules[name];
  } });
  return { api: exports, calls };
}
const d4Donation = { kind: "donate", campaignId: "1", amountStroops: "12500000" };

for (const phase of ["off", "preview"] as const) test(`[C17] D4: a donation is prepared and signed as before in \`${phase}\``, async () => {
  const { api, calls } = d4Actions(env(phase));
  const prepared = await api.prepareCampaignConfirmation(d4Donation);
  assert.equal(prepared.ok, true, String(prepared.error));
  assert.equal(prepared.action, "campaign_donate");
  assert.equal((await api.campaignDonate(INTENT)).ok, true);
  assert.deepEqual(calls.submitted, ["donate"]);
});

test("[C17] D4: in `default` a new donation is refused before any read, and one reviewed before the flip is used up unsigned", async () => {
  const closed = d4Actions(env("default"));
  const refused = await closed.api.prepareCampaignConfirmation(d4Donation);
  assert.deepEqual({ ok: refused.ok, error: refused.error }, { ok: false, error: CLOSED });
  assert.deepEqual(closed.calls, newCalls());

  const settings = env("off");
  const flipped = d4Actions(settings);
  assert.equal((await flipped.api.prepareCampaignConfirmation(d4Donation)).ok, true);
  settings.SALAPI_USDC_ROLLOUT = "default";
  const late = await flipped.api.campaignDonate(INTENT);
  assert.deepEqual({ ok: late.ok, error: late.error }, { ok: false, error: CLOSED });
  assert.deepEqual(flipped.calls.consumed, ["campaign_donate"]);
  assert.equal(flipped.calls.signers, 0);
  assert.deepEqual(flipped.calls.submitted, []);
});

const d4Create = { kind: "create", input: { title: "New clinic", beneficiary, creatorCut: "5", fundingDeadline: "2000", reviewDeadline: "3000",
  approvers: reviewers } };

test("[C17] D4 create: a new cause is prepared and signed as before in `off` and `preview`", async () => {
  for (const phase of ["off", "preview"] as const) {
    const { api, calls } = d4Actions(env(phase));
    const prepared = await api.prepareCampaignConfirmation(d4Create);
    assert.equal(prepared.ok, true, `${phase}: ${String(prepared.error)}`);
    assert.equal(prepared.action, "campaign_create");
    assert.equal((await api.campaignCreate(INTENT)).ok, true, phase);
    assert.deepEqual(calls.submitted, ["create"], phase);
  }
});

test("[C17] D4 create: in `default` a new cause is refused before any read, and one reviewed before the flip is used up unsigned", async () => {
  const closed = d4Actions(env("default"));
  const refused = await closed.api.prepareCampaignConfirmation(d4Create);
  assert.deepEqual({ ok: refused.ok, error: refused.error }, { ok: false, error: CREATE_CLOSED });
  assert.deepEqual(closed.calls, newCalls());

  const settings = env("off");
  const flipped = d4Actions(settings);
  assert.equal((await flipped.api.prepareCampaignConfirmation(d4Create)).ok, true);
  settings.SALAPI_USDC_ROLLOUT = "default";
  const late = await flipped.api.campaignCreate(INTENT);
  assert.deepEqual({ ok: late.ok, error: late.error }, { ok: false, error: CREATE_CLOSED });
  assert.deepEqual(flipped.calls.consumed, ["campaign_create"]);
  assert.equal(flipped.calls.signers, 0);
  assert.deepEqual(flipped.calls.submitted, []);
});

test("[C17] D4: proof, approval, refund, release and close-empty stay open in `default`", async () => {
  const proof = { hash: "ab".repeat(32), url: "https://example.org/proof.pdf" };
  const cases = [
    // The signed-in wallet is the creator (proof) or one of the three reviewers (approval).
    { kind: "submit_proof", method: "campaignSubmitProof", clock: 2500n, request: proof,
      campaign: d4Campaign({ config: { ...d4Campaign().config, creator: donor } }) },
    { kind: "approve", method: "campaignApprove", clock: 2500n, campaign: d4Campaign({ state: ["PendingProof"], proof_hash: Buffer.alloc(32, 7),
      proof_url: "https://example.org/proof.pdf", config: { ...d4Campaign().config, approvers: [donor, reviewers[1], reviewers[2]] } }) },
    { kind: "refund", method: "campaignRefund", campaign: d4Campaign(), clock: 3500n },
    { kind: "release", method: "campaignRelease", clock: 2500n, campaign: d4Campaign({ state: ["PendingProof"], proof_hash: Buffer.alloc(32, 7),
      proof_url: "https://example.org/proof.pdf", approvals: reviewers.slice(0, 2) }) },
    { kind: "close_empty", method: "campaignCloseEmpty", campaign: d4Campaign({ total: 0n, escrow: 0n }), clock: 3500n },
  ];
  for (const item of cases as Array<(typeof cases)[number] & { request?: Record<string, string> }>) {
    const { api, calls } = d4Actions(env("default"), item.campaign, item.clock);
    const prepared = await api.prepareCampaignConfirmation({ kind: item.kind, campaignId: "1", ...item.request });
    assert.equal(prepared.ok, true, `${item.kind}: ${String(prepared.error)}`);
    assert.equal((await api[item.method](INTENT)).ok, true, item.kind);
    assert.deepEqual(calls.submitted, [item.kind]);
  }
});

// ---------------------------------------------------------------------------------------------------------------- D5

function d5Campaign(state = "Funding") {
  return { id: 1n, title: "Relief by stages", state: [state],
    config: { creator, beneficiary, token: XLM_SAC, creator_cut_bps: 500, funding_deadline: 2000n, review_deadline: 5000n, approvers: reviewers },
    total: 0n, escrow: 0n, current_stage: 0, proof_hash: null as Buffer | null, proof_url: "", approvals: [] as string[],
    stages: [{ amount: 10_000_000n, due_date: 2000n, funded: 0n, released: false }, { amount: 20_000_000n, due_date: 3000n, funded: 0n, released: false }] };
}

function d5Actions(settings: Record<string, string>, campaign = d5Campaign(), clock = 1000n,
  contribution: unknown = { amount: 0n, stages: [0n, 0n], refunded: false }) {
  const calls = newCalls();
  const modules: Record<string, unknown> = {
    "@stellar/stellar-sdk": { StrKey },
    "@/lib/server/stellar": stellar(calls, method => method === "version" ? 5 : method === "token" ? XLM_SAC : method === "clock" ? clock
      : method === "campaign" ? campaign : method === "contribution" ? contribution : null),
    "@/lib/server/userWallet": signer(calls),
    "@/lib/campaign-money": money,
    "@/lib/format-stroops": { formatStroops },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/campaign": { campaignError, campaignStruct: (fields: Parameters<typeof campaignStruct>[0]) => campaignStruct({ ...fields }) },
    "@/lib/recurring-campaign": { parseRecurringCampaign, parseRecurringCreateInput, parseRecurringContribution: (value: unknown) => value,
      recurringCampaignId, recurringCampaignNumericId: (input: string) => BigInt(input), recurringConfigArgs, recurringStageArgs,
      recurringStageRefundable: (value: { stages: bigint[] }, stage: number) => value.stages.slice(stage).reduce((total, item) => total + BigInt(item), 0n),
      proofHash, publicProofUrl },
    "@/lib/server/confirmationIntent": confirmations(donor, calls),
    "@/lib/server/legacyXlmDonations": legacyXlmModule(settings),
  };
  const exports = {} as Actions;
  runInNewContext(transpile("../app/recurring-campaign-actions.ts"), { exports, Buffer, TextEncoder, URL, Date,
    process: { env: { RECURRING_CAMPAIGN_CONTRACT: D5_CONTRACT } },
    require(name: string) { if (!(name in modules)) throw new Error(`Unexpected D5 dependency ${name}`); return modules[name]; } });
  return { api: exports, calls };
}
const d5Contribution = { kind: "donate", campaignId: "r1", amountStroops: "1000000" };

for (const phase of ["off", "preview"] as const) test(`[C17] D5: a contribution is prepared and signed as before in \`${phase}\``, async () => {
  const { api, calls } = d5Actions(env(phase));
  const prepared = await api.prepareRecurringCampaignConfirmation(d5Contribution);
  assert.equal(prepared.ok, true, String(prepared.error));
  assert.equal(prepared.action, "recurring_campaign_donate");
  assert.equal((await api.recurringCampaignDonate(INTENT)).ok, true);
  assert.deepEqual(calls.submitted, ["donate"]);
});

test("[C17] D5: in `default` a new contribution is refused before any read, and one reviewed before the flip is used up unsigned", async () => {
  const closed = d5Actions(env("default"));
  const refused = await closed.api.prepareRecurringCampaignConfirmation(d5Contribution);
  assert.deepEqual({ ok: refused.ok, error: refused.error }, { ok: false, error: CLOSED });
  assert.deepEqual(closed.calls, newCalls());

  const settings = env("preview");
  const flipped = d5Actions(settings);
  assert.equal((await flipped.api.prepareRecurringCampaignConfirmation(d5Contribution)).ok, true);
  settings.SALAPI_USDC_ROLLOUT = "default";
  const late = await flipped.api.recurringCampaignDonate(INTENT);
  assert.deepEqual({ ok: late.ok, error: late.error }, { ok: false, error: CLOSED });
  assert.deepEqual(flipped.calls.consumed, ["recurring_campaign_donate"]);
  assert.equal(flipped.calls.signers, 0);
  assert.deepEqual(flipped.calls.submitted, []);
});

const d5Create = { kind: "create", input: { title: "Relief by stages", beneficiary, creatorCut: "5", fundingDeadline: "2000",
  reviewDeadline: "5000", approvers: reviewers, stages: [{ amountStroops: "10000000", dueDate: "2000" }, { amountStroops: "20000000", dueDate: "3000" }] } };

test("[C17] D5 create: allowed in `off` and `preview`, refused in `default` (also for a review saved before the flip)", async () => {
  for (const phase of ["off", "preview"] as const) {
    const { api, calls } = d5Actions(env(phase));
    const prepared = await api.prepareRecurringCampaignConfirmation(d5Create);
    assert.equal(prepared.ok, true, `${phase}: ${String(prepared.error)}`);
    assert.equal((await api.recurringCampaignCreate(INTENT)).ok, true, phase);
    assert.deepEqual(calls.submitted, ["create"], phase);
  }
  const closed = d5Actions(env("default"));
  const refused = await closed.api.prepareRecurringCampaignConfirmation(d5Create);
  assert.deepEqual({ ok: refused.ok, error: refused.error }, { ok: false, error: CREATE_CLOSED });
  assert.deepEqual(closed.calls, newCalls());
  const settings = env("off");
  const flipped = d5Actions(settings);
  assert.equal((await flipped.api.prepareRecurringCampaignConfirmation(d5Create)).ok, true);
  settings.SALAPI_USDC_ROLLOUT = "default";
  const late = await flipped.api.recurringCampaignCreate(INTENT);
  assert.deepEqual({ ok: late.ok, error: late.error }, { ok: false, error: CREATE_CLOSED });
  assert.equal(flipped.calls.signers, 0);
  assert.deepEqual(flipped.calls.submitted, []);
});

test("[C17] D5: proof, approval and close-empty stay open in `default`", async () => {
  const funded = { amount: 10_000_000n, due_date: 2000n, funded: 10_000_000n, released: false };
  const later = { amount: 20_000_000n, due_date: 3000n, funded: 0n, released: false };
  const cases = [
    { kind: "submit_proof", method: "recurringCampaignSubmitProof", clock: 2500n, request: { hash: "cd".repeat(32), url: "https://example.org/stage-1.pdf" },
      campaign: { ...d5Campaign("Scheduled"), config: { ...d5Campaign().config, creator: donor }, total: 10_000_000n, escrow: 10_000_000n, stages: [funded, later] } },
    { kind: "approve", method: "recurringCampaignApprove", clock: 2500n, request: {},
      campaign: { ...d5Campaign("PendingProof"), config: { ...d5Campaign().config, approvers: [donor, reviewers[1], reviewers[2]] }, total: 10_000_000n,
        escrow: 10_000_000n, proof_hash: Buffer.alloc(32, 9), proof_url: "https://example.org/stage-1.pdf", stages: [funded, later] } },
    { kind: "close_empty", method: "recurringCampaignCloseEmpty", clock: 6000n, request: {}, campaign: d5Campaign("Refundable") },
  ];
  for (const item of cases) {
    const { api, calls } = d5Actions(env("default"), item.campaign, item.clock);
    const prepared = await api.prepareRecurringCampaignConfirmation({ kind: item.kind, campaignId: "r1", ...item.request });
    assert.equal(prepared.ok, true, `${item.kind}: ${String(prepared.error)}`);
    assert.equal((await api[item.method](INTENT)).ok, true, item.kind);
    assert.deepEqual(calls.submitted, [item.kind]);
  }
});

test("[C17] D5: an unspent-stage refund and a stage release stay open in `default`", async () => {
  const refundable = { ...d5Campaign("Refundable"), current_stage: 1, total: 15_000_000n, escrow: 5_000_000n,
    stages: [{ amount: 10_000_000n, due_date: 2000n, funded: 10_000_000n, released: true }, { amount: 20_000_000n, due_date: 3000n, funded: 5_000_000n, released: false }] };
  const refund = d5Actions(env("default"), refundable, 6000n, { amount: 5_000_000n, stages: [0n, 5_000_000n], refunded: false });
  assert.equal((await refund.api.prepareRecurringCampaignConfirmation({ kind: "refund", campaignId: "r1" })).ok, true);
  assert.equal((await refund.api.recurringCampaignRefund(INTENT)).ok, true);
  assert.deepEqual(refund.calls.submitted, ["refund"]);

  const ready = { ...d5Campaign("PendingProof"), total: 10_000_000n, escrow: 10_000_000n, proof_hash: Buffer.alloc(32, 9),
    proof_url: "https://example.org/stage-1.pdf", approvals: reviewers.slice(0, 2),
    stages: [{ amount: 10_000_000n, due_date: 2000n, funded: 10_000_000n, released: false }, { amount: 20_000_000n, due_date: 3000n, funded: 0n, released: false }] };
  const release = d5Actions(env("default"), ready, 2500n);
  const prepared = await release.api.prepareRecurringCampaignConfirmation({ kind: "release", campaignId: "r1" });
  assert.equal(prepared.ok, true, String(prepared.error));
  assert.equal((await release.api.recurringCampaignRelease(INTENT)).ok, true);
  assert.deepEqual(release.calls.submitted, ["release"]);
});

// ------------------------------------------------------------------------------------------------------------ Circles

const READY = { ok: true, available: true, donationOpen: true, status: "ready", network: "testnet", circleId: "tino-relief",
  contractId: "configured-d4", qaLabel: "QA Testnet · fictional cause",
  mapping: { campaignId: "8", creatorWallet: "creator", beneficiaryWallet: "beneficiary", approverWallets: ["a", "b", "c"],
    creatorCutBps: 0, fundingDeadline: "2000", reviewDeadline: "3000" },
  campaign: {}, now: "1000" } as CircleTestnetCampaignResult;

function circleDonate(settings: Record<string, string>) {
  const calls = { identity: 0, mapping: 0, invokes: 0 };
  const exports = {} as { donateCircleTestnet(value: unknown): Promise<Result> };
  const db = { select() { return db; }, eq() { return db; }, async maybeSingle() { return { error: null, data: { public_key: "saved-wallet" } }; } };
  const modules: Record<string, unknown> = {
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/legacyXlmDonations": legacyXlmModule(settings),
    "@/lib/circles/donation": { circleDonationAmount, circleDonationTerms, parseCircleDonation },
    "@/lib/campaign": { campaignError: () => "Definitive Testnet failure" },
    "@/lib/server/circlesSignup": { resolveCirclesSignupIdentity: async () => { calls.identity++; return { status: "verified", ownerId: OWNER }; } },
    "@/lib/server/circlesTestnet": { readCircleTestnetCampaign: async () => { calls.mapping++; return READY; } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: () => db }) },
    "@/lib/server/userWallet": { getAuthenticatedSigner: async () => ({ publicKey: "saved-wallet", secret: "isolated-not-a-secret", demo: false }) },
    "@/lib/server/stellar": { sc: { u64: (v: unknown) => v, addr: (v: unknown) => v, i128: (v: unknown) => v },
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
      invokeAs: async () => { calls.invokes++; return { ok: true, hash: "a".repeat(64) }; } },
  };
  runInNewContext(transpile("../app/circle-donation-actions.ts"), { exports, require(name: string) {
    if (!(name in modules)) throw new Error(`Unexpected Circles dependency ${name}`);
    return modules[name];
  } });
  const input = { circleId: "tino-relief", expectedOwnerId: OWNER, termsKey: circleDonationTerms(READY)!, amount: "1.0000001" };
  return { calls, run: () => exports.donateCircleTestnet(input) };
}

for (const phase of ["off", "preview"] as const) test(`[C17] Circles: a Testnet donation is signed as before in \`${phase}\``, async () => {
  const { calls, run } = circleDonate(env(phase));
  const result = await run();
  assert.equal(result.ok, true, String(result.error));
  assert.equal(calls.invokes, 1);
});

test("[C17] Circles: in `default` a donation is refused before any identity, mapping or wallet read", async () => {
  const { calls, run } = circleDonate(env("default"));
  const result = await run();
  assert.deepEqual({ ok: result.ok, error: result.error }, { ok: false, error: CLOSED });
  assert.deepEqual(calls, { identity: 0, mapping: 0, invokes: 0 });
});

// --------------------------------------------------------------------------------------------------------------- UI

type Element = { type: unknown; props: Record<string, unknown>; key?: string };
const jsx = (type: unknown, props: Record<string, unknown>, key?: string): Element => typeof type === "function" ? type(props) : { type, props, key };
function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  return [node, ...nodes(node.props.children)];
}
function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  return value && typeof value === "object" && "props" in value ? text((value as Element).props.children) : "";
}
const forbidden = (what: string) => () => { throw new Error(`Forbidden ${what}`); };
function hooks() {
  const states: unknown[] = [];
  let cursor = 0;
  return { states, reset() { cursor = 0; }, react: {
    useState(initial: unknown) { const i = cursor++; if (!(i in states)) states[i] = typeof initial === "function" ? (initial as () => unknown)() : initial;
      return [states[i], (value: unknown) => { states[i] = value; }]; },
    useRef: () => ({ current: null }), useEffect() {}, useCallback: (fn: unknown) => fn,
  } };
}
/** lib/ui/useLegacyXlmDollars for these screens: `dollarsOnlyView` is the viewer's money being USDC (owner decision,
 *  7 Dec 2026). Its estimate is marked so a test can see which stroops each figure came from. */
let dollarsOnlyView = false;
const legacyXlmDollars = { useLegacyXlmDollars: () => ({ dollarsOnly: dollarsOnlyView, now: (stroops: string | bigint) => `≈ $NOW(${stroops})` }) };
const closedNotice = (tree: unknown) => nodes(tree).find(node => node.props["data-testid"] === "legacy-xlm-closed");

function d4View(overrides: Partial<Campaign> = {}): Campaign {
  return { id: "1", title: "Clinic supplies", state: "Funding",
    config: { creator, beneficiary, token: XLM_SAC, creator_cut_bps: 500, funding_deadline: "2000", review_deadline: "3000", approvers: reviewers },
    total: "30000000", escrow: "30000000", proofHash: null, proofUrl: "", approvals: [], contribution: { amount: "30000000", refunded: false }, ...overrides };
}

/** CampaignScreen.tsx's imports, with every action, network and storage edge forbidden. `render` is the JSX factory. */
function campaignScreenRequire(state: ReturnType<typeof hooks>, locale: Locale, render: typeof jsx) {
  return (name: string): unknown => {
      if (name === "react/jsx-runtime") return { jsx: render, jsxs: render, Fragment: "Fragment" };
      if (name === "react") return state.react;
      if (name === "next/link") return { default: "Link" };
      if (name === "next/image") return { default: "Image" };
      if (name === "@phosphor-icons/react") return { BookmarkSimple: "BookmarkSimple", Heart: "Heart", ShareNetwork: "ShareNetwork", UserCircle: "UserCircle" };
      if (["@/components/D4CampaignGallery", "@/components/CampaignDonorActivity", "@/components/OrganizerProfileLink", "@/components/CampaignUpdateSubscription",
        "@/components/CampaignOrganizerUpdates", "@/components/screens/CampaignReviews", "@/components/screens/CampaignReportSheet",
        "@/components/ui/SubmissionStatusPanel", "@/components/ui/SuccessMotion"].includes(name)) return { default: name.split("/").at(-1) };
      if (["@/components/AvailableWalletBalance", "@/components/CampaignDonationBadge"].includes(name)) return { __esModule: true, default: () => null };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/components/ui/kit") return { Ico: new Proxy({}, { get: () => () => null }), T: {}, Btn: "Btn", Card: "Card", PoweredByStellar: "PoweredByStellar" };
      if (name === "@/lib/campaign-money") return money;
      if (name === "@/lib/campaign-discovery") return { d4CampaignStatusPresentation, CAUSES_CATALOG_PATH: "/causes" };
      if (name === "@/lib/d4-campaign-title") return { d4CampaignDisplayTitle };
      if (name === "@/lib/i18n/legacy-xlm-donations") return legacyXlmCopy;
      if (name === "@/lib/money") return { formatIllustrativeUsd };
      if (name === "@/lib/format-stroops") return { formatStroops };
      if (name === "@/lib/campaign") return { publicProofUrl };
      if (name === "@/lib/campaign-evidence") return {};
      if (name === "@/lib/local-preview") return { isLocalPreview: false, PREVIEW_WALLET: { address: donor }, PREVIEW_CAMPAIGNS: [],
        normalizePreviewCampaigns: (value: unknown) => value, previewEvidenceUrl: () => null };
      if (name === "@/lib/vault-campaign-media") return { vaultCampaignMedia: () => null };
      if (name === "@/lib/i18n/revamp-campaign-discovery") return discoveryCopy;
      if (name === "@/lib/i18n/revamp-account") return accountCopy;
      if (name === "@/lib/i18n/revamp-circles") return circlesCopy;
      if (name === "@/lib/i18n/insufficient-balance") return balanceCopy;
      if (name === "@/lib/i18n/circles-content") return contentCopy;
      if (name === "@/lib/circles/seed") return { SEED_CIRCLES: [] };
      if (name === "@/lib/ui/testnet-donor") return { campaignDonorBadge };
      if (name === "@/lib/ui/useLegacyXlmDollars") return legacyXlmDollars;
      if (name === "@/lib/ui/useCirclesSignupIdentity") return { useCirclesSignupIdentity: () => ({ identity: { status: "guest" }, refresh() {},
        captureOwnerRevision: () => 0, isCurrentOwner: () => true }) };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => forbidden("navigation") };
      if (name === "@/lib/ui/useUnresolvedSubmission") return { useUnresolvedSubmission: () => ({ locked: false, run: forbidden("submission") }) };
      if (name === "@/lib/campaign-preview-storage") return { saveCampaignPreview: forbidden("storage") };
      if (name === "@/app/campaign-actions") return new Proxy({}, { get: () => forbidden("action") });
      if (name === "@/app/campaign-donor-actions") return { campaignDonorRecord: forbidden("action") };
      if (name === "@/app/campaign-saved-actions") return { readAccountSavedCampaigns: forbidden("action"), setAccountSavedCampaign: forbidden("action") };
      if (name === "@/components/PressGuard") return { Guarded: "div" };
      if (name.endsWith(".module.css")) return { default: {} };
      throw new Error(`Unexpected CampaignScreen dependency ${name}`);
  };
}

/** The real D4 CampaignCard (components/screens/CampaignScreen.tsx). */
function d4Card(campaign: Campaign, options: { donationsClosed: boolean; detail?: boolean; viewer?: string | null; now?: bigint; locale?: Locale }) {
  const state = hooks();
  const exports = {} as { cardForTest(props: unknown): Element };
  runInNewContext(`${transpile("../components/screens/CampaignScreen.tsx", true)}\nexports.cardForTest = CampaignCard;`, {
    exports, fetch: forbidden("network"), sessionStorage: { getItem: forbidden("storage"), setItem: forbidden("storage") },
    require: campaignScreenRequire(state, options.locale ?? "en", jsx),
  });
  const opens: string[] = [];
  state.reset();
  const tree = exports.cardForTest({ c: campaign, now: options.now ?? 1000n, viewer: options.viewer === undefined ? donor : options.viewer,
    busy: false, detail: options.detail ?? true, run: forbidden("run"), saved: false, saveBusy: false, saveMessage: "", onSave() {},
    onOpenDonation(c: Campaign) { opens.push(c.id); }, onPreviewUpdate: forbidden("storage"), donationsClosed: options.donationsClosed });
  return { tree, opens };
}
const donateControl = (tree: unknown) => nodes(tree).filter(node => node.props.id === "campaign-donate-1"
  || String(node.props.href ?? "").startsWith("/signin?next=") || text(node) === "Donate · Review amount");

test("[C17] D4 detail: `default` shows a closed state in place of Donate; with the rollout off the page is unchanged", () => {
  for (const viewer of [donor, null]) {
    const open = d4Card(d4View(), { donationsClosed: false, viewer }).tree;
    assert.ok(donateControl(open).length > 0, "Donate (or Sign in to donate) while open");
    assert.equal(closedNotice(open), undefined);
    assert.equal(nodes(open).find(node => node.props["aria-label"] === "Cause actions")?.props["data-closed"], undefined);
    assert.match(text(nodes(open).find(node => node.props["data-testid"] === "campaign-lifecycle-status")), /Open for contributions/);

    const closed = d4Card(d4View(), { donationsClosed: true, viewer }).tree;
    assert.deepEqual(donateControl(closed), [], "no Donate, Sign in to donate or amount form: no dead button");
    // The Cause v1 legacy block: Save, Share and a primary "Browse current Causes" where Donate was.
    const actions = nodes(closed).find(node => node.props["aria-label"] === "Cause actions");
    assert.equal(actions?.props["data-closed"], undefined);
    const browse = nodes(actions).filter(node => node.type === "Link" && node.props.href === "/causes");
    assert.equal(browse.length, 1);
    assert.equal(browse[0].props["data-testid"], "legacy-xlm-browse");
    assert.equal(text(browse[0]), "Browse current Causes");
    const notice = closedNotice(closed);
    assert.ok(notice, "the closed state replaces Donate");
    assert.equal(notice.props.role, "status");
    assert.match(text(notice), /Legacy cause/);
    assert.match(text(notice), /takes no new donations\. Refunds, payouts, proof and history stay available\./);
    assert.equal(nodes(notice).some(node => node.type === "Link"), false, "on the detail the button is in the action bar");
    assert.equal(text(nodes(closed).find(node => node.props["data-testid"] === "campaign-lifecycle-status")), "Closed to new donations");
  }
});

test("[C17] D4 list card: `default` drops the inline amount form; refunds stay offered after review closes", () => {
  const open = d4Card(d4View(), { donationsClosed: false, detail: false }).tree;
  assert.ok(nodes(open).some(node => node.type === "Btn" && text(node) === "Donate · Review amount"));
  const closed = d4Card(d4View(), { donationsClosed: true, detail: false }).tree;
  assert.deepEqual(donateControl(closed), []);
  assert.ok(closedNotice(closed));

  // After review closes without two approvals, the donor's refund is offered exactly as before, and no closed notice
  // shows (the cause no longer takes donations under its own terms).
  for (const donationsClosed of [false, true]) {
    const refund = d4Card(d4View(), { donationsClosed, now: 3500n }).tree;
    assert.ok(nodes(refund).some(node => node.type === "Btn" && text(node) === "Claim full refund"), String(donationsClosed));
    assert.equal(closedNotice(refund), undefined);
  }
});

test("[C17] the closed state reads in all four locales", () => {
  for (const locale of LOCALES) {
    const copy = legacyXlmCopy.legacyXlmClosedCopy(locale);
    for (const value of Object.values(copy)) assert.ok(value.trim().length > 0, locale);
    if (locale !== "en") for (const field of ["chip", "status", "notice", "browse"] as const)
      assert.notEqual(copy[field], legacyXlmCopy.LEGACY_XLM_CLOSED_COPY.en[field], `${locale}.${field} is translated`);
    const tree = d4Card(d4View(), { donationsClosed: true, locale }).tree;
    const notice = closedNotice(tree);
    assert.ok(notice);
    for (const field of ["chip", "notice"] as const) assert.ok(text(notice).includes(copy[field]), `${locale}.${field}`);
    assert.equal(text(nodes(tree).find(node => node.props["data-testid"] === "legacy-xlm-browse")), copy.browse, `${locale}.browse`);
    assert.equal(text(nodes(tree).find(node => node.props["data-testid"] === "campaign-lifecycle-status")), copy.status);
  }
});

/** The real CampaignScreen at `/campaigns?create=1` with a loaded Testnet state (its first state); components stay unexpanded. */
function d4CreatePage(options: { donationsClosed: boolean; viewer?: string | null; id?: string; initialCreate?: boolean; locale?: Locale }) {
  const state = hooks();
  state.states[0] = { ok: true, contractId: D4_CONTRACT, viewer: options.viewer === undefined ? donor : options.viewer, now: "1000", campaigns: [] };
  const exports = {} as { default(props: unknown): Element };
  const plain = (type: unknown, props: Record<string, unknown>, key?: string): Element => ({ type, props, key });
  runInNewContext(transpile("../components/screens/CampaignScreen.tsx", true), {
    exports, fetch: forbidden("network"), sessionStorage: { getItem: forbidden("storage"), setItem: forbidden("storage") },
    require: campaignScreenRequire(state, options.locale ?? "en", plain),
  });
  state.reset();
  return exports.default({ id: options.id ?? "", initialCreate: options.initialCreate ?? true, donationsClosed: options.donationsClosed });
}
const createForm = (tree: unknown) => nodes(tree).filter(node => typeof node.type === "function" && node.type.name === "CreateCampaign");
const createClosed = (tree: unknown) => nodes(tree).find(node => node.props["data-testid"] === "legacy-xlm-create-closed");

test("[C17] D4 create: `default` offers the current Create flow in place of the earlier form; off is unchanged", () => {
  const open = d4CreatePage({ donationsClosed: false });
  assert.equal(createForm(open).length, 1, "the D4 create form while the rollout is off");
  assert.equal(createClosed(open), undefined);
  const guestOpen = d4CreatePage({ donationsClosed: false, viewer: null });
  assert.ok(nodes(guestOpen).some(node => node.type === "Link" && node.props.href === `/signin?next=${encodeURIComponent("/create")}`));

  for (const viewer of [donor, null]) {
    const closed = d4CreatePage({ donationsClosed: true, viewer });
    assert.deepEqual(createForm(closed), [], "no earlier create form, so no dead Review cause terms button");
    const notice = createClosed(closed);
    assert.ok(notice);
    assert.equal(notice.props.role, "status");
    assert.match(text(notice), /Closed to new causes/);
    assert.match(text(notice), /New causes are created on Salapi Causes\./);
    assert.ok(nodes(notice).some(node => node.type === "Link" && node.props.href === "/create" && text(node) === "Create a cause"));
  }
  for (const locale of LOCALES) {
    const copy = legacyXlmCopy.LEGACY_XLM_CLOSED_COPY[locale];
    const notice = createClosed(d4CreatePage({ donationsClosed: true, locale }));
    for (const field of ["createChip", "createNotice", "createLink"] as const) assert.ok(text(notice).includes(copy[field]), `${locale}.${field}`);
    if (locale !== "en") for (const field of ["createChip", "createNotice", "createLink"] as const)
      assert.notEqual(copy[field], legacyXlmCopy.LEGACY_XLM_CLOSED_COPY.en[field], `${locale}.${field} is translated`);
  }
  // A cause's own page (`?id=N`) shows no create block either way.
  assert.equal(createClosed(d4CreatePage({ donationsClosed: true, id: "1", initialCreate: false })), undefined);
});

test("[C17] D4 status labels: Funding reads closed in `default`; every other status is the contract's own", () => {
  for (const locale of LOCALES) {
    const funding = d4View();
    assert.deepEqual(d4CampaignStatusPresentation(funding, 1000n, locale, { donationsClosed: true }),
      { tone: "closed", label: legacyXlmCopy.LEGACY_XLM_CLOSED_COPY[locale].status, accessibleLabel: legacyXlmCopy.LEGACY_XLM_CLOSED_COPY[locale].status });
    assert.equal(d4CampaignStatusPresentation(funding, 1000n, locale).tone, "open");
    assert.equal(d4CampaignStatusFilterLabel("Funding", locale, { donationsClosed: true }), legacyXlmCopy.LEGACY_XLM_CLOSED_COPY[locale].status);
    assert.equal(d4CampaignStatusFilterLabel("Funding", locale), discoveryCopy.campaignDiscoveryCopy(locale)("Open for contributions"));
    for (const [campaign, now] of [[funding, 2500n], [funding, 3500n], [d4View({ state: "Released", escrow: "0" }), 3500n]] as const)
      assert.deepEqual(d4CampaignStatusPresentation(campaign, now, locale, { donationsClosed: true }), d4CampaignStatusPresentation(campaign, now, locale));
  }
});

function d5View(state: RecurringCampaign["state"] = "Funding", overrides: Partial<RecurringCampaign> = {}): RecurringCampaign {
  return { id: "1", title: "Relief by stages", state,
    config: { creator, beneficiary, token: XLM_SAC, creator_cut_bps: 500, funding_deadline: "2000", review_deadline: "5000", approvers: reviewers },
    total: "5000000", escrow: "5000000", current_stage: 0, proofHash: null, proofUrl: "", approvals: [],
    stages: [{ amount: "10000000", due_date: "2000", funded: "5000000", released: false }, { amount: "20000000", due_date: "3000", funded: "0", released: false }],
    contribution: { amount: "5000000", stages: ["5000000", "0"], refunded: false }, ...overrides };
}

/** The real RecurringCampaignScreen with a loaded Testnet view (its first state), every action forbidden. */
function d5Screen(campaign: RecurringCampaign, options: { donationsClosed: boolean; viewer?: string | null; now?: string; locale?: Locale }) {
  const state = hooks();
  state.states[0] = { ok: true, contractId: D5_CONTRACT, viewer: options.viewer === undefined ? donor : options.viewer, now: options.now ?? "1000", campaigns: [campaign] };
  const exports = {} as { default(props: unknown): Element };
  runInNewContext(transpile("../components/screens/RecurringCampaignScreen.tsx", true), { exports, require(name: string) {
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
    if (name === "react") return state.react;
    if (name === "next/link") return { default: "Link" };
    if (name === "@/components/ui/kit") return { Ico: new Proxy({}, { get: () => () => null }), T: {}, Btn: "Btn", Card: "Card", PoweredByStellar: "PoweredByStellar" };
    if (name === "@/components/PressGuard") return { Guarded: "div" };
    if (name === "@/components/ui/SubmissionStatusPanel") return { default: "SubmissionStatusPanel" };
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale: options.locale ?? "en" }) };
    if (name === "@/lib/ui/useUnresolvedSubmission") return { useUnresolvedSubmission: () => ({ locked: false, run: forbidden("submission") }) };
    if (name === "@/lib/ui/useGoBack") return { useGoBack: () => forbidden("navigation") };
    if (name === "@/lib/local-preview") return { isLocalPreview: false };
    if (name === "@/lib/i18n/recurring-campaign") return { RECURRING_CAMPAIGN_TEXT };
    if (name === "@/lib/i18n/legacy-xlm-donations") return legacyXlmCopy;
    if (name === "@/lib/i18n/insufficient-balance") return balanceCopy;
    if (name === "@/lib/campaign-discovery") return { CAUSES_CATALOG_PATH: "/causes" };
    if (name === "@/lib/recurring-campaign-preview") return { RECURRING_CAMPAIGN_PREVIEW_NOW: 1_800_000_000n,
      recurringCampaignFixture: forbidden("fixture"), recurringCampaignFixtureName: () => "funding" };
    if (name === "@/lib/format-stroops") return { formatStroops };
    if (name === "@/lib/ui/useLegacyXlmDollars") return legacyXlmDollars;
    if (name === "@/lib/recurring-campaign") return { parseXlmStroops, recurringProofFileHash, recurringStageRefundable };
    if (name === "@/app/recurring-campaign-actions") return new Proxy({}, { get: () => forbidden("action") });
    throw new Error(`Unexpected RecurringCampaignScreen dependency ${name}`);
  } });
  state.reset();
  return exports.default({ id: `r${campaign.id}`, donationsClosed: options.donationsClosed });
}
const contributeControl = (tree: unknown) => nodes(tree).filter(node => (node.type === "Btn" && text(node) === "Review contribution")
  || (node.type === "input" && node.props.placeholder === "1.0000000"));
const d5State = (tree: unknown) => text(nodes(tree).find(node => node.type === "strong" && node.props["aria-label"] === "Current stage status"));

test("[C17] D5 detail: `default` shows a closed state in place of the contribution form; off is unchanged", () => {
  const open = d5Screen(d5View(), { donationsClosed: false });
  assert.equal(contributeControl(open).length, 2, "amount field and Review contribution while open");
  assert.equal(closedNotice(open), undefined);
  assert.equal(d5State(open), "Open for contributions");

  for (const viewer of [donor, null]) {
    const closed = d5Screen(d5View(), { donationsClosed: true, viewer });
    assert.deepEqual(contributeControl(closed), [], "no amount field and no Review contribution: no dead button");
    const notice = closedNotice(closed);
    assert.ok(notice);
    assert.match(text(notice), /takes no new donations/);
    assert.ok(nodes(notice).some(node => node.type === "Link" && node.props.href === "/causes" && (node.props.style as { minHeight?: number } | undefined)?.minHeight === 44),
      "a 44 px tap target");
    assert.equal(d5State(closed), "Closed to new donations");
    if (!viewer) {
      assert.ok(text(closed).includes(legacyXlmCopy.LEGACY_XLM_CLOSED_COPY.en.recurringGuest), "guests are asked to sign in to manage or claim");
      assert.doesNotMatch(text(closed), /contribute to/);
    }
  }
  assert.match(text(d5Screen(d5View(), { donationsClosed: false, viewer: null })), /contribute to/, "the guest line while open is unchanged");
  for (const locale of LOCALES) {
    const closed = d5Screen(d5View(), { donationsClosed: true, locale });
    assert.ok(text(closedNotice(closed)).includes(legacyXlmCopy.LEGACY_XLM_CLOSED_COPY[locale].notice), locale);
    const copy = legacyXlmCopy.LEGACY_XLM_CLOSED_COPY[locale];
    assert.ok(text(d5Screen(d5View(), { donationsClosed: true, viewer: null, locale })).includes(copy.recurringGuest), `${locale}.recurringGuest`);
    if (locale !== "en") assert.notEqual(copy.recurringGuest, legacyXlmCopy.LEGACY_XLM_CLOSED_COPY.en.recurringGuest, `${locale}.recurringGuest is translated`);
  }
});

test("[C17] D5: the unspent-stage refund is offered in `default` exactly as before", () => {
  const refundable = d5View("Refundable", { current_stage: 1, total: "15000000", escrow: "5000000",
    stages: [{ amount: "10000000", due_date: "2000", funded: "10000000", released: true }, { amount: "20000000", due_date: "3000", funded: "5000000", released: false }],
    contribution: { amount: "5000000", stages: ["0", "5000000"], refunded: false } });
  for (const donationsClosed of [false, true]) {
    const tree = d5Screen(refundable, { donationsClosed, now: "6000" });
    assert.ok(nodes(tree).some(node => node.type === "Btn" && text(node) === "Review unspent-stage refund"), String(donationsClosed));
    assert.equal(closedNotice(tree), undefined);
  }
});

/** Run `body` as a viewer whose money is USDC (`dollars`) or on XLM, restoring the default after. */
function asViewer<T>(dollars: boolean, body: () => T): T {
  dollarsOnlyView = dollars;
  try { return body(); } finally { dollarsOnlyView = false; }
}

test("no XLM after the flip: a USDC viewer reads a D4 cause's figures as estimates; a viewer on XLM is unchanged", () => {
  for (const detail of [true, false]) {
    const xlm = asViewer(false, () => text(d4Card(d4View(), { donationsClosed: true, detail }).tree));
    assert.match(xlm, /3 Testnet XLM/, "off and a non-owner in preview keep the exact XLM");
    assert.match(xlm, /≈ \$0\.34/, "and the fixed illustrative estimate");
    const dollars = asViewer(true, () => text(d4Card(d4View(), { donationsClosed: true, detail }).tree));
    assert.doesNotMatch(dollars, /XLM/, `detail=${detail}`);
    assert.match(dollars, /≈ \$NOW\(30000000\)/, "total, escrow and the donor's held contribution");
    assert.doesNotMatch(dollars, /\$0\.34/, "no fixed illustrative rate");
    assert.match(dollars, /On release: ≈ \$NOW\(28500000\) to beneficiary, ≈ \$NOW\(1500000\) to creator \(5%\)\./);
  }
  // A refunded contribution is a past movement: it says Refunded, never a figure at today's quote.
  const refunded = asViewer(true, () => text(d4Card(d4View({ contribution: { amount: "30000000", refunded: true } }), { donationsClosed: true }).tree));
  assert.match(refunded, /recorded contribution: Refunded/);
  assert.doesNotMatch(refunded, /XLM/);
  // The cause page's own disclosure line names no XLM for that viewer.
  const page = (dollars: boolean) => asViewer(dollars, () => text(d4CreatePage({ donationsClosed: true, id: "1", initialCreate: false })));
  assert.match(page(false), /Stellar Testnet · valueless XLM, no fiat payment/);
  assert.match(page(true), /Stellar Testnet · no fiat payment/);
  assert.doesNotMatch(page(true), /XLM/);
});

test("no XLM after the flip: a USDC viewer reads a D5 cause's stages, totals and refund as estimates", () => {
  const refundable = d5View("Refundable", { current_stage: 1, total: "15000000", escrow: "5000000",
    stages: [{ amount: "10000000", due_date: "2000", funded: "10000000", released: true }, { amount: "20000000", due_date: "3000", funded: "5000000", released: false }],
    contribution: { amount: "5000000", stages: ["0", "5000000"], refunded: false } });
  for (const campaign of [d5View(), refundable]) {
    const now = campaign.state === "Refundable" ? "6000" : "1000";
    const xlm = asViewer(false, () => text(d5Screen(campaign, { donationsClosed: true, now })));
    assert.match(xlm, /Testnet XLM/);
    const dollars = asViewer(true, () => text(d5Screen(campaign, { donationsClosed: true, now })));
    assert.doesNotMatch(dollars, /XLM/);
    assert.match(dollars, /Funded: ≈ \$NOW\(\d+\) \/ ≈ \$NOW\(\d+\)/);
    assert.match(dollars, /Stellar Testnet/);
  }
  assert.match(asViewer(true, () => text(d5Screen(refundable, { donationsClosed: true, now: "6000" }))), /Unspent refundable allocation: ≈ \$NOW\(5000000\)/);
  for (const locale of LOCALES)
    assert.doesNotMatch(asViewer(true, () => text(d5Screen(d5View(), { donationsClosed: true, locale }))), /XLM/, locale);
});

/** app/campaigns/page.tsx with the real gate and switch reading `settings`; `harness` is the dev/CI phase cookie [C21]. */
async function campaignsPage(settings: Record<string, string>, harness: "default" | null = null) {
  const exports = {} as { default(props: unknown): Promise<Element> };
  runInNewContext(transpile("../app/campaigns/page.tsx", true), { exports, require(name: string) {
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
    if (name === "next/navigation") return { redirect: forbidden("redirect") };
    for (const screen of ["CampaignScreen", "RecurringCampaignScreen", "CampaignCausesScreen", "CirclesDiscoverScreen"])
      if (name === `@/components/screens/${screen}`) return { default: screen };
    if (name === "@/components/CampaignDiscoveryNav") return { default: "CampaignDiscoveryNav" };
    if (name === "@/lib/campaign-discovery") return { campaignDiscoveryView, CAUSES_CATALOG_PATH: "/causes" };
    if (name === "@/lib/local-preview") return { isLocalPreview: false };
    if (name === "@/lib/server/e2eHarness") return { harnessRolloutPhase: async () => harness };
    if (name === "@/lib/server/usdcRollout") return usdcRolloutModule(settings);
    if (name === "@/lib/server/legacyXlmDonations") return legacyXlmModule(settings);
    throw new Error(`Unexpected campaigns page dependency ${name}`);
  } });
  const screen = async (params: Record<string, string>, type: string) =>
    nodes(await exports.default({ searchParams: Promise.resolve(params) })).find(node => node.type === type);
  return [await screen({ id: "1" }, "CampaignScreen"), await screen({ id: "r1" }, "RecurringCampaignScreen"),
    await screen({ mode: "testnet" }, "CampaignCausesScreen"), await screen({ create: "1" }, "CampaignScreen")];
}

test("[C17] /campaigns closes D4 and D5 donate entry points in `default` only (the harness cookie drives it in E2E)", async () => {
  for (const [settings, harness, closed] of [[env("off"), null, false], [env("preview"), null, false], [env("default"), null, true],
    [env("off"), "default", true]] as const) {
    const screens = await campaignsPage(settings, harness);
    for (const screen of screens) {
      assert.ok(screen);
      assert.equal(screen.props.donationsClosed, closed, `${JSON.stringify(settings)} harness=${harness}`);
    }
  }
});

test("[C17] organizer profile: a D4 card still in funding reads Closed in `default` only", async () => {
  const funding = d4View();
  assert.equal(d4CardStatus(funding, 1000n), "Funding");
  assert.equal(d4CardStatus(funding, 1000n, { donationsClosed: true }), "Closed");
  for (const [campaign, now] of [[funding, 2500n], [funding, 3500n], [d4View({ total: "0", escrow: "0" }), 3500n],
    [d4View({ state: "Released", escrow: "0" }), 3500n], [d4View({ state: "Closed", escrow: "0" }), 3500n]] as const) {
    assert.equal(d4CardStatus(campaign, now, { donationsClosed: true }), d4CardStatus(campaign, now), `${campaign.state}@${now}`);
    const text = d4CampaignStatus(campaign, now);
    assert.equal(d4CardStatus(campaign, now), text === "Ended" || text === "Ready to close" ? "Closed" : text === "Refund available" ? "Refunds open" : text, "the card mapping it replaces");
  }
  const load = (settings: Record<string, string>, harness: "default" | null = null, made: boolean | null | "slow" = true, photo = "", registered = true) => {
    const exports = {} as { default(props: unknown): Promise<Element>; generateMetadata(props: unknown): Promise<unknown> };
    runInNewContext(transpile("../app/organizer/[username]/page.tsx", true), { exports, Error, setTimeout, clearTimeout, require(name: string) {
      if (name === "react") return { cache: (read: unknown) => read };
      if (name === "@/lib/server/publicAccountPhoto") return { readPublicAccountPhotos: async () => ({ photos: new Map(photo ? [[creator, photo]] : []) }) };
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "next/navigation") return { notFound: forbidden("notFound") };
      if (name === "@stellar/stellar-sdk") return { StrKey };
      if (name === "@/lib/local-preview") return { isLocalPreview: false };
      if (name === "@/lib/prototype-causes") return { PROTOTYPE_CAUSES: [] };
      if (name === "@/components/screens/OrganizerProfileScreen") return { default: "OrganizerProfileScreen" };
      if (name === "@/lib/server/stellar") return { CONTRACTS: { usernameRegistry: "registry" }, sc: { str: (value: string) => value },
        readContract: async () => { if (!registered) throw new Error("HostError: Error(Contract, #3)"); return creator; } };
      if (name === "@/lib/server/e2eHarness") return { harnessRolloutPhase: async () => harness };
      if (name === "@/lib/server/causeOrganizer") return { createdAnyCause: () => made === "slow" ? new Promise(() => undefined) : Promise.resolve(made) };
      if (name === "@/lib/server/usdcRollout") return usdcRolloutModule(settings);
      if (name === "@/lib/server/legacyXlmDonations") return legacyXlmModule(settings);
      throw new Error(`Unexpected organizer page dependency ${name}`);
    } });
    return exports;
  };
  const page = async (settings: Record<string, string>, harness: "default" | null = null, made: boolean | null | "slow" = true, prop = "donationsClosed") => {
    const tree = await load(settings, harness, made).default({ params: Promise.resolve({ username: "readers_club" }) });
    return nodes(tree).find(node => node.type === "OrganizerProfileScreen")?.props[prop];
  };
  assert.equal(await page(env("off")), false);
  assert.equal(await page(env("preview")), false);
  assert.equal(await page(env("default")), true);
  assert.equal(await page(env("off"), "default"), true, "the dev/CI harness cookie [C21]");
  // Owner, 14 Dec 2026: only an account that made a cause opens as an organizer; unknown or slow keeps the organizer page.
  assert.equal(await page(env("off"), null, false, "donor"), true);
  assert.equal(await page(env("off"), null, true, "donor"), false);
  assert.equal(await page(env("off"), null, null, "donor"), false);
  assert.equal(await page(env("off"), null, "slow", "donor"), false);
  // The share preview names the person, says what the page shows, and carries their public photo in the small card.
  const preview = async (made: boolean, photo = "", registered = true) => JSON.parse(JSON.stringify(
    await load(env("off"), null, made, photo, registered).generateMetadata({ params: Promise.resolve({ username: " Readers_Club" }) }))) as
    { title: string; description?: string; openGraph?: { images: Array<{ url: string }> }; twitter?: { card: string } };
  const organizer = await preview(true, "/api/public/account-photo/x?v=1");
  assert.equal(organizer.title, "@readers_club · Salapi");
  assert.match(organizer.description ?? "", /^Causes by @readers_club/);
  assert.equal(organizer.openGraph?.images[0].url, "/api/public/account-photo/x?v=1");
  assert.equal(organizer.twitter?.card, "summary");
  const donor = await preview(false);
  assert.doesNotMatch(donor.description ?? "", /Causes by/, "a donor is not introduced as an organizer");
  assert.equal(donor.openGraph, undefined, "no photo keeps the logo card of the layout");
  assert.deepEqual(await preview(true, "", false), { title: "Organizer profile · Salapi" }, "an unregistered name is never confirmed");
});
