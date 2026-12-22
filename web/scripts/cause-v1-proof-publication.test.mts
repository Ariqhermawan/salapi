import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import ts from "typescript";
import { causeDeploymentsStub } from "./cause-deployments-stub.mts";
import * as causeBudget from "../lib/cause-budget.ts";
import * as causePartner from "../lib/cause-partner.ts";

type TestApiResult = { ok: boolean; error?: string; beneficiaryProofCount?: number;
  beneficiaryProofs?: Array<{ url: string; [key: string]: unknown }>; [key: string]: unknown };
type TestApi = Record<string, (...args: unknown[]) => Promise<TestApiResult>>;

const owner = "00000000-0000-4000-8000-000000000001";
const draftId = "00000000-0000-4000-8000-000000000002";
const wallet = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const contract = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const origin = "https://fixture.supabase.co";
const publicBucketName = "cause-campaign-v1-media";
const privateBucketName = "cause-campaign-v1-beneficiary-proof";
const source = readFileSync(new URL("../lib/server/causeV1Drafts.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const actionSource = readFileSync(new URL("../app/cause-v1-actions.ts", import.meta.url), "utf8");
const compiledActions = ts.transpileModule(actionSource, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;

function harness() {
  const objects = new Map<string, Map<string, { bytes: Buffer; type: string }>>([
    [publicBucketName, new Map()], [privateBucketName, new Map()],
  ]);
  const calls = { uploads: [] as Array<{ bucket: string; path: string }>, removes: [] as Array<{ bucket: string; paths: string[] }> };
  const row: Record<string, unknown> = {
    draft_id: draftId, owner_id: owner, contract_id: contract, creator_wallet: wallet, beneficiary_wallet: null,
    campaign_id: null, status: "draft", form_data: {}, public_media: [], beneficiary_proofs: [], metadata_json: null,
    metadata_hash: null, transaction_hash: null, public_acknowledged: true,
  };
  const admin = {
    from(table: string) {
      assert.equal(table, "cause_campaign_v1_drafts");
      let updates: Record<string, unknown> | null = null;
      const filters: Record<string, unknown> = {};
      let statuses: string[] | null = null;
      const query = {
        select() { return query; },
        eq(key: string, value: unknown) { filters[key] = value; return query; },
        in(key: string, values: string[]) { assert.equal(key, "status"); statuses = Array.from(values); return query; },
        update(value: Record<string, unknown>) { updates = value; return query; },
        async maybeSingle() {
          const match = Object.entries(filters).every(([key, value]) => row[key] === value)
            && (!statuses || statuses.includes(String(row.status)));
          if (updates && match) Object.assign(row, updates);
          return { data: match ? { ...row } : null, error: null };
        },
      };
      return query;
    },
    storage: {
      from(bucket: string) {
        assert.ok(objects.has(bucket));
        const files = objects.get(bucket)!;
        return {
          async download(path: string) {
            const item = files.get(path);
            return item ? { data: new Blob([new Uint8Array(item.bytes)], { type: item.type }), error: null }
              : { data: null, error: { message: "Object not found" } };
          },
          async upload(path: string, value: Uint8Array, options: { contentType: string; upsert: boolean }) {
            calls.uploads.push({ bucket, path });
            if (!options.upsert && files.has(path)) return { data: null, error: { message: "Already exists" } };
            files.set(path, { bytes: Buffer.from(value), type: options.contentType });
            return { data: { path }, error: null };
          },
          async remove(paths: string[]) {
            calls.removes.push({ bucket, paths: Array.from(paths) });
            for (const path of paths) files.delete(path);
            return { data: paths, error: null };
          },
          async createSignedUploadUrl(path: string) { return { data: { path, token: "ticket" }, error: null }; },
          async createSignedUrl(path: string) {
            return files.has(path) ? { data: { signedUrl: `${origin}/signed/${encodeURIComponent(path)}` }, error: null }
              : { data: null, error: { message: "Object not found" } };
          },
        };
      },
    },
  };
  const exports = {} as TestApi;
  runInNewContext(compiled, { exports, Buffer, Blob, File, FormData, URL, TextEncoder, AbortSignal, Date,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHash, randomUUID };
      if (name === "sharp") return sharp;
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => admin };
      if (name === "@/lib/supabase/env") return { SUPABASE_URL: origin, supabaseAdminConfigured: () => true };
      if (name === "@/lib/server/confirmationIntent") return { getConfirmationWallet: async () => ({ ownerId: owner, address: wallet }) };
      if (name === "@/lib/server/landingStats") return { refreshLandingStatsAfter() {} };
      if (name === "@/lib/server/causeKyc") return { async refuseLaunchWithoutKyc() {} };
      if (name === "@/lib/server/stellar") return { causeCampaignV1Id: () => contract, causeCampaignV2Id: () => null };
      if (name === "@/lib/server/causeDeployments") return causeDeploymentsStub({ v1: contract });
      if (name === "@/lib/cause-budget") return causeBudget;
      if (name === "@/lib/cause-partner") return causePartner;
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return { api: exports, row, objects, calls };
}

async function image(color: string) {
  return sharp({ create: { width: 24, height: 24, channels: 3, background: color } }).png().toBuffer();
}

function stagePath(kind: "public" | "proof", index: number, type: string) {
  const extension = type === "image/png" ? "png" : "jpg";
  return `drafts/${owner}/${draftId}/${String(index + 1).padStart(8, "0")}-0000-4000-8000-00000000000${index + 1}.${extension}`;
}

async function finalized(h: ReturnType<typeof harness>) {
  const publicImages = await Promise.all(["#f00", "#0f0", "#00f"].map(image));
  const proofImage = await image("#fc0");
  const publicPlans = publicImages.map((bytes, index) => ({ path: stagePath("public", index, "image/png"),
    type: "image/png", size: bytes.length, kind: "image" }));
  const proofPlan = { path: stagePath("proof", 0, "image/png"), type: "image/png", size: proofImage.length, kind: "proof" };
  publicPlans.forEach((plan, index) => h.objects.get(publicBucketName)!.set(plan.path, { bytes: publicImages[index], type: plan.type }));
  h.objects.get(privateBucketName)!.set(proofPlan.path, { bytes: proofImage, type: proofPlan.type });
  h.row.public_media = publicPlans;
  h.row.beneficiary_proofs = [proofPlan];
  const result = await h.api.finalizeCauseV1Media(owner, draftId, 1);
  assert.equal(result.ok, true, result.error);
  return result;
}

test("beneficiary proof stays private through media finalization and metadata is not public before confirmation", async () => {
  const h = harness();
  await finalized(h);
  assert.equal(h.row.status, "media_uploaded");
  const proof = (h.row.beneficiary_proofs as Array<Record<string, unknown>>)[0];
  assert.equal(typeof proof.privatePath, "string");
  assert.equal(typeof proof.url, "string");
  const publicPath = String(proof.path);
  assert.equal(h.objects.get(publicBucketName)!.has(publicPath), false);
  assert.equal(h.objects.get(privateBucketName)!.has(String(proof.privatePath)), true);
  const saved = await h.api.readOwnedCauseV1Draft(owner, draftId);
  assert.equal(saved.ok, true, "the owner's draft remains recoverable");
  assert.equal(saved.beneficiaryProofCount, 1);
  assert.ok(saved.beneficiaryProofs);
  assert.match(saved.beneficiaryProofs[0].url, /\/signed\//, "the owner sees a short lived private preview URL");
  assert.equal((await h.api.readPublishedCauseV1Metadata(draftId)).ok, false);
});

test("confirmed proof publication verifies its immutable URL, retries safely, and exposes metadata only afterward", async () => {
  const h = harness();
  await finalized(h);
  const proof = (h.row.beneficiary_proofs as Array<Record<string, unknown>>)[0];
  const metadataJson = JSON.stringify({ beneficiaryProofs: [{ url: proof.url, mimeType: proof.mimeType,
    sizeBytes: proof.sizeBytes, sha256: proof.sha256 }] });
  const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
  const transactionHash = "a".repeat(64);
  Object.assign(h.row, { metadata_json: metadataJson, metadata_hash: metadataHash,
    transaction_hash: transactionHash, status: "failed" });

  assert.equal((await h.api.publishCauseV1BeneficiaryProofs(owner, draftId, metadataHash, transactionHash, "1")).ok, false);
  assert.equal(h.objects.get(publicBucketName)!.has(String(proof.path)), false, "a failed launch keeps proof private");
  assert.equal((await h.api.readOwnedCauseV1Draft(owner, draftId)).ok, true, "a failed launch keeps the owner's draft");
  h.row.status = "submitted";
  assert.equal((await h.api.publishCauseV1BeneficiaryProofs(owner, draftId, metadataHash, "b".repeat(64), "1")).ok, false);
  assert.equal(h.calls.uploads.filter(call => call.bucket === publicBucketName && call.path === proof.path).length, 0);
  assert.equal((await h.api.readPublishedCauseV1Metadata(draftId)).ok, false);
  assert.equal((await h.api.publishCauseV1BeneficiaryProofs(owner, draftId, metadataHash, transactionHash, "1")).ok, true);
  const published = h.objects.get(publicBucketName)!.get(String(proof.path));
  assert.ok(published, "the intended public proof URL now resolves");
  assert.equal(createHash("sha256").update(published.bytes).digest("hex"), proof.sha256);
  const uploadCount = h.calls.uploads.filter(call => call.bucket === publicBucketName && call.path === proof.path).length;
  assert.equal(uploadCount, 1);
  assert.equal((await h.api.readPublishedCauseV1Metadata(draftId)).ok, false, "metadata remains hidden until the publication row is committed");

  assert.equal((await h.api.markCauseV1Published(owner, draftId, metadataHash, transactionHash, "1")).ok, true);
  assert.equal((await h.api.readPublishedCauseV1Metadata(draftId)).ok, true);
  assert.equal((await h.api.publishCauseV1BeneficiaryProofs(owner, draftId, metadataHash, transactionHash, "1")).ok, true);
  assert.equal((await h.api.markCauseV1Published(owner, draftId, metadataHash, transactionHash, "1")).ok, true);
  assert.equal(h.calls.uploads.filter(call => call.bucket === publicBucketName && call.path === proof.path).length, 1,
    "retry verifies the existing immutable object without uploading it again");
});

test("replacing a draft's files removes the verified ones it had, and keeps them once a launch has started", async () => {
  const h = harness();
  await finalized(h);
  const files = (bucket: string) => [...h.objects.get(bucket)!.keys()];
  const logo = `public/${draftId}/partner-00000008-0000-4000-8000-000000000008.jpg`;
  h.objects.get(publicBucketName)!.set(logo, { bytes: Buffer.from("logo"), type: "image/jpeg" });
  const before = { ...h.row };
  const replace = () => h.api.createCauseV1UploadTickets(owner, draftId, [1, 2, 3].map(() => ({ type: "image/png", size: 9 })), [], true);

  // The launch starts after this request read the row: the row, and the files it names, stay.
  Object.defineProperty(h.row, "status", { configurable: true, enumerable: true, get: (() => { let reads = 0; return () => reads++ ? "submitted" : "prepared"; })() });
  assert.equal((await replace()).ok, false);
  assert.equal(files(publicBucketName).length, 4);
  assert.equal(files(privateBucketName).length, 1);
  Object.defineProperty(h.row, "status", { configurable: true, enumerable: true, writable: true, value: before.status });
  assert.deepEqual(h.row, before);

  const replaced = await replace();
  assert.equal(replaced.ok, true, replaced.error);
  assert.deepEqual(files(publicBucketName), [logo], "only the partner's logo, which the form still names, is left");
  assert.deepEqual(files(privateBucketName), []);
});

/** A phone's MP4: where and when it was filmed sits in udta, meta and uuid boxes beside the picture and sound. With
 *  `clean`, the same file with those boxes emptied. */
function phoneVideo(clean: boolean) {
  const place = Buffer.from("+14.5995+120.9842/", "latin1");
  const box = (type: string, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts), head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8);
    head.write(type, 4, "latin1");
    return Buffer.concat([head, body]);
  };
  const about = (type: string, ...parts: Buffer[]) => { const made = box(type, ...parts); return clean ? box("free", Buffer.alloc(made.length - 8)) : made; };
  const long = Buffer.alloc(16); // a 64-bit size, as a large mdat has
  long.writeUInt32BE(1); long.write("mdat", 4, "latin1"); long.writeBigUInt64BE(48n, 8);
  return Buffer.concat([box("ftyp", Buffer.from("mp42\0\0\0\0mp42", "latin1")), about("uuid", Buffer.alloc(16, 3), place), long, Buffer.alloc(32, 9),
    box("moov", box("mvhd", Buffer.alloc(100, 1)), about("udta", box("\u00a9xyz", place)), about("meta", box("ilst", place)),
      box("trak", box("tkhd", Buffer.alloc(84, 2)), about("udta", place), box("mdia", Buffer.alloc(40, 5))))]);
}

test("checking a draft's files leaves a draft alone that launched meanwhile, and removes what it had written", async () => {
  const h = harness();
  const bucket = h.objects.get(publicBucketName)!;
  const publicImages = await Promise.all(["#f00", "#0f0", "#00f"].map(image));
  const plans = publicImages.map((bytes, index) => ({ path: stagePath("public", index, "image/png"), type: "image/png", size: bytes.length, kind: "image" }));
  plans.forEach((plan, index) => bucket.set(plan.path, { bytes: publicImages[index], type: plan.type }));
  h.row.public_media = plans;
  const running = h.api.finalizeCauseV1Media(owner, draftId, 0);
  // The other request finished first and its launch was sent.
  const launched = { status: "submitted", public_media: [{ path: `public/${draftId}/launched.jpg` }], transaction_hash: "a".repeat(64) };
  while (!h.calls.uploads.length) await new Promise(resolve => setImmediate(resolve));
  Object.assign(h.row, launched);
  assert.equal((await running).ok, false);
  assert.deepEqual({ status: h.row.status, public_media: h.row.public_media, transaction_hash: h.row.transaction_hash }, launched);
  assert.deepEqual([...bucket.keys()].filter(path => path.startsWith("public/")), [], "no file is left that no draft names");
  assert.equal((await h.api.finalizeCauseV1Media(owner, draftId, 0)).ok, false);
  assert.equal((await h.api.saveCauseV1Draft(owner, draftId, {})).ok, false);
});

test("a video proof and a cause video keep picture and sound but not the place a phone wrote; the proof stays private, then publishes", async () => {
  const h = harness();
  const publicImages = [...await Promise.all(["#f00", "#0f0", "#00f"].map(image)), phoneVideo(false)];
  const uploaded = phoneVideo(false), video = phoneVideo(true);
  assert.equal(video.length, uploaded.length);
  const publicPlans = publicImages.map((bytes, index) => index === 3
    ? { path: `drafts/${owner}/${draftId}/00000004-0000-4000-8000-000000000004.mov`, type: "video/quicktime", size: bytes.length, kind: "video" }
    : { path: stagePath("public", index, "image/png"), type: "image/png", size: bytes.length, kind: "image" });
  const proofPlan = { path: `drafts/${owner}/${draftId}/00000009-0000-4000-8000-000000000009.mp4`, type: "video/mp4",
    size: uploaded.length, kind: "proof" };
  publicPlans.forEach((plan, index) => h.objects.get(publicBucketName)!.set(plan.path, { bytes: publicImages[index], type: plan.type }));
  h.objects.get(privateBucketName)!.set(proofPlan.path, { bytes: uploaded, type: proofPlan.type });
  h.row.public_media = publicPlans;
  h.row.beneficiary_proofs = [proofPlan];
  const finalized = await h.api.finalizeCauseV1Media(owner, draftId, 0);
  assert.equal(finalized.ok, true, finalized.error);
  const clip = (h.row.public_media as Array<Record<string, unknown>>)[3];
  assert.ok(h.objects.get(publicBucketName)!.get(String(clip.path))!.bytes.equals(video), "the cause video is public without the place");
  assert.equal(clip.sha256, createHash("sha256").update(video).digest("hex"));

  const proof = (h.row.beneficiary_proofs as Array<Record<string, unknown>>)[0];
  assert.equal(proof.mimeType, "video/mp4");
  assert.match(String(proof.path), /\.mp4$/);
  assert.match(String(proof.privatePath), /\.mp4$/);
  const stored = h.objects.get(privateBucketName)!.get(String(proof.privatePath));
  assert.ok(stored && stored.bytes.equals(video), "the stored video differs from the upload only in those boxes");
  assert.equal(stored.type, "video/mp4");
  assert.equal(h.objects.get(publicBucketName)!.has(String(proof.path)), false, "the video stays private before launch");
  const saved = await h.api.readOwnedCauseV1Draft(owner, draftId);
  assert.equal(saved.ok, true, saved.error);
  assert.equal(saved.beneficiaryProofs?.[0].mimeType, "video/mp4", "the owner's draft restores it as a video");

  const metadataJson = JSON.stringify({ beneficiaryProofs: [{ url: proof.url, mimeType: proof.mimeType,
    sizeBytes: proof.sizeBytes, sha256: proof.sha256 }] });
  const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
  const transactionHash = "c".repeat(64);
  Object.assign(h.row, { metadata_json: metadataJson, metadata_hash: metadataHash, transaction_hash: transactionHash, status: "submitted" });
  const published = await h.api.publishCauseV1BeneficiaryProofs(owner, draftId, metadataHash, transactionHash, "1");
  assert.equal(published.ok, true, published.error);
  const publicCopy = h.objects.get(publicBucketName)!.get(String(proof.path));
  assert.ok(publicCopy && publicCopy.bytes.equals(video), "the public proof URL serves the same video");
  assert.equal(publicCopy.type, "video/mp4");
});

test("beneficiary proof takes one video at most, and only a real video for a video type", async () => {
  const publicFiles = [1, 2, 3].map(() => ({ type: "image/png", size: 100 }));
  const twoVideos = await harness().api.createCauseV1UploadTickets(owner, draftId, publicFiles,
    [{ type: "video/mp4", size: 100 }, { type: "video/webm", size: 100 }], true);
  assert.equal(twoVideos.ok, false);
  assert.equal(twoVideos.error, "Add at most one proof video.");
  const tooLarge = await harness().api.createCauseV1UploadTickets(owner, draftId, publicFiles,
    [{ type: "video/mp4", size: 50 * 1024 * 1024 + 1 }], true);
  assert.equal(tooLarge.error, "A video can be 50 MB at most.");

  const h = harness();
  const publicImages = await Promise.all(["#f00", "#0f0", "#00f"].map(image));
  const fake = await image("#fc0");
  const publicPlans = publicImages.map((bytes, index) => ({ path: stagePath("public", index, "image/png"),
    type: "image/png", size: bytes.length, kind: "image" }));
  const proofPlan = { path: `drafts/${owner}/${draftId}/00000009-0000-4000-8000-000000000009.mp4`, type: "video/mp4",
    size: fake.length, kind: "proof" };
  publicPlans.forEach((plan, index) => h.objects.get(publicBucketName)!.set(plan.path, { bytes: publicImages[index], type: plan.type }));
  h.objects.get(privateBucketName)!.set(proofPlan.path, { bytes: fake, type: proofPlan.type });
  h.row.public_media = publicPlans;
  h.row.beneficiary_proofs = [proofPlan];
  const result = await h.api.finalizeCauseV1Media(owner, draftId, 0);
  assert.equal(result.ok, false, "a PNG uploaded as video/mp4 is refused");
  assert.equal(result.error, "A beneficiary proof file is not valid.");
});

function actionHarness(status: { ok: boolean; pending?: boolean; value?: bigint; hash?: string; error?: string }) {
  const calls: string[] = [];
  const transactionHash = "a".repeat(64);
  const campaign = { id: "1", config: { creator: wallet, beneficiary: wallet },
    metadataUri: `https://fixture.salapi.app/api/public/cause-campaign-v1/metadata/${draftId}`,
    metadataHash: "b".repeat(64) };
  const draft = { ok: true, ownerId: owner, draftId, contractId: contract, creatorWallet: wallet,
    metadataHash: campaign.metadataHash, beneficiaryWallet: wallet, transactionHash };
  const exports = {} as TestApi;
  runInNewContext(compiledActions, { exports, Buffer, URL, TextEncoder, process: { env: { NEXT_PUBLIC_SITE_URL: "https://fixture.salapi.app" } },
    require(name: string) {
      if (name === "node:crypto") return { createHash };
      if (name === "@stellar/stellar-sdk") return { StrKey: {}, xdr: {} };
      if (name === "@/lib/cause-campaign-v1") return { causeV1Struct() {}, parseCauseV1Campaign: () => campaign };
      if (name === "@/lib/cause-campaign-v2") return { parseCauseV2Campaign: (value: unknown) => value };
      if (name === "@/lib/server/marketPrices") return { getMarketPrices: async () => ({}) };
      if (name === "@/lib/money") return { marketUsdToStroops() { return null; } };
      if (name === "@/lib/cause-v1-money") return { causeV1DonationSplit() { return {}; } };
      if (name === "@/lib/username-onboarding") return { USERNAME_PATTERN: /^[a-z0-9_]+$/ };
      if (name === "@/lib/server/accountWallet") return { readAccountWallet: async () => ({ ok: true }) };
      if (name === "@/lib/server/accountSpending") return { readAccountSpending: async () => ({ ok: false, code: "unavailable" }) };
      if (name === "@/lib/server/confirmationIntent") return { getConfirmationWallet: async () => ({}), consumeConfirmationIntent: async () => ({}),
        createConfirmationIntent: async () => ({}), cancelConfirmationIntent: async () => false };
      if (name === "@/lib/server/userWallet") return { getAuthenticatedSigner: async () => ({}) };
      if (name === "@/lib/server/landingStats") return { refreshLandingStatsAfter() {} };
      if (name === "@/lib/server/causeKyc") return { async refuseLaunchWithoutKyc() {} };
      if (name === "@/lib/server/stellar") return { causeCampaignV1Id: () => contract, causeCampaignV2Id: () => null, CONTRACTS: { tokenXlmSac: "token" },
        readContract: async (_contract: string, method: string) => { assert.equal(method, "campaign"); calls.push("campaign-record"); return campaign; },
        sc: { u64: (value: bigint) => value }, prepareContractCallAs() {}, preparedContractCallHashAs() {},
        submitPreparedContractCallAs() {}, submittedTransactionStatus: async () => { calls.push("transaction-status"); return status; },
        txLink: () => "https://fixture.stellar.expert/tx" };
      if (name === "@/lib/server/causeV1Drafts") return {
        markCauseV1Failed: async () => { calls.push("mark-failed"); return true; },
        markCauseV1Published: async () => { calls.push("mark-published"); return { ok: true }; },
        markCauseV1Submitted: async () => ({ ok: true }), readCauseV1PublishDraft: async () => ({}),
        readOwnedCauseV1Draft: async () => ({}), readSubmittedCauseV1Draft: async () => { calls.push("read-draft"); return draft; },
        saveCauseV1Draft() {}, savePreparedCauseV1Metadata() {}, createCauseV1UploadTickets() {}, finalizeCauseV1Media() {},
        publishCauseV1BeneficiaryProofs: async () => { calls.push("publish-proofs"); return { ok: true }; },
      };
      if (name === "@/lib/server/causeV1Operations") return { readCauseV1Operation() {}, saveCauseV1Operation() {}, setCauseV1OperationStatus() {} };
      if (name === "@/lib/server/causeCampaignV1") return { publicCauseV1PublishedDetail: async () => null };
      if (name === "@/lib/server/causeDeployments") return { currentCauseDeployment: () => ({ key: "v2", contractId: null }) };
      if (name === "@/lib/server/causeUsdcLaunch") return {};
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return { api: exports, calls, transactionHash };
}

test("reconciliation publishes proof only after the confirmed transaction and matching chain record", async () => {
  const confirmed = actionHarness({ ok: true, value: 1n, hash: "a".repeat(64) });
  assert.equal((await confirmed.api.causeV1ReconcilePublish(owner, draftId)).ok, true);
  assert.deepEqual(confirmed.calls, ["read-draft", "transaction-status", "campaign-record", "publish-proofs", "mark-published"]);

  for (const status of [
    { ok: false, pending: true, hash: "a".repeat(64), error: "pending" },
    { ok: false, pending: false, hash: "a".repeat(64), error: "failed" },
  ]) {
    const unconfirmed = actionHarness(status);
    await unconfirmed.api.causeV1ReconcilePublish(owner, draftId);
    assert.ok(!unconfirmed.calls.includes("publish-proofs"), "pending or failed creates do not publish proof");
  }
});

test("K7: a partner NGO logo becomes Salapi's own 256 px JPEG for that draft, and a draft keeps a partner only with such a logo", async () => {
  const h = harness();
  const png = await sharp({ create: { width: 600, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const form = new FormData(); form.set("logo", new File([new Uint8Array(png)], "logo.png", { type: "image/png" }));
  const result = await h.api.uploadCauseV1PartnerLogo(owner, draftId, form);
  assert.equal(result.ok, true, result.error);
  const url = String(result.logo);
  assert.ok(causePartner.causePartnerLogoOk(url, origin), url);
  const path = decodeURIComponent(new URL(url).pathname.split(`/${publicBucketName}/`)[1]);
  assert.match(path, new RegExp(`^public/${draftId}/partner-[0-9a-f-]{36}\\.jpg$`));
  const stored = h.objects.get(publicBucketName)!.get(path)!;
  const meta = await sharp(stored.bytes).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height, meta.hasAlpha], ["jpeg", 256, 256, false]);

  const text = new FormData(); text.set("logo", new File([new TextEncoder().encode("not an image, only words")], "x.png", { type: "image/png" }));
  assert.equal((await h.api.uploadCauseV1PartnerLogo(owner, draftId, text)).ok, false);
  assert.equal((await h.api.uploadCauseV1PartnerLogo("00000000-0000-4000-8000-000000000009", draftId, form)).ok, false);
  h.row.status = "published";
  assert.equal((await h.api.uploadCauseV1PartnerLogo(owner, draftId, form)).ok, false);
  h.row.status = "draft";

  const partner = { name: "Rumah Baca Nusantara", line: "Runs the reading room", website: "https://rumahbaca.org", logo: url };
  assert.equal((await h.api.saveCauseV1Draft(owner, draftId, { title: "Books", partner })).ok, true);
  assert.deepEqual(structuredClone((h.row.form_data as { partner: unknown }).partner), partner);
  for (const bad of [{ ...partner, logo: "https://elsewhere.example/storage/v1/object/public/cause-campaign-v1-media/public/x/partner-y.jpg" },
    { ...partner, website: "http://rumahbaca.org" }, { ...partner, name: "" }, { ...partner, name: "R" }])
    assert.equal((await h.api.saveCauseV1Draft(owner, draftId, { title: "Books", partner: bad })).ok, false, JSON.stringify(bad));
  assert.equal((await h.api.saveCauseV1Draft(owner, draftId, { title: "Books" })).ok, true);
  assert.equal((h.row.form_data as { partner: unknown }).partner, null);
});
