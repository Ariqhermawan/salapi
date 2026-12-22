import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import type { CauseV1Campaign } from "../lib/cause-campaign-v1.ts";
import * as causeRoutes from "../lib/cause-v1-route.ts";
import * as causeDetail from "../lib/cause-v1-detail.ts";
import { resolveCampaignRouteId } from "../lib/prototype-campaign-route.ts";
import { USERNAME_PATTERN } from "../lib/username-onboarding.ts";
import * as memoize from "../lib/server/memoize-success.ts";
import { causeDeploymentsStub } from "./cause-deployments-stub.mts";
import * as causeDeploymentRoutes from "../lib/cause-deployment.ts";
import * as causeTrending from "../lib/cause-trending.ts";
import * as causeBudget from "../lib/cause-budget.ts";
import * as causePartner from "../lib/cause-partner.ts";

const contract = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const usernameRegistry = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";
const token = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const origin = "https://fixture.supabase.co";
const site = "https://fixture.salapi.app";
const now = 1_800_000_000;
const cutoff = now - 7 * 86_400;
const wallet = (byte: number) => sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte)).publicKey();

function load<T>(path: string, imports: Record<string, unknown>): T {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(code, { exports, URL, Response, AbortSignal, Buffer, process: { env: { NEXT_PUBLIC_SITE_URL: site } }, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/cause-budget") return causeBudget;
    if (name === "@/lib/cause-partner") return causePartner;
    if (name === "@stellar/stellar-sdk") return sdk;
    if (name === "node:crypto") return { createHash };
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "@/lib/cause-v1-route") return causeRoutes;
    if (name === "@/lib/cause-v1-detail") return causeDetail;
    if (name === "@/lib/server/memoize-success") return memoize;
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected import ${name}`);
  } });
  return exports as T;
}

const uuid = (id: string) => `00000000-0000-4000-8000-${id.padStart(12, "0")}`;

function publication(id: string, changes: Partial<CauseV1Campaign> = {}) {
  const draftId = uuid(id);
  const uri = `${site}/api/public/cause-campaign-v1/metadata/${draftId}`;
  const media = ["1", "2", "3"].map((file, index) => {
    const path = `public/${draftId}/${uuid(file)}.jpg`;
    return { path, url: `${origin}/storage/v1/object/public/cause-campaign-v1-media/${path}`, type: "image",
      mimeType: "image/jpeg", sizeBytes: 1234, sha256: file.repeat(64), cover: index === 1, width: 640, height: 360 };
  });
  const metadata = { version: 1, draftId, contractId: contract, metadataUri: uri, title: `Cause ${id}`,
    category: "Education", summary: "Accessible books for the after-school community.", organizer: { wallet: wallet(1) },
    beneficiary: { wallet: wallet(2), location: "Cebu, PH", internalNote: "Never include private notes" },
    goal: { usdCents: 10_000, netStroops: "10000000" }, fundingDeadline: String(now + 86400), recurring: false, organizerFeeBps: 500,
    media: media.map(({ url, type, mimeType, sha256, sizeBytes, cover, width, height }) => ({ url, type, mimeType, sha256, sizeBytes, cover, width, height })),
    beneficiaryProofs: [{ url: `${origin}/storage/private` }] };
  const metadataJson = JSON.stringify(metadata);
  const metadataHash = createHash("sha256").update(metadataJson).digest("hex");
  const row = { draft_id: draftId, contract_id: contract, campaign_id: id, status: "published", metadata_json: metadataJson,
    metadata_hash: metadataHash, public_media: media, owner_id: "private-account-id", form_data: { notes: "private" } };
  const campaign: CauseV1Campaign = { id, config: { creator: wallet(1), beneficiary: wallet(2), token, organizerFeeBps: 500,
    fundingDeadline: metadata.fundingDeadline, recurring: false }, title: metadata.title, category: metadata.category,
    summary: metadata.summary, metadataUri: uri, metadataHash, photoCount: 3, createdAt: String(now - 60), state: "Funding", paused: false,
    donorCount: 12, netTotal: "5000000", total: "5100000", goal: "20000000", escrow: "5100000", stages: [], currentStage: 0,
    fundingClosedAt: null, lastReleaseAt: null, reviewDeadline: "0", proofHash: null, proofUri: "", ratingsCount: 0, ratingsSum: 0,
    unlisted: false, ...changes };
  return { row, campaign };
}

function catalogHarness(publications: ReturnType<typeof publication>[], options: { preview?: boolean; trendingUnavailable?: boolean } = {}) {
  const calls = { rpc: [] as string[], columns: [] as string[], trend: 0, ids: [] as string[] };
  const chain = { causeCampaignV1Id: () => contract, CONTRACTS: { tokenXlmSac: token, usernameRegistry },
    sc: { u64: (value: bigint) => value, u32: (value: number) => value, addr: (value: string) => value },
    async readContract(id: string, method: string, args: unknown[] = []) {
      calls.rpc.push(method);
      if (method === "username_of") { assert.equal(id, usernameRegistry); return "readers_club"; }
      assert.equal(id, contract);
      if (method === "version") return 1;
      if (method === "token") return token;
      if (method === "clock") return BigInt(now);
      if (method === "campaign") return publications.find(item => BigInt(item.campaign.id) === args[0])?.campaign;
      assert.equal(method, "campaigns");
      return publications.map(item => item.campaign).filter(campaign => args[0] === 0n || BigInt(campaign.id) < (args[0] as bigint)).slice(0, 20);
    },
  };
  const query = {
    select(columns: string) { calls.columns.push(columns); return query; },
    eq(key: string, value: string) { assert.equal(value, key === "status" ? "published" : contract); return query; },
    in(key: string, ids: string[]) { assert.equal(key, "campaign_id"); calls.ids = Array.from(ids); return query; },
    limit(count: number) { assert.equal(count, calls.ids.length); return query; },
    async abortSignal(signal: AbortSignal) { assert.ok(signal instanceof AbortSignal); return { data: publications.map(item => item.row).filter(row => calls.ids.includes(row.campaign_id)) }; },
  };
  const drafts = load("../lib/server/causeV1Drafts.ts", { sharp: {}, "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) { assert.equal(table, "cause_campaign_v1_drafts"); return query; } }) },
    "@/lib/supabase/env": { SUPABASE_URL: origin, supabaseAdminConfigured: () => true },
    "@/lib/server/confirmationIntent": {}, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": chain,
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v1: contract, tokenXlmSac: token }) });
  const api = load<typeof import("../lib/server/causeCampaignV1.ts")>("../lib/server/causeCampaignV1.ts", {
    "@/lib/cause-campaign-v1": { parseCauseV1Campaign: (value: unknown) => value }, "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": chain, "@/lib/server/causeV1Drafts": drafts,
    "@/lib/server/causeV1Trending": { readCauseV1Trending: async () => { calls.trend++; return options.trendingUnavailable ? null : { asOf: String(now), counts: new Map([["6", 4]]),
      // Cause 6: three donors and the creator's own gift, which Trending never counts (each over the 1-unit minimum).
      donations: new Map([["6", new Map([[wallet(1), { latest: now - 60, net: 90_000_000n }], [wallet(7), { latest: now - 60, net: 50_000_000n }],
        [wallet(8), { latest: now - 4 * 86_400, net: 50_000_000n }], [wallet(9), { latest: now - 2 * 86_400, net: 100_000_000n }]])]]) }; } },
    "@/lib/cause-trending": causeTrending,
  });
  return { api, calls };
}

test("catalog joins only the exact current on-chain publication and projects public metadata and assets", async () => {
  const valid = publication("6");
  const changedMedia = publication("5"); changedMedia.row.public_media[0].sha256 = "a".repeat(64);
  const staleChain = publication("4", { metadataHash: "b".repeat(64) });
  const tampered = publication("3"); tampered.row.metadata_json += " ";
  const unpublished = publication("2"); unpublished.row.status = "submitted";
  const other = publication("1");
  const h = catalogHarness([valid, changedMedia, staleChain, tampered, unpublished, other]);
  const result = await h.api.publicCauseV1Catalog();
  assert.ok(result.ok);
  assert.deepEqual(Array.from(result.page.causes, cause => [cause.id, cause.recentDonorCount]), [["6", 3], ["1", 0]]);
  assert.equal(result.page.causes[0].recentDonors72h, 2, "the creator's own gift is not a Trending donor");
  assert.equal(result.page.causes[0].recentNetTotal, "200000000");
  assert.equal(result.page.causes[0].recentDonorHeat, 1.7498, "a donor's weight halves every 48 h: a minute (0.9998) + 4 days (0.25) + 2 days (0.5)");
  assert.deepEqual(h.calls.rpc, ["version", "token", "clock", "campaigns", "username_of", "username_of"]);
  assert.equal(h.calls.columns.length, 1);
  assert.doesNotMatch(h.calls.columns[0], /owner|proof|form_data/);
  const cause = result.page.causes[0];
  assert.equal(cause.coverSrc, valid.row.public_media[1].url);
  assert.equal(cause.goal, "20000000", "use the current chain goal after changes");
  assert.equal(cause.goalUsdCents, 10_000);
  assert.equal(cause.creatorUsername, "readers_club");
  assert.equal(cause.location, "Cebu, PH");
  assert.doesNotMatch(JSON.stringify(result), /private-account-id|beneficiaryProofs|internalNote|draftId|txHash|creator_wallet|owner_id/);
});

test("catalog preserves its on-chain pagination across hidden pages and distinguishes missing Trending from zero", async () => {
  const hidden = Array.from({ length: 20 }, (_, index) => publication(String(21 - index), { unlisted: true }));
  const h = catalogHarness([...hidden, publication("1")], { trendingUnavailable: true });
  const page = await h.api.publicCauseV1Catalog();
  assert.ok(page.ok); assert.equal(page.page.causes.length, 0); assert.equal(page.page.nextBefore, "2");
  assert.equal(h.calls.trend, 0); assert.equal(h.calls.columns.length, 0);
  const next = await h.api.publicCauseV1Catalog("2");
  assert.ok(next.ok); assert.equal(next.page.causes[0].recentDonorCount, null); assert.equal(next.page.trendingAsOf, null);
  const preview = catalogHarness([], { preview: true });
  assert.equal((await preview.api.publicCauseV1Catalog()).ok, false); assert.equal(preview.calls.rpc.length, 0);
  const closed = catalogHarness([publication("3", { paused: true }), publication("2", { state: "InReview" })]);
  const closedPage = await closed.api.publicCauseV1Catalog();
  assert.ok(closedPage.ok); assert.equal(closedPage.page.causes.length, 0);
});

test("Donate browse shows listed proof and release history without exposing ended empty or hidden causes", async () => {
  const h = catalogHarness([
    publication("5", { state: "InReview", stages: [{ ratingsCount: 2, ratingsSum: 9 } as CauseV1Campaign["stages"][number]] }),
    publication("4", { state: "Released" }),
    publication("3", { state: "Closed", total: "0" }),
    publication("2", { state: "Released", unlisted: true }),
    publication("1", { paused: true }),
  ]);
  const result = await h.api.publicCauseV1Catalog("0", true);
  assert.ok(result.ok);
  assert.deepEqual(Array.from(result.page.causes, cause => cause.id), ["5", "4", "1"]);
  assert.equal(result.page.causes[0].ratings?.count, 2);
  assert.equal(result.page.causes[0].ratings?.sum, 9);
});

const { scanCauseV1DonationWindow: scan } = load<typeof import("../lib/server/causeV1Trending.ts")>("../lib/server/causeV1Trending.ts", { "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": {}, "@/lib/cause-trending": causeTrending });
const cursor = (ledger: number, tx = 0xffff_ffff) => `${((BigInt(ledger) << 32n) | BigInt(tx)).toString().padStart(19, "0")}-${tx === 0xffff_ffff ? "4294967295" : "0000000001"}`;

function donation(id: bigint, donor: string, ledger: number, time = now - 30, options: { diagnosticOnly?: boolean; feeBump?: boolean; network?: string } = {}) {
  const { xdr } = sdk;
  const causeId = sdk.nativeToScVal(id, { type: "u64" });
  const address = new sdk.Address(donor).toScVal();
  const money = (value: bigint) => sdk.nativeToScVal(value, { type: "i128" });
  const topic = [sdk.nativeToScVal("donated", { type: "symbol" }), causeId, address];
  const value = xdr.ScVal.scvVec([10n, 9n, 1n, 0n, 0n].map(money));
  const declared = new xdr.ContractEvent({ ext: xdr.ExtensionPoint.v0(), contractId: xdr.ContractId.fromXdrObject(sdk.StrKey.decodeContract(contract)),
    type: xdr.ContractEventType.contract, body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics: topic, data: value })) });
  const inner = new sdk.TransactionBuilder(new sdk.Account(wallet(9), String(ledger)), { fee: "100", networkPassphrase: options.network ?? sdk.Networks.TESTNET })
    .addOperation(new sdk.Contract(contract).call("donate", causeId, address, money(10n))).setTimeout(30).build();
  const envelope = options.feeBump ? sdk.TransactionBuilder.buildFeeBumpTransaction(wallet(8), "200", inner, sdk.Networks.TESTNET) : inner;
  const hash = Buffer.from(envelope.hash()).toString("hex");
  const operations = [xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(Buffer.alloc(32))))];
  const ext = xdr.ExtensionPoint.v0();
  const feeCharged = 100n;
  const result = options.feeBump ? xdr.TransactionResultResult.txFeeBumpInnerSuccess(new xdr.InnerTransactionResultPair({
    transactionHash: inner.hash(), result: new xdr.InnerTransactionResult({ feeCharged, ext: xdr.InnerTransactionResultExt.v0(),
      result: xdr.InnerTransactionResultResult.txSuccess(operations) }),
  })) : xdr.TransactionResultResult.txSuccess(operations);
  const event = { id: cursor(ledger, 4096), type: "contract" as const, ledger, ledgerClosedAt: new Date(time * 1000).toISOString(),
    contractId: new sdk.Contract(contract), topic, value, transactionIndex: 1, operationIndex: 0, inSuccessfulContractCall: true, txHash: hash };
  const diagnosticEvents = options.diagnosticOnly ? [new xdr.DiagnosticEvent({ inSuccessfulContractCall: true, event: declared })] : [];
  const receipt = { status: sdk.rpc.Api.GetTransactionStatus.SUCCESS, txHash: hash, ledger, createdAt: time, applicationOrder: 1,
    feeBump: options.feeBump ?? false, envelopeXdr: envelope.toEnvelope(),
    latestLedger: 400, oldestLedger: 100, latestLedgerCloseTime: now, oldestLedgerCloseTime: cutoff,
    resultXdr: new xdr.TransactionResult({ feeCharged, result, ext: xdr.TransactionResultExt.v0() }),
    resultMetaXdr: xdr.TransactionMeta.v4(new xdr.TransactionMetaV4({ ext, txChangesBefore: [], txChangesAfter: [],
      sorobanMeta: null, diagnosticEvents, events: [], operations: [new xdr.OperationMetaV2({ ext, changes: [], events: options.diagnosticOnly ? [] : [declared] })] })),
    events: { contractEventsXdr: [[declared]], transactionEventsXdr: [] } } satisfies sdk.rpc.Api.GetTransactionResponse;
  return { event, receipt };
}

function eventProvider(pages: sdk.rpc.Api.EventResponse[][], frontiers: string[], fixtures: ReturnType<typeof donation>[], oldest = cutoff) {
  const receipts = new Map(fixtures.map(item => [item.event.txHash, item.receipt]));
  let read = 0;
  const requested: string[] = [];
  const provider = {
    async getNetwork() { return { passphrase: sdk.Networks.TESTNET, protocolVersion: "25" }; },
    async getHealth() { return { oldestLedger: 100, latestLedger: 400, latestLedgerCloseTime: String(now), ledgerRetentionWindow: 301, status: "healthy" as const }; },
    async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
      assert.deepEqual(Array.from(request.filters[0].contractIds ?? []), [contract]);
      assert.equal(request.filters[0].topics?.[0][0], sdk.nativeToScVal("donated", { type: "symbol" }).toXDR("base64"));
      if (read === 0) { assert.equal(request.startLedger, 100); assert.equal(request.endLedger, 401); }
      else assert.equal(request.cursor, frontiers[read - 1]);
      return { events: pages[read] ?? [], cursor: frontiers[read++], oldestLedger: 100, latestLedger: 400,
        oldestLedgerCloseTime: String(oldest), latestLedgerCloseTime: String(now) };
    },
    async getTransaction(hash: string) { requested.push(hash); const found = receipts.get(hash); assert.ok(found); return found; },
  };
  return { provider, requested, read: () => read };
}

test("seven-day Trending replays sparse pages and counts distinct wallet addresses once per cause", async () => {
  const boundary = donation(6n, wallet(3), 100, cutoff);
  const one = donation(6n, wallet(1), 201);
  const repeat = donation(6n, wallet(1), 202);
  const second = donation(6n, wallet(2), 301, now - 10, { feeBump: true });
  const other = donation(1n, wallet(2), 302, now - 5);
  const failed = donation(6n, wallet(4), 303, now);
  const h = eventProvider([[boundary.event], [], [one.event, repeat.event], [one.event, second.event, other.event,
    { ...failed.event, inSuccessfulContractCall: false }]], [cursor(150), cursor(200), cursor(250), cursor(400)], [one, repeat, second, other]);
  const result = await scan(h.provider, contract);
  assert.equal(result.asOf, String(now));
  assert.deepEqual(Array.from(result.counts, ([id, count]) => [id, count]).sort(), [["1", 1], ["6", 2]]);
  // Each donor's latest gift and net total in the window, for the 72 h weight and the creator exclusion.
  assert.deepEqual([...(result.donations.get("6")?.keys() ?? [])].sort(), [wallet(1), wallet(2)].sort());
  assert.equal(result.donations.get("6")?.get(wallet(1))?.latest, Math.max(one.event.ledgerClosedAt ? Date.parse(one.event.ledgerClosedAt) / 1000 : 0,
    repeat.event.ledgerClosedAt ? Date.parse(repeat.event.ledgerClosedAt) / 1000 : 0));
  assert.equal(h.read(), 4); assert.equal(h.requested.length, 4);
});

test("Trending requires a continuous cursor and matching successful committed receipt", async () => {
  const diagnostic = donation(6n, wallet(1), 301, now - 10, { diagnosticOnly: true });
  const wrongNetwork = donation(6n, wallet(1), 302, now - 5, { network: sdk.Networks.PUBLIC });
  for (const [fixture, reason] of [[diagnostic, /committed receipt/], [wrongNetwork, /envelope changed/]] as const) {
    await assert.rejects(scan(eventProvider([[fixture.event]], [cursor(400)], [fixture]).provider, contract), reason);
  }
  await assert.rejects(scan(eventProvider([[], []], [cursor(200), cursor(200)], []).provider, contract), /pagination/);
  await assert.rejects(scan(eventProvider([[]], [cursor(400)], [], cutoff + 65).provider, contract, async () => cutoff + 1), /seven-day/);
  const short = await scan(eventProvider([[]], [cursor(400)], [], cutoff + 1).provider, contract, async ledger => {
    assert.equal(ledger, 99); return cutoff;
  });
  assert.equal(short.asOf, String(now));
  assert.equal(short.counts.size, 0);
});

test("catalog route accepts only a single bounded cursor and opts out of caching", async () => {
  const calls: string[] = [];
  const browseArgs: boolean[] = [];
  const api = load<typeof import("../app/api/public/cause-campaign-v1/catalog/route.ts")>("../app/api/public/cause-campaign-v1/catalog/route.ts", {
    "@/lib/server/causeCampaignV1": { publicCauseV1Catalog: async (cursor: string, browse: boolean) => { calls.push(cursor); browseArgs.push(browse); return { ok: true }; } },
    // [C8] The page's section from the phase only: Cause v1 stays in the main list while the USDC catalog is unlisted.
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v1: contract, tokenXlmSac: token }),
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null }, "@/lib/server/usdcRollout": { usdcRolloutPhase: () => "off" },
    // The shared snapshot (tested in cause-v3-routes.test.mts) passes straight through here.
    "@/lib/server/publicCatalogSnapshot": { CATALOG_EDGE_CACHE: "max-age=60, stale-while-revalidate=86400",
      publicCatalogSnapshot: (_key: string[], read: unknown) => read },
  });
  for (const suffix of ["?before=1&before=2", "?wallet=1", "?scope=browse&scope=browse", "?scope=private", "?before=18446744073709551616"]) {
    assert.equal((await api.GET(new Request(`${site}/${suffix}`))).status, 400);
  }
  const response = await api.GET(new Request(`${site}/?before=42`));
  assert.deepEqual(await response.clone().json(), { ok: true, role: "current", listed: true });
  assert.equal((await api.GET(new Request(`${site}/?before=43&scope=browse`))).status, 200);
  assert.deepEqual(calls, ["42", "43"]);
  assert.deepEqual(browseArgs, [false, true]);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Vercel-CDN-Cache-Control"), "max-age=60, stale-while-revalidate=86400");
});

function routes(h: ReturnType<typeof catalogHarness>, preview = false) {
  const navigation = {
    redirect(path: string): never { throw new Error(`redirect ${path}`); },
    notFound(): never { throw new Error("not found"); },
  };
  const shared = { "next/navigation": navigation, "@/lib/local-preview": { isLocalPreview: preview } };
  const market = { reads: 0 };
  const Prototype = () => null;
  const Published = () => null;
  const alias = load<typeof import("../app/cause-v1/[id]/page.tsx")>("../app/cause-v1/[id]/page.tsx", shared);
  const canonical = load<typeof import("../app/cause/[id]/page.tsx")>("../app/cause/[id]/page.tsx", { ...shared, react: React,
    "@/lib/prototype-campaign-route": { resolveCampaignRouteId }, "@/lib/prototype-causes": { PROTOTYPE_CAUSES: [{ id: "mei" }] },
    "@/lib/server/causeCampaignV1": h.api, "@/lib/server/marketPrices": { async getMarketPrices() { market.reads++; return { status: "unavailable" }; } },
    "@/lib/server/causeCampaignV2": { publicCauseV2Detail: async () => ({ ok: false }) },
    "next/headers": { async cookies() { return { get: () => undefined }; } }, "@/lib/i18n/config": { LOCALE_COOKIE: "salapi_locale" },
    "@/lib/i18n/cause-seed-content": { seedCauseText: () => null },
    "@/lib/ui/optimized-media": { isOptimizableMedia: () => false, optimizedMediaUrl: () => "" },
    "@/lib/server/e2eHarness": { causeV2HarnessDetail: () => null, harnessRolloutPhase: async () => null },
    "@/lib/server/causeDeployments": { causeV2Route: () => null, causeDeployment: () => null }, "@/lib/cause-deployment": causeDeploymentRoutes,
    "@/lib/server/legacyCauseV2": { causeV2DonationsClosed: () => false }, "@/lib/server/usdcRollout": { usdcRolloutPhase: () => "off", usdcForUser: () => false },
    "@/lib/server/userWallet": { currentUserId: async () => null },
    "@/lib/server/causeV2Activity": { publicCauseV2Activity: async () => ({ donations: [], donationsAvailable: false, updates: [], updatesAvailable: false }) },
    "@/lib/cause-v2-activity": { CAUSE_V2_ACTIVITY_EMPTY: { donations: [], donationsAvailable: false, updates: [], updatesAvailable: false } },
    "@/lib/server/causeV2Reviews": { publicCauseV2Reviews: async () => ({ ok: true, reviews: [] }) },
    "@/lib/cause-v2-reviews": { CAUSE_V2_REVIEWS_UNAVAILABLE: { ok: false } },
    "@/components/screens/CauseV1DetailScreen": { default: Published }, "@/components/screens/PrototypeCauseDetailScreen": { default: Prototype },
    "@/components/screens/CauseV2DetailScreen": { default: () => null },
  });
  return { alias: alias.default, canonical: canonical.default, Prototype, Published, market };
}

const pageProps = (id: string, query: causeRoutes.CauseV1DetailQuery = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) });

test("Home links redirect to the version-scoped prototype detail and preserve supported deep links", async () => {
  const fixture = publication("6");
  const h = catalogHarness([fixture]);
  const app = routes(h);
  await assert.rejects(app.alias(pageProps("6", { tab: "proof", donate: "1" })), /redirect \/cause\/v1-6\?tab=proof&donate=1$/);
  await assert.rejects(app.alias(pageProps("6", { tab: ["proof", "activity"], donate: "https://elsewhere.test" })), /redirect \/cause\/v1-6$/);
  assert.equal(h.calls.rpc.length, 0, "the alias only redirects");
  const page = await app.canonical(pageProps("v1-6", { tab: "proof", donate: "1" }));
  assert.equal(page.type, app.Published);
  assert.equal(page.key, "v1-6:Proof:true:false:false");
  assert.equal(page.props.campaign.id, "6");
  assert.equal(page.props.metadata.title, fixture.campaign.title);
  assert.equal(page.props.metadata.media[1].url, fixture.row.public_media[1].url);
  assert.equal(page.props.initialTab, "Proof");
  assert.equal(page.props.initialDonate, true);
  assert.equal(page.props.xlmPriceUsd, null);
  assert.deepEqual(h.calls.rpc, ["version", "token", "campaign"]);
  assert.equal(app.market.reads, 1);
  assert.equal(h.calls.trend, 0);
});

test("static, local, and legacy numeric links keep their original route and avoid the Cause v1 service", async () => {
  const h = catalogHarness([], { preview: true });
  const app = routes(h, true);
  const example = await app.canonical(pageProps("mei", { tab: "proof" }));
  assert.equal(example.type, app.Prototype);
  assert.equal(example.props.initialTab, "Proof");
  assert.equal((await app.canonical(pageProps("local-cause-1"))).type, app.Prototype);
  await assert.rejects(app.canonical(pageProps("6")), /redirect \/campaigns\?id=6$/);
  await assert.rejects(app.alias(pageProps("6")), /not found/);
  await assert.rejects(app.canonical(pageProps("v1-6")), /not found/);
  assert.equal(h.calls.rpc.length, 0);
  assert.equal(app.market.reads, 0);
});

test("versioned detail refuses invalid or mismatched records and retains unlisted share links", async () => {
  const missingCover = publication("3"); missingCover.row.public_media[0].sha256 = "b".repeat(64);
  const staleMetadata = publication("2", { metadataHash: "9".repeat(64) });
  const unlisted = publication("1", { unlisted: true });
  const h = catalogHarness([missingCover, staleMetadata, unlisted]);
  const app = routes(h);
  await assert.rejects(app.alias(pageProps("18446744073709551616")), /not found/);
  await assert.rejects(app.canonical(pageProps("v1-00")), /not found/);
  assert.equal(h.calls.rpc.length, 0);
  for (const id of ["4", "3", "2"]) await assert.rejects(app.canonical(pageProps(`v1-${id}`)), /not found/);
  assert.equal(app.market.reads, 0);
  const page = await app.canonical(pageProps("v1-1"));
  assert.equal(page.props.campaign.unlisted, true);
  assert.equal(page.props.metadata.title, unlisted.campaign.title);
});

test("published route renders the actual detail screen with the selected proof tab and the verified cover", async () => {
  const fixture = publication("6");
  const app = routes(catalogHarness([fixture]));
  const page = await app.canonical(pageProps("v1-6", { tab: "proof" }));
  const detailFor = (dollarsOnly: boolean) => load<typeof import("../components/screens/CauseV1DetailScreen.tsx")>("../components/screens/CauseV1DetailScreen.tsx", {
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => dollarsOnly },
    "next/image": { default: ({ src }: { src: string }) => React.createElement("span", { "data-image": src }) },
    "@/components/ui/MediaImage": { default: ({ src }: { src: string }) => React.createElement("span", { "data-image": src }) },
    "react": React, "react-dom": ReactDOM,
    "next/navigation": { useRouter: () => ({}) },
    "@phosphor-icons/react": new Proxy({}, { get: () => () => null }),
    "@/components/ui/FloatingCauseHeader": { default: () => null, CausePageTitle: ({ title }: { title: string }) => React.createElement("h1", null, title) },
    "@/components/ui/CauseOrganizerRow": { default: () => null },
    "@/app/cause-v1-actions": {}, "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
    "@/lib/ui/campaign-photo-preparation": { shrinkPhoto: async (file: File) => file, photoProblemText: () => "" },
    // Bookmarks belong to the account; a server render starts with none saved.
    "@/lib/ui/useSavedCauses": { useSavedCauses: () => ({ status: "loading", ids: [], pending: null, toggle: async () => "busy", retry: () => {} }) },
    "@/lib/cause-v1-detail": causeDetail,
    "./CauseV1DetailSource.module.css": { default: {} },
    "./PrototypeCauseDetailScreen.module.css": { default: {} },
  });
  const detail = detailFor(false);
  const markup = renderToStaticMarkup(React.createElement(detail.default, page.props));
  assert.match(markup, /<h1[^>]*>Cause 6<\/h1>/);
  assert.ok(markup.includes(fixture.row.public_media[1].url));
  assert.match(markup, /aria-selected="true">Proof<\/button>/);
  assert.match(markup, /Where the funds stand/);
  assert.doesNotMatch(markup, /Donor reviews/);
  // A viewer on XLM (off, a non-owner in preview) keeps the XLM figures exactly as before.
  assert.match(markup, / XLM/);

  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM amount; without a quote each figure says so.
  const dollars = renderToStaticMarkup(React.createElement(detailFor(true).default, { ...page.props, xlmPriceUsd: null }));
  assert.doesNotMatch(dollars, /XLM/);
  assert.match(dollars, /Value unavailable/);
  assert.match(dollars, /Where the funds stand/);
  const quoted = renderToStaticMarkup(React.createElement(detailFor(true).default, { ...page.props, xlmPriceUsd: 0.25 }));
  assert.doesNotMatch(quoted, /XLM/);
  assert.match(quoted, /≈\$[\d,]+\.\d{2}/);
  // The same cause for a viewer on XLM with that quote keeps its XLM line under the estimate.
  assert.match(renderToStaticMarkup(React.createElement(detail.default, { ...page.props, xlmPriceUsd: 0.25 })), / XLM/);
});

test("Create reads the signed-in wallet's registered username and refuses a different payout wallet", async () => {
  const owner = { ownerId: uuid("8"), address: wallet(1) };
  let prepared = 0;
  const api = load<typeof import("../app/cause-v1-actions.ts")>("../app/cause-v1-actions.ts", {
    "@/lib/cause-campaign-v1": {}, "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value }, "@/lib/cause-v1-money": {}, "@/lib/money": {},
    "@/lib/username-onboarding": { USERNAME_PATTERN },
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId: owner.ownerId, address: owner.address }) },
    "@/lib/server/accountSpending": { readAccountSpending: async () => ({ ok: false, ownerId: owner.ownerId, code: "unavailable" }) },
    "@/lib/server/marketPrices": { getMarketPrices: async () => ({ status: "fresh", assets: { xlm: { prices: { usd: 0.12 } } } }) },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => owner }, "@/lib/server/userWallet": {},
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": { causeCampaignV1Id: () => contract, causeCampaignV2Id: () => "CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA", CONTRACTS: { usernameRegistry: "registry", tokenXlmSac: token },
      sc: { addr: (address: string) => address, str: (handle: string) => handle },
      async readContract(id: string, method: string, args: string[]) {
        if (id === contract) return method === "version" ? 1 : method === "token" ? token : BigInt(now);
        assert.equal(id, "registry");
        if (method === "username_of") { assert.equal(args[0], owner.address); return "real_owner"; }
        assert.equal(method, "resolve"); assert.equal(args[0], "meis_family"); return wallet(2);
      },
      prepareContractCallAs() { prepared++; throw new Error("Unexpected transaction preparation"); },
    },
    "@/lib/server/causeV1Drafts": { readCauseV1PublishDraft: async () => ({ ok: true, creatorWallet: owner.address, contractId: contract,
      formData: { payout: "meis_family", fundingDeadline: new Date((now + 2 * 86_400) * 1_000).toISOString() } }) },
    "@/lib/server/causeV1Operations": {},
    "@/lib/server/causeCampaignV1": { publicCauseV1PublishedDetail: async () => null },
    "@/lib/server/causeDeployments": { currentCauseDeployment: () => ({ key: "v2", contractId: "CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA" }) },
    "@/lib/server/causeUsdcLaunch": {},
  });
  const session = await api.causeV1Session();
  assert.ok(session.ok); assert.equal(session.username, "real_owner");
  const launch = await api.causeV1PreparePublish(owner.ownerId, uuid("9"));
  assert.equal(launch.ok, false);
  if (!launch.ok) assert.match(launch.error, /payout username must belong to your signed-in/);
  assert.equal(prepared, 0);
});

// Owner, 13 Dec 2026: replaying a week of contract events stopped at 100 receipts and Trending vanished; the v2/v3
// catalog now reads the confirmed donations the app stored, and each donor's account age.
test("Trending reads a week of the contract's confirmed donations and each donor's account age", async () => {
  const nowMs = Date.now();
  const ago = (ms: number) => new Date(nowMs - ms).toISOString();
  const calls: string[] = [];
  const query = (table: string, data: unknown[] | null) => {
    const q = {
      select(columns: string) { calls.push(`${table} ${columns}`); return q; },
      eq(column: string, value: string) { calls.push(`${column}=${value}`); return q; },
      gt(column: string, value: string) { calls.push(`${column}>week`); assert.ok(Math.abs(Date.parse(value) - (nowMs - 7 * 86_400_000)) < 5_000); return q; },
      order(column: string, options: { ascending: boolean }) { calls.push(`order ${column} ${options.ascending ? "asc" : "desc"}`); return q; },
      limit(count: number) { calls.push(`limit ${count}`); return q; },
      in(column: string, values: string[]) { calls.push(`${column} in ${[...values].sort().join(",")}`); return q; },
      async abortSignal(signal: AbortSignal) { assert.ok(signal instanceof AbortSignal); return data ? { data, error: null } : { data: null, error: { message: "down" } }; },
    };
    return q;
  };
  const rows = [
    { owner_id: "u-old", wallet_address: wallet(7), campaign_id: "15", amount_stroops: "20000000",
      receipt: { grossStroops: "20000000", netStroops: "19600000" }, confirmed_at: ago(60_000) },
    { owner_id: "u-new", wallet_address: wallet(8), campaign_id: "15", amount_stroops: "20000000",
      receipt: { netStroops: "19600000" }, confirmed_at: ago(60_000) },
  ];
  const births = [{ user_id: "u-old", created_at: ago(10 * 86_400_000) }, { user_id: "u-new", created_at: ago(3_600_000) }];
  const reader = (operations: unknown[] | null) => load<typeof import("../lib/server/causeV2Trending.ts")>("../lib/server/causeV2Trending.ts", {
    "@/lib/cause-trending": causeTrending,
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => query(table, table === "wallets" ? births : operations) }) },
  });
  const window = await reader(rows).readCauseV2Trending(contract);
  assert.ok(window);
  assert.deepEqual(calls, [
    "cause_campaign_v2_operations owner_id,wallet_address,campaign_id,amount_stroops,receipt,confirmed_at",
    `contract_id=${contract}`, "action=donate", "status=confirmed", "confirmed_at>week", "order confirmed_at desc", "limit 1000",
    "wallets user_id,created_at", "user_id in u-new,u-old",
  ]);
  assert.deepEqual([...window.donations.get("15")!].map(([donor, gift]) => [donor, String(gift.net), String(gift.gross)]),
    [[wallet(7), "19600000", "20000000"]], "the hour-old account's gift does not count");
  assert.equal(await reader(null).readCauseV2Trending(contract), null, "a failed read is no Trending, never a partial one");
});
