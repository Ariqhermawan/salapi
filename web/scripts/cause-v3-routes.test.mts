import test from "node:test";
import assert from "node:assert/strict";
import * as routeIds from "../lib/cause-deployment.ts";
import { readCauseV2SavedReceipt } from "../lib/cause-v2-donation-review.ts";
import { catalogBrowseDone, causeCatalogListing } from "../lib/cause-v2-catalog.ts";
import { homeListedCatalogs, readHomeListedCauses, readHomeRecentDonations, readPublicHomeCauses, type HomeCause } from "../lib/home-campaigns.ts";
import * as savedCauses from "../lib/saved-causes.ts";
import * as catalogFresh from "../lib/catalog-fresh.ts";
import { causeCopy } from "../lib/i18n/cause-v42.ts";
import { giveView } from "../lib/cause-v5-give-preview.ts";
import { optimizedMediaUrl } from "../lib/ui/optimized-media.ts";
import { appRequire } from "./app-require.ts";
import { controlsStub, noControls } from "./cause-deployments-stub.mts";
import { IDS, loadRegistry, pinnedRegistry, source, strict, type Registry } from "./usdc-registry-fixture.mts";

// DESIGN.md PR-05: the `v3-` route prefix and the cause-campaign-v3 API namespace. With the rollout off (Production
// today) v3 is addressable by link only, listed nowhere, and every v2 link, bare id and stored key keeps working.

function load<T>(name: string, stubs: Record<string, unknown>, env: Record<string, string | undefined> = {}): T {
  return appRequire({ stubs, globals: { process: { env } } })<T>(name);
}

test("route ids: a prefix names the deployment, a bare number is returned as { bare } for each caller [C18]", () => {
  assert.deepEqual(routeIds.parseCauseRouteId("v3-12"), { key: "v3", id: 12n });
  assert.deepEqual(routeIds.parseCauseRouteId("v2-12"), { key: "v2", id: 12n });
  assert.deepEqual(routeIds.parseCauseRouteId("v1-12"), { key: "v1", id: 12n });
  assert.deepEqual(routeIds.parseCauseRouteId("v4-12"), { key: "v4", id: 12n }, "K14 split claims");
  assert.deepEqual(routeIds.parseCauseRouteId("v5-12"), { key: "v5", id: 12n }, "Cause v5, withdraw anytime");
  assert.deepEqual(routeIds.parseCauseRouteId("12"), { bare: 12n });
  assert.deepEqual(routeIds.parseCauseRouteId("18446744073709551615"), { bare: 18446744073709551615n });
  for (const bad of ["0", "012", "v3-0", "v3-012", "v6-1", "V3-1", "v3-", "v3-18446744073709551616", "v3-1/2", " 1", "", 12, null])
    assert.equal(routeIds.parseCauseRouteId(bad), null, String(bad));
  assert.deepEqual(routeIds.causeV2RouteId("v3-12"), { key: "v3", id: "12", routeId: "v3-12" });
  assert.equal(routeIds.causeV2RouteId("12"), null, "a bare id is never a Cause v2-WASM route by itself");
  assert.equal(routeIds.causeV2RouteId("v1-12"), null);
  // Cause v5 has its own ABI: no Cause v2 page, link rule or action takes its id; only causeV5RouteId does.
  assert.equal(routeIds.causeV2RouteId("v5-12"), null);
  assert.equal(routeIds.causeActionRouteId("v5-12"), null);
  assert.deepEqual(routeIds.causeV5RouteId("v5-12"), { id: 12n, routeId: "v5-12" });
  for (const other of ["12", "v4-12", "v5-0", "v5-012", "v5-18446744073709551616", "", null]) assert.equal(routeIds.causeV5RouteId(other), null, String(other));
  assert.equal(routeIds.causeRouteId("v3", 12n), "v3-12");
  assert.equal(routeIds.causeApiNamespace("v3"), "cause-campaign-v3");
  assert.equal(routeIds.causeApiNamespace("v2"), "cause-campaign-v2");
  assert.equal(routeIds.causeApiNamespace("v4"), "cause-campaign-v4");
  // Link builders: a full id as given, a bare id as Cause v2 (what it always meant to them), malformed ids encoded.
  assert.equal(routeIds.causeV2LinkId("v3-4"), "v3-4");
  assert.equal(routeIds.causeV2LinkId("v5-4"), "v5-4");
  assert.equal(routeIds.causeV2LinkId("4"), "v2-4");
  assert.equal(routeIds.causeV2LinkId("v2-0 7"), "v2-0%207");
});

test("[C2] server actions: the full id, or a bare id as Cause v2 for one grace release; never current, never v3", () => {
  assert.equal(routeIds.CAUSE_ACTION_BARE_ID_GRACE, true, "this release accepts a bare id; the next sets it to false");
  assert.deepEqual(routeIds.causeActionRouteId("v3-5"), { key: "v3", id: "5", routeId: "v3-5" });
  assert.deepEqual(routeIds.causeActionRouteId("v2-5"), { key: "v2", id: "5", routeId: "v2-5" });
  assert.deepEqual(routeIds.causeActionRouteId("5"), { key: "v2", id: "5", routeId: "v2-5" });
  assert.equal(routeIds.causeActionRouteId("5", false), null, "after the grace release a bare id is refused");
  assert.deepEqual(routeIds.causeActionRouteId("v3-5", false), { key: "v3", id: "5", routeId: "v3-5" });
  for (const bad of ["v1-5", "x", "", "05", 5, null]) assert.equal(routeIds.causeActionRouteId(bad), null, String(bad));
});

test("[C2] browser keys: Cause v2 keeps its existing keys; v3 keys carry the route id", () => {
  assert.equal(routeIds.causeStorageId("v2-5"), "5");
  assert.equal(routeIds.causeStorageId("v3-5"), "v3-5");
  assert.throws(() => routeIds.causeStorageId("5"), /Invalid cause route id/);
  for (const screen of ["CauseV2ManageScreen", "CauseV2EditScreen", "CauseV2ActivityManageScreen"]) {
    const code = source(`../components/screens/${screen}.tsx`);
    assert.match(code, /const storageId = causeStorageId\(routeId\);/, screen);
    assert.doesNotMatch(code, /flashKey\(campaign\.id\)|setFlash\(campaign\.id|takeFlash\(initialCampaign\.id\)/, screen);
  }
  assert.match(source("../components/screens/CauseV2DetailScreen.tsx"), /causeId=\{causeStorageId\(routeId\)\}/);
  assert.match(source("../components/screens/CauseV2DonationScreen.tsx"), /campaignId: storageId, transactionHash: hash/);
});

test("[C2] a kept receipt shows only on its own cause: a v2-5 gift never shows on v3-5 (Donate keeps no Review since K2)", () => {
  const saved = JSON.stringify({ ownerId: "owner-1", routeId: "v2-5", handle: "rina_p", receipt: { ok: true }, anonymous: false });
  assert.equal(readCauseV2SavedReceipt(saved, { ownerId: "owner-1", routeId: "v2-5" })?.handle, "rina_p");
  assert.equal(readCauseV2SavedReceipt(saved, { ownerId: "owner-1", routeId: "v3-5" }), null, "v2-5's receipt on /donate/v3-5/success");
  assert.equal(readCauseV2SavedReceipt(saved, { ownerId: "owner-2", routeId: "v2-5" }), null, "another account");
  assert.equal(readCauseV2SavedReceipt(saved, { ownerId: null, routeId: "v2-5" }), null);
  // One Donate tap prepares and confirms: nothing of a prepared intent is kept in the browser any more.
  assert.doesNotMatch(source("../components/screens/CauseV2DonationScreen.tsx"), /cause-v2-donation-review\.|causeV2ReviewKey|readCauseV2Review\b/);
  // Prepare writes both, so every new Review is bound.
  assert.match(source("../app/cause-v2-actions.ts"), /intentId: intent\.id, campaignId: campaign\.id, routeId: route\.routeId, contractId, title: campaign\.title/);
});

function cookies(phase?: string) {
  return { async cookies() { return { get: (name: string) => name === "salapi_e2e_phase" && phase ? { value: phase } : undefined }; } };
}
function harness(env: Record<string, string | undefined>, phase?: string) {
  return load<typeof import("../lib/server/e2eHarness.ts")>("@/lib/server/e2eHarness", { "next/headers": cookies(phase) }, env);
}

test("[C21] the harness: a v3 twin and a phase cookie, on dev and CI servers only", async () => {
  const off = harness({ NODE_ENV: "production" }, "default");
  assert.equal(await off.harnessRolloutPhase(), null, "production ignores the cookie");
  assert.equal(off.causeV2HarnessDetail("v3-90001"), null);
  assert.equal(off.causeV2HarnessCatalogPage("v3", "default"), null);
  const ci = harness({ NODE_ENV: "production", SALAPI_E2E_HARNESS: "1" }, "default");
  assert.equal(await ci.harnessRolloutPhase(), "default");
  assert.equal(await harness({ SALAPI_E2E_HARNESS: "1" }, "preview").harnessRolloutPhase(), null, "only `default` is honoured");
  assert.equal(await harness({ SALAPI_E2E_HARNESS: "1" }).harnessRolloutPhase(), null);
  const v2 = ci.causeV2HarnessDetail("v2-90001"), v3 = ci.causeV2HarnessDetail("v3-90001");
  assert.equal(v2?.campaign.config.token, IDS.xlmSac);
  assert.equal(v3?.campaign.config.token, IDS.usdcSac);
  assert.equal(v3?.routeId, "v3-90001");
  assert.notEqual(v2?.contractId, v3?.contractId);
  for (const contractId of [v2?.contractId, v3?.contractId]) assert.ok(!Object.values(IDS).includes(contractId as never), "fixture ids pin nothing");
  for (const other of ["90001", "v1-90001", "v2-90002"]) assert.equal(ci.causeV2HarnessDetail(other), null, other);
  // Catalog pages only while a spec sets the cookie.
  assert.equal(ci.causeV2HarnessCatalogPage("v3", null), null);
  assert.equal(ci.causeV2HarnessCatalogPage("v3", "default")?.causes[0]?.id, "90001");
});

type Reads = Array<{ reader: string; key: string | null; id?: unknown }>;
function publicRoutes(registry: Registry, harnessModule: Record<string, unknown> = { harnessRolloutPhase: async () => null, causeV2HarnessCatalogPage: () => null },
  catalog?: () => Promise<unknown>, controls = noControls) {
  const reads: Reads = [];
  const reader = (name: string, answer: unknown) => async (...args: unknown[]) => {
    // The deployment is passed on its own, or inside the detail options ({ allowUnlisted, deployment }).
    const named = args.map(arg => arg && typeof arg === "object" && "deployment" in (arg as object) ? (arg as { deployment: unknown }).deployment : arg);
    const deployment = named.find(arg => arg && typeof arg === "object" && "key" in (arg as object)) as { key: string } | undefined;
    reads.push({ reader: name, key: deployment?.key ?? null, id: typeof args[0] === "string" ? args[0] : undefined });
    return answer;
  };
  const page = { contractId: "C", now: "1", nextOffset: null, causes: [{ id: "1" }] };
  const api = load<typeof import("../lib/server/causePublicRoutes.ts")>("@/lib/server/causePublicRoutes", {
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", {
      publicCauseV2Catalog: catalog ?? reader("catalog", { ok: true, page }), publicCauseV2Detail: reader("detail", { ok: true, contractId: "C", campaign: {} }),
      publicCauseV2FeaturedDisaster: reader("featured", { ok: true, featured: null }), publicCauseV2Metadata: reader("metadata", { ok: false, error: "x" }),
      publicCauseV2Proof: reader("proof", { ok: false, error: "x" }), publicCauseV2ProofImage: reader("image", { ok: false, error: "x" }),
    }),
    "@/lib/server/causeV2Ticker": { publicCauseV2TickerPage: reader("ticker", { ok: true, page: { now: "1", causes: [] } }) },
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/e2eHarness": harnessModule, "@/lib/server/usdcRollout": registry.rollout, "@/lib/server/causeControls": controls,
    "@/lib/server/publicCatalogSnapshot": { publicCatalogSnapshot: (_key: string[], read: () => unknown) => Object.assign(read, { fresh: read }) },
  }, registry.env);
  return { api, reads };
}
const get = (path: string) => new Request(`https://salapi.app${path}`);

test("[C8] public API with the rollout off: v3 answers unlisted and empty without a Testnet read; v2 is unchanged", async () => {
  const registry = pinnedRegistry();
  const { api, reads } = publicRoutes(registry);
  const v3 = await api.causeCatalogGET(get("/api/public/cause-campaign-v3/catalog?offset=0&scope=browse"), "v3");
  assert.equal(v3.status, 200);
  assert.deepEqual(await v3.json(), { ok: true, page: { contractId: registry.causes.requireCauseDeployment("v3").contractId, now: "0",
    nextOffset: null, causes: [] }, role: "current", listed: false });
  assert.equal(v3.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20", "the same for every visitor");
  const v2 = await api.causeCatalogGET(get("/api/public/cause-campaign-v2/catalog?offset=0"), "v2");
  const body = await v2.json() as Record<string, unknown>;
  assert.deepEqual(body, { ok: true, page: { contractId: "C", now: "1", nextOffset: null, causes: [{ id: "1" }] }, role: "current", listed: true },
    "the v2 page is today's page plus its role and listing");
  // The listed surfaces stay empty for v3; nothing is read for them.
  assert.deepEqual(await (await api.causeFeaturedDisasterGET(get("/x"), "v3")).json(), { ok: true, featured: null });
  assert.deepEqual(await (await api.causeRecentDonationsGET(get("/x?ids=1,2"), "v3")).json(), { ok: true, page: { deployment: "v3", now: "0", causes: [] } });
  assert.deepEqual(reads.map(read => `${read.reader}:${read.key}`), ["catalog:v2"]);
  // Addressable by link: a v3 cause, its proof and its metadata read the v3 deployment.
  await api.causeDetailGET(get("/api/public/cause-campaign-v3/7"), "7", "v3");
  await api.causeProofGET(get("/api/public/cause-campaign-v3/7/proof/0"), "7", "0", "v3");
  await api.causeProofImageGET("7", "0", "v3");
  await api.causeMetadataGET("00000000-0000-4000-8000-000000000001", "v3");
  assert.deepEqual(reads.slice(1).map(read => `${read.reader}:${read.key}`), ["detail:v3", "proof:v3", "image:v3", "metadata:v3"]);
  // The same in `preview`: lists depend on the phase only, never on who asks.
  registry.env.SALAPI_USDC_ROLLOUT = "preview";
  registry.env.SALAPI_USDC_ROLLOUT_OWNERS = "11111111-1111-4111-8111-111111111111";
  assert.equal((await (await api.causeCatalogGET(get("/x"), "v3")).json() as { listed: boolean }).listed, false);
});

test("a cause's own answer says an admin holds it, and nothing when that could not be read; every catalog page goes through the controls", async () => {
  const registry = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }), { contractId } = registry.causes.requireCauseDeployment("v3");
  const held = async (controls: Parameters<typeof controlsStub>[0]) => {
    const answer = await publicRoutes(registry, undefined, undefined, controlsStub(controls)).api.causeDetailGET(get("/api/public/cause-campaign-v3/7"), "7", "v3");
    return [answer.status, (await answer.json() as { held?: boolean }).held];
  };
  assert.deepEqual([await held([[`${contractId}:7`, "hold"]]), await held([[`${contractId}:7`, "hide"], [`${contractId}:8`, "hold"]]), await held(null)], [[200, true], [200, undefined], [200, undefined]]);
  const browsed: boolean[] = [], short = { ok: true, page: { contractId: "C", now: "1", nextOffset: null, causes: [] }, partial: true };
  const { api } = publicRoutes(registry, undefined, undefined, { ...noControls, listedPage: async (_read: Promise<unknown>, browse?: boolean) => { browsed.push(browse!); return short; } });
  for (const query of ["?offset=0&scope=browse", "?offset=0"]) {
    const answer = await api.causeCatalogGET(get(`/api/public/cause-campaign-v3/catalog${query}`), "v3");
    assert.deepEqual([(await answer.json() as typeof short).page, answer.headers.get("Vercel-CDN-Cache-Control")], [short.page, null], "a short page is not kept at the edge");
  }
  assert.deepEqual(browsed, [true, false]);
});

test("/causes draws the USDC list in its HTML: only as the main list, whole, and never waiting on a slow read", async () => {
  const { api, reads } = publicRoutes(pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }));
  const first = await api.firstCausesList();
  assert.deepEqual(Array.from(first ?? [], set => [set.source, set.listing.role, set.listing.listed, set.now, set.causes.length]),
    [["v3", "current", true, "1", 1], ["v4", "current", true, "1", 1]]);
  assert.deepEqual(reads.map(read => `${read.reader}:${read.key}`), ["catalog:v3", "catalog:v4"], "the API's own snapshots");
  // The rollout off: the earlier causes are the main list, which the screen reads itself. Nothing is read here.
  const off = publicRoutes(pinnedRegistry());
  assert.equal(await off.api.firstCausesList(), null);
  assert.deepEqual(off.reads, []);
  // A failed read, a list with more pages, or a read slower than the wait leaves the screen to its own read.
  for (const answer of [async () => ({ ok: false, error: "x" }), async () => { throw new Error("x"); },
    async () => ({ ok: true, page: { contractId: "C", now: "1", nextOffset: "20", causes: [] } }), () => new Promise(() => {})])
    assert.equal(await publicRoutes(pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }), undefined, answer).api.firstCausesList(), null);
});

test("Home draws the same list's open causes in its HTML, as its own read would, and nothing it cannot verify", async () => {
  const row = (id: string, fields: Record<string, unknown> = {}) => ({ id, title: `Cause ${id}`, category: "Education", coverSrc: null, createdAt: id,
    fundingDeadline: "900", goal: "100", total: "5", netTotal: "5", recentDonorCount: null, donorCount: 2, state: "Funding", paused: false, summary: "Never sent to Home", ...fields });
  const answer = (causes: unknown[]) => async (_offset: number, _browse: boolean, deployment: { key: string }) =>
    ({ ok: true, page: { contractId: "C", now: "500", nextOffset: null, causes: deployment.key === "v3" ? causes : [row("7")] } });
  const home = (causes: unknown[]) => publicRoutes(pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }), undefined, answer(causes) as never).api.firstHomeCauses();
  const first = await home([row("3"), row("9"), row("4", { state: "Released" }), row("5", { paused: true }), row("6", { fundingDeadline: "500" })]);
  assert.equal(first?.now, "500");
  assert.deepEqual([...first!.causes].map(cause => cause.id), ["v3-9", "v4-7", "v3-3"], "open causes only, newest first, each with its own prefix");
  assert.equal("summary" in first!.causes[0], false, "only the fields Home draws are sent");
  // A row that is not a cause refuses the whole list, and Home reads it itself.
  assert.equal(await home([row("3"), row("9", { goal: "0" })]), null);
  // With the rollout off the USDC list is not the main one.
  assert.equal(await publicRoutes(pinnedRegistry()).api.firstHomeCauses(), null);
});

for (const [path, file, screen, reader] of [["/causes", "@/app/causes/page", "@/components/screens/CauseV1CausesScreen", "firstCausesList"],
  ["Home", "@/app/app/page", "@/app/page", "firstHomeCauses"]] as const)
test(`${path}: its HTML carries the list for a guest who opens the address, never for a signed-in person or a tab tap`, async () => {
  const LIST = [{ source: "v3" }];
  const page = load<{ default: () => Promise<{ props: { first: unknown } }> }>(file, {
    "next/headers": { headers: async () => new Headers(request) }, [screen]: { default: () => null },
    "@/lib/server/causePublicRoutes": { [reader]: async () => LIST }, "@/lib/server/homeFirstReads": { homeFirstReads: () => null } }, { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" });
  let request: Record<string, string> = {};
  for (const [headers, first] of [
    [{ accept: "text/html,application/xhtml+xml" }, LIST],
    [{ accept: "text/html", cookie: "salapi_locale=id" }, LIST],
    [{ accept: "text/html", cookie: "sb-x-auth-token=1" }, null],
    [{ accept: "*/*", rsc: "1" }, null],
    [{}, null],
  ] as const) {
    request = headers;
    assert.equal((await page.default()).props.first, first, JSON.stringify(headers));
  }
});

test("[C8] public API in `default`: v3 is the main list and Cause v1/v2 are the earlier causes; unpinned answers 404", async () => {
  const registry = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } });
  const { api, reads } = publicRoutes(registry);
  const v3 = await (await api.causeCatalogGET(get("/x"), "v3")).json() as Record<string, unknown>;
  const v2 = await (await api.causeCatalogGET(get("/x"), "v2")).json() as Record<string, unknown>;
  assert.deepEqual([v3.role, v3.listed, v2.role, v2.listed], ["current", true, "archive", true]);
  assert.deepEqual(reads.map(read => `${read.reader}:${read.key}`), ["catalog:v3", "catalog:v2"]);
  await api.causeRecentDonationsGET(get("/x?ids=4"), "v3");
  assert.equal(reads.at(-1)?.key, "v3");
  // Before PR-06 (no USDC id pinned) the v3 namespace does not exist.
  const unpinned = publicRoutes(loadRegistry());
  for (const response of [await unpinned.api.causeCatalogGET(get("/x"), "v3"), await unpinned.api.causeDetailGET(get("/x"), "7", "v3"),
    await unpinned.api.causeMetadataGET("x", "v3"), await unpinned.api.causeFeaturedDisasterGET(get("/x"), "v3")])
    assert.equal(response.status, 404);
  assert.deepEqual(unpinned.reads, []);
});

test("a tab that just donated reads the catalog past both warm copies; a malformed `fresh` is refused (owner decision 4)", async () => {
  const registry = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } });
  const { api, reads } = publicRoutes(registry);
  const warm = await api.causeCatalogGET(get("/api/public/cause-campaign-v3/catalog?offset=0&scope=browse"), "v3");
  assert.equal(warm.headers.get("Vercel-CDN-Cache-Control"), "max-age=60, stale-while-revalidate=86400");
  const fresh = await api.causeCatalogGET(get("/api/public/cause-campaign-v3/catalog?offset=0&scope=browse&fresh=0a1b2c3d"), "v3");
  assert.equal(fresh.status, 200);
  assert.deepEqual((await fresh.json() as { page: unknown }).page, { contractId: "C", now: "1", nextOffset: null, causes: [{ id: "1" }] });
  assert.equal(fresh.headers.get("Vercel-CDN-Cache-Control"), null, "never kept at the edge");
  assert.equal(fresh.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(reads.map(read => `${read.reader}:${read.key}`), ["catalog:v3", "catalog:v3"]);
  for (const bad of ["fresh=", "fresh=0A1B2C3D", "fresh=0a1b2c3", "fresh=0a1b2c3d4", "fresh=0a1b2c3d&fresh=0a1b2c3d", "fresh=zzzzzzzz"]) {
    const answer = await api.causeCatalogGET(get(`/api/public/cause-campaign-v3/catalog?offset=0&${bad}`), "v3");
    assert.equal(answer.status, 400, bad);
  }
  assert.equal(reads.length, 2, "a refused cursor reads nothing");
  // The fresh read skips the shared snapshot too, not only the edge's copy.
  assert.match(source("../lib/server/causePublicRoutes.ts"),
    /if \(fresh !== null\) \{\s*const result = await catalogSnapshot\(deployment!\)\.fresh\(offset, scope === "browse"\);/);
});

test("the mark: the first 8 hex of the confirmed gift's hash, for 15 minutes in this tab; Causes and Home add it (owner decision 4)", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  const at = 1_800_000_000_000;
  assert.equal(catalogFresh.catalogFreshQuery(storage, at), "", "no gift, no mark");
  catalogFresh.markCatalogFresh(storage, "nothex", at);
  assert.equal(catalogFresh.catalogFreshQuery(storage, at), "", "only a transaction hash marks");
  catalogFresh.markCatalogFresh(storage, `0a1b2c3d${"e".repeat(56)}`, at);
  assert.equal(catalogFresh.catalogFreshQuery(storage, at), "&fresh=0a1b2c3d");
  assert.equal(catalogFresh.catalogFreshQuery(storage, at + catalogFresh.CATALOG_FRESH_MS - 1), "&fresh=0a1b2c3d");
  assert.equal(catalogFresh.catalogFreshQuery(storage, at + catalogFresh.CATALOG_FRESH_MS), "", "fifteen minutes later the warm copy is new enough");
  assert.equal(catalogFresh.catalogFreshQuery(storage, at - 1), "", "a mark from the future is ignored");
  store.set(catalogFresh.CATALOG_FRESH_KEY, JSON.stringify({ tag: "0a1b2c3d&x=1", at }));
  assert.equal(catalogFresh.catalogFreshQuery(storage, at), "", "only the 8 hex ever reach a URL");
  store.set(catalogFresh.CATALOG_FRESH_KEY, "{");
  assert.equal(catalogFresh.catalogFreshQuery(storage, at), "");
  assert.equal(catalogFresh.catalogFreshQuery(null, at), "", "no storage (the server)");
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  catalogFresh.markCatalogFresh(blocked, `0a1b2c3d${"e".repeat(56)}`, at);
  assert.equal(catalogFresh.catalogFreshQuery(blocked, at), "");
  // Success marks it when it reads the confirmed receipt; both catalog readers add it to the very URL they ask.
  assert.match(source("../lib/cause-v2-just-donated.ts"), /markCatalogFresh\(storage, transactionHash, at\.getTime\(\)\);\s*try \{/);
  for (const reader of ["../lib/home-campaigns.ts", "../components/screens/CauseV1CausesScreen.tsx"])
    assert.match(source(reader), /catalogPageBody\(`\/api\/public\/\$\{causeApiNamespace\(key\)\}\/catalog\?offset=\$\{offset\}&scope=browse`, signal\)/, reader);
  assert.match(source("../lib/catalog-fresh.ts"), /fetch\(address \+ fresh, \{/);
});

test("[C21] the phase cookie lists the harness causes from the server's own rules, before the pin check", async () => {
  const ci = harness({ SALAPI_E2E_HARNESS: "1" }, "default");
  const { api, reads } = publicRoutes(loadRegistry(), ci as unknown as Record<string, unknown>);
  const v3 = await api.causeCatalogGET(get("/x"), "v3");
  const body = await v3.json() as { role: string; listed: boolean; page: { causes: Array<{ id: string }> } };
  assert.deepEqual([body.role, body.listed, body.page.causes.map(cause => cause.id)], ["current", true, ["90001"]]);
  assert.equal(v3.headers.get("Vercel-CDN-Cache-Control"), null, "a harness answer is never kept at the edge");
  const v2 = await (await api.causeCatalogGET(get("/x"), "v2")).json() as { role: string };
  assert.equal(v2.role, "archive");
  assert.deepEqual(reads, [], "no Testnet or database read");
  // Without the cookie the v3 harness page is not offered.
  const quiet = publicRoutes(loadRegistry(), harness({ SALAPI_E2E_HARNESS: "1" }) as unknown as Record<string, unknown>);
  assert.equal((await quiet.api.causeCatalogGET(get("/x"), "v3")).status, 404);
});

type SharePreview = { title: string; description: string; openGraph: { title: string; images: Array<{ url: string }> }; twitter: { images: Array<{ url: string }> } };
const GUIUAN = "Tarps, rice and water for 60 storm-hit families in Guiuan";
const COVER = "https://media.example.test/storage/v1/object/public/causes/cover.jpg";
function causePage(registry: Registry, env: Record<string, string | undefined> = {}, phase?: string, viewer: string | null = null, locale?: string,
  published?: { coverSrc: string; story: string }) {
  const reads: Array<{ key: string; id: string }> = [];
  const navigation = { redirect(path: string): never { throw new Error(`redirect ${path}`); }, notFound(): never { throw new Error("not found"); } };
  const Detail = () => null;
  const page = load<typeof import("../app/cause/[id]/page.tsx")>("@/app/cause/[id]/page", {
    "next/navigation": navigation,
    "@/app/cause/_lib/cause-v5-detail": { default: "CauseV5Detail", causeV5Card: async (id: string) => id === "v5-5" ? { title: "Cause five", description: "Five", cover: COVER } : null },
    "next/headers": { async cookies() { return { get: (name: string) => {
      const value = ({ salapi_locale: locale, salapi_e2e_phase: phase } as Record<string, string | undefined>)[name];
      return value ? { value } : undefined;
    } }; } },
    "@/lib/server/causeCampaignV1": strict("v1", {}),
    "@/lib/server/causeCampaignV2": {
      async publicCauseV2Detail(id: string, options: { deployment: { key: string; contractId: string; tokenSac: string } }) {
        reads.push({ key: options.deployment.key, id });
        return { ok: true, contractId: options.deployment.contractId, campaign: { id, title: id === "6" ? GUIUAN : `Cause ${id}`, config: { token: options.deployment.tokenSac } } };
      },
      async publicCauseV2Display() { return published; },
    },
    "@/lib/ui/optimized-media": { isOptimizableMedia: (src: string) => src.startsWith("https://media.example.test/") },
    "@/lib/server/marketPrices": { async getMarketPrices() { return { status: "unavailable" }; } },
    "@/lib/server/causeV2Activity": { publicCauseV2Activity: async () => ({}) }, "@/lib/server/causeV2Reviews": { publicCauseV2Reviews: async () => ({}) },
    "@/lib/server/causeDeployments": registry.causes,
    "@/lib/server/usdcRollout": registry.rollout, "@/lib/server/userWallet": { currentUserId: async () => viewer },
    "@/components/cause/CauseScreens": { CauseV2DetailScreen: Detail },
  }, env);
  const open = (id: string, query: Record<string, string> = {}) =>
    page.default({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) }) as Promise<{ type: unknown; props: Record<string, unknown> }>;
  // The parent's resolved share images (app/opengraph-image.png, app/twitter-image.png) stay on the cause's preview.
  const parent = Promise.resolve({ openGraph: { images: [{ url: "/opengraph-image.png" }] }, twitter: { images: [{ url: "/twitter-image.png" }] } });
  return { open, reads, Detail, metadata: (id: string) => page.generateMetadata({ params: Promise.resolve({ id }) }, parent as never) };
}

test("[C18] `/cause/<n>` stays a D4 campaign redirect; `v2-N` reads Cause v2 and `v3-N` the USDC deployment", async () => {
  const app = causePage(pinnedRegistry());
  await assert.rejects(app.open("6"), /redirect \/campaigns\?id=6$/);
  assert.deepEqual(app.reads, [], "a bare id never reads a Cause v2 contract");
  const v2 = await app.open("v2-5");
  assert.equal(v2.type, app.Detail);
  assert.equal(v2.props.routeId, "v2-5");
  assert.equal(v2.props.contractId, IDS.v2);
  const v3 = await app.open("v3-5", { tab: "proof" });
  assert.equal(v3.props.routeId, "v3-5");
  assert.equal(v3.props.contractId, pinnedRegistry().causes.requireCauseDeployment("v3").contractId, "addressable by link");
  // The request cache is keyed by the full id: v2-5 and v3-5 are two reads, never one.
  assert.deepEqual(app.reads, [{ key: "v2", id: "5" }, { key: "v3", id: "5" }]);
  await assert.rejects(app.open("v2-5", { donate: "1" }), /redirect \/donate\/v2-5$/);
  await assert.rejects(app.open("v3-5", { donate: "1" }), /redirect \/donate\/v3-5$/);
  // Cause v5 answers for itself (scripts/cause-v5-gift.test.mts): nothing of the earlier causes is read for it.
  const v5 = await app.open("v5-5", { donate: "1" }) as unknown as { type: string; props: Record<string, unknown> };
  assert.deepEqual([v5.type, { ...v5.props }, app.reads.length], ["CauseV5Detail", { id: "v5-5", donate: true }, 2]);
  const card = JSON.parse(JSON.stringify(await app.metadata("v5-5"))) as { title: string; openGraph: { title: string; description: string; images: Array<{ alt: string }> } };
  assert.deepEqual([card.title, card.openGraph.title, card.openGraph.description, card.openGraph.images[0].alt], ["Cause five · Salapi", "Cause five · Salapi", "Five", "Cause five"]);
  assert.deepEqual(JSON.parse(JSON.stringify(await app.metadata("v5-6"))), {});
  for (const bad of ["v3-0", "v3-05", "v6-5"]) await assert.rejects(app.open(bad), /not found/, bad);
  const plain = { type: "website", siteName: "Salapi", title: "Cause 5 · Salapi", images: [{ url: "/opengraph-image.png" }] };
  assert.deepEqual(JSON.parse(JSON.stringify(await app.metadata("v3-5"))), { title: "Cause 5 · Salapi", openGraph: plain,
    twitter: { card: "summary_large_image", title: "Cause 5 · Salapi", images: [{ url: "/twitter-image.png" }] } });
  // With a verified publication the preview shows the cause's own photo, small enough for a chat, and a cause without a
  // summary is introduced by its story; the logo above is only for a cause whose photo could not be verified.
  const photo = await causePage(pinnedRegistry(), {}, undefined, null, undefined, { coverSrc: COVER, story: "First paragraph.\n\nSecond." })
    .metadata("v3-5") as SharePreview;
  assert.equal(photo.description, "First paragraph.");
  for (const card of [photo.openGraph, photo.twitter]) assert.deepEqual(JSON.parse(JSON.stringify(card.images)), [{ url: optimizedMediaUrl(COVER, 1080), alt: "Cause 5" }]);
  // An illustrated disaster (lib/disaster-showcase.ts) names its illustration in the tab and share preview, as its page
  // does, in the viewer's language and with its own cover; the chain title never shows.
  const haze = await app.metadata("v3-6") as SharePreview;
  assert.match(haze.openGraph.images[0].url, /^\/disasters\/karhutla-kalbar-2026\//);
  assert.equal(haze.twitter.images[0].url, haze.openGraph.images[0].url);
  assert.equal(haze.title, "Masks and clean water for families in the West Kalimantan haze · Salapi");
  assert.equal(haze.openGraph.title, haze.title);
  assert.match(haze.description, /West Kalimantan/);
  const id = await causePage(pinnedRegistry(), {}, undefined, null, "id").metadata("v3-6") as { title: string };
  assert.equal(id.title, "Masker dan air bersih untuk keluarga di tengah kabut asap Kalimantan Barat · Salapi");
  assert.equal((await app.metadata("v2-6") as { title: string }).title, `${GUIUAN} · Salapi`, "another deployment's #6 is not the showcase");
});

test("[C21] an unpinned v3 route is not found, except the harness twin on dev and CI servers", async () => {
  const unpinned = causePage(loadRegistry());
  await assert.rejects(unpinned.open("v3-5"), /not found/);
  assert.deepEqual(unpinned.reads, []);
  const ci = causePage(loadRegistry(), { SALAPI_E2E_HARNESS: "1" });
  const twin = await ci.open("v3-90001");
  assert.equal(twin.props.routeId, "v3-90001");
  assert.equal((twin.props.campaign as { config: { token: string } }).config.token, IDS.usdcSac);
  assert.deepEqual(ci.reads, [], "the harness answers before the pin check, with no Testnet read");
});

test("[C17] the Cause v2 page closes Donate for the XLM deployment in `default` only; v3 keeps it", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const cases: Array<[string, Registry, Record<string, string>, string | undefined, boolean]> = [
    ["off", pinnedRegistry(), {}, undefined, false],
    ["preview owner", pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: owner } }), {}, undefined, false],
    ["default", pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }), {}, undefined, true],
    // The dev/CI harness cookie drives the flip in E2E [C21]; production ignores it.
    ["harness cookie", pinnedRegistry(), { SALAPI_E2E_HARNESS: "1" }, "default", true],
    ["cookie in production", pinnedRegistry(), { NODE_ENV: "production" }, "default", false],
  ];
  for (const [label, registry, env, phase, closed] of cases) {
    const app = causePage(registry, env, phase);
    assert.equal((await app.open("v2-5")).props.donationsClosed, closed, `${label}: v2`);
    assert.equal((await app.open("v3-5")).props.donationsClosed, false, `${label}: v3 keeps Donate`);
  }
  // The rule is the donate route's (#212): it never reads a session, so one answer serves every viewer.
  const rule = load<typeof import("../lib/server/legacyCauseV2.ts")>("@/lib/server/legacyCauseV2",
    { "@/lib/server/causeDeployments": pinnedRegistry().causes });
  const { causes } = pinnedRegistry();
  assert.equal(rule.causeV2DonationsClosed(causes.causeDeployment("v2"), "default"), true);
  assert.equal(rule.causeV2DonationsClosed(causes.causeDeployment("v3"), "default"), false);
  assert.equal(rule.causeV2DonationsClosed(causes.causeDeployment("v1"), "off"), false, "only `default` closes, whatever the role");
  assert.equal(rule.causeV2DonationsClosed(null, "default"), false);
  for (const phase of ["off", "preview"] as const) assert.equal(rule.causeV2DonationsClosed(causes.causeDeployment("v2"), phase), false, phase);
  // The feedback and report sub-routes (CauseV2DetailRoute) answer the same, through the same registry.
  for (const [label, registry, env, phase, closed] of cases) {
    const route = detailRoute(registry, env, phase);
    assert.equal((await route.open("v2-5")).props.donationsClosed, closed, `${label}: v2 sub-route`);
    assert.equal((await route.open("v3-5")).props.donationsClosed, false, `${label}: v3 sub-route`);
  }
});

test("a viewer on USDC sees an XLM cause in dollars only; an XLM viewer and every v3 cause keep their display", async () => {
  // Owner decision (7 Dec 2026): `dollarsOnly` follows usdcForUser for the viewer, never for an XLM viewer or a USDC cause.
  const owner = "11111111-1111-4111-8111-111111111111";
  const preview = () => pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: owner } });
  const cases: Array<[string, Registry, Record<string, string>, string | undefined, string | null, boolean]> = [
    ["off", pinnedRegistry(), {}, undefined, owner, false],
    ["preview owner", preview(), {}, undefined, owner, true],
    ["preview, not an owner", preview(), {}, undefined, "22222222-2222-4222-8222-222222222222", false],
    ["preview guest", preview(), {}, undefined, null, false],
    ["default guest", pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }), {}, undefined, null, true],
    ["harness cookie", pinnedRegistry(), { SALAPI_E2E_HARNESS: "1" }, "default", null, true],
  ];
  for (const [label, registry, env, phase, viewer, dollars] of cases) {
    const app = causePage(registry, env, phase, viewer);
    assert.equal((await app.open("v2-5")).props.dollarsOnly, dollars, `${label}: v2 page`);
    assert.equal((await app.open("v3-5")).props.dollarsOnly, false, `${label}: v3 page is exact USDC`);
    const route = detailRoute(registry, env, phase, viewer);
    assert.equal((await route.open("v2-5")).props.dollarsOnly, dollars, `${label}: v2 sub-route`);
    assert.equal((await route.open("v3-5")).props.dollarsOnly, false, `${label}: v3 sub-route`);
  }
});

/** components/screens/CauseV2DetailRoute.tsx (the feedback and report sub-routes) over the registry, as causePage. */
function detailRoute(registry: Registry, env: Record<string, string | undefined> = {}, phase?: string, viewer: string | null = null) {
  const Detail = () => null;
  const route = load<typeof import("../components/screens/CauseV2DetailRoute.tsx")>("@/components/screens/CauseV2DetailRoute", {
    "next/headers": cookies(phase), "next/navigation": { notFound(): never { throw new Error("not found"); } },
    "@/lib/server/causeCampaignV2": {
      async publicCauseV2Detail(id: string, options: { deployment: { contractId: string; tokenSac: string } }) {
        return { ok: true, contractId: options.deployment.contractId, campaign: { id, title: `Cause ${id}`, config: { token: options.deployment.tokenSac } } };
      },
      async publicCauseV2Display() { return undefined; },
    },
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/usdcRollout": registry.rollout,
    "@/lib/server/userWallet": { currentUserId: async () => viewer },
    "@/lib/server/marketPrices": { async getMarketPrices() { return { status: "unavailable" }; } },
    "@/lib/server/causeV2Activity": { publicCauseV2Activity: async () => ({}) }, "@/lib/server/causeV2Reviews": { publicCauseV2Reviews: async () => ({}) },
    "@/components/cause/CauseScreens": { CauseV2DetailScreen: Detail },
  }, env);
  return { open: (routeId: string) => route.default({ routeId }) as Promise<{ type: unknown; props: Record<string, unknown> }> };
}

test("a cause that could not be read says so, with a way to try again, on every page of it; one that does not exist stays not found", async () => {
  const registry = pinnedRegistry();
  const open = async (unread: boolean) => {
    const answer = async () => ({ ok: false, error: "", ...(unread ? { unread } : {}) });
    const app = appRequire({ globals: { process: { env: {} } }, stubs: {
      "next/navigation": { notFound(): never { throw new Error("not found"); } }, "next/headers": cookies(),
      "@/lib/server/causeCampaignV1": { publicCauseV1PublishedDetail: answer }, "@/lib/server/causeCampaignV2": { publicCauseV2Detail: answer },
      "@/lib/server/causeDeployments": registry.causes, "@/lib/server/marketPrices": { async getMarketPrices() { return { status: "unavailable" }; } },
      "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: false, code: "unavailable" }) }, "@/app/actions": { readAccountBalances: async () => null },
      "@/app/cause-v1-actions": { causeV1SignedInState: async () => null },
      "@/app/manage/_lib/organizer-server": { requireOrganizerSession: async () => ({ ok: true }) },
    } });
    type Page = { default(props: Record<string, unknown>): Promise<{ type: { name: string } }> };
    const route = (id: string) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });
    const page = (path: string, props: Record<string, unknown>) => app<Page>(path).default(props).then(drawn => drawn.type.name, (error: Error) => error.message);
    return Promise.all([page("@/app/cause/[id]/page", route("v3-5")), page("@/app/cause/[id]/page", route("v1-5")),
      page("@/components/screens/CauseV2DetailRoute", { routeId: "v3-5" }), page("@/components/screens/CauseV2DonationRoute", { routeId: "v3-5", step: "amount" }),
      page("@/components/screens/CauseV1DonationRoute", { id: "v1-5", step: "success" }), page("@/app/manage/[id]/[[...parts]]/page", route("v3-5"))]);
  };
  assert.deepEqual(await open(true), [...Array(5).fill("CauseUnread"), "CauseV5Unreadable"]);
  assert.deepEqual(await open(false), Array(6).fill("not found"));

  // What it says, in the four languages, and that "Try again" reads the page again.
  const screen = source("../components/CauseMissing.tsx");
  assert.match(screen, /testId="cause-unread"[^]*onClick=\{\(\) => startReading\(\(\) => router\.refresh\(\)\)\}/);
  for (const phrase of ["This cause can't be loaded right now", "Try again in a moment.", "Try again"] as const) {
    assert.ok(screen.includes(`t("${phrase}")`), phrase);
    const said = (["en", "tl", "id", "vi"] as const).map(locale => causeCopy(locale)(phrase));
    assert.deepEqual([said[0], new Set(said).size], [phrase, 4]);
  }
});

const now = 2_000_000;
const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
function homeCause(id: string, createdAt: number): HomeCause {
  return { id, title: `Cause ${id}`, category: "Medical", coverSrc: null, createdAt: String(createdAt), fundingDeadline: String(now + 86_400),
    goal: "100000000", total: "1000000", netTotal: "1000000", recentDonorCount: 0 };
}
async function withFetch<T>(answer: (url: string) => Response | Promise<Response>, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => answer(String(input))) as typeof fetch;
  try { return await run(); } finally { globalThis.fetch = original; }
}
const V3_CATALOG = "/api/public/cause-campaign-v3/catalog?offset=0&scope=browse";
/** The other two USDC catalogs, v4 (K14) and v5, are read beside v3's; they hold no cause in these fixtures, and v5, which
 *  has its own switch, is not listed (scripts/cause-v5-home-causes.test.mts has it listed). */
const V4_CATALOG = "/api/public/cause-campaign-v4/catalog?offset=0&scope=browse";
const V5_CATALOG = "/api/public/cause-campaign-v5/catalog?offset=0&scope=browse";
const USDC_CATALOGS = [V3_CATALOG, V4_CATALOG, V5_CATALOG];
const usdcEmpty = (listed: boolean) => Response.json({ ok: true, role: "current", listed, page: { contractId, now: "0", nextOffset: null, causes: [] } });

test("Causes browse stops an archive at its first empty page; the main list always follows its cursor", () => {
  const archive = { role: "archive", listed: true } as const;
  const current = { role: "current", listed: true } as const;
  // Production on 7 Dec: Cause v2 (archive) answered 20, 5, 0 (next 60), 0 (end). The empty page at 40 is the last read.
  assert.equal(catalogBrowseDone({ causes: [] }, "60", archive), true);
  assert.equal(catalogBrowseDone({ causes: [{}] }, "40", archive), false);
  assert.equal(catalogBrowseDone({ causes: [{}] }, null, archive), true);
  // The main list keeps paging past a page whose causes are all hidden.
  assert.equal(catalogBrowseDone({ causes: [] }, "60", current), false);
  assert.equal(catalogBrowseDone({ causes: [] }, null, current), true);
});

test("Home in `default` asks only the USDC catalog, on the Causes page's own browse URL, and keeps its open causes", async () => {
  const seen: string[] = [];
  const rows = [
    { ...homeCause("1", now - 10), state: "Funding", paused: false },
    { ...homeCause("2", now - 20), state: "AwaitingProof", paused: false },
    { ...homeCause("3", now - 30), state: "Funding", paused: true },
    { ...homeCause("4", now - 40), state: "Funding", paused: false, fundingDeadline: String(now) },
    { ...homeCause("5", now - 5), state: "Funding", paused: false },
  ];
  const result = await withFetch(url => {
    seen.push(url);
    if (url === V4_CATALOG) return usdcEmpty(true);
    if (url === V5_CATALOG) return usdcEmpty(false);
    return Response.json({ ok: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null, causes: rows } });
  }, () => readPublicHomeCauses(new AbortController().signal));
  assert.deepEqual(seen, USDC_CATALOGS, "the USDC catalogs only; Cause v1 and v2 are not read");
  // Exactly the open-only scope's rule: Funding, not paused, deadline after the page's clock; newest first.
  assert.deepEqual([...result.causes].map(cause => cause.id), ["v3-5", "v3-1"]);
  assert.equal(result.now, String(now));
});

test("[C8] Home with the rollout off: v1 and v2 exactly as before, the unlisted v3 catalog adds nothing", async () => {
  const v2Page = (listing: Record<string, unknown> = { role: "current", listed: true }) =>
    Response.json({ ok: true, ...listing, page: { contractId, now: String(now), nextOffset: null, causes: [homeCause("2", now - 50)] } });
  // The server's listing for each page: Cause v1 and v2 answer `archive` together in `default`, `current` otherwise.
  const answer = (v3: () => Response, v2Listing?: Record<string, unknown>) => (url: string) =>
    url.startsWith("/api/public/cause-campaign-v1/") ? Response.json({ ok: true, ...(v2Listing ?? { role: "current", listed: true }),
      page: { contractId, now: String(now), nextBefore: null, causes: [homeCause("1", now - 100)] } })
      : url.startsWith("/api/public/cause-campaign-v3/") ? v3() : url === V4_CATALOG || url === V5_CATALOG ? usdcEmpty(false) : v2Page(v2Listing);
  const unlisted = () => Response.json({ ok: true, role: "current", listed: false, page: { contractId, now: "0", nextOffset: null, causes: [] } });
  const off = await withFetch(answer(unlisted), () => readPublicHomeCauses(new AbortController().signal));
  assert.deepEqual(off.causes.map(cause => cause.id), ["v2-2", "1"]);
  assert.equal(off.now, String(now));
  // A v3 failure while it is not the main list changes nothing.
  const failing = await withFetch(answer(() => new Response("{}", { status: 503 })), () => readPublicHomeCauses(new AbortController().signal));
  assert.deepEqual(failing.causes.map(cause => cause.id), ["v2-2", "1"]);
  // A v3 page that does not say `listed: true` (an old server, a fixture) is never shown.
  const silent = await withFetch(answer(() => Response.json({ ok: true, page: { contractId, now: String(now), nextOffset: null,
    causes: [homeCause("3", now - 10)] } })), () => readPublicHomeCauses(new AbortController().signal));
  assert.deepEqual(silent.causes.map(cause => cause.id), ["v2-2", "1"]);
  // In `default` Home keeps the current list only: v3; and its failure is an error then.
  const listed = () => Response.json({ ok: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null, causes: [homeCause("3", now - 10)] } });
  const flipped = await withFetch(answer(listed, { role: "archive", listed: true }), () => readPublicHomeCauses(new AbortController().signal));
  assert.deepEqual(flipped.causes.map(cause => cause.id), ["v3-3"], "Cause v1 and v2 are earlier causes in default");
  await assert.rejects(withFetch(answer(() => new Response("{}", { status: 503 }), { role: "archive", listed: true }),
    () => readPublicHomeCauses(new AbortController().signal)));
  assert.deepEqual(causeCatalogListing({}, "v2"), { role: "current", listed: true });
  assert.deepEqual(causeCatalogListing({}, "v3"), { role: "current", listed: false });
  assert.throws(() => homeListedCatalogs({ causes: [], now: "0", listing: { role: "current", listed: true } },
    { causes: [], now: "0", listing: { role: "archive", listed: true } }, { error: new Error("v3 down") }), /v3 down/);
});

test("the LIVE strip asks each namespace for its own causes, and ticker rows name the deployment", async () => {
  const seen: string[] = [];
  const donations = await withFetch(url => {
    seen.push(url);
    const v3 = url.includes("cause-campaign-v3");
    return Response.json({ ok: true, page: { deployment: v3 ? "v3" : "v2", now: String(now), causes: [{ id: "4", recentDonors: [
      { id: "1", amountStroops: "50000000", createdAt: String(now - 5), display: { kind: "anonymous" } }] }] } });
  }, () => readHomeRecentDonations([homeCause("v2-4", now - 1), homeCause("v3-4", now - 2), homeCause("7", now - 3)], new AbortController().signal));
  assert.deepEqual(seen, ["/api/public/cause-campaign-v2/recent-donations?ids=4", "/api/public/cause-campaign-v3/recent-donations?ids=4"]);
  assert.deepEqual([...donations.keys()], ["v2-4", "v3-4"], "v2-4 and v3-4 are two causes");
  // A page from the other namespace is refused.
  await assert.rejects(withFetch(() => Response.json({ ok: true, page: { deployment: "v2", now: String(now), causes: [] } }),
    () => readHomeRecentDonations([homeCause("v3-4", now - 1)], new AbortController().signal)), /Recent donations unavailable/);
});

test("the Causes catalog reads v1 to v5 and orders them by each page's role; v3 rows are keyed v3-N", () => {
  const screen = source("../components/screens/CauseV1CausesScreen.tsx");
  // All three are asked at once; a listed v3 main list is drawn before the earlier causes arrive, and their failure
  // afterwards never hides it.
  assert.match(screen, /const v1Read = readV1Catalog\(signal\);\n\s+const v2Read = readV2Catalog\(signal, "v2"\);/);
  // The USDC catalogs (v3, v4 for K14, and v5) are read together and stand or fall together.
  assert.match(screen, /const \[v3, v4, v5\] = await Promise\.all\(\[readV2Catalog\(signal, "v3"\), readV2Catalog\(signal, "v4"\), readV2Catalog\(signal, "v5"\)\]\);/);
  assert.match(screen, /const v3 = read \?\? await readUsdcCatalogs\(signal\);/);
  assert.match(screen, /const main = !\("error" in v3\) && usdcMain\(v3, "v3"\) \? v3\.sets : null;/);
  assert.match(screen, /if \(main\?\.some\(set => set\.causes\.length\)\) onMain\?\.\(catalogFromSets\(main\)\);/);
  assert.match(screen, /if \("error" in v3 && usdcMain\(v2, "v2"\)\) throw v3\.error;/);
  assert.match(screen, /return key === "v3" \? set\.listing\.listed && set\.listing\.role === "current" : set\.listing\.role === "archive";/);
  // Only XLM-priced cards wait for the quote; USDC cards are drawn at once.
  assert.match(screen, /catalog\.causes\.filter\(row => isUsdcCauseRouteKey\(row\.source\)\)/);
  // An empty archive page ends that archive's paging (v1 and v2 both).
  assert.match(screen, /if \(page\.nextOffset === null \|\| catalogBrowseDone\(page, page\.nextOffset, listing\)\) return/);
  assert.match(screen, /if \(page\.nextBefore === null \|\| catalogBrowseDone\(page, page\.nextBefore, listing\)\) return/);
  assert.match(screen, /\.filter\(set => set\.listing\.listed\)/);
  assert.match(screen, /causes\.sort\(\(a, b\) => rank\(a\) - rank\(b\) \|\|/);
  assert.match(screen, /const id = source === "v1" \? cause\.id : causeRouteId\(source, cause\.id\);/);
  const browse = source("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(browse, /return !live \|\| causeV2RouteId\(id\) \|\| causeV5RouteId\(id\) \? `\/cause\/\$\{id\}` : causeV1DetailPath\(id\);/);
  assert.match(browse, /fetch\(`\/api\/public\/\$\{causeApiNamespace\(route\?\.key \?\? "v1"\)\}\/\$\{route \? route\.id : id\}`/);
});

type CatalogResult = { causes: Array<{ source: string; role: string; cause: { id: string } }>; now: string };
/** The Causes screen's catalog reader, with the real catalog and card helpers and a fetch that answers `answer`. */
function causesCatalogReader(answer: (url: string) => Response) {
  const seen: string[] = [];
  const screen = appRequire({ globals: {
    fetch: async (input: RequestInfo | URL) => { seen.push(String(input)); return answer(String(input)); },
  } })<{ readCausesCatalog(signal: AbortSignal, options: { archive: boolean; onUsdcMain?: (value: boolean) => void;
    onMain?: (catalog: unknown) => void; usdcPhase?: boolean; savedIds?: () => Promise<readonly string[] | null> }): Promise<CatalogResult>;
    catalogCauseViews(catalog: CatalogResult, prices: unknown): Array<{ id: string; title: string; status: string }> }>("@/components/screens/CauseV1CausesScreen");
  return { seen, read: screen.readCausesCatalog, views: screen.catalogCauseViews };
}

function catalogRow(id: string, createdAt: number) {
  return { id, title: `Cause ${id}`, category: "Medical", summary: "Care.", creatorWallet: "G" + "A".repeat(55), creatorUsername: null,
    location: "Manila, PH", coverSrc: "https://media.example/cause.jpg", media: [], createdAt: String(createdAt),
    fundingDeadline: String(now + 86_400), goal: "100000000", total: "1000000", netTotal: "1000000", goalUsdCents: 2_000,
    donorCount: 1, recentDonorCount: null, state: "Funding", paused: false, recurring: false };
}

/** The three public catalogs as the server answers them in a phase: `default` lists v3 and makes v1/v2 `archive`. */
function phaseAnswer(phase: "off" | "default", v3?: () => Response) {
  const earlier = phase === "default" ? { role: "archive", listed: true } : { role: "current", listed: true };
  return (url: string) => {
    if (url.startsWith("/api/public/cause-campaign-v1/")) return Response.json({ ok: true, ...earlier,
      page: { contractId, now: String(now), nextBefore: null, trendingAsOf: null, causes: [catalogRow("1", now - 100)] } });
    if (url.startsWith("/api/public/cause-campaign-v2/")) return Response.json({ ok: true, ...earlier,
      page: { contractId, now: String(now), nextOffset: null, causes: [catalogRow("2", now - 50)] } });
    if (url === V4_CATALOG) return usdcEmpty(phase === "default");
    if (url === V5_CATALOG) return usdcEmpty(false);
    if (v3) return v3();
    return phase === "default"
      ? Response.json({ ok: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null, causes: [catalogRow("3", now - 10)] } })
      : Response.json({ ok: true, role: "current", listed: false, page: { contractId, now: "0", nextOffset: null, causes: [] } });
  };
}

test("Causes browse in `default` requests only the USDC catalog: no Cause v1 or v2 page, and the archive links are hidden", async () => {
  const { seen, read } = causesCatalogReader(phaseAnswer("default"));
  const phases: boolean[] = [];
  const result = await read(new AbortController().signal, { archive: false, onUsdcMain: value => phases.push(value) });
  assert.deepEqual(seen, USDC_CATALOGS, "the USDC catalogs only; Cause v1 and v2 are not read");
  assert.deepEqual([...result.causes].map(row => `${row.source}-${row.cause.id}`), ["v3-3"]);
  assert.deepEqual(phases, [true], "the screen learns the USDC list is the main list, so it hides the archive links");
  // The screen hides both archive links once the USDC catalog is the main list, and only knows that from a page.
  const screen = source("../components/screens/CauseV1CausesScreen.tsx");
  assert.match(screen, /archiveLinks=\{usdcMainList === false\}/);
  const browse = source("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(browse, /\{live && archiveLinks && !savedOnly && !categorySlugParam &&\n\s+<Link href="\/campaigns\?mode=testnet"/);
  assert.match(browse, /\{live && archiveLinks && savedOnly && ready && savedReady &&\n\s+<Link href="\/campaigns\?mode=testnet&saved=1"/);
  assert.equal(browse.match(/href="\/campaigns\?mode=testnet/g)?.length, 2, "no other archive link on Causes, its categories or search");
});

test("Causes browse with the rollout off reads Cause v1 and v2 as before, and the archive links show", async () => {
  const { seen, read } = causesCatalogReader(phaseAnswer("off"));
  const phases: boolean[] = [];
  const result = await read(new AbortController().signal, { archive: false, onUsdcMain: value => phases.push(value) });
  assert.deepEqual(seen, [...USDC_CATALOGS,
    "/api/public/cause-campaign-v1/catalog?before=0&scope=browse", "/api/public/cause-campaign-v2/catalog?offset=0&scope=browse"]);
  assert.deepEqual([...result.causes].map(row => `${row.source}-${row.cause.id}`), ["v2-2", "v1-1"]);
  assert.deepEqual(phases, [false]);
  // A failing USDC catalog while it is not the main list changes nothing; the phase then comes from Cause v2's page.
  const failing = causesCatalogReader(phaseAnswer("off", () => new Response("{}", { status: 503 })));
  const failingPhases: boolean[] = [];
  const kept = await failing.read(new AbortController().signal, { archive: false, onUsdcMain: value => failingPhases.push(value) });
  assert.deepEqual([...kept.causes].map(row => `${row.source}-${row.cause.id}`), ["v2-2", "v1-1"]);
  assert.deepEqual(failingPhases, [false]);
  // In `default` a failing USDC catalog is an error (Cause v2 answers `archive`), never the earlier causes in its place.
  const down = causesCatalogReader(phaseAnswer("default", () => new Response("{}", { status: 503 })));
  await assert.rejects(down.read(new AbortController().signal, { archive: false }));
});

test("Saved causes still read the earlier catalogs, so a saved Cause v1 or v2 keeps its card in `default`", async () => {
  const { seen, read } = causesCatalogReader(phaseAnswer("default"));
  const result = await read(new AbortController().signal, { archive: true });
  assert.equal(seen.length, 5);
  assert.deepEqual([...result.causes].map(row => `${row.source}-${row.cause.id}:${row.role}`), ["v3-3:current", "v2-2:archive", "v1-1:archive"]);
});

/** `default` with Saved's by-id read: the three catalogs as `phaseAnswer`, and `/api/public/earlier-causes` answering
 *  the asked Cause v1 / v2 ids (v1-1 and v2-2 exist). */
function savedAnswer(phase: "off" | "default", earlier?: () => Response) {
  const catalogs = phaseAnswer(phase);
  return (url: string) => {
    if (!url.startsWith("/api/public/earlier-causes?")) return catalogs(url);
    if (earlier) return earlier();
    const asked = savedCauses.parseEarlierCauseIdsQuery(new URL(url, "https://salapi.invalid").searchParams.get("ids"));
    assert.ok(asked, "the client sends a valid ids query");
    return Response.json({ ok: true, sets: [
      ...(asked.v1.length ? [{ source: "v1", contractId, now: String(now), causes: asked.v1.filter(id => id === "1").map(id => catalogRow(id, now - 100)) }] : []),
      ...(asked.v2.length ? [{ source: "v2", contractId, now: String(now), causes: asked.v2.filter(id => id === "2").map(id => catalogRow(id, now - 50)) }] : []),
    ] });
  };
}

test("Saved in `default` with no earlier cause saved requests only the USDC catalog", async () => {
  const { seen, read } = causesCatalogReader(savedAnswer("default"));
  const phases: boolean[] = [];
  const result = await read(new AbortController().signal, { archive: true, usdcPhase: true, onUsdcMain: value => phases.push(value),
    savedIds: async () => ["v3-3", "v3-9"] });
  assert.deepEqual(seen, USDC_CATALOGS, "no Cause v1 or v2 request at all");
  assert.deepEqual([...result.causes].map(row => `${row.source}-${row.cause.id}:${row.role}`), ["v3-3:current"]);
  assert.deepEqual(phases, [true]);
  // A saved list that could not be read (null) asks nothing earlier either; the screen shows its own error for it.
  const failed = causesCatalogReader(savedAnswer("default"));
  await failed.read(new AbortController().signal, { archive: true, usdcPhase: true, savedIds: async () => null });
  assert.deepEqual(failed.seen, USDC_CATALOGS);
});

test("Saved in `default` reads just the saved earlier causes by id, in one request, and draws their full cards", async () => {
  const { seen, read, views } = causesCatalogReader(savedAnswer("default"));
  const result = await read(new AbortController().signal, { archive: true, usdcPhase: true, savedIds: async () => ["v2-2", "v3-3", "1"] });
  assert.deepEqual(seen, [...USDC_CATALOGS, "/api/public/earlier-causes?ids=1,v2-2"],
    "one batched read of the two saved earlier causes; never the Cause v1 or v2 catalog");
  assert.deepEqual([...result.causes].map(row => `${row.source}-${row.cause.id}:${row.role}`), ["v3-3:current", "v2-2:archive", "v1-1:archive"]);
  // The rows become the same cards the full catalogs gave: Saved finds each saved id among them (bare id for Cause
  // v1, `v2-N` for Cause v2), so each keeps its full card and opens its own page.
  const cards = views(result, null);
  assert.deepEqual([...cards].map(card => card.id), ["v3-3", "v2-2", "1"]);
  assert.deepEqual([...cards].map(card => card.title), ["Cause 3", "Cause 2", "Cause 1"]);
  assert.equal(cards[2].status, "Closed", "a Cause v1 card never reads as open to new gifts");
  // Only the ids asked are accepted: an answer that adds another cause is refused, and the full catalogs are read.
  const extra = causesCatalogReader(savedAnswer("default", () => Response.json({ ok: true, sets: [
    { source: "v2", contractId, now: String(now), causes: [catalogRow("2", now - 50), catalogRow("7", now - 40)] }] })));
  const fallback = await extra.read(new AbortController().signal, { archive: true, usdcPhase: true, savedIds: async () => ["v2-2"] });
  assert.deepEqual(extra.seen.slice(USDC_CATALOGS.length), ["/api/public/earlier-causes?ids=v2-2", "/api/public/cause-campaign-v1/catalog?before=0&scope=browse",
    "/api/public/cause-campaign-v2/catalog?offset=0&scope=browse"]);
  assert.deepEqual([...fallback.causes].map(row => `${row.source}-${row.cause.id}`), ["v3-3", "v2-2", "v1-1"], "the earlier causes stay, never shown as gone");
  // A failing by-id read falls back the same way, and the USDC page is not asked twice.
  const down = causesCatalogReader(savedAnswer("default", () => new Response("{}", { status: 503 })));
  const kept = await down.read(new AbortController().signal, { archive: true, usdcPhase: true, savedIds: async () => ["1"] });
  assert.equal(down.seen.filter(url => url.includes("cause-campaign-v3")).length, 1);
  assert.deepEqual([...kept.causes].map(row => `${row.source}-${row.cause.id}`), ["v3-3", "v2-2", "v1-1"]);
});

test("Saved draws a saved Cause v5 by its id while no catalog lists one; one that is not there is left out", async () => {
  const sample = giveView("open"), photos = sample.page!.photos.map(path => `https://media.example${path}`);
  const answer = (id: string) => Response.json({ ok: true, cause: { ...sample, routeId: `v5-${id}`, page: { ...sample.page, photos } } });
  const catalogs = savedAnswer("default");
  const { seen, read, views } = causesCatalogReader(url => url === V5_CATALOG || !url.startsWith("/api/public/cause-campaign-v5/") ? catalogs(url)
    : url.endsWith("/7") ? answer("7") : new Response("{}", { status: 404 }));
  const result = await read(new AbortController().signal, { archive: true, usdcPhase: true, savedIds: async () => ["v5-7", "v5-8", "v3-3"] });
  assert.deepEqual(seen, [...USDC_CATALOGS, "/api/public/cause-campaign-v5/7", "/api/public/cause-campaign-v5/8"]);
  const card = [...views(result, null)].find(item => item.id === "v5-7");
  assert.deepEqual([card?.title, card?.status], [sample.title, "Funding"]);
  assert.deepEqual([...views(result, null)].map(item => item.id).toSorted(), ["v3-3", "v5-7"]);
});

test("Saved with the rollout off (or the phase not `default`) reads every catalog exactly as before", async () => {
  // The phase is `off`, so the screen passes usdcPhase false: the saved ids are never even asked for.
  let asked = 0;
  const savedIds = async () => { asked += 1; return ["1"]; };
  const { seen, read } = causesCatalogReader(savedAnswer("off"));
  const result = await read(new AbortController().signal, { archive: true, usdcPhase: false, savedIds });
  assert.deepEqual(seen.toSorted(), ["/api/public/cause-campaign-v1/catalog?before=0&scope=browse",
    "/api/public/cause-campaign-v2/catalog?offset=0&scope=browse", ...USDC_CATALOGS]);
  assert.deepEqual([...result.causes].map(row => `${row.source}-${row.cause.id}:${row.role}`), ["v2-2:current", "v1-1:current"]);
  assert.equal(asked, 0);
  // A USDC page that does not answer as the main list (the phase flipped back) also reads everything, as before.
  const flipped = causesCatalogReader(savedAnswer("off"));
  await flipped.read(new AbortController().signal, { archive: true, usdcPhase: true, savedIds });
  assert.equal(flipped.seen.length, 5);
  assert.ok(!flipped.seen.some(url => url.includes("earlier-causes")));
  assert.equal(asked, 0);
  // The screen passes the phase from the layout (useCatalogDollarsOnly, phase only) and the ids from Saved's own list.
  const screen = source("../components/screens/CauseV1CausesScreen.tsx");
  assert.match(screen, /usdcPhase: dollarsOnly,\n\s+savedIds: waitSavedIds,/);
  assert.match(screen, /onSavedIds=\{initialSavedOnly \? onSavedIds : undefined\}/);
  const browse = source("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(browse, /onSavedIds\(savedCauseList\.status === "ready" \? saved : null\);/);
});

test("earlier saved ids: Cause v1 bare ids and v2-N only, 20 of each, and the route accepts only that query", () => {
  assert.deepEqual(savedCauses.earlierSavedCauseIds(["v3-1", "12", "v2-5", "v1-3", "x", "12", "v2-5"]), { v1: ["12"], v2: ["5"] });
  const many = Array.from({ length: 30 }, (_, index) => String(index + 1));
  assert.equal(savedCauses.earlierSavedCauseIds(many).v1.length, 20);
  assert.equal(savedCauses.earlierCauseIdsQuery({ v1: ["12"], v2: ["5"] }), "12,v2-5");
  assert.deepEqual(savedCauses.parseEarlierCauseIdsQuery("12,v2-5"), { v1: ["12"], v2: ["5"] });
  for (const bad of ["", "v3-1", "v1-1", "0", "012", "1,1", "1,,2", " 1", many.concat("21").join(","), null])
    assert.equal(savedCauses.parseEarlierCauseIdsQuery(bad), null, String(bad));
});

test("the earlier-causes route reads only the asked Cause v1 / v2 ids, as the browse catalog would list them", async () => {
  const v1Contract = "C" + "B".repeat(55), v2Contract = "C" + "D".repeat(55);
  const reads: string[] = [];
  const campaign = (id: string, extra: Record<string, unknown> = {}) => ({ id, state: "Funding", total: "10", ...extra });
  const v1 = { "1": campaign("1"), "4": campaign("4", { state: "Closed", total: "0" }) } as Record<string, unknown>;
  const v2 = { "2": campaign("2"), "6": campaign("6") } as Record<string, unknown>;
  const project = (key: string) => (item: { id: string }, stored: { campaignId: string }, contract: string) =>
    stored.campaignId === item.id ? { ...catalogRow(item.id, now - 1), creatorWallet: `G${key}${"A".repeat(54)}`, contract } : null;
  const server = load<{ publicEarlierCauseRows(ids: { v1: string[]; v2: string[] }): Promise<{ ok: boolean; sets?: Array<{ source: string;
    contractId: string; now: string; partial: boolean; causes: Array<{ id: string; creatorUsername: string | null }> }> }> }>("@/lib/server/earlierCauseRows", {
    "@/lib/server/causeCampaignV1": { verifiedCauseV1Deployment: async () => v1Contract, projectCauseV1CatalogCause: project("1"),
      publicCauseV1Detail: async (id: string) => { reads.push(`v1:${id}`); return v1[id] ? { ok: true, contractId: v1Contract, campaign: v1[id] } : id === "7" ? { ok: false, unread: true } : { ok: false }; } },
    "@/lib/server/causeCampaignV2": { verifiedCauseDeployment: async (deployment: { key: string }) => { assert.equal(deployment.key, "v2"); return v2Contract; },
      projectCauseV2CatalogCause: project("2"),
      publicCauseV2Detail: async (id: string, options: { deployment: { key: string } }) => {
        reads.push(`v2:${id}`); assert.equal(options.deployment.key, "v2");
        return v2[id] ? { ok: true, contractId: v2Contract, campaign: v2[id] } : { ok: false };
      } },
    "@/lib/server/causeDeployments": { causeDeployment: (key: string) => ({ key }) },
    "@/lib/server/causeV1Drafts": { readPublishedCausesByCampaign: async (contract: string, ids: string[]) => {
      reads.push(`published:${contract === v1Contract ? "v1" : "v2"}:${ids.join(",")}`);
      // Cause v2 #6 has no published row: the catalog would not list it either.
      return ids.filter(id => id !== "6").map(id => ({ campaignId: id }));
    } },
    "@/lib/server/stellar": { CONTRACTS: { usernameRegistry: "registry" }, sc: { addr: (value: string) => value },
      readContract: async (contract: string, method: string, args: string[] = []) => {
        reads.push(`${method}${args.length ? `:${args[0].slice(0, 2)}` : ""}`);
        return method === "clock" ? BigInt(now) : method === "username_of" && args[0].startsWith("G1") ? "reader_one" : null;
      } },
  });
  const result = await server.publicEarlierCauseRows({ v1: ["1", "4", "9"], v2: ["2", "6"] });
  assert.equal(result.ok, true);
  assert.deepEqual([...result.sets!].map(set => [set.source, set.contractId, set.now, [...set.causes].map(cause => `${cause.id}:${cause.creatorUsername}`).join()]),
    [["v1", v1Contract, String(now), "1:reader_one"], ["v2", v2Contract, String(now), "2:null"]],
    "a closed cause that raised nothing, a missing one and an unpublished one are left out, exactly as the catalog leaves them");
  assert.deepEqual(reads.filter(read => !read.startsWith("clock") && !read.startsWith("username")).toSorted(),
    ["published:v1:1,4,9", "published:v2:2,6", "v1:1", "v1:4", "v1:9", "v2:2", "v2:6"], "only the asked ids, one batched publication read each");
  assert.deepEqual([...result.sets!].map(set => set.partial), [false, false]);
  // Cause v1 #7 could not be read: You still shows the others, but Saved gets no answer, for it would call #7 no longer listed.
  const lacking = await server.publicEarlierCauseRows({ v1: ["1", "7"], v2: ["2"] });
  assert.deepEqual([...lacking.sets!].map(set => [set.causes.length, set.partial]), [[1, true], [1, false]]);
  const refused = await load<{ GET(request: Request): Promise<Response> }>("@/app/api/public/earlier-causes/route", { "@/lib/server/earlierCauseRows": server })
    .GET(new Request("https://salapi.invalid/api/public/earlier-causes?ids=1,7,v2-2"));
  assert.deepEqual([refused.status, refused.headers.get("Cache-Control"), refused.headers.get("Vercel-CDN-Cache-Control")], [503, "no-store", null]);
  // Nothing asked, nothing read.
  reads.length = 0;
  assert.deepEqual(JSON.parse(JSON.stringify(await server.publicEarlierCauseRows({ v1: [], v2: [] }))), { ok: true, sets: [] });
  assert.equal(reads.length, 0);
  const route = load<{ GET(request: Request): Promise<Response> }>("@/app/api/public/earlier-causes/route", {
    "@/lib/server/earlierCauseRows": { publicEarlierCauseRows: async (ids: unknown) => { reads.push(JSON.stringify(ids)); return { ok: true, sets: [] }; } },
  });
  const ok = await route.GET(new Request("https://salapi.invalid/api/public/earlier-causes?ids=12,v2-5"));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20");
  assert.deepEqual(reads, ['{"v1":["12"],"v2":["5"]}']);
  for (const query of ["", "?ids=v3-1", "?ids=1&ids=2", "?ids=1&viewer=me", "?ids=0"])
    assert.equal((await route.GET(new Request(`https://salapi.invalid/api/public/earlier-causes${query}`))).status, 400, query);
  assert.equal(reads.length, 1);
});

test("Home's listed-causes check in `default` asks only the USDC catalog", async () => {
  const seen: string[] = [];
  const answer = phaseAnswer("default", () => Response.json({ ok: true, role: "current", listed: true,
    page: { contractId, now: String(now), nextOffset: null, causes: [] } }));
  const listed = await withFetch(url => { seen.push(url); return answer(url); }, () => readHomeListedCauses(new AbortController().signal));
  assert.equal(listed, false);
  assert.deepEqual(seen, USDC_CATALOGS, "Cause v1 and v2 are not read");
  // With the rollout off every namespace is still asked, exactly as before.
  const offSeen: string[] = [];
  const off = phaseAnswer("off");
  assert.equal(await withFetch(url => { offSeen.push(url); return off(url); }, () => readHomeListedCauses(new AbortController().signal)), true);
  assert.equal(offSeen.length, 5);
  // In `default` a failing USDC catalog leaves the answer unknown.
  await assert.rejects(withFetch(phaseAnswer("default", () => new Response("{}", { status: 503 })),
    () => readHomeListedCauses(new AbortController().signal)));
});

test("an earlier cause page still opens by direct link in `default`: Cause v2 renders, a bare id and D4 keep their routes", async () => {
  const app = causePage(pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }));
  const v2 = await app.open("v2-5", { tab: "proof" });
  assert.equal(v2.type, app.Detail);
  assert.equal(v2.props.routeId, "v2-5");
  assert.equal(v2.props.contractId, IDS.v2);
  assert.equal(v2.props.donationsClosed, true, "closed to new gifts, still open for refund, release, proof and history");
  await assert.rejects(app.open("6"), /redirect \/campaigns\?id=6$/, "a D4 id still reaches /campaigns?id=N");
  // The archive and earlier-cause routes stay in the app; only their links on Causes are hidden.
  const campaigns = source("../app/campaigns/page.tsx");
  assert.match(campaigns, /if \(campaignId \|\| create === "1"\) return <CampaignScreen/);
  assert.match(campaigns, /<CampaignCausesScreen donationsClosed=\{donationsClosed\} \/>/);
  assert.ok(source("../app/cause-v1/[id]/page.tsx").length > 0);
});

test("every builder and route page names the deployment; the v3 namespace mirrors v2's routes", () => {
  for (const route of ["catalog", "[id]", "[id]/proof/[stage]", "[id]/proof/[stage]/image", "metadata/[draftId]", "recent-donations", "featured-disaster"]) {
    const v2 = source(`../app/api/public/cause-campaign-v2/${route}/route.ts`);
    const v3 = source(`../app/api/public/cause-campaign-v3/${route}/route.ts`);
    assert.equal(v3.replace(/"v3"/g, '"v2"').replace(/the USDC Cause v2 deployment \(route prefix v3\)/g, "Cause v2 (XLM), bound to CABBME… forever"), v2, route);
    assert.match(v2, /"v2"\);\n\}\n$/, `${route}: v2 stays bound to Cause v2`);
    // K14 (route prefix v4) mirrors v3 the same way.
    const v4 = source(`../app/api/public/cause-campaign-v4/${route}/route.ts`);
    assert.equal(v4.replace(/"v4"/g, '"v3"').replace(/the K14 USDC deployment \(route prefix v4, organizer fee claimed apart\)/g,
      "the USDC Cause v2 deployment (route prefix v3)"), v3, `v4 ${route}`);
  }
  for (const page of ["app/donate/[id]/(amount)/page.tsx", "app/donate/[id]/success/page.tsx"])
    assert.match(source(`../${page}`), /<CauseV2DonationRoute routeId=\{id\}/, page);
  // K2: an old Review link of either namespace opens Donate with its amount.
  assert.match(source("../app/donate/[id]/review/page.tsx"), /if \(\/\^v\[2345\]-\/\.test\(id\)\) redirect\(causeV2DonatePath\(id, "amount", \{ amount: causeV2DonateAmount\(amount\), anonymous: causeV2DonateAnonymous\(anon\) \}\)\);/);
  assert.match(source("../app/create/live/[id]/page.tsx"), /const route = causeActionRouteId\(raw, true\);/, "a bare id there is Cause v2, explicitly");
  assert.match(source("../app/cause-v2/[id]/page.tsx"), /redirect\(`\/cause\/v2-\$\{id\}/, "the old alias keeps pointing at v2");
  assert.match(source("../components/screens/CauseV2DonationRoute.tsx"), /const harness = causeV2HarnessDetail\(parsed\.routeId\);\n\s+const route = harness \? null : causeV2Route\(parsed\.routeId\);/);
  // Proof evidence of a newer deployment lives under its key; Cause v2 keeps its paths.
  const actions = source("../app/cause-v2-actions.ts");
  assert.match(actions, /const prefix = route\.deployment\.key === "v2" \? "" : `\$\{route\.deployment\.key\}\/`;/);
  assert.match(actions, /siteUrl\(`\/api\/public\/\$\{route\.deployment\.apiNamespace\}\/\$\{campaign\.id\}\/proof\/\$\{index\}`\)/);
  // Expected metadata and proof URIs follow the deployment's namespace.
  const server = source("../lib/server/causeCampaignV2.ts");
  assert.match(server, /return siteUrl\(`\/api\/public\/\$\{namespace\}\/metadata\/\$\{draftId\}`\);/);
  assert.match(server, /const expectedUri = siteUrl\(`\/api\/public\/\$\{deployment\.apiNamespace\}\/\$\{id\}\/proof\/\$\{stageIndex\}`\);/);
  assert.match(server, /ref\?\.draftId !== record\.draftId \|\| ref\.namespace !== namespace/);
});

// The web Activity's cause panel (owner, 16 Dec 2026) reads one USDC cause's record and public Activity: the same data its
// page renders, any listing state, one edge copy for everyone; only `at` (a live gift's ms) may ride along.
test("a USDC cause's public Activity read: v3 only, the page's own data, one shared edge copy", async () => {
  const campaign = { id: "14", donorCount: 23, stages: [], config: { creator: "G".padEnd(56, "A") } };
  const activity = { donations: [], donationsAvailable: true, updates: [], updatesAvailable: true };
  const calls: unknown[] = [];
  let detailOk = true, held: boolean | null = false;
  const route = load<{ GET: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> }>(
    "@/app/api/public/cause-campaign-v3/[id]/activity/route", {
      "@/lib/server/causeControls": { causeHeld: async (contractId: string, id: string) => { assert.deepEqual([contractId, id], ["CV3", "14"]); if (held === null) throw new Error("unread"); return held; } },
      "@/lib/server/causeCampaignV2": { publicCauseV2Detail: async (id: unknown, options: unknown) => {
        calls.push(["detail", id, options]); return detailOk ? { ok: true, contractId: "CV3", campaign } : { ok: false, error: "Cause unavailable." }; } },
      "@/lib/server/causeDeployments": { causeDeployment: (key: string) => key === "v3" ? { key: "v3" } : null },
      "@/lib/server/causeV2Activity": { publicCauseV2Activity: async (contractId: string, read: unknown) => { calls.push(["activity", contractId, read]); return activity; } },
    });
  const get = (path: string) => route.GET(new Request(`https://salapi.app${path}`), { params: Promise.resolve({ id: "14" }) });
  for (const bad of ["?x=1", "?at=abc", "?at=1&at=2", "?at=12345678901234"]) {
    const answer = await get(`/api/public/cause-campaign-v3/14/activity${bad}`);
    assert.equal(answer.status, 400, bad);
  }
  assert.deepEqual(calls, [], "a refused request reads nothing");
  const answer = await get("/api/public/cause-campaign-v3/14/activity?at=1797425969000");
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { ok: true, contractId: "CV3", campaign, activity });
  assert.equal(answer.headers.get("Cache-Control"), "no-store");
  assert.equal(answer.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20");
  assert.deepEqual(calls, [["detail", "14", { allowUnlisted: true, deployment: { key: "v3" } }], ["activity", "CV3", campaign]]);
  // A cause an admin holds says so, as its page does; when nobody can say, nothing is said.
  for (held of [true, null]) assert.equal((await (await get("/api/public/cause-campaign-v3/14/activity")).json() as { held?: boolean }).held, held ?? undefined);
  detailOk = false;
  const down = await get("/api/public/cause-campaign-v3/14/activity");
  assert.equal(down.status, 503);
  assert.equal(down.headers.get("Vercel-CDN-Cache-Control"), null, "a failure is never cached at the edge");
});
