import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { creatorCutBps } from "../lib/campaign-money.ts";
import { parseRecurringCampaign, parseRecurringCreateInput, parseXlmStroops, recurringCampaignId,
  recurringProofFileHash, recurringStageRefundable } from "../lib/recurring-campaign.ts";
import { appRequire } from "./app-require.ts";
import { legacyXlmModule } from "./legacy-xlm-fixture.mts";
import { authenticatedSigner, NOT_THE_REVIEWER, STRANGER, type Session } from "./money-session-fixture.mts";

const contractId = "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU";
const tokenId = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 70));
const beneficiary = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 71));
const reviewers = [72, 73, 74].map(value => Keypair.fromRawEd25519Seed(Buffer.alloc(32, value)));

function rawCampaign(state: string[] = ["Funding"]) {
  return {
    id: 1n, title: "Relief by stages", state,
    config: { creator: wallet.publicKey(), beneficiary: beneficiary.publicKey(), token: tokenId,
      creator_cut_bps: 500, funding_deadline: 2000n, review_deadline: 5000n,
      approvers: reviewers.map(item => item.publicKey()) },
    total: 0n, escrow: 0n, current_stage: 0, proof_hash: null, proof_url: "", approvals: [],
    stages: [{ amount: 10_000_000n, due_date: 2000n, funded: 0n, released: false },
      { amount: 20_000_000n, due_date: 3000n, funded: 0n, released: false }],
  };
}

test("recurring inputs enforce XLM precision, ordered stages, and only unspent stage refunds", () => {
  assert.equal(parseXlmStroops("1.2345678"), 12_345_678n);
  assert.throws(() => parseXlmStroops("1.00000001"));
  assert.throws(() => parseXlmStroops("0"));
  assert.equal(recurringCampaignId("r9"), 9n);
  assert.throws(() => recurringCampaignId("r0"));
  const parsed = parseRecurringCreateInput({ title: " Relief ", beneficiary: beneficiary.publicKey(), creatorCut: "5",
    fundingDeadline: "2000", reviewDeadline: "5000", approvers: reviewers.map(item => item.publicKey()),
    stages: [{ amountStroops: "10000000", dueDate: "2000" }, { amountStroops: "20000000", dueDate: "3000" }] }, 1000n);
  assert.equal(parsed.title, "Relief");
  assert.equal(parsed.cutBps, creatorCutBps("5"));
  assert.deepEqual(parsed.stages.map(stage => stage.amount), [10_000_000n, 20_000_000n]);
  assert.throws(() => parseRecurringCreateInput({ title: "Bad", beneficiary: beneficiary.publicKey(), creatorCut: "0",
    fundingDeadline: "2000", reviewDeadline: "5000", approvers: reviewers.map(item => item.publicKey()),
    stages: [{ amountStroops: "10000000", dueDate: "3000" }, { amountStroops: "20000000", dueDate: "2500" }] }, 1000n));
  assert.equal(recurringStageRefundable({ amount: "600", stages: ["100", "200", "300"], refunded: false }, 1), 500n);
  assert.equal(recurringStageRefundable({ amount: "600", stages: ["100", "200", "300"], refunded: false }, 3), 0n);
});

test("recurring proof hashing is local, exact SHA-256, and bounded to 10 MB", async () => {
  assert.equal(await recurringProofFileHash(new Blob(["hello"])), "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  await assert.rejects(recurringProofFileHash(new Blob([])), /Proof file is empty/);
  await assert.rejects(recurringProofFileHash({ size: 10 * 1024 * 1024 + 1, arrayBuffer: async () => new ArrayBuffer(0) } as Blob), /exceeds 10 MB/);
});

test("recurring ledger projection rejects inconsistent stage and approval data", () => {
  const parsed = parseRecurringCampaign(rawCampaign());
  assert.equal(parsed.id, "1");
  assert.equal(parsed.stages.length, 2);
  assert.equal(parsed.contribution, null);
  const badStage = rawCampaign();
  badStage.stages[0].funded = 1n;
  assert.throws(() => parseRecurringCampaign(badStage));
  const badReview = { ...rawCampaign(), approvals: [wallet.publicKey()] };
  assert.throws(() => parseRecurringCampaign(badReview));
  const released = rawCampaign(["Released"]);
  assert.throws(() => parseRecurringCampaign(released));
});

function actionHarness() {
  let campaign = rawCampaign();
  let contribution: { amount: bigint; stages: bigint[]; refunded: boolean } = { amount: 0n, stages: [0n, 0n], refunded: false };
  let clock = 1000n;
  let savedIntent: Record<string, unknown> | null = null;
  let session: Session = { ownerId: "00000000-0000-4000-8000-000000000002", publicKey: wallet.publicKey(), secret: wallet.secret(), demo: false };
  const calls: { prepared: { contractId: string; method: string; args: xdr.ScVal[] }[]; submitted: { contractId: string; method: string; args: xdr.ScVal[] }[] } = { prepared: [], submitted: [] };
  const intentId = "00000000-0000-4000-8000-000000000001";
  const api = appRequire({ globals: { process: { env: { RECURRING_CAMPAIGN_CONTRACT: contractId } } }, stubs: {
    "@/lib/server/stellar": {
      CONTRACTS: { tokenXlmSac: tokenId },
      readContract: async (_id: string, method: string) => method === "version" ? 5 : method === "token" ? tokenId
        : method === "clock" ? clock : method === "campaign" ? campaign : method === "contribution"
          ? contribution : method === "campaigns" ? [] : null,
      sc: { addr: (value: string) => new Address(value).toScVal(), i128: (value: bigint) => nativeToScVal(value, { type: "i128" }),
        u32: (value: number) => nativeToScVal(value, { type: "u32" }), u64: (value: bigint) => nativeToScVal(value, { type: "u64" }),
        str: (value: string) => nativeToScVal(value, { type: "string" }), bytes: (value: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(value)) },
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
      prepareContractCallAs: async (_source: string, id: string, method: string, args: xdr.ScVal[]) => {
        calls.prepared.push({ contractId: id, method, args }); return { transactionXdr: "prepared-xdr", feeStroops: "100" };
      },
      submitPreparedContractCallAs: async (_secret: string, _envelope: string, expected: { contractId: string; method: string; args: xdr.ScVal[] }) => {
        calls.submitted.push(expected); return { ok: true, hash: "a".repeat(64), value: "1" };
      },
    },
    "@/lib/server/userWallet": { currentWalletPublicKey: async () => session.publicKey,
      getAuthenticatedSigner: authenticatedSigner(() => session) },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId: session.ownerId, address: session.publicKey }),
      createConfirmationIntent: async (input: Record<string, unknown>) => {
        savedIntent = { ...input, id: intentId, ownerId: session.ownerId, walletAddress: session.publicKey, expiresAt: "2099-01-01T00:00:00.000Z" };
        return savedIntent;
      },
      consumeConfirmationIntent: async (_id: string, action: string) => {
        if (!savedIntent || savedIntent.action !== action) throw new Error("Confirmation expired or changed");
        return savedIntent;
      },
      cancelConfirmationIntent: async () => true,
    },
    "@/lib/server/legacyXlmDonations": legacyXlmModule(),
  } })<Record<string, (...args: unknown[]) => Promise<unknown>>>("@/app/recurring-campaign-actions");
  return { api, calls, setCampaign(value: ReturnType<typeof rawCampaign>) { campaign = value; },
    setContribution(value: typeof contribution) { contribution = value; },
    reorderIntentSnapshot() {
      if (!savedIntent) throw new Error("No saved intent");
      const payload = savedIntent.payload as Record<string, unknown>;
      const snapshot = payload.snapshot as { stages: Record<string, unknown>[] };
      snapshot.stages = snapshot.stages.map(stage => ({ released: stage.released, due_date: stage.due_date,
        funded: stage.funded, amount: stage.amount }));
      if (payload.contribution && typeof payload.contribution === "object") {
        const saved = payload.contribution as Record<string, unknown>;
        payload.contribution = { refunded: saved.refunded, stages: saved.stages, amount: saved.amount };
      }
    },
    signIn(change: Partial<Session>) { session = { ...session, ...change }; },
    setClock(value: bigint) { clock = value; }, getIntent: () => savedIntent, intentId };
}

test("recurring create confirmation binds staged terms to the exact prepared call", async () => {
  const { api, calls, intentId, getIntent } = actionHarness();
  const input = { title: "Relief by stages", beneficiary: beneficiary.publicKey(), creatorCut: "5",
    fundingDeadline: "2000", reviewDeadline: "5000", approvers: reviewers.map(item => item.publicKey()),
    stages: [{ amountStroops: "10000000", dueDate: "2000" }, { amountStroops: "20000000", dueDate: "3000" }] };
  const prepared = await api.prepareRecurringCampaignConfirmation({ kind: "create", input }) as Record<string, unknown>;
  assert.equal(prepared.ok, true);
  assert.equal(prepared.action, "recurring_campaign_create");
  assert.equal(calls.prepared[0].method, "create");
  assert.equal(calls.submitted.length, 0);
  assert.equal((getIntent()?.payload as Record<string, unknown>).title, input.title);
  const result = await api.recurringCampaignCreate(intentId) as Record<string, unknown>;
  assert.equal(result.ok, true);
  assert.equal(calls.submitted[0].method, "create");
  assert.deepEqual(calls.submitted[0].args.map(value => value.toXDR("base64")), calls.prepared[0].args.map(value => value.toXDR("base64")));
});

test("recurring detail state keeps the public r-prefixed campaign ID", async () => {
  const { api } = actionHarness();
  const result = await api.recurringCampaignState("r1", "0") as Record<string, unknown>;
  assert.equal(result.ok, true);
  assert.equal((result.campaigns as { id: string }[])[0].id, "1");
});

test("recurring donation is not submitted after the campaign changes or its funding deadline passes", async () => {
  const changed = actionHarness();
  const prepared = await changed.api.prepareRecurringCampaignConfirmation({ kind: "donate", campaignId: "r1", amountStroops: "1000000" }) as Record<string, unknown>;
  assert.equal(prepared.ok, true);
  changed.setCampaign(rawCampaign(["Scheduled"]));
  assert.equal((await changed.api.recurringCampaignDonate(changed.intentId) as Record<string, unknown>).ok, false);
  assert.equal(changed.calls.submitted.length, 0);

  const expired = actionHarness();
  const second = await expired.api.prepareRecurringCampaignConfirmation({ kind: "donate", campaignId: "r1", amountStroops: "1000000" }) as Record<string, unknown>;
  assert.equal(second.ok, true);
  expired.setClock(2000n);
  assert.equal((await expired.api.recurringCampaignDonate(expired.intentId) as Record<string, unknown>).ok, false);
  assert.equal(expired.calls.submitted.length, 0);
});

test("recurring confirmation survives JSONB object key reordering and still binds current state", async () => {
  const donation = actionHarness();
  const prepared = await donation.api.prepareRecurringCampaignConfirmation({ kind: "donate", campaignId: "r1", amountStroops: "1000000" }) as Record<string, unknown>;
  assert.equal(prepared.ok, true);
  donation.reorderIntentSnapshot();
  assert.equal((await donation.api.recurringCampaignDonate(donation.intentId) as Record<string, unknown>).ok, true);
  assert.equal(donation.calls.submitted[0].method, "donate");

  const refund = actionHarness();
  const refundable = rawCampaign(["Refundable"]);
  refundable.current_stage = 1;
  refundable.total = 15_000_000n;
  refundable.escrow = 5_000_000n;
  refundable.stages[0].funded = 10_000_000n;
  refundable.stages[0].released = true;
  refundable.stages[1].funded = 5_000_000n;
  refund.setCampaign(refundable);
  refund.setClock(6000n);
  refund.setContribution({ amount: 5_000_000n, stages: [0n, 5_000_000n], refunded: false });
  const preparedRefund = await refund.api.prepareRecurringCampaignConfirmation({ kind: "refund", campaignId: "r1" }) as Record<string, unknown>;
  assert.equal(preparedRefund.ok, true);
  refund.reorderIntentSnapshot();
  assert.equal((await refund.api.recurringCampaignRefund(refund.intentId) as Record<string, unknown>).ok, true);
  assert.equal(refund.calls.submitted[0].method, "refund");
});

const createInput = { title: "Relief by stages", beneficiary: beneficiary.publicKey(), creatorCut: "5",
  fundingDeadline: "2000", reviewDeadline: "5000", approvers: reviewers.map(item => item.publicKey()),
  stages: [{ amountStroops: "10000000", dueDate: "2000" }, { amountStroops: "20000000", dueDate: "3000" }] };
type Harness = ReturnType<typeof actionHarness>;
const as = (key: Keypair) => ({ publicKey: key.publicKey(), secret: key.secret() });
const funded = (state: string, change: Record<string, unknown> = {}) => {
  const raw = rawCampaign([state]);
  raw.stages[0].funded = 10_000_000n;
  return { ...raw, total: 10_000_000n, escrow: 10_000_000n, ...change } as ReturnType<typeof rawCampaign>;
};
const proof = { proof_hash: Buffer.alloc(32, 9), proof_url: "https://salapi.app/proof" };
/** Every action from a state where the right person can use it: who that is, and the export that confirms it. */
const ACTIONS: Array<{ request: Record<string, unknown>; confirm: string; at?: (h: Harness) => void }> = [
  { request: { kind: "create", input: createInput }, confirm: "recurringCampaignCreate" },
  { request: { kind: "donate", amountStroops: "1000000" }, confirm: "recurringCampaignDonate" },
  { request: { kind: "submit_proof", hash: "9".repeat(64), url: "https://salapi.app/proof" }, confirm: "recurringCampaignSubmitProof",
    at: h => { h.setClock(2500n); h.setCampaign(funded("Scheduled")); } },
  { request: { kind: "approve" }, confirm: "recurringCampaignApprove",
    at: h => { h.setClock(2500n); h.setCampaign(funded("PendingProof", proof)); h.signIn(as(reviewers[0])); } },
  { request: { kind: "release" }, confirm: "recurringCampaignRelease",
    at: h => { h.setClock(2500n); h.setCampaign(funded("PendingProof", { ...proof, approvals: reviewers.slice(0, 2).map(item => item.publicKey()) })); } },
  { request: { kind: "refund" }, confirm: "recurringCampaignRefund",
    at: h => { h.setClock(6000n); h.setCampaign(funded("Refundable")); h.setContribution({ amount: 10_000_000n, stages: [10_000_000n, 0n], refunded: false }); } },
  { request: { kind: "close_empty" }, confirm: "recurringCampaignCloseEmpty", at: h => { h.setClock(6000n); h.setCampaign(rawCampaign(["Refundable"])); } },
];
async function reviewed(kind: string) {
  const { request, confirm, at } = ACTIONS.find(action => action.request.kind === kind)!;
  const h = actionHarness();
  at?.(h);
  const prepare = () => h.api.prepareRecurringCampaignConfirmation({ campaignId: "r1", ...request }) as Promise<{ ok: boolean; error?: string }>;
  return { ...h, prepare, confirm: () => h.api[confirm](h.intentId) as Promise<{ ok: boolean }> };
}

test("each recurring review is confirmed by the account and wallet that made it, and by nobody else", async () => {
  for (const { request: { kind } } of ACTIONS) {
    for (const [who, change] of NOT_THE_REVIEWER) {
      const h = await reviewed(String(kind));
      const prepared = await h.prepare();
      assert.equal(prepared.ok, true, `${kind}: ${prepared.error}`);
      const { ownerId, walletAddress, expectedWallet } = h.getIntent()!;
      assert.deepEqual(expectedWallet, { ownerId, address: walletAddress }, `${kind}: the review is kept for the wallet it was prepared with`);
      h.signIn(change);
      assert.equal((await h.confirm()).ok, false, `${kind} by ${who}`);
      assert.equal(h.calls.submitted.length, 0, `${kind} by ${who}: nothing is sent`);
    }
    const h = await reviewed(String(kind));
    await h.prepare();
    assert.equal((await h.confirm()).ok, true, String(kind));
    assert.equal(h.calls.submitted.length, 1, String(kind));
  }
});

test("a recurring proof is the creator's, an approval a reviewer's, and a saved role is checked again at confirm", async () => {
  for (const kind of ["submit_proof", "approve"]) {
    const h = await reviewed(kind);
    h.signIn(as(beneficiary));
    assert.equal((await h.prepare()).ok, false, `${kind}: another wallet cannot prepare it`);
    assert.equal(h.calls.prepared.length, 0, kind);
  }
  // The review and the session agree on the wallet; only the role saved in the review, or the cause's own, does not.
  for (const [kind, payload] of [["create", {}], ["submit_proof", {}], ["refund", {}], ["approve", {}], ["approve", { approver: STRANGER.publicKey }]] as const) {
    const h = await reviewed(kind);
    assert.equal((await h.prepare()).ok, true, kind);
    // The second reviewer may approve for themselves, never through the first one's review.
    const signer = kind === "approve" && !Object.keys(payload).length ? { ...STRANGER, ...as(reviewers[1]) } : STRANGER;
    h.signIn({ publicKey: signer.publicKey, secret: signer.secret });
    const intent = h.getIntent()!;
    intent.walletAddress = signer.publicKey;
    intent.payload = { ...intent.payload as object, ...payload };
    assert.equal((await h.confirm()).ok, false, `${kind} ${JSON.stringify(payload)}`);
    assert.equal(h.calls.submitted.length, 0, kind);
  }
});

test("a recurring review stops when the cause's creator, beneficiary or creator share is no longer the reviewed one", async () => {
  for (const change of [{ creator: STRANGER.publicKey }, { beneficiary: STRANGER.publicKey }, { creator_cut_bps: 600 }]) {
    const h = await reviewed("donate");
    await h.prepare();
    const raw = rawCampaign();
    h.setCampaign({ ...raw, config: { ...raw.config, ...change } });
    assert.equal((await h.confirm()).ok, false, JSON.stringify(change));
    assert.equal(h.calls.submitted.length, 0);
  }
});

test("recurring routes and confirmation persistence cover all seven actions", () => {
  const createPage = readFileSync(new URL("../app/create/page.tsx", import.meta.url), "utf8");
  const campaignsPage = readFileSync(new URL("../app/campaigns/page.tsx", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../supabase/migrations/20261128120000_recurring_campaign_intents.sql", import.meta.url), "utf8");
  const actions = readFileSync(new URL("../app/recurring-campaign-actions.ts", import.meta.url), "utf8");
  assert.match(createPage, /kind === "recurring"/);
  assert.match(campaignsPage, /campaignId\.startsWith\("r"\)/);
  for (const action of ["create", "donate", "submit_proof", "approve", "release", "refund", "close_empty"]) {
    assert.match(actions, new RegExp(`recurring_campaign_${action}`));
    assert.match(migration, new RegExp(`'recurring_campaign_${action}'`));
  }
});

test("D5 rules and public Testnet contract are discoverable from the app", () => {
  const screen = readFileSync(new URL("../components/screens/RecurringCampaignScreen.tsx", import.meta.url), "utf8");
  const transparency = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  const docs = ["../app/docs/page.tsx", "../lib/i18n/docs.ts", "../components/screens/DocsScreen.tsx"].map(file => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
  const contract = "CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24";
  assert.match(screen, /Verify D5 contract/);
  assert.match(screen, /file was not uploaded/);
  assert.match(screen, /type="file" accept="image\/\*,.pdf"/);
  assert.match(screen, /contract\/\$\{view\.contractId\}/);
  assert.ok(transparency.includes(contract));
  assert.match(transparency, /Recurring cause rules · D5/);
  assert.match(transparency, /two approvals from its three configured reviewer wallets/);
  // Production never shows the local-preview wording; the D5 rules stay in the public proof appendix.
  assert.doesNotMatch(transparency, /This local preview does not query or update D5/);
  assert.match(transparency, /Read the documented D5 rules/);
  assert.match(docs, /recurringCampaignId/);
  assert.match(docs, /contributions fill scheduled payout stages in order/);
  assert.match(docs, /mode=recurring/);
});

test("Docs keeps the tip router among the contracts in use, named in all four languages", () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
  const active = /const ACTIVE: DocsContract\[\] = \[([\s\S]*?)\n\];/.exec(read("../app/docs/page.tsx"))?.[1] ?? "";
  assert.match(active, /\["tips", CONTRACTS\.tipRouterUsdc\]/);
  assert.equal(read("../lib/i18n/docs.ts").match(/^ {6}tips: \["/gm)?.length, 4);
});
