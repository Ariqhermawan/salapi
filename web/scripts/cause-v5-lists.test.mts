import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@stellar/stellar-sdk";
import { causeHasRoom } from "../lib/cause-deployment.ts";
import { USDC_TESTNET_ISSUER } from "../lib/wallet-activity.ts";
import { appRequire } from "./app-require.ts";
import { controlsStub, noControls } from "./cause-deployments-stub.mts";
import { IDS, loadRegistry, strict } from "./usdc-registry-fixture.mts";

// Where the public lists take Cause v5 from the server: the first list `/causes`, Home and Sign in are drawn with, and
// Home's LIVE strip, and the landing's figures. By SALAPI_CAUSE_V5 alone: until it is `default` every list answers exactly
// as without Cause v5.

const NOW = 1_800_000_000n;
const account = (byte: number) => sdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte));
const row = (id: string, fields: Record<string, unknown> = {}) => ({ id, title: `Cause ${id}`, category: "Education", summary: "Books.", creatorWallet: account(1), creatorUsername: null,
  location: "Manila", coverSrc: "https://media.example.test/a.jpg", media: [], createdAt: String(NOW - 1_000n + BigInt(id)), fundingDeadline: String(NOW + 86_400n), goal: "100", goalUsdCents: null,
  total: "5", netTotal: "5", state: "Funding", paused: false, donorCount: 1, recentDonorCount: null, recurring: false, ...fields });
type Page = { ok: true; page: { contractId: string; now: string; nextOffset: string | null; causes: unknown[] } } | { ok: false; error: string };
const page = (causes: unknown[], nextOffset: string | null = null): Page => ({ ok: true, page: { contractId: IDS.v5, now: String(NOW), nextOffset, causes } });

/** The public routes over the real switches; v3 and v4 hold one cause each, and `v5` answers Cause v5's catalog pages. */
function routes(setting: string | undefined, v5: (offset: number) => Page | Promise<Page> = () => page([row("9")]), harness: "default" | null = null) {
  const registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "default", SALAPI_CAUSE_V5: setting } });
  const reads: string[] = [];
  const load = appRequire({ globals: { process: { env: registry.env } }, stubs: {
    "next/cache": { unstable_cache: (read: unknown) => read }, "@/lib/server/causeControls": noControls,
    "@/lib/server/stellar": strict("stellar", registry.stellar), "@/lib/server/causeDeployments": registry.causes,
    "@/lib/server/usdcRollout": registry.rollout, "@/lib/server/causeV5Rollout": registry.causeV5Rollout,
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", { publicCauseV2Catalog: async (_offset: number, _browse: boolean, deployment: { key: string }) => {
      reads.push(deployment.key); return page([row(deployment.key === "v3" ? "3" : "4")]); } }),
    "@/lib/server/causeV5Lists": strict("causeV5Lists", { publicCauseV5Catalog: async (offset: number, browse: boolean) => { reads.push(`v5:${offset}:${browse}`); return v5(offset); } }),
    "@/lib/server/causeV2Ticker": strict("causeV2Ticker", { publicCauseV2TickerPage: async (ids: string[], deployment: { key: string }, perCause?: number) => {
      reads.push(`strip:${deployment.key}:${ids}${perCause ? `:${perCause}` : ""}`); return { ok: true, page: { now: String(NOW), causes: [] } }; } }),
    "@/lib/server/e2eHarness": strict("harness", { harnessRolloutPhase: async () => harness, harnessDrawsFirstList: async () => true,
      causeV2HarnessCatalogPage: (key: string) => harness ? { contractId: IDS.v3, now: String(NOW), nextOffset: null, causes: [row(key === "v3" ? "3" : "4")] } : null }),
  } });
  const api = load<typeof import("../lib/server/causePublicRoutes.ts")>("@/lib/server/causePublicRoutes");
  const catalog = load<typeof import("../app/api/public/cause-campaign-v5/catalog/route.ts")>("@/app/api/public/cause-campaign-v5/catalog/route");
  const strip = load<typeof import("../app/api/public/cause-campaign-v5/recent-donations/route.ts")>("@/app/api/public/cause-campaign-v5/recent-donations/route");
  const answer = async (GET: (request: Request) => Promise<Response>, query: string) => {
    const response = await GET(new Request(`https://salapi.app/x${query}`));
    return { status: response.status, edge: response.headers.get("Vercel-CDN-Cache-Control"), body: await response.json() as Record<string, unknown> };
  };
  return { reads, api, catalog: (query = "?offset=0&scope=browse") => answer(catalog.GET, query), strip: (query: string) => answer(strip.GET, query) };
}

const idsOf = (sets: Array<{ source: string; causes: Array<{ id: string }> }> | null) => sets && Array.from(sets, set => `${set.source}:${set.causes.map(cause => cause.id)}`);
const BEFORE = ["v3:3", "v4:4"];

test("until the switch is `default`, the first lists, the catalog and the LIVE strip hold no Cause v5, and none is read", async () => {
  for (const setting of [undefined, "off", "preview"]) {
    const { reads, api, catalog, strip } = routes(setting);
    assert.deepEqual(idsOf(await api.firstCausesList()), BEFORE, String(setting));
    assert.deepEqual((await api.firstHomeCauses())?.causes.map(cause => cause.id), ["v4-4", "v3-3"]);
    // The same answer for everyone, off or preview: the lists ask it beside v3 and v4, and nothing may fail for it.
    assert.deepEqual(await catalog(), { status: 200, edge: "max-age=10, stale-while-revalidate=20",
      body: { ok: true, page: { contractId: IDS.v5, now: "0", nextOffset: null, causes: [] }, role: "current", listed: false } });
    assert.deepEqual(await strip("?ids=1,2"), { status: 200, edge: "max-age=10, stale-while-revalidate=20", body: { ok: true, page: { deployment: "v5", now: "0", causes: [] } } });
    assert.deepEqual(reads.filter(read => read.includes("v5")), []);
  }
});

test("once it is `default`, the first lists hold it beside v3 and v4, whole", async () => {
  const { reads, api, catalog, strip } = routes("default");
  assert.deepEqual(idsOf(await api.firstCausesList()), [...BEFORE, "v5:9"]);
  assert.deepEqual((await api.firstHomeCauses())?.causes.map(cause => cause.id), ["v5-9", "v4-4", "v3-3"], "newest first, each with its own prefix");
  assert.equal((await catalog()).body.listed, true);
  assert.deepEqual((await strip("?ids=9,7")).body, { ok: true, page: { deployment: "v5", now: String(NOW), causes: [] } });
  assert.ok(reads.includes("strip:v5:9,7"));
  for (const bad of ["", "?ids=", "?ids=v5-1", "?ids=1,1", "?ids=1&viewer=me", "?ids=1&at=x", "?ids=1,2&rows=4", "?ids=1&rows=50", "?ids=1&rows=4&rows=4"])
    assert.equal((await strip(bad)).status, 400, bad);
  // Four rows are for one cause's popup only; Home's strip, two causes or more, never gets them.
  assert.equal((await strip("?ids=9&at=1797059132000&rows=4")).status, 200);
  assert.ok(reads.includes("strip:v5:9:4"));

  // Past twenty causes the rest is read too: one long namespace must not leave every list without its first draw. Pages
  // are kept apart, so a cause launched between two of them can be on both; it is drawn once.
  const newest = Array.from({ length: 20 }, (_, index) => row(String(45 - index)));
  const pages: Record<number, Page> = { 0: page(newest, "20"), 20: page([row("26"), row("25")], "40"), 40: page([row("5")]) };
  const long = routes("default", offset => pages[offset]);
  assert.deepEqual((await long.api.firstCausesList())?.[2].causes.map(cause => cause.id), [...newest.map(cause => cause.id), "25", "5"]);
  assert.deepEqual(long.reads.filter(read => read.startsWith("v5")), ["v5:0:true", "v5:20:true", "v5:40:true"]);
});

test("a Cause v5 list that fails, never ends or is slow leaves the screen to its own read, never a list without it", async () => {
  for (const [label, v5] of [["failed", () => ({ ok: false, error: "x" })], ["threw", () => { throw new Error("x"); }], ["stuck cursor", () => page([], "20")],
    ["slow", () => new Promise<Page>(() => {})]] as Array<[string, () => Page | Promise<Page>]>) {
    const { api } = routes("default", v5);
    assert.equal(await api.firstCausesList(), null, label);
  }
  // An E2E harness list is offline fixtures only.
  const harness = routes("default", undefined, "default");
  assert.deepEqual(idsOf(await harness.api.firstCausesList()), BEFORE);
  assert.deepEqual(harness.reads, []);
});

test("one rule for a full cause: only a Cause v5 takes gifts past its goal", () => {
  for (const id of ["1", "v1-1", "v2-1", "v3-1", "v4-1"])
    assert.deepEqual([causeHasRoom(id, "99", "100"), causeHasRoom(id, "100", "100"), causeHasRoom(id, "120", "100")], [true, false, false], id);
  for (const raised of ["99", "100", "120"]) assert.equal(causeHasRoom("v5-1", raised, "100"), true, raised);
});

/** A v5 cause as the contract answers it, and the table row of a gift to it. */
const onChain = (id: bigint, change: Record<string, unknown> = {}, config: Record<string, unknown> = {}) => ({
  id, config: { creator: account(1), cause_wallet: account(2), token: IDS.usdcSac, organizer_fee_bps: 300, goal: 1_000_000_000n, deadline: NOW + 86_400n, ...config },
  title: "Books for Malaya", category: "Education", summary: "New school books for sixty children in Barangay Malaya.", metadata_uri: "https://x.test/m", metadata_hash: new Uint8Array(32).fill(9), photo_count: 1,
  created_at: NOW - 86_400n, kyc_waived: true, state: ["Open"], donated: 1_200_000_000n, donor_count: 2, tips: 0n, withdrawn: 0n, withdrawal_count: 0, forfeited: 0n, income_held: 0n, fee_held: 0n, fee_base: 0n,
  income_claimable: 0n, income_claimed: 0n, proof_count: 0, last_proof_at: null, refunded: 0n, swept_at: null, frozen_at: null, unlisted: false, ...change });

test("the LIVE strip has the newest gifts of open v5 causes, past their goal too, with no address, owner or hash", async () => {
  const registry = loadRegistry({ pin: { v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_CAUSE_V5: "default" } });
  const chain: Record<string, unknown> = { "1": onChain(1n), "2": onChain(2n, { state: ["Paused"] }), "3": onChain(3n, { unlisted: true }), "4": onChain(4n, { state: ["Ended"] }),
    "5": onChain(5n, {}, { deadline: NOW }), "6": onChain(6n, { state: ["Frozen"], frozen_at: NOW }), "7": onChain(7n, {}, { token: IDS.xlmSac }) };
  const HASH = "ab".repeat(32), DONOR = account(7), OWNER = "11111111-1111-4111-8111-111111111111";
  const asked: string[] = [];
  const gift = (id: string) => ({ owner_id: OWNER, wallet_address: DONOR, campaign_id: id, action: "donate", status: "confirmed", transaction_hash: HASH,
    receipt: { campaignId: id, action: "donate", amountUsd: "5.00", grossStroops: "50000000" }, confirmed_at: new Date(Number(NOW - 60n) * 1000).toISOString() });
  const admin = { from: (table: string) => {
    const filters: Record<string, unknown> = {};
    const query = { select: () => query, order: () => query, limit: () => query, in: () => query, eq: (name: string, value: unknown) => { filters[name] = value; return query; },
      abortSignal: async () => {
        if (table !== "cause_campaign_v2_operations") return { data: [], error: null };
        assert.equal(filters.contract_id, IDS.v5);
        asked.push(String(filters.campaign_id));
        return { data: [gift(String(filters.campaign_id))], error: null };
      } };
    return query;
  } };
  const strips = (controls: ReturnType<typeof controlsStub>) => appRequire({ globals: { process: { env: registry.env } }, stubs: {
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/causeV5Rollout": registry.causeV5Rollout, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true }, "@/lib/supabase/admin": { createSupabaseAdmin: () => admin }, "@/lib/server/causeControls": controls,
    "@/lib/server/publicAccountPhoto": strict("photos", {}), "@/lib/server/causeCampaignV2": strict("causeCampaignV2", {}),
    "@/lib/server/causeCampaignV5": strict("causeCampaignV5", { verifiedCauseV5: async () => ({ contractId: IDS.v5 }) }),
    "@/lib/server/stellar": strict("stellar", { ...registry.stellar, sc: { u64: (value: bigint) => value }, async readContract(contractId: string, method: string, args: bigint[]) {
      assert.equal(contractId, IDS.v5);
      return method === "clock" ? NOW : chain[String(args[0])];
    } }),
  } })<typeof import("../lib/server/causeV2Ticker.ts")>("@/lib/server/causeV2Ticker").publicCauseV2TickerPage;
  const strip = await strips(noControls)(Object.keys(chain), registry.causes.causeDeployment("v5"));
  assert.deepEqual(strip, { ok: true, page: { now: String(NOW), causes: [{ id: "1", recentDonors: [{ id: "1", amountStroops: "50000000", createdAt: String(NOW - 60n), display: { kind: "anonymous" } }] }] } },
    "paused, unlisted, ended, past its deadline, frozen or in another token: not on the strip");
  assert.deepEqual(asked, ["1"], "a cause that is not open is never read from the database");
  for (const secret of [HASH, DONOR, OWNER]) assert.ok(!JSON.stringify(strip).includes(secret));
  const deployment = registry.causes.causeDeployment("v5");
  const hidden = await strips(controlsStub([[`${IDS.v5}:1`, "hide"]]))(["1"], deployment);
  assert.deepEqual(hidden.ok && hidden.page.causes, [], "one an admin hid is not on it");
  assert.equal((await strips(controlsStub(null))(["1"], deployment)).ok, false, "and with that unread the strip is unread");
});

const USD = 10_000_000n;
const ORGANIZER = account(1), GIVER = account(7), FRIEND = account(8), EXCHANGE = account(9);
/** One record of a wallet's Horizon payment history: a contract call that moved USDC, or a plain payment. */
const called = (contractId: string, method: string, from: string, to: string, amount: string) => ({ type: "invoke_host_function", transaction_successful: true,
  parameters: [{ type: "Address", value: new sdk.Address(contractId).toScVal().toXDR("base64") }, { type: "Sym", value: sdk.xdr.ScVal.scvSymbol(method).toXDR("base64") }],
  asset_balance_changes: [{ type: "transfer", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, from, to, amount }] });
const paidOut = (from: string, to: string, amount: string) => ({ type: "payment", transaction_successful: true, asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, from, to, amount });

/** The landing's figures over the real v5 catalog, one v3 cause ($2, one donor) and the row open landings follow. */
function landing(setting: string | undefined, v5: Record<string, unknown>[]) {
  const registry = loadRegistry({ pin: { v3: IDS.v3, v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "default", SALAPI_CAUSE_V5: setting } });
  const chain = { causes: v5, down: false, payments: {} as Record<string, unknown[]>, reads: 0 };
  const shown = { id: 1, stats: {} as Record<string, unknown>, as_of: new Date(0).toISOString() }, rolls: Array<Record<string, unknown>> = [];
  const gave = (contractId: string, campaignId: string, wallet: string) => ({ action: "donate", status: "confirmed", wallet_address: wallet, contract_id: contractId, campaign_id: campaignId });
  const tables: Record<string, Record<string, unknown>[]> = { cause_campaign_v1_operations: [], cause_campaign_v2_operations: [gave(IDS.v3, "3", FRIEND)], landing_stats_snapshot: [shown],
    wallets: [ORGANIZER, GIVER, FRIEND, EXCHANGE].map(public_key => ({ public_key })),
    wallet_confirmation_intents: [ORGANIZER, GIVER].map(wallet_address => ({ wallet_address, action: "username_send", "payload->>asset": "USDC", consumed_at: "2026-12-24" })) };
  const from = (table: string) => {
    let rows = tables[table];
    const query = { select: () => query, limit: () => query, not: () => query, order: () => query, range: () => query, abortSignal: () => query, maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      eq: (name: string, value: unknown) => { rows = rows.filter(item => item[name] === value); return query; },
      then: (resolve: (answer: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve) };
    return query;
  };
  // As public.publish_landing_stats: a figure that could not be read keeps its last value.
  const rpc = (_name: string, { p_stats, p_as_of }: { p_stats: Record<string, unknown>; p_as_of: string }) => {
    shown.stats = { ...shown.stats, ...Object.fromEntries(Object.entries(p_stats).filter(([, value]) => value !== null)) };
    shown.as_of = p_as_of; rolls.push({ ...shown.stats });
    return Object.assign(Promise.resolve({ error: null }), { abortSignal: async () => ({ error: null }) });
  };
  const jobs: Array<() => Promise<unknown>> = [];
  const load = appRequire({ globals: { process: { env: registry.env }, fetch: async (url: URL) => {
    const records = chain.payments[/\/accounts\/(G\w+)\/payments/.exec(String(url))![1]] ?? [];
    return new Response(JSON.stringify({ _embedded: { records } }));
  } }, stubs: {
    "next/server": { after: (job: () => Promise<unknown>) => { jobs.push(job); } }, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true }, "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from, rpc }) },
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/usdcRollout": registry.rollout, "@/lib/server/causeV5Rollout": registry.causeV5Rollout,
    "@/lib/server/vaultDeployments": { publicVaultKey: () => null, vaultDeployment: () => null }, "@/lib/server/adminDirectory": { loadAdminDirectory: async () => ({ users: [] }) },
    "@/lib/server/causeCampaignV1": strict("causeCampaignV1", { publicCauseV1Catalog: async () => ({ ok: true, page: { contractId: IDS.v1, nextBefore: null, causes: [] } }) }),
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", { publicCauseV2Catalog: async (_offset: number, _browse: boolean, { contractId, key }: { contractId: string; key: string }) =>
      ({ ok: true, page: { contractId, nextOffset: null, causes: key === "v3" ? [row("3", { total: String(2n * USD) })] : [] } }) }),
    "@/lib/server/causeCampaignV5": strict("causeCampaignV5", { verifiedCauseV5: async () => ({ contractId: IDS.v5 }) }),
    "@/lib/server/causeV5Pages": strict("causeV5Pages", { causeV5PageOf: () => ({ location: "Manila", photos: ["https://media.example.test/a.jpg"] }) }),
    "@/lib/server/causeV1Drafts": strict("causeV1Drafts", { readPublishedCausesByCampaign: async (_contract: string, ids: string[]) => ids.map(campaignId => ({ campaignId, media: [] })) }),
    "@/lib/server/causeV2Trending": strict("causeV2Trending", { readCauseV2Trending: async () => null }),
    "@/lib/server/stellar": strict("stellar", { ...registry.stellar, CONTRACTS: { ...registry.stellar.CONTRACTS as object, tipRouterUsdc: sdk.StrKey.encodeContract(Buffer.alloc(32, 9)), tipRouterUsdcV1: sdk.StrKey.encodeContract(Buffer.alloc(32, 8)) }, sc: { u64: (value: bigint) => value, u32: (value: number) => value, addr: (value: string) => value },
      async readContract(contractId: string, method: string, args: [bigint, number]) {
        if (method === "username_of") return null;
        assert.equal(contractId, IDS.v5);
        chain.reads++;
        if (chain.down) throw new Error("RPC down");
        return method === "clock" ? NOW : chain.causes.filter(cause => args[0] === 0n || (cause.id as bigint) < args[0]).slice(0, args[1]);
      } }),
  } });
  const { refreshLandingStatsAfter } = load<typeof import("../lib/server/landingStats.ts")>("@/lib/server/landingStats");
  /** What the server does once a write was answered: each roll of the row open landings follow. */
  async function after(change?: Parameters<typeof refreshLandingStatsAfter>[0]) {
    rolls.length = 0;
    refreshLandingStatsAfter(change);
    for (const job of jobs.splice(0)) await job();
    return rolls.map(({ causes, organizers, donors, raisedUsdcUnits, sentUsdcUnits }) => ({ causes, organizers, donors, raised: raisedUsdcUnits, sent: sentUsdcUnits }));
  }
  return { chain, tables, gave, after };
}
const gift = (units: bigint, unlisted = false) => ({ add: { kind: "gift" as const, contractId: IDS.v5, campaignId: "1", unlisted, units } });

test("the landing counts a v5 gift once: the amount added at once is the full count's own, and nothing counts it again as the money moves on", async () => {
  // One cause of the v3 organizer at 120% of its goal, one by somebody else, and three that no list shows or that hold nothing.
  const causes = [onChain(5n, { state: ["Frozen"], frozen_at: NOW }), onChain(4n, { unlisted: true }), onChain(3n, { state: ["Ended"], donated: 0n }),
    onChain(2n, { state: ["Refunding"], donated: 5n * USD, donor_count: 1, refunded: 5n * USD }, { creator: account(3) }), onChain(1n, { donated: 120n * USD, donor_count: 1 })];
  const w = landing("default", causes);
  w.tables.cause_campaign_v2_operations.push(w.gave(IDS.v5, "1", FRIEND), w.gave(IDS.v5, "4", account(4)));
  const before = { causes: 3, organizers: 2, donors: 1, raised: String(127n * USD), sent: "0" };
  assert.deepEqual(await w.after(), [before], "a gift to a hidden cause gives neither money nor a donor");

  // GIVER gives $25 and tips $2.50: one call to the cause contract, and the contract's own total holds the $25.
  causes[4] = onChain(1n, { donated: 145n * USD, donor_count: 2, tips: 25_000_000n, income_held: 24_500_000n });
  w.tables.cause_campaign_v2_operations.push({ ...w.gave(IDS.v5, "1", GIVER), tip: "25000000" });
  w.chain.payments[GIVER] = [called(IDS.v5, "donate", GIVER, IDS.v5, "27.5000000")];
  const given = { ...before, donors: 2, raised: String(152n * USD), sent: "24500000" };
  assert.deepEqual(await w.after({ add: { ...gift(25n * USD).add, tip: 24_500_000n } }), [{ ...before, raised: given.raised, sent: given.sent }, given]);

  // The organizer withdraws it, takes the fee and tips after the proof, and sends money on to an exchange (here even one
  // whose address is a Salapi wallet). None of it is a gift or a Send.
  causes[4] = onChain(1n, { donated: 145n * USD, donor_count: 2, tips: 25_000_000n, withdrawn: 145n * USD, withdrawal_count: 2, income_claimed: 68_000_000n, proof_count: 1, last_proof_at: NOW });
  w.chain.payments[ORGANIZER] = [called(IDS.v5, "withdraw", IDS.v5, account(2), "137.7500000"), called(IDS.v5, "claim_income", IDS.v5, ORGANIZER, "6.8000000"),
    paidOut(account(2), EXCHANGE, "137.7500000"), paidOut(ORGANIZER, EXCHANGE, "6.8000000")];
  assert.deepEqual(await w.after(), [given]);

  // A Send between two Salapi wallets still counts, beside them.
  w.chain.payments[GIVER].push(called(IDS.usdcSac, "transfer", GIVER, FRIEND, "1.0000000"));
  assert.deepEqual(await w.after(), [{ ...given, sent: String(USD + 24_500_000n) }]);
});

test("until the switch is `default` a v5 gift moves no landing figure and v5 is not read; an unread v5 list keeps the last figures", async () => {
  for (const setting of [undefined, "off", "preview"]) {
    const w = landing(setting, [onChain(1n)]);
    w.tables.cause_campaign_v2_operations.push(w.gave(IDS.v5, "1", GIVER));
    const figures = { causes: 1, organizers: 1, donors: 1, raised: String(2n * USD), sent: "0" };
    assert.deepEqual([await w.after(), await w.after(gift(25n * USD)), w.chain.reads], [[figures], [figures], 0], String(setting));
  }
  const w = landing("default", [onChain(1n)]), whole = (await w.after())[0];
  assert.equal(whole.raised, String(122n * USD));
  assert.deepEqual(await w.after(gift(25n * USD, true)), [whole], "a gift to a cause hidden from the lists adds nothing");
  w.chain.down = true;
  assert.deepEqual((await w.after()).map(({ causes, raised }) => [causes, raised]), [[whole.causes, whole.raised]], "a list read in part is no figure");
});

/** An organizer's own list over what the contract answers, the published pages and the admin's holds. */
function ownList(causes: unknown[], { pages = async (ids: string[]) => ids.map(campaignId => ({ campaignId })), controls = noControls }: { pages?: (ids: string[]) => Promise<unknown[]>; controls?: ReturnType<typeof controlsStub> } = {}) {
  const registry = loadRegistry({ pin: { v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_CAUSE_V5: "default" } });
  const empty = { select: () => empty, in: () => empty, order: () => empty, limit: () => empty, abortSignal: async () => ({ data: [], error: null }) };
  const metadata = JSON.stringify({ organizer: {}, beneficiary: {} });
  return appRequire({ globals: { process: { env: registry.env } }, stubs: {
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/causeV5Rollout": registry.causeV5Rollout, "@/lib/server/causeControls": controls,
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: () => empty }) }, "@/lib/server/causeV5Launch": strict("launch", { hasLaunchedCauseV5: async () => true }),
    "@/lib/server/causeV5Request": { record: (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value) },
    "@/lib/server/causeV5Withdrawals": strict("withdrawals", { readOrganizerWithdrawals: async () => [] }), "@/lib/server/causeV2Trending": strict("trending", {}),
    "@/lib/server/causeCampaignV5": strict("causeCampaignV5", { verifiedCauseV5: async () => ({ contractId: IDS.v5 }) }),
    "@/lib/server/causeV1Drafts": strict("causeV1Drafts", { readPublishedCausesByCampaign: async (_contract: string, ids: string[]) => (await pages(ids) as { campaignId: string; media?: unknown[] }[])
      .map(row => ({ metadataHash: "09".repeat(32), metadataJson: metadata, media: [{ type: "image", url: "https://media.example.test/a.jpg", cover: true }], ...row })) }),
    "@/lib/server/stellar": strict("stellar", { ...registry.stellar, sc: { u64: (value: bigint) => value, u32: (value: number) => value },
      readContract: async (_contract: string, method: string, args: [bigint, number]) => method === "clock" ? NOW : causes.filter(cause => args[0] === 0n || (cause as { id: bigint }).id < args[0]).slice(0, args[1]) }),
  } })<typeof import("../lib/server/causeV5Lists.ts")>("@/lib/server/causeV5Lists");
}
const OWNER = "11111111-1111-4111-8111-111111111111";

test("an organizer's own cause that does not read is never missing from their list without a word; a stranger's says nothing", async () => {
  const mine = onChain(1n), broken = (config: Record<string, unknown>) => onChain(2n, { title: 5 }, config);
  assert.deepEqual((await ownList([broken({ creator: account(3) }), mine]).ownedCampaignsV5(OWNER, ORGANIZER)).map(({ campaign }) => campaign.id), [1n]);
  for (const config of [{}, { creator: null }]) await assert.rejects(ownList([broken(config), mine]).ownedCampaignsV5(OWNER, ORGANIZER), /unavailable/);
});

test("whether the profile lists a cause is not said while its page or an admin's hold on it could not be read", async () => {
  const shown = async (...world: Parameters<typeof ownList>) => (await ownList(...world).ownedCausesV5(OWNER, ORGANIZER)).map(row => row.onProfile);
  const down = async () => { throw new Error("database down"); };
  assert.deepEqual(await shown([onChain(1n)]), [true]);
  assert.deepEqual([await shown([onChain(1n)], { pages: down }), await shown([onChain(1n)], { controls: controlsStub(null) })], [[null], [null]]);
  // What is known either way stays an answer: hidden by its organizer or an admin, and no page at all.
  assert.deepEqual([await shown([onChain(1n, { unlisted: true })], { pages: down }), await shown([onChain(1n)], { pages: down, controls: controlsStub([[`${IDS.v5}:1`, "hide"]]) }),
    await shown([onChain(1n)], { pages: async () => [] })], [[false], [false], [false]]);
});
