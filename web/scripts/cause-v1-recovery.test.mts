import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash, randomUUID } from "node:crypto";
import ts from "typescript";
import { causeDeploymentsStub } from "./cause-deployments-stub.mts";
import { causeV1DraftPath, causeV1DraftReturnPath } from "../lib/cause-v1-route.ts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherOwnerId = "00000000-0000-4000-8000-000000000002";
const draftId = "00000000-0000-4000-8000-000000000003";
const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const walletAddress = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function load<T>(path: string, imports: Record<string, unknown>, context: Record<string, unknown> = {}): T {
  const code = ts.transpileModule(source(path), { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, Buffer, URL, TextEncoder, AbortSignal, Date, process: { env: {} }, ...context,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHash, randomUUID };
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return exports as T;
}

test("cause draft resume and KYC return paths retain the owner draft step and reject unsafe targets", () => {
  const path = causeV1DraftPath(draftId, 2);
  assert.equal(path, `/create?draft=${draftId}&step=2`);
  assert.equal(causeV1DraftReturnPath(path), path);
  assert.equal(causeV1DraftReturnPath(`${path}&version=v1`), `${path}&version=v1`);
  assert.equal(causeV1DraftReturnPath("https://elsewhere.test/create?draft=" + draftId + "&step=2"), null);
  assert.equal(causeV1DraftReturnPath(`/create?draft=${draftId}&step=6`), null);
  assert.equal(causeV1DraftPath("../../private", 2), "/create");
});

test("latest draft recovery queries only the signed-in owner, wallet and configured contract", async () => {
  const rows = [
    { draft_id: "wrong-owner", owner_id: otherOwnerId, creator_wallet: walletAddress, contract_id: contractId,
      status: "draft", updated_at: "2026-11-30T12:00:00Z", form_data: {}, public_media: [], beneficiary_proofs: [] },
    { draft_id: "published", owner_id: ownerId, creator_wallet: walletAddress, contract_id: contractId,
      status: "published", updated_at: "2026-11-30T11:00:00Z", form_data: {}, public_media: [], beneficiary_proofs: [] },
    { draft_id: draftId, owner_id: ownerId, creator_wallet: walletAddress, contract_id: contractId,
      status: "submitted", updated_at: "2026-11-30T10:00:00Z", form_data: { title: "Saved" }, public_media: [], beneficiary_proofs: [],
      beneficiary_wallet: walletAddress, campaign_id: null, metadata_json: null, metadata_hash: null, transaction_hash: "a".repeat(64),
      public_acknowledged: true },
  ];
  const queries: Array<{ filters: Record<string, unknown>; statuses?: unknown; order?: unknown; limit?: unknown }> = [];
  const admin = { from(table: string) {
    assert.equal(table, "cause_campaign_v1_drafts");
    const queryState: { filters: Record<string, unknown>; statuses?: unknown; order?: unknown; limit?: unknown; columns?: string } = { filters: {} };
    queries.push(queryState);
    const query = {
      select(columns: string) { queryState.columns = columns; return query; },
      eq(key: string, value: unknown) { queryState.filters[key] = value; return query; },
      in(key: string, values: unknown) { assert.equal(key, "status"); queryState.statuses = values; return query; },
      order(key: string, options: unknown) { queryState.order = [key, options]; return query; },
      limit(value: number) { queryState.limit = value; return query; },
      async then(resolve: (value: unknown) => unknown) {
        const eligible = rows.filter(row => Object.entries(queryState.filters).every(([key, value]) => row[key as keyof typeof row] === value)
          && Array.isArray(queryState.statuses) && queryState.statuses.includes(row.status));
        eligible.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        const selected = eligible.slice(0, Number(queryState.limit));
        return resolve({ data: queryState.columns === "draft_id" ? selected.map(row => ({ draft_id: row.draft_id })) : selected, error: null });
      },
      async maybeSingle() {
        const found = rows.find(row => Object.entries(queryState.filters).every(([key, value]) => row[key as keyof typeof row] === value));
        return { data: found ?? null, error: null };
      },
    };
    return query;
  }, storage: { from() { throw new Error("No proof storage access expected"); } } };
  const api = load<typeof import("../lib/server/causeV1Drafts.ts")>("../lib/server/causeV1Drafts.ts", {
    sharp: {}, "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/supabase/env": { SUPABASE_URL: "https://fixture.supabase.co", supabaseAdminConfigured: () => true },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId, address: walletAddress }) },
    "@/lib/server/stellar": { causeCampaignV1Id: () => contractId, causeCampaignV2Id: () => null },
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v1: contractId }),
  });
  const result = await api.readLatestOwnedCauseV1Draft(ownerId);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.draft?.draftId, draftId);
  assert.equal(result.draft?.status, "submitted");
  assert.equal(result.draft?.transactionHash, "a".repeat(64));
  assert.deepEqual(queries[0].filters, { owner_id: ownerId, creator_wallet: walletAddress, contract_id: contractId });
  assert.equal(JSON.stringify(queries[0].statuses), JSON.stringify(["draft", "media_uploaded", "prepared", "submitted", "failed"]));
  assert.equal(JSON.stringify(queries[0].order), JSON.stringify(["updated_at", { ascending: false }]));
  assert.equal(queries[0].limit, 1);
});

test("pending donation lookup is bound to the current owner, wallet, contract, campaign and pending status", async () => {
  const queryState: { filters: Record<string, unknown>; statuses?: unknown; order?: unknown; limit?: unknown } = { filters: {} };
  const row = { campaign_id: "7", action: "donate", status: "pending", transaction_hash: "b".repeat(64) };
  const query = {
    select() { return query; },
    eq(key: string, value: unknown) { queryState.filters[key] = value; return query; },
    in(key: string, values: unknown) { assert.equal(key, "status"); queryState.statuses = values; return query; },
    order(key: string, options: unknown) { queryState.order = [key, options]; return query; },
    limit(value: number) { queryState.limit = value; return query; },
    async then(resolve: (value: unknown) => unknown) { return resolve({ data: [row], error: null }); },
  };
  const api = load<typeof import("../lib/server/causeV1Operations.ts")>("../lib/server/causeV1Operations.ts", {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) { assert.equal(table, "cause_campaign_v1_operations"); return query; } }) },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId, address: walletAddress }) },
    "@/lib/server/stellar": { causeCampaignV1Id: () => contractId, causeCampaignV2Id: () => null },
  });
  const result = await api.readPendingCauseV1Donation(ownerId, "7");
  assert.equal(JSON.stringify(result), JSON.stringify({ campaignId: "7", status: "pending", transactionHash: "b".repeat(64) }));
  assert.deepEqual(queryState.filters, { owner_id: ownerId, wallet_address: walletAddress, contract_id: contractId,
    campaign_id: "7", action: "donate" });
  assert.equal(JSON.stringify(queryState.statuses), JSON.stringify(["submitting", "pending"]));
  assert.equal(JSON.stringify(queryState.order), JSON.stringify(["created_at", { ascending: false }]));
  assert.equal(queryState.limit, 1);
  await assert.rejects(api.readPendingCauseV1Donation(otherOwnerId, "7"), /account changed/);
});

test("legacy v1 donation recovery remains read-only while new preparation and confirmation are blocked", async () => {
  const hash = "c".repeat(64);
  const calls = { checked: [] as string[], statuses: [] as unknown[], prepared: 0, intents: 0, consumed: 0, submits: 0 };
  let transactionResult: { ok: false; pending: boolean; hash: string; error?: string } = { ok: false, pending: true, hash };
  const pendingDonation: { campaignId: string; status: string; transactionHash: string } | null = { campaignId: "7", status: "pending", transactionHash: hash };
  const campaign = { id: "7", title: "Saved cause", state: "Funding", paused: false,
    config: { fundingDeadline: "1900000000", organizerFeeBps: 0 }, stages: [] };
  const api = load<typeof import("../app/cause-v1-actions.ts")>("../app/cause-v1-actions.ts", {
    "@stellar/stellar-sdk": { StrKey: {}, xdr: {} },
    "@/lib/cause-campaign-v1": { causeV1Struct() {}, parseCauseV1Campaign: () => campaign },
    "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value },
    "@/lib/server/marketPrices": { getMarketPrices: async () => ({ status: "fresh", assets: { xlm: { prices: { usd: 1 }, updatedAt: 1_800_000_000 } } }) },
    "@/lib/money": { marketUsdToStroops: () => 1n }, "@/lib/cause-v1-money": { causeV1DonationSplit: () => ({}) },
    "@/lib/username-onboarding": { USERNAME_PATTERN: /^[a-z0-9_]+$/ },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId, address: walletAddress }),
      consumeConfirmationIntent: async () => { calls.consumed++; return {}; }, createConfirmationIntent: async () => { calls.intents++; return {}; }, cancelConfirmationIntent() {} },
    "@/lib/server/userWallet": { getAuthenticatedSigner() {} },
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: false, code: "guest" }) },
    "@/lib/server/accountSpending": { readAccountSpending: async (expectedAddress: string) => {
      assert.equal(expectedAddress, walletAddress);
      return { ok: true, ownerId, balance: { availableStroops: "0", nativeStroops: "0", reserveStroops: "0", liabilitiesStroops: "0", checkedAt: "2026-11-30T00:00:00Z" } };
    } },
    "@/lib/server/stellar": { causeCampaignV1Id: () => contractId, causeCampaignV2Id: () => null, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, addr: (value: string) => value, str: (value: string) => value, i128: (value: bigint) => value },
      readContract: async (_contract: string, method: string) => method === "version" ? 1 : method === "token" ? "token"
        : method === "clock" ? 1_800_000_000n : campaign,
      prepareContractCallAs: async () => { calls.prepared++; return { transactionXdr: "xdr", feeStroops: "100" }; },
      preparedContractCallHashAs() {}, submitPreparedContractCallAs: async () => { calls.submits++; return {}; },
      submittedTransactionStatus: async (transactionHash: string) => { calls.checked.push(transactionHash); return { ...transactionResult, hash: transactionHash }; },
      txLink: (transactionHash: string) => `https://stellar.expert/explorer/testnet/tx/${transactionHash}` },
    "@/lib/server/causeV1Drafts": { readCauseV1PublishDraft() {}, readLatestOwnedCauseV1Draft() {}, readOwnedCauseV1Draft() {},
      readSubmittedCauseV1Draft() {}, saveCauseV1Draft() {}, savePreparedCauseV1Metadata() {}, createCauseV1UploadTickets() {},
      finalizeCauseV1Media() {}, publishCauseV1BeneficiaryProofs() {}, markCauseV1Failed() {}, markCauseV1Published() {}, markCauseV1Submitted() {} },
    "@/lib/server/causeV1Operations": { readCauseV1Operation: async (expectedOwner: string, transactionHash: string) => {
      assert.equal(expectedOwner, ownerId); assert.equal(transactionHash, hash);
      return { action: "donate", status: "submitting", transaction_hash: hash };
    }, readPendingCauseV1Donation: async (expectedOwner: string, campaignId: string) => {
      assert.equal(expectedOwner, ownerId); assert.equal(campaignId, "7"); return pendingDonation;
    }, setCauseV1OperationStatus: async (...args: unknown[]) => { calls.statuses.push(args); return { ok: true }; },
      saveCauseV1Operation() {} },
    "@/lib/server/causeCampaignV1": { publicCauseV1PublishedDetail: async () => null },
    "@/lib/server/causeDeployments": { currentCauseDeployment: () => ({ key: "v2", contractId: null }) },
    "@/lib/server/causeUsdcLaunch": {},
  });
  const pending = await api.causeV1PendingDonation("7");
  assert.equal(pending.ok, true);
  if (pending.ok) assert.equal(pending.pending?.transactionHash, hash);
  const checked = await api.causeV1CheckDonation(hash);
  assert.equal(checked.ok, false); assert.ok("pending" in checked && checked.pending);
  assert.equal(JSON.stringify(calls.checked), JSON.stringify([hash]));
  assert.equal(JSON.stringify(calls.statuses), JSON.stringify([[ownerId, hash, "pending"]]));
  assert.equal(calls.submits, 0, "reconciliation never submits the stored transaction again");
  const prepared = await api.causeV1PrepareDonation("7", "5.00");
  assert.equal(prepared.ok, false);
  if (!prepared.ok) assert.match(prepared.error, /New donations to legacy Cause v1 are closed/);
  assert.equal(calls.prepared, 0);
  assert.equal(calls.intents, 0);
  const confirmation = await api.causeV1ConfirmDonation("legacy-intent");
  assert.equal(confirmation.ok, false);
  if (!confirmation.ok) assert.match(confirmation.error, /New donations to legacy Cause v1 are closed/);
  assert.equal(calls.consumed, 1, "an old unsubmitted review is consumed without submitting its transaction");
  assert.equal(calls.prepared, 0);
  assert.equal(calls.intents, 0);
  transactionResult = { ok: false, pending: false, hash, error: "Transaction failed." };
  const failed = await api.causeV1CheckDonation(hash);
  assert.equal(failed.ok, false);
  assert.ok("failed" in failed && failed.failed, "terminal failures are distinguished from unresolved transactions");
  assert.equal(calls.submits, 0, "status checks never resubmit the transaction");
});

test("create and donation screens restore from server hashes and check unknown transactions without re-submitting", () => {
  const create = source("../components/screens/PrototypeCreateCauseScreen.tsx");
  const detail = source("../components/screens/CauseV1DetailScreen.tsx");
  const donation = source("../components/screens/CauseV1DonationScreen.tsx");
  const actions = source("../app/cause-v1-actions.ts");
  const kyc = source("../components/screens/KycTierScreen.tsx");
  // Create opens with one Server Action (perf round 4) that resumes the latest draft of the verified session's account.
  const open = source("../app/cause-create-open-actions.ts");
  assert.match(create, /await causeCreateOpen\(version, contractId, requestedDraftId, initialRecurring\)/);
  assert.match(open, /causeV2ReadLatestDraft\(ownerId, contractId\)/);
  assert.match(open, /sameOwner \? await early as LatestDraft : await readLatest\(session\.ownerId\)/);
  assert.match(create, /version === 1 \? `\$\{path\}&version=v1` : path/);
  assert.match(create, /params\.set\("draft", draftId\)/);
  assert.match(create, /await saveProgress\(\)[\s\S]*draftPath\(draftId, step\)/);
  assert.match(kyc, /causeV1DraftReturnPath\(searchParams\.get\("returnTo"\)\)/);
  assert.match(detail, /causeV1PendingDonation\(campaign\.id\)/);
  assert.match(detail, /causeV1DonationPath\(campaign\.id, "success", \{ tx: result\.pending\.transactionHash \}\)/);
  assert.match(detail, /Browse current Causes/);
  assert.match(detail, /if \(initialDonate && fundingPhase && pendingDonationChecked\) router\.replace\("\/causes"\)/);
  assert.match(detail, /onClick=\{\(\) => router\.push\("\/causes"\)\}>Browse current Causes/);
  assert.match(donation, /causeV1CheckDonation\(tx\)/);
  assert.match(donation, /causeV1ConfirmDonation\(preview\.intentId\)/);
  assert.match(donation, /actionLock\.current/);
  assert.match(actions, /New donations to legacy Cause v1 are closed/);
  assert.match(actions, /causeV1PrepareDonation\(campaignIdValue: unknown, amountUsdValue: unknown\)/);
  assert.doesNotMatch(donation, /causeV1ConfirmDonation\(pendingHash\)/);
  assert.match(actions, /failed: true as const/);
  const donationRoute = source("../components/screens/CauseV1DonationRoute.tsx");
  assert.match(donationRoute, /if \(step !== "success"\) redirect\("\/causes"\)/);
});

test("cause metadata edit binds the updated story and title to the current campaign and Testnet call", async () => {
  const campaignId = "7";
  const metadataUri = "https://salapi.app/api/public/cause-campaign-v1/metadata/00000000-0000-4000-8000-000000000003";
  const oldMetadata = { version: 1, draftId, contractId, metadataUri, title: "Old title", category: "Education",
    summary: "A current cause summary that is long enough for the chain record.", story: "A".repeat(240),
    goal: { usdCents: 10_000, netStroops: "10000000", quoteUsdPerXlm: 10, quoteAt: 1_800_000_000 },
    recurring: false, stages: [{ title: "One-time payout", amountStroops: "10000000", dueDate: "0" }],
    media: [{ url: "https://media.test/cover.jpg", type: "image", mimeType: "image/jpeg", sizeBytes: 12,
      sha256: "1".repeat(64), cover: true }, { url: "https://media.test/2.jpg", type: "image",
      mimeType: "image/jpeg", sizeBytes: 12, sha256: "2".repeat(64), cover: false },
    { url: "https://media.test/3.jpg", type: "image", mimeType: "image/jpeg", sizeBytes: 12,
      sha256: "3".repeat(64), cover: false }] };
  const metadataJson = JSON.stringify(oldMetadata);
  const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
  const campaign = { id: campaignId, config: { creator: walletAddress, recurring: false }, state: "Funding",
    createdAt: String(Math.floor(Date.now() / 1000) - 60), title: oldMetadata.title, category: oldMetadata.category,
    summary: oldMetadata.summary, metadataUri, metadataHash, photoCount: 3, paused: false, unlisted: false,
    goal: "10000000", netTotal: "5000000", total: "0" };
  const calls: { payload?: Record<string, unknown>; method?: string; args?: unknown[];
    atomicCalls?: Array<{ method: string; args: unknown[] }>; prepared: number } = { prepared: 0 };
  const api = load<typeof import("../app/cause-v1-actions.ts")>("../app/cause-v1-actions.ts", {
    "@stellar/stellar-sdk": { StrKey: { isValidEd25519PublicKey: () => true }, xdr: {} },
    "@/lib/cause-campaign-v1": { causeV1Struct() {}, parseCauseV1Campaign: (value: unknown) => value },
    "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value },
    "@/lib/server/marketPrices": { getMarketPrices: async () => ({ status: "fresh", assets: {
      xlm: { prices: { usd: 10 }, updatedAt: Math.floor(Date.now() / 1000) } } }) },
    "@/lib/money": { marketUsdToStroops: (amount: string) => BigInt(Math.round(Number(amount) * 100_000_000)) },
    "@/lib/cause-v1-money": {},
    "@/lib/username-onboarding": { USERNAME_PATTERN: /^[a-z0-9_]+$/ },
    "@/lib/server/accountWallet": {}, "@/lib/server/accountSpending": {},
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId, address: walletAddress }),
      createConfirmationIntent: async (value: { payload: Record<string, unknown> }) => {
        calls.payload = value.payload;
        return { id: "00000000-0000-4000-8000-000000000004", expiresAt: "2026-11-30T00:02:00Z", feeStroops: "100" };
      },
    },
    "@/lib/server/userWallet": {},
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, causeCampaignV2Id: () => null, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, i128: (value: bigint) => value, str: (value: string) => value,
        bytes: (value: Uint8Array) => value },
      readContract: async (_id: string, method: string) => method === "version" ? 1 : method === "token" ? "token" : campaign,
      prepareContractCallAs: async (_wallet: string, _contract: string, method: string, args: unknown[]) => {
        calls.prepared++; calls.method = method; calls.args = args; return { transactionXdr: "edit-xdr", feeStroops: "100" };
      },
      prepareContractCallsAs: async (_wallet: string, _contract: string, atomicCalls: Array<{ method: string; args: unknown[] }>) => {
        calls.prepared++; calls.atomicCalls = atomicCalls; return { transactionXdr: "goal-xdr", feeStroops: "100" };
      },
    },
    "@/lib/server/causeV1Drafts": {
      readOwnedPublishedCauseV1Metadata: async () => ({ ok: true, draftId, metadataJson, metadataHash, media: [] }),
      finalizeCauseV1CoverEdit: async () => ({ ok: true,
        media: [
          { path: `public/${draftId}/00000000-0000-4000-8000-000000000010.jpg`, url: "https://media.test/new-cover.jpg",
            type: "image", mimeType: "image/jpeg", sizeBytes: 1200, sha256: "a".repeat(64), cover: true, width: 1600, height: 900 },
          ...oldMetadata.media.slice(1).map((item, index) => ({ ...item,
            path: `public/${draftId}/00000000-0000-4000-8000-00000000000${index + 4}.jpg` })),
        ], previousCoverPath: `public/${draftId}/00000000-0000-4000-8000-000000000009.jpg`,
        newCoverPath: `public/${draftId}/00000000-0000-4000-8000-000000000010.jpg` }),
    },
    "@/lib/server/causeV1Operations": { readPendingCauseV1Operation: async () => null },
    "@/lib/server/causeCampaignV1": { publicCauseV1PublishedDetail: async () => ({ ok: true, campaign, metadata: oldMetadata }) },
    "@/lib/server/causeDeployments": { currentCauseDeployment: () => ({ key: "v2", contractId: null }) },
    "@/lib/server/causeUsdcLaunch": {},
  });
  const nextStory = "This updated cause story keeps the original details and gives donors a clear progress note. ".repeat(6).trim();
  const result = await api.causeV1PrepareMetadataEdit(campaignId, "Updated title", nextStory);
  assert.equal(result.ok, true);
  assert.equal(calls.prepared, 1);
  assert.equal(calls.method, "edit_metadata");
  assert.equal(calls.args?.[0], 7n);
  assert.equal(calls.args?.[1], "Updated title");
  assert.equal(calls.payload?.kind, "cause_v1_edit_metadata");
  assert.equal(calls.payload?.title, "Updated title");
  assert.equal(calls.payload?.summary, nextStory.slice(0, 280).trim());
  assert.equal(JSON.parse(String(calls.payload?.metadataJson)).story, nextStory);

  const coverResult = await api.causeV1PrepareMetadataEdit(campaignId, oldMetadata.title, nextStory,
    { path: `edits/${ownerId}/${draftId}/00000000-0000-4000-8000-000000000011.png`, type: "image/png", size: 2048 });
  assert.equal(coverResult.ok, true);
  const editedMetadata = JSON.parse(String(calls.payload?.metadataJson));
  assert.equal(editedMetadata.media.length, 3);
  assert.equal(editedMetadata.media[0].url, "https://media.test/new-cover.jpg");
  assert.equal(editedMetadata.media[0].cover, true);
  assert.equal(editedMetadata.media[0].width, 1600);
  assert.equal(calls.payload?.newCover && (calls.payload.newCover as Record<string, unknown>).path,
    `public/${draftId}/00000000-0000-4000-8000-000000000010.jpg`);

  const goalResult = await api.causeV1PrepareGoalEdit(campaignId, "120.00");
  assert.equal(goalResult.ok, true);
  assert.equal(JSON.stringify(calls.atomicCalls?.map(call => call.method)), JSON.stringify(["edit_metadata", "update_goal"]));
  assert.equal(calls.atomicCalls?.[1].args[1], 12_000_000_000n);
  const goalMetadata = JSON.parse(String(calls.payload?.metadataJson));
  assert.equal(goalMetadata.goal.usdCents, 12_000);
  assert.equal(goalMetadata.goal.netStroops, "12000000000");
  assert.equal(goalMetadata.stages[0].amountStroops, "12000000000");
});
