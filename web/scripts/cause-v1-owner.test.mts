import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appRequire } from "./app-require.ts";
import { authenticatedSigner, memoryAdmin, NOT_THE_REVIEWER, OWNER, STRANGER, type Row, type Session } from "./money-session-fixture.mts";

// Every Cause v1 money action belongs to one account: the signed-in owner, the wallet that reviewed it, and the
// organizer (or donor) the cause itself names. Each case below changes ONE of them and leaves the others matching.
const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const draftId = "00000000-0000-4000-8000-000000000003", intentId = "00000000-0000-4000-8000-000000000004";
const token = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const hash = "a".repeat(64), now = Math.floor(Date.now() / 1000);
const metadataUri = `https://salapi.app/api/public/cause-campaign-v1/metadata/${draftId}`;
const story = "Rice and clean water for forty families, delivered every week by neighbours. ".repeat(2).trim();
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const published = JSON.stringify({ version: 1, draftId, contractId, metadataUri, title: "Water for Leyte", category: "Community", summary: story, story,
  goal: { usdCents: 10_000, netStroops: "10000000", quoteUsdPerXlm: 10, quoteAt: now }, recurring: false,
  stages: [{ title: "One-time payout", amountStroops: "10000000", dueDate: "0" }], media: [] });

type Payload = Record<string, unknown> & { snapshot?: { creator: string } };
type Result = { ok: boolean; pending?: unknown; error?: string; causes?: { id: string }[]; viewer?: { isOrganizer: boolean } | null };

const campaignOf = (creator: string) => ({ id: "7", title: "Water for Leyte", category: "Community", summary: story, metadataUri, metadataHash: sha(published),
  config: { creator, beneficiary: OWNER.publicKey, token, organizerFeeBps: 0, fundingDeadline: "1900000000", recurring: false },
  state: "Funding", createdAt: String(now - 60), photoCount: 3, paused: false, unlisted: false, goal: "10000000", total: "0", netTotal: "0",
  donorCount: 0, escrow: "0", currentStage: 0, stages: [{ amount: "10000000" }] });

/** The real actions over one cause, one draft and one saved review, all the owner's until a test changes one of them. */
function setup() {
  const world = {
    session: OWNER as Session, campaign: campaignOf(OWNER.publicKey), campaigns: [] as unknown[],
    intent: {} as { ownerId: string; walletAddress: string; payload: Payload },
    draft: { ok: true, draftId, contractId, creatorWallet: OWNER.publicKey, beneficiaryWallet: null as string | null, metadataJson: null as string | null,
      metadataHash: null as string | null, proofs: [], media: ["1", "2", "3"].map(n => ({ url: `https://media.test/${n}.jpg`, type: "image", mimeType: "image/jpeg", sizeBytes: 12, sha256: n.repeat(64), cover: n === "1" })),
      formData: { title: "Water for Leyte", category: "Community", story, payout: "owner", goalCents: 10_000, organizerFeeBps: 0, recurring: false,
        fundingDeadline: new Date((now + 10 * 86_400) * 1000).toISOString(), stages: [{ title: "One-time payout", amountCents: 10_000 }], budget: [], links: [] } },
    /** What the chain shows once the transaction landed. */
    landed: () => {},
    calls: { prepared: 0, sent: 0, saved: 0, edited: 0, published: 0, metadata: 0, tickets: [] as unknown[], discarded: [] as unknown[] },
  };
  const { calls } = world;
  const prepare = async () => { calls.prepared++; return { transactionXdr: "xdr", feeStroops: "100" }; };
  const submit = async () => { calls.sent++; world.landed(); return { ok: true, hash, value: "7" }; };
  const api = appRequire({ globals: { process: { env: {} } }, stubs: {
    // The campaigns above are already in their parsed shape.
    "@/lib/cause-campaign-v1": { parseCauseV1Campaign: (value: unknown) => structuredClone(value) },
    "@/lib/server/marketPrices": { getMarketPrices: async () => ({ status: "fresh", assets: { xlm: { prices: { usd: 10 }, updatedAt: now } } }) },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} },
    "@/lib/server/userWallet": { getAuthenticatedSigner: authenticatedSigner(() => world.session) },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId: world.session.ownerId, address: world.session.publicKey }),
      createConfirmationIntent: async ({ payload, expectedWallet, ...rest }: { payload: Payload; expectedWallet: unknown }) => {
        assert.deepEqual(expectedWallet, { ownerId: world.session.ownerId, address: world.session.publicKey }, "the review is kept for the wallet it was prepared with");
        world.intent = { ...rest, payload: structuredClone(payload), ownerId: world.session.ownerId, walletAddress: world.session.publicKey };
        return { id: intentId, feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
      },
      consumeConfirmationIntent: async () => ({ id: intentId, feeStroops: "100", transactionXdr: "xdr", ...world.intent }),
    },
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: token, usernameRegistry: "registry" },
      readContract: async (_contract: string, method: string) => ({ version: 1, token, clock: BigInt(now), campaign: world.campaign, campaigns: world.campaigns,
        resolve: world.session.publicKey, username_of: "owner", rating: null,
        contribution: { refunded: false, amount: 5n, net_amount: 5n, stages: [5n], gross_stages: [5n] } })[method],
      prepareContractCallAs: prepare, prepareContractCallsAs: prepare,
      preparedContractCallHashAs: () => hash, preparedContractCallsHashAs: () => hash,
      submitPreparedContractCallAs: submit, submitPreparedContractCallsAs: submit,
    },
    "@/lib/server/causeCampaignV1": { publicCauseV1PublishedDetail: async () => ({ ok: true, campaign: world.campaign, metadata: {} }) },
    "@/lib/server/causeV1Operations": { readPendingCauseV1Operation: async () => null, setCauseV1OperationStatus: async () => ({}),
      saveCauseV1Operation: async () => { calls.saved++; return {}; } },
    "@/lib/server/causeV1Drafts": {
      readCauseV1PublishDraft: async () => structuredClone(world.draft),
      savePreparedCauseV1Metadata: async (_owner: string, _draft: string, beneficiaryWallet: string, metadataJson: string, metadataHash: string) => {
        calls.metadata++; Object.assign(world.draft, { beneficiaryWallet, metadataJson, metadataHash }); return { ok: true }; },
      markCauseV1Submitted: async () => { calls.saved++; return { ok: true }; },
      publishCauseV1BeneficiaryProofs: async () => ({ ok: true }),
      markCauseV1Published: async () => { calls.published++; return { ok: true }; },
      readOwnedPublishedCauseV1Metadata: async () => ({ ok: true, draftId, metadataJson: published, metadataHash: sha(published), media: [] }),
      saveEditedPublishedCauseV1Metadata: async () => { calls.edited++; return { ok: true }; },
      createCauseV1CoverEditTicket: async (...args: unknown[]) => { calls.tickets.push(args[0]); return { ok: true }; },
      discardCauseV1CoverEditAsset: async (...args: unknown[]) => { calls.discarded.push(args[0]); return { ok: true }; },
    },
  } })<Record<string, (...args: unknown[]) => Promise<Result>>>("@/app/cause-v1-actions");
  return { api, world, calls };
}
type Setup = ReturnType<typeof setup>;

const edited = (title: string) => ({ world }: Setup) => { const { metadataHash } = world.intent.payload; Object.assign(world.campaign, { title, metadataHash }); };
const manage = (action: string, value: unknown) => ({ name: action, who: "creator", prepare: ({ api }: Setup) => api.causeV1PrepareManageAction("7", action, value),
  confirm: ({ api }: Setup) => api.causeV1ConfirmManageAction(intentId, action) });
/** Each action as its owner runs it, and what the chain shows after it. `who` names the owner inside the saved review. */
const ACTIONS: { name: string; who: string; at?: (s: Setup) => void; prepare: (s: Setup) => Promise<Result>; confirm: (s: Setup) => Promise<Result>; landed?: (s: Setup) => void }[] = [
  { name: "publish", who: "creator", prepare: ({ api }) => api.causeV1PreparePublish(OWNER.ownerId, draftId), confirm: ({ api }) => api.causeV1ConfirmPublish(intentId),
    landed: ({ world }) => { world.campaign.metadataHash = world.draft.metadataHash!; } },
  { name: "edit", who: "creator", prepare: ({ api }) => api.causeV1PrepareMetadataEdit("7", "Clean water for Leyte", story),
    confirm: ({ api }) => api.causeV1ConfirmMetadataEdit(intentId), landed: edited("Clean water for Leyte") },
  { name: "goal", who: "creator", prepare: ({ api }) => api.causeV1PrepareGoalEdit("7", "120.00"), confirm: ({ api }) => api.causeV1ConfirmGoalEdit(intentId),
    landed: s => { edited("Water for Leyte")(s); const goal = String(s.world.intent.payload.goalStroops); Object.assign(s.world.campaign, { goal, stages: [{ amount: goal }] }); } },
  manage("pause", true), manage("unlist", true), manage("end", null),
  { name: "rate", who: "donor", at: ({ world }) => { world.campaign.state = "InReview"; }, prepare: ({ api }) => api.causeV1PrepareRating("7", 5),
    confirm: ({ api }) => api.causeV1ConfirmRating(intentId) },
];
async function reviewed(action: (typeof ACTIONS)[number]) {
  const s = setup();
  action.at?.(s);
  s.world.landed = () => action.landed?.(s);
  const prepared = await action.prepare(s);
  assert.equal(prepared.ok, true, `${action.name}: ${prepared.error}`);
  return s;
}

test("each Cause v1 review is confirmed by the account and wallet that made it, for the owner it names", async () => {
  for (const action of ACTIONS) {
    const own = await reviewed(action);
    const done = await action.confirm(own);
    assert.equal(done.ok, true, `${action.name}: ${done.error}`);
    assert.deepEqual([own.calls.saved, own.calls.sent], [1, 1], action.name);
    const changes: [string, (world: Setup["world"]) => void][] = [
      ...NOT_THE_REVIEWER.map(([who, change]) => [who, world => { world.session = { ...world.session, ...change }; }] as [string, (world: Setup["world"]) => void]),
      ["a review kept for another wallet", world => { world.intent.walletAddress = STRANGER.publicKey; }],
      ["a review that names another owner", world => { world.intent.payload[action.who] = STRANGER.publicKey; }],
    ];
    for (const [who, change] of changes) {
      const s = await reviewed(action);
      change(s.world);
      assert.equal((await action.confirm(s)).ok, false, `${action.name}: ${who}`);
      assert.deepEqual([s.calls.saved, s.calls.sent], [0, 0], `${action.name}: ${who}, nothing is saved or sent`);
    }
  }
});

test("a Cause v1 is changed only by the organizer it names on chain, at prepare and at confirm", async () => {
  for (const action of ACTIONS.filter(({ name }) => name !== "publish" && name !== "rate")) {
    // Confirm: the snapshot agrees with the chain, so only the organizer itself is left to refuse on.
    const s = await reviewed(action);
    s.world.campaign.config.creator = s.world.intent.payload.snapshot!.creator = STRANGER.publicKey;
    assert.equal((await action.confirm(s)).ok, false, action.name);
    assert.deepEqual([s.calls.saved, s.calls.sent], [0, 0], action.name);
    if (action.name === "goal") continue; // Prepare reads the published record of this owner and wallet only (causeV1Drafts.ts).
    const foreign = setup();
    foreign.world.campaign.config.creator = STRANGER.publicKey;
    assert.equal((await action.prepare(foreign)).ok, false, action.name);
    assert.equal(foreign.calls.prepared, 0, action.name);
  }
  // Landed, but the cause on chain names another organizer: its public page is not touched, and nothing says it worked.
  for (const action of ACTIONS.filter(({ name }) => ["publish", "edit", "goal"].includes(name))) {
    const s = await reviewed(action);
    s.world.landed = () => { action.landed?.(s); s.world.campaign.config.creator = STRANGER.publicKey; };
    const result = await action.confirm(s);
    assert.deepEqual([result.ok, result.pending, s.calls.sent, s.calls.edited, s.calls.published], [false, true, 1, 0, 0], action.name);
  }
  // Launched, but the cause on chain pays another wallet than the one that was reviewed.
  const [publish] = ACTIONS, s = await reviewed(publish);
  s.world.landed = () => { publish.landed?.(s); s.world.campaign.config.beneficiary = STRANGER.publicKey; };
  const result = await publish.confirm(s);
  assert.deepEqual([result.ok, result.pending, s.calls.sent, s.calls.published], [false, true, 1, 0]);
});

test("a Cause v1 launch pays the wallet that launches it, from that wallet's own draft", async () => {
  const other = setup();
  assert.equal((await other.api.causeV1PreparePublish(STRANGER.ownerId, draftId)).ok, false);
  const foreign = setup();
  foreign.world.draft.creatorWallet = STRANGER.publicKey;
  assert.equal((await foreign.api.causeV1PreparePublish(OWNER.ownerId, draftId)).ok, false);
  for (const { calls } of [other, foreign]) assert.deepEqual([calls.metadata, calls.prepared], [0, 0]);

  const [publish] = ACTIONS;
  const moved = await reviewed(publish);
  moved.world.draft.creatorWallet = STRANGER.publicKey;
  // Another payout wallet in the public record only, then in the draft and the review as well; every hash fits.
  const redirected = async (whole: boolean) => {
    const s = await reviewed(publish);
    const metadata = JSON.parse(s.world.draft.metadataJson!);
    metadata.beneficiary.wallet = STRANGER.publicKey;
    const metadataJson = JSON.stringify(metadata), metadataHash = sha(metadataJson);
    Object.assign(s.world.draft, { metadataJson, metadataHash, ...(whole ? { beneficiaryWallet: STRANGER.publicKey } : {}) });
    Object.assign(s.world.intent.payload, { metadataHash, ...(whole ? { beneficiary: STRANGER.publicKey } : {}) });
    return s;
  };
  for (const s of [moved, await redirected(false), await redirected(true)]) {
    assert.equal((await publish.confirm(s)).ok, false);
    assert.deepEqual([s.calls.saved, s.calls.sent], [0, 0]);
  }
});

test("a Cause v1's settings, cover upload and organizer view open only for its organizer", async () => {
  const { api, world, calls } = setup();
  const cover = (ownerId: string) => api.causeV1CreateCoverEditTicket(ownerId, "7", "image/png", 2048);
  assert.equal((await api.causeV1ReadOwnedCause("7")).ok, true);
  assert.equal((await api.causeV1PendingManageAction("7")).ok, true);
  assert.equal((await api.causeV1ViewerState("7")).viewer?.isOrganizer, true);
  assert.equal((await cover(OWNER.ownerId)).ok, true);
  assert.equal((await cover(STRANGER.ownerId)).ok, false);
  assert.equal((await api.causeV1DiscardCoverEditAsset(OWNER.ownerId, "7", "x")).ok, true);
  assert.equal((await api.causeV1DiscardCoverEditAsset(STRANGER.ownerId, "7", "x")).ok, false);
  world.campaigns = [{ ...campaignOf(STRANGER.publicKey), id: "8" }, world.campaign];
  assert.deepEqual((await api.causeV1ReadOwnedCauses()).causes?.map(cause => cause.id), ["7"]);

  world.campaign.config.creator = STRANGER.publicKey;
  assert.equal((await api.causeV1ReadOwnedCause("7")).ok, false);
  assert.equal((await api.causeV1PendingManageAction("7")).ok, false);
  assert.equal((await api.causeV1ViewerState("7")).viewer?.isOrganizer, false);
  assert.equal((await cover(OWNER.ownerId)).ok, false);
  assert.deepEqual([calls.tickets, calls.discarded], [[OWNER.ownerId], [OWNER.ownerId]], "one upload and one discard, each the owner's own");
});

const row = (change: Row): Row => ({ operation_id: "op", owner_id: OWNER.ownerId, wallet_address: OWNER.publicKey, creator_wallet: OWNER.publicKey, contract_id: contractId, campaign_id: "7",
  action: "end", status: "pending", transaction_hash: hash, transaction_xdr: "xdr", fee_stroops: "100", payload: { kind: "x" }, ...change });
const publishedRow = (change: Row = {}) => row({ status: "published", draft_id: draftId, metadata_json: published, metadata_hash: sha(published),
  public_media: [1, 2, 3].map(n => { const path = `public/${draftId}/00000000-0000-4000-8000-00000000001${n}.jpg`; return { path, url: `https://fixture.supabase.co/storage/v1/object/public/cause-campaign-v1-media/${path}`,
    type: "image", mimeType: "image/jpeg", sizeBytes: 12, sha256: `${n}`.repeat(64), cover: n === 1 }; }), ...change });

/** The real modules that keep Cause v1 operations and drafts, over one saved row, read by OWNER. */
function storage() {
  const tables: Record<string, Row[]> = {}, world = { afterRead: () => {} };
  const keep = (value: Row) => { world.afterRead = () => {}; tables.cause_campaign_v1_operations = tables.cause_campaign_v1_drafts = [value]; return value; };
  const load = appRequire({ globals: { process: { env: {} } }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ ...memoryAdmin(tables, () => world.afterRead()), storage: { from: () => ({}) } }) },
    "@/lib/supabase/env": { SUPABASE_URL: "https://fixture.supabase.co", supabaseAdminConfigured: () => true },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId: OWNER.ownerId, address: OWNER.publicKey }) },
    "@/lib/server/publicCatalogSnapshot": { dropCatalogSnapshots() {} },
    "@/lib/server/stellar": { causeCampaignV1Id: () => contractId, causeCampaignV2Id: () => null },
  } });
  return { keep, world, operations: load<typeof import("../lib/server/causeV1Operations.ts")>("@/lib/server/causeV1Operations"),
    drafts: load<typeof import("../lib/server/causeV1Drafts.ts")>("@/lib/server/causeV1Drafts") };
}

test("a saved Cause v1 operation and a published record are found by their own owner and wallet only", async () => {
  const { keep, operations, drafts } = storage();
  const save = () => operations.saveCauseV1Operation({ ownerId: OWNER.ownerId, campaignId: "7", action: "end", transactionHash: hash, transactionXdr: "xdr", feeStroops: "100", payload: { kind: "x" } });

  const own = keep(row({}));
  assert.equal((await save()).operationId, "op");
  assert.equal((await operations.readCauseV1Operation(OWNER.ownerId, hash)).operation_id, "op");
  assert.equal((await operations.readPendingCauseV1Operation(OWNER.ownerId, "7", "end"))?.transactionHash, hash);
  assert.equal((await operations.listPendingCauseV1Operations(OWNER.ownerId)).length, 1);
  await operations.setCauseV1OperationStatus(OWNER.ownerId, hash, "submitting");
  assert.equal(own.status, "submitting");
  for (const change of [{ owner_id: STRANGER.ownerId }, { wallet_address: STRANGER.publicKey }]) {
    const other = keep(row(change));
    await assert.rejects(save(), /already linked/);
    await assert.rejects(operations.readCauseV1Operation(OWNER.ownerId, hash), /could not be found/);
    assert.equal(await operations.readPendingCauseV1Operation(OWNER.ownerId, "7", "end"), null);
    assert.equal((await operations.listPendingCauseV1Operations(OWNER.ownerId)).length, 0);
    await assert.rejects(operations.setCauseV1OperationStatus(OWNER.ownerId, hash, "submitting"), /could not be saved/);
    assert.equal(other.status, "pending", "another's row is never written");
  }
  keep(publishedRow());
  const record = await drafts.readOwnedPublishedCauseV1Metadata(OWNER.ownerId, "7");
  assert.equal(record.ok, true, JSON.stringify(record));
  for (const change of [{ owner_id: STRANGER.ownerId }, { creator_wallet: STRANGER.publicKey }]) {
    keep(publishedRow(change));
    assert.equal((await drafts.readOwnedPublishedCauseV1Metadata(OWNER.ownerId, "7")).ok, false);
  }
});

test("each step of a Cause v1 launch, and the public page of an edit, is read and written for its own account and wallet only", async () => {
  const { keep, world, drafts } = storage();
  const metadata = JSON.stringify({ beneficiaryProofs: [] }), next = JSON.stringify({ title: "Clean water for Leyte" });
  const form = { title: "Water for Leyte", category: "Community", story, beneficiaryKind: "Families", beneficiaryName: "Leyte families", location: "Leyte", about: "", links: "", payout: "owner",
    goalCents: 10_000, organizerFeeBps: 0, recurring: false, fundingDeadline: "2030-01-01T00:00:00.000Z", stages: [{ title: "One-time payout", amountCents: 10_000 }], budget: [] };
  const draft = (status: string) => () => publishedRow({ status, public_acknowledged: true, form_data: form, beneficiary_proofs: [], campaign_id: null, metadata_json: metadata, metadata_hash: sha(metadata) });
  const markPublished = (ownerId: string) => drafts.markCauseV1Published(ownerId, draftId, sha(metadata), hash, "7");
  /** `refused` is the answer of the read, where the write behind it would refuse as well. */
  const steps: { name: string; row: () => Row; run: (ownerId: string) => Promise<{ ok: boolean; error?: string } | boolean>; writes?: "directly" | "after a read"; refused?: RegExp }[] = [
    { name: "read the launch", row: draft("media_uploaded"), run: ownerId => drafts.readCauseV1PublishDraft(ownerId, draftId) },
    { name: "prepare", row: draft("media_uploaded"), run: ownerId => drafts.savePreparedCauseV1Metadata(ownerId, draftId, OWNER.publicKey, next, sha(next)), writes: "after a read", refused: /could not be found|cannot be prepared/ },
    { name: "submitted", row: draft("prepared"), run: ownerId => drafts.markCauseV1Submitted(ownerId, draftId, sha(metadata), hash), writes: "directly" },
    { name: "read the pending launch", row: draft("submitted"), run: ownerId => drafts.readSubmittedCauseV1Draft(ownerId, draftId) },
    { name: "beneficiary proofs", row: draft("submitted"), run: ownerId => drafts.publishCauseV1BeneficiaryProofs(ownerId, draftId, sha(metadata), hash, "7") },
    { name: "published", row: draft("submitted"), run: markPublished, writes: "after a read" },
    { name: "published before", row: () => ({ ...draft("published")(), campaign_id: "7" }), run: markPublished },
    { name: "failed", row: draft("submitted"), run: ownerId => drafts.markCauseV1Failed(ownerId, draftId, hash), writes: "directly" },
    { name: "edited page", row: publishedRow, run: ownerId => drafts.saveEditedPublishedCauseV1Metadata(ownerId, "7", sha(published), next, sha(next)), writes: "after a read", refused: /could not be verified/ },
    // Nobody is signed in for this one: the owner and wallet it is told are the only row it can write.
    { name: "landed edit", row: publishedRow, run: ownerId => drafts.saveLandedCauseMetadata({ ownerId, address: OWNER.publicKey }, "7", sha(published), next, sha(next)), writes: "after a read", refused: /could not be verified/ },
  ];
  const strangers = [{ owner_id: STRANGER.ownerId }, { creator_wallet: STRANGER.publicKey }];
  for (const { name, row: start, run, writes, refused } of steps) {
    const own = keep(start()), done = await run(OWNER.ownerId);
    assert.equal(typeof done === "boolean" ? done : done.ok, true, `${name}: ${JSON.stringify(done)}`);
    if (writes) assert.notDeepEqual(own, start(), `${name}: its own row is written`);
    const refuses = async (saved: Row, ownerId: string, who: string, words = /./) => {
      const before = structuredClone(saved), result = await run(ownerId);
      // markCauseV1Failed answers only whether the store did, so there the row is what counts.
      if (typeof result !== "boolean") { assert.equal(result.ok, false, `${name}: ${who}`); assert.match(result.error!, words, `${name}: ${who}`); }
      assert.deepEqual(saved, before, `${name}: ${who}, the row is not written`);
    };
    await refuses(keep(start()), STRANGER.ownerId, "asked for by another account");
    for (const change of strangers) {
      const [who] = Object.keys(change);
      await refuses(keep({ ...start(), ...change }), OWNER.ownerId, `another ${who}`, refused);
      if (writes !== "after a read") continue;
      const moved = keep(start());
      world.afterRead = () => { Object.assign(moved, change); };
      const result = await run(OWNER.ownerId);
      assert.equal(typeof result === "object" && result.ok, false, `${name}: another ${who} once it was read`);
      assert.deepEqual(moved, { ...start(), ...change }, `${name}: another ${who} once it was read, the row is not written`);
    }
  }
  // The write found nothing, and the same words are saved now, but on a row that is another's: not a success.
  for (const change of strangers) {
    const moved = keep(publishedRow());
    world.afterRead = () => { Object.assign(moved, change, { metadata_hash: sha(next) }); };
    assert.equal((await drafts.saveEditedPublishedCauseV1Metadata(OWNER.ownerId, "7", sha(published), next, sha(next))).ok, false);
  }
});
