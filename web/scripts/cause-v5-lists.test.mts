import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@stellar/stellar-sdk";
import { causeHasRoom } from "../lib/cause-deployment.ts";
import { appRequire } from "./app-require.ts";
import { IDS, loadRegistry, strict } from "./usdc-registry-fixture.mts";

// Where the public lists take Cause v5 from the server: the first list `/causes`, Home and Sign in are drawn with, and
// Home's LIVE strip. By SALAPI_CAUSE_V5 alone: until it is `default` every list answers exactly as without Cause v5.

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
    "next/cache": { unstable_cache: (read: unknown) => read },
    "@/lib/server/stellar": strict("stellar", registry.stellar), "@/lib/server/causeDeployments": registry.causes,
    "@/lib/server/usdcRollout": registry.rollout, "@/lib/server/causeV5Rollout": registry.causeV5Rollout,
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", { publicCauseV2Catalog: async (_offset: number, _browse: boolean, deployment: { key: string }) => {
      reads.push(deployment.key); return page([row(deployment.key === "v3" ? "3" : "4")]); } }),
    "@/lib/server/causeV5Lists": strict("causeV5Lists", { publicCauseV5Catalog: async (offset: number, browse: boolean) => { reads.push(`v5:${offset}:${browse}`); return v5(offset); } }),
    "@/lib/server/causeV2Ticker": strict("causeV2Ticker", { publicCauseV2TickerPage: async (ids: string[], deployment: { key: string }) => {
      reads.push(`strip:${deployment.key}:${ids}`); return { ok: true, page: { now: String(NOW), causes: [] } }; } }),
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
  for (const bad of ["", "?ids=", "?ids=v5-1", "?ids=1,1", "?ids=1&viewer=me", "?ids=1&at=x"]) assert.equal((await strip(bad)).status, 400, bad);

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
  const { publicCauseV2TickerPage } = appRequire({ globals: { process: { env: registry.env } }, stubs: {
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/causeV5Rollout": registry.causeV5Rollout, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true }, "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/server/publicAccountPhoto": strict("photos", {}), "@/lib/server/causeCampaignV2": strict("causeCampaignV2", {}),
    "@/lib/server/causeCampaignV5": strict("causeCampaignV5", { verifiedCauseV5: async () => ({ contractId: IDS.v5 }) }),
    "@/lib/server/stellar": strict("stellar", { ...registry.stellar, sc: { u64: (value: bigint) => value }, async readContract(contractId: string, method: string, args: bigint[]) {
      assert.equal(contractId, IDS.v5);
      return method === "clock" ? NOW : chain[String(args[0])];
    } }),
  } })<typeof import("../lib/server/causeV2Ticker.ts")>("@/lib/server/causeV2Ticker");
  const strip = await publicCauseV2TickerPage(Object.keys(chain), registry.causes.causeDeployment("v5"));
  assert.deepEqual(strip, { ok: true, page: { now: String(NOW), causes: [{ id: "1", recentDonors: [{ id: "1", amountStroops: "50000000", createdAt: String(NOW - 60n), display: { kind: "anonymous" } }] }] } },
    "paused, unlisted, ended, past its deadline, frozen or in another token: not on the strip");
  assert.deepEqual(asked, ["1"], "a cause that is not open is never read from the database");
  for (const secret of [HASH, DONOR, OWNER]) assert.ok(!JSON.stringify(strip).includes(secret));
});
