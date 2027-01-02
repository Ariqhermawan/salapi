import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import { authenticatedSigner, NOT_THE_REVIEWER, OWNER, STRANGER, type Row, type Session } from "./money-session-fixture.mts";
import { tipContext } from "../lib/organizer-tip.ts";

// Money that leaves one person's wallet (Send, Withdraw, Savings, Enable USDC), the first donation contract and the first
// Disaster Vault. Each case changes ONE identity and leaves the others matching; nothing may be signed or sent then.
const hash = "a".repeat(64);
const person = (seed: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, seed)).publicKey();
const RECIPIENT = person(51), REVIEWERS = [52, 53, 54].map(person);
const D4 = "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU";
type Payload = Row & { snapshot?: Row };
type Result = { ok: boolean; error?: string; pending?: unknown };

/** `wallet` is whose review it is, `session` whose key signs: the same person until a test changes one of them. */
function setup() {
  const world = {
    wallet: OWNER as Session, session: OWNER as Session, intent: {} as { ownerId: string; walletAddress: string; payload: Payload } & Row, now: 1000n,
    campaign: { id: 1n, title: "Emergency clinic", state: ["Funding"], config: { creator: OWNER.publicKey, beneficiary: RECIPIENT, token: "", creator_cut_bps: 500, funding_deadline: 2000n, review_deadline: 3000n, approvers: REVIEWERS },
      total: 0n, escrow: 0n, approvals: [] as string[], proof_hash: null as Uint8Array | null, proof_url: "" },
    guardians: [OWNER.publicKey, ...REVIEWERS.slice(1)], enabled: true,
    calls: { prepared: 0, sent: 0, tips: 0 },
  };
  const { calls } = world;
  const prepare = async () => { calls.prepared++; return { transactionXdr: "xdr", feeStroops: "100" }; };
  const send = async () => { calls.sent++; world.enabled = true; return { ok: true, hash, value: null }; };
  const funds = async () => ({ ok: true, ownerId: OWNER.ownerId, balance: { availableStroops: "10000000000", nativeStroops: "10000000000", reserveStroops: "0", liabilitiesStroops: "0" }, usdc: { trustline: true, authorized: true, availableUnits: "10000000000" } });
  const signer = authenticatedSigner(() => world.session);
  const review = async () => ({ id: "review", feeStroops: "100", transactionXdr: "xdr", expiresAt: "2099-01-01T00:00:00.000Z", ...world.intent });
  const load = appRequire({ globals: { process: { env: {} } }, stubs: {
    // As with the Vault on again (off, its server refuses every step: scripts/vault-hidden.test.mts); its signers rule must hold then.
    "@/lib/vault-key": { VAULT_HIDDEN: false },
    "@/lib/server/userWallet": { getAuthenticatedSigner: signer,
      // The real one also refuses a review of another wallet; here only the account is, so the action's own check is what is seen.
      getConfirmSigning: async (intent: { ownerId: string }) => { const { publicKey, secret } = await signer(intent.ownerId); return { publicKey, signing: secret }; } },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId: world.wallet.ownerId, address: world.wallet.publicKey }),
      createConfirmationIntent: async ({ payload, expectedWallet, ...rest }: { payload: Payload; expectedWallet: unknown }) => {
        assert.deepEqual(expectedWallet, { ownerId: world.wallet.ownerId, address: world.wallet.publicKey }, "the review is kept for the wallet it was prepared with");
        world.intent = { ...rest, payload: structuredClone(payload), ownerId: world.wallet.ownerId, walletAddress: world.wallet.publicKey };
        return review();
      },
      consumeConfirmationIntent: review, readConsumedConfirmationIntent: review, unsettledConfirmationIntents: async () => [], settleConfirmationIntent: async () => {}, TOO_MANY_REVIEWS: "Too many",
    },
    "@/lib/server/stellar": { donationCampaignId: () => D4, disasterId: () => D4, smartSavingsId: () => D4, networkFeeSponsored: () => true,
      readContract: async (_contract: string, method: string) => ({ version, clock: world.now, campaign: world.campaign, token: world.campaign.config.token,
        contribution: { amount: 5n, refunded: false }, config: { signers: world.guardians, token: world.campaign.config.token, cap_bps: 2000, timelock_ledgers: 20 } } as Row)[method],
      prepareContractCallAs: prepare, prepareUsdcPaymentAs: prepare, prewarmSubmission() {}, invokeAs: send, setupUsdcTrustlineAs: send, submitPreparedContractCallAs: send, submitPreparedUsdcPaymentAs: send,
      submittedTransactionStatus: async () => ({ ok: true, hash, value: null }) },
    "@/lib/server/accountSpending": { readAccountSpending: funds, readAccountBalances: funds },
    "@/lib/server/walletUsername": { resolveUsernameWallet: async () => RECIPIENT },
    "@/lib/server/usdcSend": { sendAssetForUser: () => asset, readUsdcRecipientLine: async () => ({ trustline: true, authorized: true, headroomUnits: null }) },
    "@/lib/server/usdcWallet": { assertStellarTestnet: async () => {}, readTestnetAccount: async () => ({ memoRequired: false }), readTestnetFeeParameters: async () => ({}), hasNetworkFeeBalance: () => true,
      testnetUsdcBalance: () => ({ trustline: world.enabled, authorized: true, balanceUnits: "10000000000" }) },
    "@/lib/server/transactionReceipts": { beginSendReceipt: async () => ({ recorded: true }), finishSendReceipt: async () => {}, latestUnresolvedSendReceipt: async () => null },
    "@/lib/server/walletActivityWithdrawal": { recordWalletWithdrawalLabel: async () => true },
    "@/lib/server/organizerTips": { organizerTipsReady: async () => true, isSavedTransaction: async () => true, recordOrganizerTip: async () => { calls.tips++; return { id: "review" }; } },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/actionErrors": { noteActionFailure() {} },
  } });
  let asset = "USDC", version = 4;
  world.campaign.config.token = load<typeof import("../lib/server/stellar.ts")>("@/lib/server/stellar").CONTRACTS.tokenXlmSac;
  type Actions = Record<string, (...args: unknown[]) => Promise<Result>>;
  return { world, calls, use: (change: { asset?: string; version?: number }) => { asset = change.asset ?? asset; version = change.version ?? version; },
    wallet: load<Actions>("@/app/actions"), usdc: load<Actions>("@/app/usdc-wallet-actions"), campaign: load<Actions>("@/app/campaign-actions"),
    vault: load<Actions>("@/app/disaster-actions"), tip: load<Actions>("@/app/organizer-tip-actions") };
}
type Setup = ReturnType<typeof setup>;

const proof = new Uint8Array(32).fill(7), proofHash = Buffer.from(proof).toString("hex");
type Action = { name: string; who?: string; at?: (s: Setup) => void; prepare: (s: Setup) => Promise<Result>; confirm: (s: Setup) => Promise<Result> };
const donation = (kind: string, confirm: string, request: Row, who?: string, at?: (s: Setup) => void): Action => ({ name: `campaign ${kind}`, who, at,
  prepare: s => s.campaign.prepareCampaignConfirmation({ kind, campaignId: "1", ...request }), confirm: s => s.campaign[confirm]("review") });
const proven = (s: Setup) => Object.assign(s.world.campaign, { state: ["PendingProof"], proof_hash: proof, proof_url: "https://proof.example/1" });
/** Each action as its owner runs it. `who` names the owner inside the saved review, where the action keeps one. */
const ACTIONS: Action[] = [
  { name: "send USDC", who: "sender", prepare: s => s.wallet.prepareUsernameSend("jamamam", { asset: "USDC", usd: "10" }, RECIPIENT), confirm: s => s.wallet.confirmUsernameSend("review", "USDC") },
  { name: "send XLM", who: "sender", at: s => s.use({ asset: "XLM" }), prepare: s => s.wallet.prepareUsernameSend("jamamam", "10000000", RECIPIENT), confirm: s => s.wallet.confirmUsernameSend("review") },
  { name: "withdraw", who: "sender", prepare: s => s.usdc.prepareWalletUsdcWithdrawal({ recipient: RECIPIENT, amountUsdc: "5", memoType: "none", memo: "" }), confirm: s => s.usdc.confirmWalletUsdcWithdrawal("review") },
  donation("create", "campaignCreate", { input: { title: "Emergency clinic", beneficiary: RECIPIENT, approvers: REVIEWERS, creatorCut: "5", fundingDeadline: "2000", reviewDeadline: "3000" } }, "creator"),
  donation("donate", "campaignDonate", { amountStroops: "10000000" }),
  donation("submit_proof", "campaignSubmitProof", { hash: proofHash, url: "https://proof.example/1" }, undefined, s => { s.world.now = 2500n; }),
  donation("approve", "campaignApprove", {}, "approver", s => { proven(s); s.world.campaign.config.approvers = [OWNER.publicKey, ...REVIEWERS.slice(1)]; }),
  donation("release", "campaignRelease", {}, undefined, s => { proven(s); s.world.campaign.approvals = REVIEWERS.slice(0, 2); }),
  donation("refund", "campaignRefund", {}, "donor", s => { s.world.now = 3500n; }),
  donation("close_empty", "campaignCloseEmpty", {}, undefined, s => { s.world.now = 3500n; }),
];
async function reviewed(action: Action) {
  const s = setup();
  action.at?.(s);
  const prepared = await action.prepare(s);
  assert.equal(prepared.ok, true, `${action.name}: ${prepared.error}`);
  return s;
}
const named = (name: string) => ACTIONS.find(action => action.name === name)!;

test("each Send, withdrawal and D4 review is confirmed by the account and wallet that made it, for the owner it names", async () => {
  for (const action of ACTIONS) {
    const own = await reviewed(action);
    const done = await action.confirm(own);
    assert.equal(done.ok, true, `${action.name}: ${done.error}`);
    assert.equal(own.calls.sent, 1, action.name);
    const changes: [string, (world: Setup["world"]) => void][] = [
      ...NOT_THE_REVIEWER.map(([who, change]) => [who, world => { world.session = { ...world.session, ...change }; }] as [string, (world: Setup["world"]) => void]),
      ["a review kept for another wallet", world => { world.intent.walletAddress = STRANGER.publicKey; }],
      ...(action.who ? [["a review that names another owner", world => { world.intent.payload[action.who!] = STRANGER.publicKey; }] as [string, (world: Setup["world"]) => void]] : []),
    ];
    for (const [who, change] of changes) {
      // Send and Withdraw confirm through getConfirmSigning, which has no demo signer.
      if (who === "a demo signer" && action.who === "sender") continue;
      const s = await reviewed(action);
      change(s.world);
      assert.equal((await action.confirm(s)).ok, false, `${action.name}: ${who}`);
      assert.equal(s.calls.sent, 0, `${action.name}: ${who}, nothing is sent`);
    }
  }
});

test("a D4 cause takes proof from its creator and approval from its reviewers only, on the terms that were reviewed", async () => {
  for (const [name, change] of [["campaign submit_proof", { creator: STRANGER.publicKey }], ["campaign approve", { approvers: REVIEWERS }]] as const) {
    const action = named(name), foreign = setup();
    action.at?.(foreign);
    Object.assign(foreign.world.campaign.config, change);
    assert.equal((await action.prepare(foreign)).ok, false, name);
    assert.equal(foreign.calls.prepared, 0, name);
    const s = await reviewed(action);
    Object.assign(s.world.campaign.config, change);
    if ("creator" in change) s.world.intent.payload.snapshot!.creator = STRANGER.publicKey;
    assert.equal((await action.confirm(s)).ok, false, name);
    assert.equal(s.calls.sent, 0, name);
  }
  for (const change of [{ creator: STRANGER.publicKey }, { beneficiary: STRANGER.publicKey }, { creator_cut_bps: 600 }]) {
    const s = await reviewed(named("campaign release"));
    Object.assign(s.world.campaign.config, change);
    assert.equal((await named("campaign release").confirm(s)).ok, false, JSON.stringify(change));
    assert.equal(s.calls.sent, 0, JSON.stringify(change));
  }
});

test("Enable USDC and Savings sign only with the key of the account's own wallet", async () => {
  const amount = { currency: "tl", amount: "100" };
  const savings: [string, (s: Setup, address?: string) => Promise<Result>][] = [
    ["savings open", (s, address = OWNER.publicKey) => s.wallet.smartSavingsOpen(amount, address)],
    ["savings deposit", (s, address = OWNER.publicKey) => s.wallet.smartSavingsDeposit(amount, address)],
    ["savings withdraw", (s, address = OWNER.publicKey) => s.wallet.smartSavingsWithdraw(address)],
  ];
  const runs: [string, (s: Setup) => Promise<Result>][] = [["enable", s => { s.world.enabled = false; return s.usdc.enableWalletUsdc(); }], ...savings];
  for (const [name, run] of runs) {
    const own = setup(), done = await run(own);
    assert.equal(done.ok, true, `${name}: ${done.error}`);
    assert.equal(own.calls.sent, 1, name);
    for (const [who, change] of NOT_THE_REVIEWER) {
      const s = setup();
      s.world.session = { ...OWNER, ...change };
      assert.equal((await run(s).catch(() => ({ ok: false }))).ok, false, `${name}: ${who}`);
      assert.equal(s.calls.sent, 0, `${name}: ${who}`);
    }
  }
  for (const [name, run] of savings) {
    const other = setup();
    assert.equal((await run(other, STRANGER.publicKey).catch(() => ({ ok: false }))).ok, false, name);
    assert.equal(other.calls.sent, 0, `${name}: a savings screen of another wallet sends nothing`);
  }
});

test("the first Disaster Vault is proposed, approved and executed by its own signers only", async () => {
  const runs: [string, (s: Setup) => Promise<Result>][] = [
    ["propose", s => s.vault.disasterPropose({ kind: "Pause" })], ["approve", s => s.vault.disasterApprove("3")], ["execute", s => s.vault.disasterExecute("3")]];
  for (const [name, run] of runs) {
    const s = setup();
    s.use({ version: 3 });
    const done = await run(s);
    assert.equal(done.ok, true, `${name}: ${done.error}`);
    assert.equal(s.calls.sent, 1, name);
    s.world.guardians = [...REVIEWERS];
    assert.equal((await run(s)).ok, false, `${name}: not a signer`);
    s.world.guardians = [OWNER.publicKey, ...REVIEWERS.slice(1)];
    s.world.session = { ...OWNER, demo: true };
    assert.equal((await run(s)).ok, false, `${name}: a demo signer`);
    assert.equal(s.calls.sent, 1, name);
  }
});

test("a tip found again is recorded for the wallet that sent it, never for another", async () => {
  const s = setup(), context = tipContext(RECIPIENT, false);
  const payload = { network: "Testnet", username: "jamamam", sender: OWNER.publicKey, recipient: RECIPIENT, asset: "USDC", amountUnits: "100000000", context };
  s.world.intent = { ownerId: OWNER.ownerId, walletAddress: OWNER.publicKey, payload };
  await s.tip.checkSubmittedOrganizerTip("review", hash);
  assert.equal(s.calls.tips, 1);
  payload.sender = STRANGER.publicKey;
  await s.tip.checkSubmittedOrganizerTip("review", hash);
  assert.equal(s.calls.tips, 1);
});
