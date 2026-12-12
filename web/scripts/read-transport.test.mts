import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { StrKey } from "@stellar/stellar-sdk";
import { canonicalDonorCampaignId, campaignDonorCursor } from "../lib/campaign-donor.ts";
import { isInternalD4Campaign } from "../lib/campaign-discovery.ts";

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const circleHelpers = {} as { canonicalCircleTestnetSlug(input: unknown): string | null };
runInNewContext(compile("../lib/circles/testnet.ts"), { exports: circleHelpers, require(name: string) {
  if (name === "@stellar/stellar-sdk") return { StrKey };
  if (name === "./seed") return { SEED_CIRCLES: [{ id: "tino-relief" }, { id: "cats-recovery" }] };
  throw new Error(`Unexpected circle validator dependency ${name}`);
} });
const { canonicalCircleTestnetSlug } = circleHelpers;
type Read = (...args: unknown[]) => Promise<unknown>;
function route(path: string, dependencies: Record<string, unknown>) {
  const exports = {} as { GET(request: Request): Promise<Response> };
  runInNewContext(compile(path), { exports, URL, Response,
    require(name: string) { if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`); return dependencies[name]; },
  });
  return exports.GET;
}
/** The organizer-profile branch of /api/public/campaigns (`?creator=G…`): its shared snapshot is the real module with
 *  the page read and the snapshot wrapper replaced. */
function creatorDependencies(read: Read) {
  const snapshot = { CATALOG_EDGE_CACHE: "max-age=60, stale-while-revalidate=86400",
    publicCatalogSnapshot: (_key: string[], fn: (...args: unknown[]) => Promise<unknown>) => fn };
  const d4 = {} as Record<string, unknown>;
  runInNewContext(compile("../lib/server/d4CreatorCampaigns.ts"), { exports: d4, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/app/campaign-actions") return { publicCampaignState: read };
    if (name === "@/lib/server/publicCatalogSnapshot") return snapshot;
    if (name === "@/lib/campaign-discovery") return { isInternalD4Campaign };
    throw new Error(`Unexpected dependency ${name}`);
  } });
  return { "@/lib/server/d4CreatorCampaigns": d4, "@/lib/server/publicCatalogSnapshot": snapshot };
}
function setup(kind: "campaigns" | "circles" | "donors" | "photo", value: unknown = { ok: true }) {
  const calls: unknown[][] = [];
  const read: Read = async (...args) => { calls.push(args); return value; };
  const api = kind === "campaigns" ? route("../app/api/public/campaigns/route.ts", { "@/app/campaign-actions": { publicCampaignState: read },
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: async () => [], circleDiscoveryLinks: () => ({}) }, ...creatorDependencies(read) })
    : kind === "circles" ? route("../app/api/public/circles-testnet/route.ts", {
      "@/lib/server/circlesTestnet": { readCircleTestnetCampaign: read }, "@/lib/circles/testnet": { canonicalCircleTestnetSlug },
      "@/lib/server/campaignDonors": { readCampaignDonorSummary: async () => ({ ok: false, code: "unavailable" }) } })
    : kind === "donors" ? route("../app/api/public/campaign-donors/route.ts", {
      "@/lib/server/campaignDonors": { readCampaignDonors: read }, "@/lib/campaign-donor": { canonicalDonorCampaignId, campaignDonorCursor } })
    : route("../app/api/account/photo/route.ts", { "@/lib/server/accountPhoto": { readAccountPhoto: read } });
  return { calls, get: (query = "") => api(new Request(`https://fixture.invalid/api/${kind}${query}`)) };
}

test("public discovery uses one bounded page and cannot select a viewer", async () => {
  const h = setup("campaigns", { ok: true, campaigns: [], now: "1", contractId: "fixed" });
  const response = await h.get("?before=20");
  assert.equal(response.status, 200); assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(h.calls, [["20"]]); assert.deepEqual(await response.json(), { ok: true, campaigns: [], now: "1", contractId: "fixed", circleLinks: {} });
});

test("discovery mapping read starts beside the ledger page, without delaying ledger dispatch", async () => {
  const started: string[] = []; let release!: (value: unknown[]) => void;
  const pending = new Promise<unknown[]>(resolve => { release = resolve; });
  const ledger = async () => { started.push("ledger"); return { ok: true, campaigns: [], now: "1", contractId: "fixed" }; };
  const get = route("../app/api/public/campaigns/route.ts", {
    "@/app/campaign-actions": { publicCampaignState: ledger },
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: () => { started.push("mapping"); return pending; }, circleDiscoveryLinks: () => ({}) },
    ...creatorDependencies(ledger),
  });
  const response = get(new Request("https://fixture.invalid/api/public/campaigns"));
  assert.deepEqual(started, ["ledger", "mapping"]); release([]);
  assert.equal((await response).status, 200);
});
for (const query of ["?before=01", "?before=-1", "?before=18446744073709551616", "?before=0&before=1", "?viewer=private", "?contractId=foreign"]) {
  test(`discovery rejects selectors before network: ${query}`, async () => {
    const h = setup("campaigns"); assert.equal((await h.get(query)).status, 400); assert.equal(h.calls.length, 0);
  });
}
test("an organizer's D4 causes come in one request, from one shared read of every page, filtered to that creator", async () => {
  const creator = "G" + "A".repeat(55), other = "G" + "B".repeat(55);
  const campaign = (id: number, by: string) => ({ id: String(id), config: { creator: by } });
  // 23 D4 causes, newest first: pages of ten (30..21, 20..11) and a short last page (10..8).
  const all = Array.from({ length: 23 }, (_, index) => campaign(30 - index, index % 5 === 0 ? creator : other));
  const pages: string[] = [];
  const read: Read = async before => {
    pages.push(String(before));
    const start = before === "0" ? 0 : all.findIndex(item => item.id === before) + 1;
    return { ok: true, contractId: "fixed", now: "9", campaigns: all.slice(start, start + 10) };
  };
  const get = route("../app/api/public/campaigns/route.ts", { "@/app/campaign-actions": { publicCampaignState: read },
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: async () => [], circleDiscoveryLinks: () => ({}) }, ...creatorDependencies(read) });
  const response = await get(new Request(`https://fixture.invalid/api/public/campaigns?creator=${creator}`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Vercel-CDN-Cache-Control"), "max-age=60, stale-while-revalidate=86400");
  assert.deepEqual(pages, ["0", "21", "11"], "the server pages the D4 list; the browser asks once");
  const body = await response.json();
  assert.deepEqual(body.campaigns.map((item: { id: string }) => item.id), ["30", "25", "20", "15", "10"]);
  assert.equal(body.now, "9");
  for (const query of ["?creator=private", `?creator=${creator}&before=0`, `?creator=${creator}&creator=${other}`, `?creator=${creator.toLowerCase()}`]) {
    pages.length = 0;
    assert.equal((await get(new Request(`https://fixture.invalid/api/public/campaigns${query}`))).status, 400, query);
    assert.equal(pages.length, 0);
  }
  // A failed page is an error, never an empty list that would hide the organizer's earlier causes.
  const failing = route("../app/api/public/campaigns/route.ts", { "@/app/campaign-actions": { publicCampaignState: async () => ({ ok: false, error: "down" }) },
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: async () => [], circleDiscoveryLinks: () => ({}) },
    ...creatorDependencies(async () => ({ ok: false, error: "down" })) });
  assert.equal((await failing(new Request(`https://fixture.invalid/api/public/campaigns?creator=${creator}`))).status, 503);
  // The profile asks that one URL.
  const profile = readFileSync(new URL("../components/screens/OrganizerProfileScreen.tsx", import.meta.url), "utf8");
  assert.match(profile, /const result = await readPublicCreatorCampaigns\(address\);/);
  assert.doesNotMatch(profile, /readPublicCampaigns\(/);
});

test("circle GET accepts only the fixed fictional catalog slug", async () => {
  const h = setup("circles", { ok: false, code: "unavailable" }); const response = await h.get("?circleId=tino-relief");
  assert.equal(response.status, 200); assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.deepEqual(h.calls, [["tino-relief"]]);
});
test("circle summary only follows verified linkage and never replaces confirmed funding on optional failure", async () => {
  const summaryCalls: unknown[][] = [];
  const value = { ok: true, campaign: { id: "6", total: "12345" } };
  const get = route("../app/api/public/circles-testnet/route.ts", {
    "@/lib/server/circlesTestnet": { readCircleTestnetCampaign: async () => value },
    "@/lib/circles/testnet": { canonicalCircleTestnetSlug },
    "@/lib/server/campaignDonors": { readCampaignDonorSummary: async (...args: unknown[]) => { summaryCalls.push(args); throw Error("private summary failure"); } },
  });
  const response = await get(new Request("https://fixture.invalid/api/circles?circleId=tino-relief"));
  assert.equal(response.status, 200); assert.deepEqual(summaryCalls, [["6", "12345"]]);
  assert.deepEqual(await response.json(), { ...value, donorSummary: { ok: false, campaignId: "6", code: "unavailable" } });
});
for (const query of ["", "?circleId=made-up", "?circleId=tino-relief&circleId=cats-recovery", "?circleId=tino-relief&wallet=private", "?circleId=tino-relief&contractId=foreign"]) {
  test(`circle GET rejects unreviewed selectors: ${query}`, async () => {
    const h = setup("circles"); assert.equal((await h.get(query)).status, 400); assert.equal(h.calls.length, 0);
  });
}
test("donor GET reuses public consent-filtered reader with bound campaign/cursor", async () => {
  const value = { ok: true, campaignId: "6", entries: [{ anonymous: true, donor: null, hash: null, link: null }], nextCursor: null };
  const h = setup("donors", value); const response = await h.get("?campaignId=6&before=9");
  assert.equal(response.status, 200); assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(h.calls, [["6", "9"]]); assert.deepEqual(await response.json(), value);
});
for (const query of ["?campaignId=0", "?campaignId=06", "?campaignId=6&before=-1", "?campaignId=6&before=0", "?campaignId=6&before=9223372036854775808", "?campaignId=6&ownerId=private", "?campaignId=6&campaignId=7"]) {
  test(`donor GET rejects query escape: ${query}`, async () => {
    const h = setup("donors"); assert.equal((await h.get(query)).status, 400); assert.equal(h.calls.length, 0);
  });
}
test("account photo GET never selects an owner and is private/no-store", async () => {
  const h = setup("photo", { ok: false, code: "unauthenticated" }); const response = await h.get();
  assert.equal(response.status, 200); assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Vary"), "Cookie"); assert.deepEqual(h.calls, [[]]);
  assert.deepEqual(await response.json(), { ok: false, code: "unauthenticated" });
  const rejected = setup("photo"); assert.equal((await rejected.get("?ownerId=other")).status, 400); assert.equal(rejected.calls.length, 0);
});
test("GET reader exceptions fail closed without leaked internals", async () => {
  const get = route("../app/api/account/photo/route.ts", { "@/lib/server/accountPhoto": {
    readAccountPhoto: async () => { throw new Error("secret internal failure"); },
  } });
  const response = await get(new Request("https://fixture.invalid/api/account/photo"));
  assert.equal(response.status, 503); assert.deepEqual(await response.json(), { ok: false, code: "unavailable" });
});
test("public reads use fresh same-origin GETs, no action or cache fallback", async () => {
  const calls: { url: string; options: RequestInit }[] = [];
  const exports = {} as { readPublicCampaigns(before?: string): Promise<unknown>; readPublicCircleTestnet(id: string): Promise<unknown>; readPublicCampaignDonors(id: string, before?: string): Promise<unknown> };
  runInNewContext(compile("../lib/ui/public-read.ts"), { exports, AbortSignal, encodeURIComponent,
    fetch: async (url: string, options: RequestInit) => { calls.push({ url, options }); return Response.json({ ok: true }); },
    require: () => { throw new Error("No runtime SDK, auth or mutation dependency allowed"); },
  });
  await Promise.all([exports.readPublicCampaigns("10"), exports.readPublicCircleTestnet("tino-relief"), exports.readPublicCampaignDonors("6", "9")]);
  assert.deepEqual(calls.map(call => call.url), ["/api/public/campaigns?before=10", "/api/public/circles-testnet?circleId=tino-relief", "/api/public/campaign-donors?campaignId=6&before=9"]);
  for (const { options } of calls) {
    assert.equal(options.method, "GET"); assert.equal(options.credentials, "same-origin"); assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error"); assert.ok(options.signal instanceof AbortSignal); assert.equal(options.body, undefined);
  }
});

test("AbortSignal.any is filled in before the app runs on browsers that lack it (Chrome < 116, Safari < 17.4)", () => {
  type Signals = { timeout?: typeof AbortSignal.timeout; any?: typeof AbortSignal.any };
  const load = (signals: Signals) => runInNewContext(compile("../instrumentation-client.ts"), { AbortSignal: signals, AbortController, exports: {} });
  const old: Signals = { timeout: AbortSignal.timeout };
  load(old);
  assert.equal(typeof old.any, "function");
  const own = new AbortController(), other = new AbortController();
  const either = old.any!([own.signal, other.signal]);
  assert.equal(either.aborted, false);
  other.abort("left");
  assert.equal(either.aborted, true);
  assert.equal(either.reason, "left");
  own.abort("later");
  assert.equal(either.reason, "left");
  const done = new AbortController();
  done.abort("already");
  assert.equal(old.any!([new AbortController().signal, done.signal]).reason, "already");
  // A browser that has it keeps its own.
  const current: Signals = { any: AbortSignal.any };
  load(current);
  assert.equal(current.any, AbortSignal.any);
});

test("the phone's time zone goes to the server in a cookie, so a receipt drawn there reads the phone's time (React #418)", async () => {
  const { TIME_ZONE_COOKIE, viewerTimeZone } = await import("../lib/time-zone.ts");
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const run = (cookie: string) => {
    const document = { cookie };
    runInNewContext(compile("../instrumentation-client.ts"), { AbortSignal, AbortController, Intl, document, exports: {} });
    return document.cookie;
  };
  assert.equal(run(""), `${TIME_ZONE_COOKIE}=${zone}; path=/; max-age=31536000; samesite=lax`);
  // Already there: nothing is written again.
  assert.equal(run(`a=1; ${TIME_ZONE_COOKIE}=${zone}`), `a=1; ${TIME_ZONE_COOKIE}=${zone}`);
  // The server takes only a zone it knows; anything else leaves the host's zone, as before.
  assert.equal(viewerTimeZone("Asia/Jakarta"), "Asia/Jakarta");
  for (const value of [undefined, "", "Mars/Olympus", "x".repeat(65)]) assert.equal(viewerTimeZone(value), undefined);
  const page = readFileSync(new URL("../app/activity/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /timeZone=\{viewerTimeZone\(\(await cookies\(\)\)\.get\(TIME_ZONE_COOKIE\)\?\.value\)\}/);
});
