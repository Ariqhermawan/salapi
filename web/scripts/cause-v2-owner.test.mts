import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appRequire } from "./app-require.ts";
import { authenticatedSigner, memoryAdmin, NOT_THE_REVIEWER, OWNER, STRANGER, type Row, type Session } from "./money-session-fixture.mts";
import { IDS, loadRegistry } from "./usdc-registry-fixture.mts";

// Every Cause v2 money action (the XLM, USDC and split-claims contracts share these actions) belongs to one account: the
// signed-in owner, the wallet that reviewed it, and the organizer or donor the cause itself names. Each case below
// changes ONE of them and leaves the others matching. The table always holds the same transaction and the same pending
// action of another account and of another wallet, so a query that forgets either finds a row that is not the caller's.
const OPS = "cause_campaign_v2_operations", PROOFS = "cause_campaign_v2_proofs", DRAFTS = "cause_campaign_v2_drafts";
const hash = "a".repeat(64), now = 1_800_000_000n, ago = (seconds: number) => String(Number(now) - seconds);
const sha = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
const story = "Rice and clean water for forty families, delivered every week by neighbours. ".repeat(2).trim();
const metadataUri = "https://salapi.app/api/public/cause-campaign-v3/metadata/x";
const others: Row[] = [{ owner_id: STRANGER.ownerId, wallet_address: OWNER.publicKey }, { owner_id: OWNER.ownerId, wallet_address: STRANGER.publicKey }];

type Payload = Record<string, unknown> & { snapshot?: { creator: string } };
type Result = { ok: boolean; pending?: unknown; error?: string; owner?: boolean; receipt?: unknown; hash?: unknown; causes?: unknown[]; operation?: unknown };
type Stage = { proofHash: string | null; proofUri: string; released: boolean; amount: string } & Row;

const campaignOf = (metadata: string) => ({ id: "5", title: "Water for Leyte", category: "Community", summary: story, metadataUri, metadataHash: sha(metadata), photoCount: 3, createdAt: ago(60),
  config: { creator: OWNER.publicKey, beneficiary: OWNER.publicKey, token: "", organizerFeeBps: 500, fundingDeadline: "4102444800", recurring: false },
  state: "Funding", total: "0", netTotal: "0", donorCount: 0, goal: "1000000000", escrow: "0", currentStage: 0, feeClaims: null as (string | null)[] | null,
  stages: [{ amount: "1000000000", dueDate: "0", title: "One-time goal", funded: "95000000", grossFunded: "100000000", vaultFee: "0", salapiFee: "0", organizerFee: "5000000", proofHash: null, proofUri: "",
    reviewDeadline: "0", ratingsCount: 0, ratingsSum: 0, approved: false, released: false, approvedAt: null }] as Stage[],
  fundingClosedAt: null as string | null, lastReleaseAt: null, paused: false, unlisted: false, refundStarted: false });

/** The real actions over one cause and one saved review, all the owner's until a test changes one of them. */
function setup(key: "v2" | "v3" | "v4" = "v3") {
  const contractId = IDS[key], asset = key === "v2" ? "XLM" : "USDC";
  const metadata = JSON.stringify({ version: 1, draftId: "00000000-0000-4000-8000-000000000003", contractId, metadataUri, title: "Water for Leyte", category: "Community", summary: story, story, recurring: false,
    ...(asset === "USDC" ? { goal: { asset, units: "1000000000", usdCents: 10_000 }, stages: [{ title: "One-time goal", amountUnits: "1000000000", dueDate: "0" }] }
      : { goal: { usdCents: 10_000, netStroops: "1000000000", quoteUsdPerXlm: 1, quoteAt: 1 }, stages: [{ title: "One-time goal", amountStroops: "1000000000", dueDate: "0" }] }),
    media: [] });
  const world = {
    session: OWNER as Session, balanceOwner: OWNER.ownerId, campaign: campaignOf(metadata), routeId: `${key}-5`, contractId, used: false,
    intent: {} as { ownerId: string; walletAddress: string; payload: Payload } & Row,
    refunded: false, rating: null as unknown, photo: new Blob(),
    tables: { [OPS]: others.map(who => ({ ...who, contract_id: contractId, campaign_id: "5", action: "", status: "submitting", transaction_hash: hash, transaction_xdr: "xdr", receipt: { transactionHash: hash }, payload: {} })) } as Record<string, Row[]>,
    landed: () => {},
    calls: { prepared: 0, sent: 0, edited: 0, pages: 0, submittedAs: [] as unknown[] },
    saved: () => world.tables[OPS].length - others.length,
  };
  const { calls } = world, registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, usdcVault: IDS.usdcVault } });
  const prepare = async () => { calls.prepared++; return { transactionXdr: "xdr", feeStroops: "100" }; };
  const submit = async () => { calls.sent++; world.landed(); return { ok: true, hash, value: null }; };
  const xlm = { availableStroops: "10000000000", nativeStroops: "10000000000", reserveStroops: "0", liabilitiesStroops: "0", checkedAt: "2026-12-04T00:00:00.000Z" };
  const balances = async () => ({ ok: true, ownerId: world.balanceOwner, balance: xlm, usdc: { trustline: true, authorized: true, availableUnits: "10000000000" } });
  const admin = { ...memoryAdmin(world.tables), storage: { from: () => ({
    upload: async (_path: string, bytes: Uint8Array, { contentType }: { contentType: string }) => { world.photo = new Blob([new Uint8Array(bytes)], { type: contentType }); return { error: null }; },
    download: async () => ({ data: world.photo, error: null }) }) } };
  const load = appRequire({ globals: { process: { env: { NEXT_PUBLIC_SITE_URL: "https://salapi.app", ...registry.env } } }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/cause-v2-kyc-mode": { selectCauseV2PayoutKycMode: async () => "testnet_waiver" },
    "@/lib/server/marketPrices": { getMarketPrices: async () => ({ status: "fresh", assets: { xlm: { prices: { usd: 1 }, updatedAt: 1 } } }) },
    "@/lib/server/accountSpending": { readAccountBalances: balances, readAccountSpending: balances },
    "@/lib/server/causeUsdcLines": { causeReleaseLineRefusal: async () => null, causeRefundLineRefusal: async () => null, causeClaimFeeLineRefusal: async () => null },
    "@/lib/server/causeV2Activity": { recordCauseV2DonorDisplay: async () => undefined, causeV2DonorShown: async () => null },
    "@/lib/server/causeControls": { refuseHeldCause: async () => {}, causeHeld: async () => null },
    "@/lib/server/causeKyc": { readApprovedKycPassForWallet: async () => null },
    "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/publicCatalogSnapshot": { dropCatalogSnapshots() {} },
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/usdcRollout": registry.rollout,
    // The real one also refuses a review of another wallet; here only the account is, so the action's own check is what is seen.
    "@/lib/server/userWallet": { getAuthenticatedSigner: authenticatedSigner(() => world.session), getConfirmSigning: async (intent: { ownerId: string }) => {
      const { publicKey, secret } = await authenticatedSigner(() => world.session)(intent.ownerId); return { publicKey, signing: secret }; } },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId: world.session.ownerId, address: world.session.publicKey }),
      createConfirmationIntent: async ({ payload, expectedWallet, ...rest }: { payload: Payload; expectedWallet: unknown }) => {
        assert.deepEqual(expectedWallet, { ownerId: world.session.ownerId, address: world.session.publicKey }, "the review is kept for the wallet it was prepared with");
        world.intent = { ...rest, payload: structuredClone(payload), ownerId: world.session.ownerId, walletAddress: world.session.publicKey };
        return { id: "review", feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
      },
      consumeConfirmationIntent: async () => { if (world.used) throw new Error("This review was already used."); return { id: "review", feeStroops: "100", transactionXdr: "xdr", ...world.intent }; },
      readConsumedConfirmationIntent: async () => world.used ? { id: "review", expiresAt: "2099-01-01T00:00:00.000Z", transactionXdr: "xdr", ...world.intent } : null,
    },
    "@/lib/server/causeCampaignV2": { causeV2TestnetKycWaiverEnabled: () => true, attestCauseV2KycPass: async () => ({ ok: true }), withReleasedFeeClaims: async (_deployment: unknown, cause: unknown) => cause,
      verifiedCauseDeployment: async (deployment: { contractId: string }) => deployment.contractId,
      readCauseV2Campaign: async (deployment: { contractId: string; tokenSac: string }) => {
        const campaign = structuredClone(world.campaign);
        campaign.config.token = deployment.tokenSac;
        return { contractId: deployment.contractId, campaign, now };
      } },
    "@/lib/server/stellar": { ...registry.stellar,
      readContract: async (_contract: string, method: string) => { if (method === "campaigns") calls.pages++;
        return ({ contribution: { refunded: world.refunded, gross_stages: [100_000_000n], stages: [95_000_000n] }, rating: world.rating, testnet_kyc_waived: 1n, campaigns: [] } as Row)[method] ?? null; },
      prepareContractCallAs: prepare, prepareContractCallsAs: prepare, prewarmSubmission() {},
      preparedContractCallHashAs: () => hash, preparedContractCallsHashAs: () => hash,
      submitPreparedContractCallAs: submit, submitPreparedContractCallsAs: submit, submittedTransactionStatus: async () => ({ ok: true, hash, value: null }),
    },
    "@/lib/server/causeV1Drafts": {
      readOwnedPublishedCauseV1Metadata: async () => ({ ok: true, metadataJson: metadata, metadataHash: sha(metadata), media: [] }),
      saveEditedPublishedCauseV1Metadata: async () => { calls.edited++; return { ok: true }; },
    },
  } });
  type Actions = Record<string, (...args: unknown[]) => Promise<Result>>;
  return { api: load<Actions>("@/app/cause-v2-actions"), edit: load<Actions>("@/app/cause-v2-edit-actions"), world, calls };
}
type Setup = ReturnType<typeof setup>;

const stage = (change: Row) => ({ world }: Setup) => { Object.assign(world.campaign.stages[0], change); };
const state = (value: string, change: Row = {}) => (s: Setup) => { Object.assign(s.world.campaign, { state: value }); stage(change)(s); };
const rated = { ratingsCount: 3, approved: true, approvedAt: ago(2 * 86_400), proofHash: "c".repeat(64) };
const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], "receipt.jpg", { type: "image/jpeg" });
const edited = (title: string) => ({ world }: Setup) => { Object.assign(world.campaign, { title, metadataHash: world.intent.payload.metadataHash }); };
const goalSet = (s: Setup) => { edited("Water for Leyte")(s); const goal = String(s.world.intent.payload.goalStroops); Object.assign(s.world.campaign, { goal }); s.world.campaign.stages[0].amount = goal; };

type Action = { name: string; operation: string; key?: "v2" | "v3" | "v4"; who: "creator" | "donor"; at?: (s: Setup) => void; prepare: (s: Setup) => Promise<Result>; confirm: (s: Setup) => Promise<Result>; landed?: (s: Setup) => void };
const manage = (name: string, operation: string, value: unknown, landed: Row): Action => ({ name, operation, who: "creator", prepare: ({ api, world }) => api.causeV2PrepareManageAction(world.routeId, name, value),
  confirm: ({ api }) => api.causeV2ConfirmManageAction("review", name), landed: ({ world }) => { Object.assign(world.campaign, landed); } });
const donate = (key: "v2" | "v3"): Action => ({ name: `donate ${key}`, operation: "donate", key, who: "donor", prepare: ({ api, world }) => api.causeV2PrepareDonation(world.routeId, "10.00"), confirm: ({ api }) => api.causeV2ConfirmDonation("review") });
const goal = (key: "v2" | "v3"): Action => ({ name: `goal ${key}`, operation: "update_goal", key, who: "creator", prepare: ({ edit, world }) => edit.causeV2PrepareGoalEdit(world.routeId, "120.00"), confirm: ({ edit }) => edit.causeV2ConfirmGoalEdit("review"), landed: goalSet });
/** Each action as its owner runs it: the state it needs, and what the chain shows after it. `who` names the owner inside the saved review. */
const ACTIONS: Action[] = [
  donate("v2"), donate("v3"),
  { name: "proof", operation: "submit_proof", who: "creator", at: s => { state("AwaitingProof")(s); s.world.campaign.fundingClosedAt = ago(60); },
    prepare: ({ api, world }) => api.causeV2PrepareProof(world.routeId, "Rice receipt", photo()), confirm: ({ api }) => api.causeV2ConfirmProof("review"),
    landed: s => { const { proofHash, proofUri } = s.world.intent.payload; stage({ proofHash, proofUri })(s); } },
  { name: "rate", operation: "rate", who: "donor", at: s => { state("InReview")(s); Object.assign(s.world.campaign.config, { creator: STRANGER.publicKey, beneficiary: STRANGER.publicKey }); },
    prepare: ({ api, world }) => api.causeV2PrepareRating(world.routeId, 5), confirm: ({ api }) => api.causeV2ConfirmRating("review"), landed: ({ world }) => { world.rating = { stars: 5 }; } },
  { name: "release", operation: "release", who: "creator", at: state("Approved", rated), prepare: ({ api, world }) => api.causeV2PrepareRelease(world.routeId, true),
    confirm: ({ api }) => api.causeV2ConfirmRelease("review"), landed: s => { stage({ released: true })(s); s.world.campaign.currentStage = 1; } },
  { name: "claim fee", operation: "claim_fee", key: "v4", who: "creator", at: s => { state("Released", { ...rated, released: true })(s); s.world.campaign.feeClaims = [null]; },
    prepare: ({ api, world }) => api.causeV2PrepareClaimFee(world.routeId, 0), confirm: ({ api }) => api.causeV2ConfirmClaimFee("review"), landed: ({ world }) => { world.campaign.feeClaims = ["1"]; } },
  { name: "refund", operation: "refund", who: "donor", at: state("Refundable"), prepare: ({ api, world }) => api.causeV2PrepareRefund(world.routeId), confirm: ({ api }) => api.causeV2ConfirmRefund("review"), landed: ({ world }) => { world.refunded = true; } },
  manage("pause", "set_paused", true, { paused: true }), manage("unlist", "set_unlisted", true, { unlisted: true }), manage("end", "end", null, { state: "Closed" }),
  { name: "edit", operation: "edit_metadata", who: "creator", prepare: ({ edit, world }) => edit.causeV2PrepareMetadataEdit(world.routeId, { title: "Clean water for Leyte" }),
    confirm: ({ edit }) => edit.causeV2ConfirmMetadataEdit("review"), landed: edited("Clean water for Leyte") },
  goal("v2"), goal("v3"),
];
function open(action: Action) {
  const s = setup(action.key);
  action.at?.(s);
  s.world.landed = () => action.landed?.(s);
  s.world.tables[OPS].forEach(row => { row.action = action.operation; });
  return s;
}
async function reviewed(action: Action) {
  const s = open(action), prepared = await action.prepare(s);
  assert.equal(prepared.ok, true, `${action.name}: ${prepared.error}`);
  return s;
}
const named = (...names: string[]) => ACTIONS.filter(({ name }) => names.includes(name));

test("each Cause v2 review is confirmed by the account and wallet that made it, for the owner it names", async () => {
  for (const action of ACTIONS) {
    const own = await reviewed(action);
    const done = await action.confirm(own);
    assert.equal(done.ok, true, `${action.name}: ${done.error}`);
    assert.deepEqual([own.world.saved(), own.calls.sent], [1, 1], action.name);
    assert.deepEqual(own.world.tables[OPS].map(row => row.status), ["submitting", "submitting", "confirmed"], `${action.name}: only the caller's own operation is settled`);
    const changes: [string, (world: Setup["world"]) => void][] = [
      ...NOT_THE_REVIEWER.map(([who, change]) => [who, world => { world.session = { ...world.session, ...change }; }] as [string, (world: Setup["world"]) => void]),
      ["a review kept for another wallet", world => { world.intent.walletAddress = STRANGER.publicKey; }],
      ["a review that names another owner", world => { world.intent.payload[action.who] = STRANGER.publicKey; }],
    ];
    for (const [who, change] of changes) {
      // Donors confirm through getConfirmSigning, which has no demo signer.
      if (who === "a demo signer" && action.who === "donor") continue;
      const s = await reviewed(action);
      change(s.world);
      assert.equal((await action.confirm(s)).ok, false, `${action.name}: ${who}`);
      assert.deepEqual([s.world.saved(), s.calls.sent], [0, 0], `${action.name}: ${who}, nothing is saved or sent`);
    }
  }
});

test("a Cause v2 is changed and paid out only by the organizer it names on chain, at prepare and at confirm", async () => {
  for (const action of ACTIONS.filter(({ who }) => who === "creator")) {
    const foreign = open(action);
    foreign.world.campaign.config.creator = STRANGER.publicKey;
    assert.equal((await action.prepare(foreign)).ok, false, action.name);
    assert.equal(foreign.calls.prepared, 0, action.name);
    // Confirm: the snapshot agrees with the chain, so only the organizer itself is left to refuse on.
    const s = await reviewed(action);
    s.world.campaign.config.creator = STRANGER.publicKey;
    if (s.world.intent.payload.snapshot) s.world.intent.payload.snapshot.creator = STRANGER.publicKey;
    assert.equal((await action.confirm(s)).ok, false, action.name);
    assert.deepEqual([s.world.saved(), s.calls.sent], [0, 0], action.name);
  }
  // Landed, but the cause on chain names another organizer: its public page is not touched, and nothing says it worked.
  for (const action of named("edit", "goal v2", "goal v3")) {
    const s = await reviewed(action);
    s.world.landed = () => { action.landed?.(s); s.world.campaign.config.creator = STRANGER.publicKey; };
    const result = await action.confirm(s);
    assert.deepEqual([result.ok, result.pending, s.calls.sent, s.calls.edited], [false, true, 1, 0], action.name);
  }
});

test("an organizer never rates their own cause, nor does the wallet it pays", async () => {
  const [rate] = named("rate");
  for (const role of ["creator", "beneficiary"] as const) {
    const s = open(rate);
    s.world.campaign.config[role] = OWNER.publicKey;
    assert.equal((await rate.prepare(s)).ok, false, role);
    assert.equal((await s.api.causeV2ReadRatingStatus(s.world.routeId)).ok, false, role);
    assert.equal(s.calls.prepared, 0, role);
  }
});

test("a gift is checked against the donor's own balance, and a receipt photo is the organizer's own", async () => {
  for (const action of named("donate v2", "donate v3")) {
    const s = open(action);
    s.world.balanceOwner = STRANGER.ownerId;
    assert.equal((await action.prepare(s)).ok, false, action.name);
    assert.deepEqual(s.world.intent, {}, `${action.name}: no review is made on another account's balance`);
  }
  const [proof] = named("proof");
  for (const who of others) {
    const s = await reviewed(proof);
    Object.assign(s.world.tables[PROOFS][0], who);
    assert.equal((await proof.confirm(s)).ok, false);
    assert.deepEqual([s.world.saved(), s.calls.sent], [0, 0]);
  }
});

test("a used review, a saved transaction and a pending one answer only the account and wallet they belong to", async () => {
  for (const action of ACTIONS) {
    const { api, edit, world } = await reviewed(action);
    const pending = () => action.operation.startsWith("set_") || action.operation === "end" ? api.causeV2PendingManageAction(world.routeId)
      : ["edit_metadata", "update_goal"].includes(action.operation) ? edit.causeV2PendingEdit(world.routeId) : api.causeV2ReadPendingOperation(world.routeId, action.operation);
    const check = () => action.operation.startsWith("set_") || action.operation === "end" ? api.causeV2CheckManageAction(hash)
      : ["edit_metadata", "update_goal"].includes(action.operation) ? edit.causeV2CheckEdit(hash) : api.causeV2CheckOperation(hash);
    const read = await pending();
    assert.deepEqual([read.ok, read.pending], [true, null], `${action.name}: ${read.error}`);
    world.tables[OPS].forEach(row => { row.status = "confirmed"; });
    assert.equal((await check()).ok, false, `${action.name}: another's receipt`);
    world.tables[OPS].push({ ...world.tables[OPS][0], ...others[1], wallet_address: OWNER.publicKey });
    assert.deepEqual((await check()).receipt, { transactionHash: hash }, action.name);
  }
  for (const action of named("donate v3", "proof", "release", "claim fee", "refund")) {
    const s = await reviewed(action);
    s.world.used = true;
    s.world.tables[OPS].forEach(row => { row.status = "confirmed"; });
    const again = await action.confirm(s);
    assert.deepEqual([again.ok, again.hash], [false, null], `${action.name}: another's transaction never answers for this review`);
    s.world.tables[OPS].push({ ...s.world.tables[OPS][0], ...others[1], wallet_address: OWNER.publicKey });
    assert.deepEqual([(await action.confirm(s)).ok, s.calls.sent], [true, 0], `${action.name}: its own does, and nothing is sent twice`);
  }
});

test("the organizer's view, settings and list of a Cause v2 open only for its organizer", async () => {
  const { api, edit, world, calls } = setup();
  const view = async () => [(await api.causeV2IsOrganizer(world.routeId)).owner, (await api.causeV2ReadPayout(world.routeId)).owner,
    (await api.causeV2PendingManageAction(world.routeId)).ok, (await edit.causeV2PendingEdit(world.routeId)).ok];
  assert.deepEqual(await view(), [true, true, true, true]);
  world.campaign.config.creator = STRANGER.publicKey;
  assert.deepEqual(await view(), [false, false, false, false]);
  world.tables[DRAFTS] = others.map(({ owner_id, wallet_address }) => ({ owner_id, creator_wallet: wallet_address, contract_id: world.contractId, status: "published", draft_id: "d" }));
  assert.deepEqual([(await api.causeV2ReadOwnedCauses("0", "v3")).causes, calls.pages], [[], 0], "another's launch opens no list");
  world.tables[DRAFTS][0].owner_id = OWNER.ownerId;
  assert.equal((await api.causeV2ReadOwnedCauses("0", "v3")).ok, true);
  assert.equal(calls.pages, 1);
});
