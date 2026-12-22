import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { memoizeSuccess } from "../lib/server/memoize-success.ts";
import { FEATURED_DISASTER_UNAVAILABLE, validFeaturedDisaster } from "../lib/featured-disaster.ts";
import { homeVaultBalance } from "../lib/home-vault.ts";
import { splitStroopsEqually } from "../lib/split-stroops.ts";
import { tabsToWarm, WARM_TABS } from "../lib/ui/app-tabs.ts";
import { connectionAllowsExtras, whenScreenSettled, type SettleEnv } from "../lib/ui/screen-settled.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";
import { keepCauseCard, keptCauseCard } from "../lib/ui/cause-card-handoff.ts";

// Owner feedback (4 Dec 2026): sections load on their own and nothing makes the whole screen wait. These tests pin the
// read-path pieces behind that: shared deployment checks, public GETs beside Server Actions, edge caching that never
// keeps a failure or a stale quote, and the SDK-free Vault split.

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(source(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
/**
 * The real shared-snapshot module over a stand-in `unstable_cache` (Next's data cache is not available outside a server):
 * by default a pass-through, so each call reaches the reader; `keep` remembers what the wrapped read returned.
 */
function snapshotModule(keep?: Map<string, unknown>) {
  const exports = {} as typeof import("../lib/server/publicCatalogSnapshot.ts");
  const unstable_cache = (read: (...args: unknown[]) => Promise<unknown>, keyParts: string[]) => async (...args: unknown[]) => {
    const key = JSON.stringify([keyParts, args]);
    if (keep?.has(key)) return keep.get(key);
    const value = await read(...args);
    keep?.set(key, value);
    return value;
  };
  runInNewContext(compile("../lib/server/publicCatalogSnapshot.ts"), { exports, Error,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "next/cache") return { unstable_cache };
      if (instantTapStub(name)) return instantTapStub(name);
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return exports;
}
function route(path: string, dependencies: Record<string, unknown>) {
  const exports = {} as { GET(request: Request): Promise<Response> };
  runInNewContext(compile(path), { exports, URL, Response,
    require(name: string) { if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`); return dependencies[name]; },
  });
  return exports.GET;
}
/**
 * The Cause v2-WASM routes are thin wrappers over lib/server/causePublicRoutes.ts: that module runs for real here, with
 * Cause v2 pinned and listed (the rollout off) and only the named reader stubbed.
 */
function causeRoute(path: string, reader: string, read: () => Promise<unknown>) {
  const handlers = {} as Record<string, unknown>;
  const v2 = { key: "v2", contractId: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z" };
  const dependencies: Record<string, unknown> = {
    "server-only": {}, "@/lib/cause-v2-recent-donations": { parseTickerCauseIds: (value: string | null) => value ? value.split(",") : null },
    "@/lib/home-campaigns": {},
    "@/lib/server/causeCampaignV2": new Proxy({}, { get: (_target, name) => name === reader ? read : () => { throw new Error(`Unexpected ${String(name)}`); } }),
    "@/lib/server/causeDeployments": { causeDeployment: (key: string) => key === "v2" ? v2 : null,
      causeDeploymentListed: (deployment: { key: string }) => deployment.key !== "v3", causeDeploymentListingRole: () => "current" },
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null, causeV2HarnessCatalogPage: () => null },
    "@/lib/server/causeV2Ticker": { publicCauseV2TickerPage: read }, "@/lib/server/usdcRollout": { usdcRolloutPhase: () => "off" },
    "@/lib/server/publicCatalogSnapshot": snapshotModule(),
  };
  runInNewContext(compile("../lib/server/causePublicRoutes.ts"), { exports: handlers, URL, Response, Buffer,
    require(name: string) { if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`); return dependencies[name]; },
  });
  return route(path, { "@/lib/server/causePublicRoutes": handlers });
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("a deployment check is shared while in flight, kept for its lifetime, and a failure is never kept", async () => {
  let now = 1_000;
  let reads = 0;
  let gate = deferred<string>();
  const check = memoizeSuccess(() => { reads++; return gate.promise; }, 60_000, () => now);
  const first = check(), second = check();
  assert.equal(reads, 1, "concurrent callers share one read");
  gate.resolve("CONTRACT");
  assert.deepEqual(await Promise.all([first, second]), ["CONTRACT", "CONTRACT"]);
  now += 59_999;
  assert.equal(await check(), "CONTRACT");
  assert.equal(reads, 1, "kept for the lifetime");
  now += 1;
  gate = deferred<string>();
  const expired = check();
  assert.equal(reads, 2, "read again once the lifetime is over");
  gate.reject(new Error("RPC down"));
  await assert.rejects(expired, /RPC down/);
  gate = deferred<string>();
  const retry = check();
  assert.equal(reads, 3, "a failure is not kept: the next caller reads again");
  gate.resolve("CONTRACT");
  assert.equal(await retry, "CONTRACT");
  check.reset();
  gate = deferred<string>();
  void check();
  assert.equal(reads, 4);
});

test("only immutable deployment facts are memoized, not balances, totals or campaigns", () => {
  const v1Memoized = [...source("../lib/server/causeCampaignV1.ts").matchAll(/memoizeSuccess\((\w+)/g)].map(match => match[1]);
  assert.deepEqual(v1Memoized, ["readVerifiedCauseV1Deployment"], "Cause v1: one memoized read");
  const v2 = source("../lib/server/causeCampaignV2.ts");
  // [C20] Every Cause v2-WASM deployment (v2, and v3 once pinned) shares ONE keyed memoized reader, keyed by contract id.
  assert.deepEqual([...v2.matchAll(/memoizeSuccess\((\w+)/g)].map(match => match[1]), [], "Cause v2: no unkeyed memoized read");
  assert.deepEqual([...v2.matchAll(/memoizeSuccessByKey\((\w+)/g)].map(match => match[1]), ["readVerifiedCauseDeployment"],
    "Cause v2: one keyed memoized deployment reader");
  // The catalog page's independent reads overlap.
  assert.match(v2, /const \[now, catalog\] = await Promise\.all\(\[readContract\(contractId, "clock"\),\s*readPublishedCauseV2CatalogMetadata/);
  assert.match(v2, /const trendingRead = catalog\.rows\.length \? readCauseV2Trending\(contractId\) : Promise\.resolve\(null\);/);
  assert.match(v2, /const usernameRead = readContract\(CONTRACTS\.usernameRegistry, "username_of", \[sc\.addr\(campaign\.config\.creator\)\]\)\.catch/);
});

test("public reads let Vercel's edge keep only verified answers, and browsers always ask again", async () => {
  const ok = { ok: true, page: { causes: [] } };
  const failed = { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." };
  for (const [path, module, name] of [
    ["../app/api/public/cause-campaign-v2/catalog/route.ts", "@/lib/server/causeCampaignV2", "publicCauseV2Catalog"],
    ["../app/api/public/cause-campaign-v1/catalog/route.ts", "@/lib/server/causeCampaignV1", "publicCauseV1Catalog"],
  ] as const) {
    let result: unknown = ok;
    const get = module === "@/lib/server/causeCampaignV2" ? causeRoute(path, name, async () => result)
      : route(path, { [module]: { [name]: async () => result }, "@/lib/server/causeDeployments": { causeDeploymentListed: () => true,
        causeDeploymentListingRole: () => "current" }, "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null },
      "@/lib/server/usdcRollout": { usdcRolloutPhase: () => "off" }, "@/lib/server/publicCatalogSnapshot": snapshotModule() });
    const good = await get(new Request("https://fixture.invalid/api/catalog"));
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("Cache-Control"), "no-store");
    // Catalog pages stay warm: 60 s fresh, then the stale copy answers at once while the edge refreshes it.
    assert.equal(good.headers.get("Vercel-CDN-Cache-Control"), "max-age=60, stale-while-revalidate=86400");
    result = failed;
    const bad = await get(new Request("https://fixture.invalid/api/catalog"));
    assert.equal(bad.status, 503);
    assert.equal(bad.headers.get("Cache-Control"), "no-store");
    assert.equal(bad.headers.get("Vercel-CDN-Cache-Control"), null, `${path}: a failure is never kept`);
    const invalid = await get(new Request("https://fixture.invalid/api/catalog?viewer=me"));
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get("Vercel-CDN-Cache-Control"), null);
  }
});

test("a public catalog snapshot keeps only verified answers, per key and arguments, and answers a failure as before", async () => {
  const kept = new Map<string, unknown>();
  const { publicCatalogSnapshot, CATALOG_EDGE_CACHE, CATALOG_SNAPSHOT_SECONDS } = snapshotModule(kept);
  assert.equal(CATALOG_EDGE_CACHE, "max-age=60, stale-while-revalidate=86400");
  assert.equal(CATALOG_SNAPSHOT_SECONDS, 60);
  let answer: { ok: boolean; error?: string } = { ok: false, error: "down" };
  let reads = 0;
  const read = publicCatalogSnapshot(["cause-catalog", "v3"], async (offset: number, browse: boolean) => {
    reads++;
    return { ...answer, page: offset + (browse ? 1 : 0) };
  });
  assert.deepEqual(await read(0, true), { ok: false, error: "down", page: 1 });
  assert.equal(kept.size, 0, "a failure is never kept");
  answer = { ok: true };
  assert.deepEqual(await read(0, true), { ok: true, page: 1 });
  answer = { ok: false, error: "down" };
  assert.deepEqual(await read(0, true), { ok: true, page: 1 }, "the kept page answers while the reads fail");
  assert.deepEqual(await read(20, true), { ok: false, error: "down", page: 21 }, "each offset is its own snapshot");
  assert.equal(reads, 3);
  // The module reads no request input: no cookie, header or session can shape a kept page.
  assert.doesNotMatch(source("../lib/server/publicCatalogSnapshot.ts"), /cookies\(|headers\(|getUser|createClient/);
});

test("a market quote is kept at the edge only when fresh and never for a manual refresh", async () => {
  const fresh = { status: "fresh", source: "CoinGecko", fetchedAt: 1, assets: {} };
  let quote: unknown = fresh;
  const get = route("../app/api/market-prices/route.ts", { "@/lib/server/marketPrices": { getMarketPrices: async () => quote } });
  const kept = await get(new Request("https://salapi.app/api/market-prices"));
  assert.equal(kept.headers.get("Cache-Control"), "no-store");
  assert.equal(kept.headers.get("Vercel-CDN-Cache-Control"), "max-age=5, stale-while-revalidate=5");
  const manual = await get(new Request("https://salapi.app/api/market-prices?refresh=1"));
  assert.equal(manual.headers.get("Vercel-CDN-Cache-Control"), null);
  for (const status of ["stale", "unavailable"]) {
    quote = { ...fresh, status };
    const response = await get(new Request("https://salapi.app/api/market-prices"));
    assert.equal(response.headers.get("Vercel-CDN-Cache-Control"), null, `a ${status} quote reaches the function every time`);
  }
});

test("the Vault's running disaster and Home's pool balance are public GETs, kept at the edge only when verified", async () => {
  let featured: unknown = { ok: true, featured: null };
  const feed = causeRoute("../app/api/public/cause-campaign-v2/featured-disaster/route.ts", "publicCauseV2FeaturedDisaster", async () => featured);
  const good = await feed(new Request("https://fixture.invalid/api/public/cause-campaign-v2/featured-disaster"));
  assert.equal(good.status, 200); assert.equal(good.headers.get("Vercel-CDN-Cache-Control"), "max-age=60, stale-while-revalidate=86400");
  featured = { ok: false, error: FEATURED_DISASTER_UNAVAILABLE };
  const bad = await feed(new Request("https://fixture.invalid/api/public/cause-campaign-v2/featured-disaster"));
  assert.equal(bad.status, 503); assert.equal(bad.headers.get("Vercel-CDN-Cache-Control"), null);
  assert.equal((await feed(new Request("https://fixture.invalid/api/public/cause-campaign-v2/featured-disaster?x=1"))).status, 400);

  let balance: unknown = { ok: true, balance: "156501600000" };
  const pool = route("../app/api/public/disaster-vault/route.ts", { "@/lib/server/disasterV4Pool": { readDisasterV4PublicBalance: async () => balance },
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null } });
  const read = await pool(new Request("https://fixture.invalid/api/public/disaster-vault"));
  assert.deepEqual(await read.json(), { ok: true, balance: "156501600000" });
  assert.equal(read.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20");
  balance = { ok: false };
  const down = await pool(new Request("https://fixture.invalid/api/public/disaster-vault"));
  assert.equal(down.status, 503); assert.equal(down.headers.get("Vercel-CDN-Cache-Control"), null);
});

test("the featured disaster and the pool balance are accepted only in their verified shapes", () => {
  const featured = { id: "4", title: "Flood relief in Bekasi", summary: "Kits.", story: "Kits for 40 families.", location: "Bekasi, ID",
    coverSrc: "https://cdn.fixture/a.jpg", media: [{ url: "https://cdn.fixture/a.jpg", cover: true }], goal: "100000000", raised: "2500000",
    createdAt: "1799990000", state: "Funding", fundingDeadline: "1800000000", organizer: "biancacruz",
    organizerPhoto: "/api/public/account-photo/biancacruz?v=AbCdEfGhIjKlMnOp", donors: 12 };
  const second = { ...featured, id: "5", title: "Mud clean-up in Garut", organizer: null, organizerPhoto: null, donors: 0 };
  // Row H: every active disaster in catalog order; featured is the first.
  assert.deepEqual(validFeaturedDisaster({ ok: true, featured, disasters: [featured, second] }), { ok: true, featured, disasters: [featured, second] });
  assert.deepEqual(validFeaturedDisaster({ ok: true, featured: null, disasters: [] }), { ok: true, featured: null, disasters: [] });
  // An answer from before the list (an edge copy across the deploy) reads as its one disaster; one without the new
  // fields reads them as unknown.
  const { fundingDeadline: _deadline, organizer: _organizer, organizerPhoto: _photo, donors: _donors, ...older } = featured;
  assert.deepEqual(validFeaturedDisaster({ ok: true, featured: older }), { ok: true, featured: { ...older, fundingDeadline: null, organizer: null, organizerPhoto: null, donors: null },
    disasters: [{ ...older, fundingDeadline: null, organizer: null, organizerPhoto: null, donors: null }] });
  // Row I: the organizer's photo is kept only as the public photo route's exact URL; anything else shows initials.
  for (const stray of ["https://evil.example/a.jpg", "/api/public/account-photo/biancacruz", "/api/public/account-photo/biancacruz?v=short",
    "javascript:alert(1)", 7])
    assert.equal((validFeaturedDisaster({ ok: true, featured: { ...featured, organizerPhoto: stray } }) as { featured: { organizerPhoto: unknown } }).featured.organizerPhoto, null);
  // A snapshot from before the donor count (row H parity, 13 Dec 2026) reads it as unknown: the card shows no count.
  const countless = { ...featured, donors: undefined };
  assert.deepEqual(validFeaturedDisaster({ ok: true, featured: countless, disasters: [countless] }),
    { ok: true, featured: { ...countless, donors: null }, disasters: [{ ...countless, donors: null }] });
  assert.deepEqual(validFeaturedDisaster({ ok: true, featured: null }), { ok: true, featured: null, disasters: [] });
  const local = { ...featured, coverSrc: "/prototype-causes/campaign-bantayan.jpg", media: [{ url: "/prototype-causes/campaign-bantayan.jpg", cover: true }] };
  assert.deepEqual(validFeaturedDisaster({ ok: true, featured: local, disasters: [local] }), { ok: true, featured: local, disasters: [local] }, "a same-origin path is accepted");
  for (const disasters of [[second, featured], [featured, { ...second, organizer: "Not A Handle" }], [featured, { ...second, fundingDeadline: "soon" }], [featured, { ...second, donors: -1 }], [featured, { ...second, donors: "3" }], [featured, { ...second, donors: 1.5 }],
    Array.from({ length: 21 }, () => featured), "nope"])
    assert.deepEqual(validFeaturedDisaster({ ok: true, featured, disasters }), { ok: false, error: FEATURED_DISASTER_UNAVAILABLE });
  for (const broken of [{ ...featured, raised: "1.5" }, { ...featured, coverSrc: "http://cdn.fixture/a.jpg" }, { ...featured, id: "0" },
    { ...featured, media: [] }, { ...featured, media: [{ url: "javascript:alert(1)", cover: true }] }, { ...featured, title: " " },
    { ...featured, coverSrc: "//elsewhere.example/a.jpg" }])
    assert.deepEqual(validFeaturedDisaster({ ok: true, featured: broken }), { ok: false, error: FEATURED_DISASTER_UNAVAILABLE });
  assert.deepEqual(validFeaturedDisaster("nope"), { ok: false, error: FEATURED_DISASTER_UNAVAILABLE });
  assert.equal(homeVaultBalance({ ok: true, balance: "156501600000" }), "156501600000");
  for (const body of [{ ok: true, balance: "-1" }, { ok: true, balance: 15 }, { ok: false }, null, [], { ok: true, balance: "01" }])
    assert.equal(homeVaultBalance(body), null);
});

test("Home reads its wallet in one Server Action and its Vault tile with a GET, never three queued actions", () => {
  const home = source("../app/page.tsx");
  assert.match(home, /fresh => homeWalletOverview\(fresh\)/);
  assert.match(home, /: await homeWalletOverview\(\);/);
  assert.match(home, /readHomeVaultBalance\(request\.signal, at\)/);
  // Owner (13 Dec 2026): a confirmed gift anywhere reads the tile again past the edge copy (`?at=`), the picks too.
  assert.match(home, /noteLiveGift\(giftAt\);\s*void loadCatalog\(\);\s*void loadVault\(giftAt\);/);
  assert.doesNotMatch(home, /disasterV4State|walletState\(\)|myHandle\(\)/);
  const action = source("../app/home-read-actions.ts");
  assert.match(action, /^"use server";/);
  // Both reads in one action, side by side; Home asks for a USDC wallet's network-fee figure (Settings does not, PR-12).
  // The verified owner comes back with them, so the browser keeps the card for that account only (instant taps).
  assert.match(action, /await Promise\.allSettled\(\[walletState\(\{ networkFee: true \}\), myHandle\(fresh === true\), verifiedOwnerOrNull\(\)\]\)/);
  const vault = source("../components/screens/TransparencyScreen.tsx");
  assert.match(vault, /readFeaturedDisaster\(causeKey\)\.then\(setFeaturedResponse/);
  assert.doesNotMatch(vault, /disasterV4FeaturedResponse/);
});

test("the Vault ships without the Stellar SDK: a pure stroop split and an evidence appendix fetched on open", () => {
  assert.deepEqual(splitStroopsEqually("5"), [2n, 3n]);
  assert.deepEqual(splitStroopsEqually("16061538"), [8_030_769n, 8_030_769n]);
  for (const value of ["-1", "1.5", 1, null]) assert.equal(splitStroopsEqually(value), null);
  assert.doesNotMatch(source("../lib/split-stroops.ts"), /^\s*import\b/m);
  for (const path of ["../components/screens/TransparencyScreen.tsx", "../components/DisasterControls.tsx", "../components/DisasterPartnersV4.tsx"]) {
    const code = source(path);
    assert.doesNotMatch(code, /from "@\/lib\/disaster"/, `${path} must not import the SDK-backed validator module`);
    assert.doesNotMatch(code, /^import[^;]*from "@\/components\/screens\/CampaignScreen"/m, `${path} must not import the SDK-backed archive screen statically`);
  }
  const vault = source("../components/screens/TransparencyScreen.tsx");
  assert.match(vault, /const CampaignEvidence = dynamic\(\(\) => import\("@\/components\/screens\/CampaignScreen"\)/);
  assert.match(vault, /\{opened \? children : null\}/);
});

test("only data-free tab screens are warmed in full; Create keeps its session check on the server", () => {
  assert.deepEqual([...WARM_TABS], ["/app", "/causes", "/activity", "/you"]);
  assert.deepEqual(tabsToWarm("/"), ["/causes", "/activity", "/you"]);
  assert.deepEqual(tabsToWarm("/you"), ["/app", "/causes", "/activity"]);
  assert.ok(!tabsToWarm("/vault").includes("/create" as never));
  for (const [tab, page] of [["/activity", "../app/activity/(list)/page.tsx"], ["/you", "../app/you/page.tsx"]] as const) {
    const code = source(page);
    assert.doesNotMatch(code, /\bawait\b|cookies\(|headers\(|createSupabaseServer|readContract/, `${tab}'s server part must carry no data to be kept in a prefetch`);
  }
  // Donate's page carries its first list only when a guest opens it as a document (cause-v3-routes.test.mts runs it); the
  // warm-up and a tab tap ask for no HTML.
  const causes = source("../app/causes/page.tsx");
  assert.match(causes, /const draw = request\.get\("accept"\)\?\.includes\("text\/html"\) && !hasAuthCookie\(/);
  assert.match(causes, /<CauseV1CausesScreen first=\{draw \? await firstCausesList\(\) : null\} \/>/);
  assert.equal(causes.match(/\bawait\b/g)?.length, 2, "nothing else is read for it");
  // Home does the same (cause-v3-routes.test.mts runs it too).
  const home = source("../app/app/page.tsx");
  assert.match(home, /const draw = request\.get\("accept"\)\?\.includes\("text\/html"\) && !hasAuthCookie\(/);
  assert.match(home, /<Home first=\{draw \? await firstHomeCauses\(\) : null\} \/>/);
  assert.equal(home.match(/\bawait\b/g)?.length, 2, "nothing else is read for it");
});

test("the cause page streams Activity and has a route-level frame; the landing veil does not wait for figures", () => {
  const page = source("../app/cause/[id]/page.tsx");
  assert.match(page, /const activity = publicCauseV2Activity\(result\.contractId, result\.campaign\)\.catch\(\(\) => CAUSE_V2_ACTIVITY_EMPTY\);/);
  assert.doesNotMatch(page, /await Promise\.all\(\[[^\]]*publicCauseV2Activity/);
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /<ActivitySection only="User" donorCount=\{campaign\.donorCount\} activity=\{activity\}[\s\S]*loadingLabel=\{t\("Loading activity…"\)\}/);
  assert.match(detail, /if \(!isPending\(activity\)\) return <CauseActivityFeed activity=\{activity\} \{\.\.\.feed\} \/>;/,
    "a plain value renders without a boundary, as before");
  assert.match(detail, /const ActivitySection = memo\(/);
  assert.match(source("../app/cause/[id]/loading.tsx"), /<CauseDetailLoading \/>/);
  assert.match(source("../app/organizer/[username]/loading.tsx"), /<OrganizerLoading \/>/);
  const landing = source("../public/landing/landing.js");
  const heroReady = landing.slice(landing.indexOf("const heroReady"), landing.indexOf("void revealWhen"));
  assert.doesNotMatch(heroReady, /stats/i, "the hero veil waits for fonts and artwork, not for the Testnet figures");
  assert.match(source("../public/landing/lp.css"), /\.lp-stats\[data-state='loading'\] \.lp-n \{\s*visibility: visible;[^}]*animation: lp-stat-shimmer/);
});

test("tapped detail and flow screens draw their own frame at once while the server reads", () => {
  // A folder's loading.tsx also wraps its deeper pages, so Send, the vault home and Donate's amount keep theirs in a route
  // group around the screen itself: a success receipt or an archive page never swaps the screen before it for a blank.
  for (const [route, frame] of [["activity/[id]", "ActivityReceiptLoading"], ["donate/[id]/(amount)", "DonateLoading"],
    ["donate/[id]/review", "DonateLoading"], ["send/(form)", "SendLoading"], ["vault/(home)", "VaultLoading"],
    ["vault/contribute", "VaultLoading"], ["vault/legacy-v4", "VaultLoading"], ["notifications", "NotificationsLoading"]] as const) {
    assert.match(source(`../app/${route}/loading.tsx`), new RegExp(`<${frame} />`), `/${route} keeps its route-level frame`);
    assert.match(source(`../components/route-loading/${frame}.tsx`), /role="status" aria-busy="true"|role="status"/);
  }
  // Activity's list draws itself as its frame (no data on the server), in a group so a receipt keeps its own.
  assert.match(source("../app/activity/(list)/loading.tsx"), /<ActivityScreen \/>/);
  for (const folder of ["send", "vault", "donate/[id]", "activity"])
    assert.equal(existsSync(new URL(`../app/${folder}/loading.tsx`, import.meta.url)), false, `/${folder}: no folder-wide boundary`);
  assert.match(source("../components/route-loading/VaultLoading.tsx"), /if \(pathname !== "\/vault" && pathname !== "\/vault\/legacy-v4"\) return null;/);
});

test("Donate's frame names the cause the cause page just showed, never its figures (owner decision 5)", () => {
  assert.equal(keptCauseCard("v3-1"), null, "opened by a link: the shimmering line");
  keepCauseCard("v3-1", { title: "Clean water", cover: "https://media.example/c.jpg", organizer: "@pak_budi" });
  assert.deepEqual(keptCauseCard("v3-1"), { title: "Clean water", cover: "https://media.example/c.jpg", organizer: "@pak_budi" });
  assert.equal(keptCauseCard("v3-2"), null, "only the cause it was kept for");
  for (let n = 2; n <= 21; n++) keepCauseCard(`v3-${n}`, { title: `Cause ${n}`, cover: null, organizer: "GABCDE…WXYZ" });
  assert.equal(keptCauseCard("v3-1"), null, "past 20 causes the oldest goes");
  assert.equal(keptCauseCard("v3-21")?.title, "Cause 21");
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /useEffect\(\(\) => \{ keepCauseCard\(savedId, \{ title: campaign\.title, cover: media\.cover \?\? null, organizer: organizerName \}\); \},/);
  assert.match(detail, /href=\{`\/donate\/\$\{savedId\}`\}/, "kept under the id its Donate opens");
  const frame = source("../components/route-loading/DonateLoading.tsx");
  assert.match(frame, /const card = typeof params\?\.id === "string" \? keptCauseCard\(params\.id\) : null;/);
  // K2 (19 Dec 2026): Donate has no cause card. Its header names the cause, as the frame's header does at once.
  assert.match(source("../components/screens/CauseV2DonationScreen.tsx"), /header\(t\("Donate"\), campaign\.title\)/);
  assert.match(frame, /\{card \? <p>\{card\.title\}<\/p> : <SkeletonLine width="60%" \/>\}/);
  assert.doesNotMatch(frame, /netTotal|\.goal|raisedCents|usdShort|formatXlm|MediaImg/);
});
test("reduced motion stops every animation and transition in the app at once", () => {
  assert.match(source("../app/globals.css"),
    /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}\s*\}/);
});

test("every skeleton shimmer stands still under reduced motion and speaks one translated loading line", () => {
  const globals = source("../app/globals.css");
  // The one global switch stills the shimmer (source index.css); no file keeps a reduced-motion rule of its own for it.
  assert.match(globals, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}\s*\}/);
  assert.doesNotMatch(globals, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^@]*\.sl-skel/);
  const skeleton = source("../components/ui/LoadingSkeleton.tsx");
  assert.match(skeleton, /role="status" aria-busy="true"/);
  assert.match(skeleton, /<span className="sr-only">\{label\}<\/span>/);
  assert.match(skeleton, /sl-skel/);
});

// A tap waits on a prefetch of its screen still on the way, at the browser's lowest priority, behind the list's photos
// (owner report, 12 Dec 2026, PR #385 for the tab bar). An Activity row opens its receipt with the tap's own request.
test("Activity rows never prefetch their receipt, on sight or on hover, focus or press", () => {
  const code = source("../components/screens/ActivityScreen.tsx");
  assert.doesNotMatch(code, /router\.prefetch\(/);
  const receiptLink = code.match(/<Link href=\{detailHref\}[^>]*>/)?.[0] ?? "";
  assert.match(receiptLink, /prefetch=\{false\}/);
  assert.doesNotMatch(receiptLink, /onPointerEnter|onPointerDown|onFocus/);
});

test("Home's links never prefetch on sight; only the tab bar warms the four tab screens", () => {
  for (const path of ["../components/screens/PrototypeHomeScreen.tsx", "../components/HomeCausePicks.tsx", "../components/HomeDonationTicker.tsx"]) {
    const code = source(path);
    const links = code.match(/<Link\b[^>]*>/g) ?? [];
    assert.ok(links.length > 0, path);
    for (const link of links) assert.match(link, /prefetch=\{false\}/, `${path}: ${link.slice(0, 80)}`);
  }
  const nav = source("../components/BottomNav.tsx");
  assert.match(nav, /!connectionAllowsExtras\(navigator as Navigator & \{ connection\?: ConnectionHint \}\)/);
  assert.match(nav, /return whenScreenSettled\(\(\) => \{/);
  const settle = source("../lib/ui/screen-settled.ts");
  assert.match(settle, /screenSettled\(\{ loaded: env\.document\.readyState === "complete"/);
  assert.match(settle, /env\.window\.requestIdleCallback\(run/);
});

test("the phone page's veil lifts when the app's own screen is drawn in the frame, not at the frame's load", () => {
  const landing = source("../public/landing/landing.js");
  const ready = landing.slice(landing.indexOf("frameReady = new Promise"), landing.indexOf("// A screen change the history hooks miss"));
  assert.match(ready, /getElementById\("app-content"\)/);
  assert.match(ready, /getComputedStyle\(main\)\.overflowY === "auto"/);
  assert.match(ready, /frame\.addEventListener\("load", finish, \{ once: true \}\)/, "the frame's load still lifts it if the check cannot run");
  // The prototype's floors stay: never sooner than FLOOR_MS after the tap, never later than MAX_WAIT_MS.
  assert.match(landing, /FLOOR_MS = 1300/);
  assert.match(landing, /MAX_WAIT_MS = 3000/);
});

function settleEnv(page: { readyState: string; busy: number; now: number; lastResponse: number }, idle = false) {
  const timers: (() => void)[] = [];
  const idles: (() => void)[] = [];
  const env: SettleEnv = {
    window: { setTimeout: ((run: () => void) => timers.push(run)) as unknown as Window["setTimeout"], clearTimeout: () => {},
      ...(idle ? { requestIdleCallback: (run: () => void) => idles.push(run), cancelIdleCallback: () => {} } : {}) },
    document: { get readyState() { return page.readyState as DocumentReadyState; },
      getElementById: (() => ({ querySelectorAll: () => ({ length: page.busy }) })) as unknown as Document["getElementById"] },
    performance: { now: () => page.now, getEntriesByType: (() => [{ responseEnd: page.lastResponse }]) as unknown as Performance["getEntriesByType"] },
  };
  return { env, tick: (rounds = 1) => { for (let i = 0; i < rounds; i++) for (const run of timers.splice(0)) run(); }, idle: () => { for (const run of idles.splice(0)) run(); } };
}

test("optional loads wait for the screen to settle, then for idle, and give up on a screen that never settles", () => {
  const page = { readyState: "complete", busy: 1, now: 20_000, lastResponse: 1_000 };
  let runs = 0;
  const h = settleEnv(page, true);
  whenScreenSettled(() => runs++, h.env);
  h.tick(5); h.idle();
  assert.equal(runs, 0, "not while a section is busy");
  page.busy = 0; h.tick(1);
  assert.equal(runs, 0, "settled: handed to requestIdleCallback, not run yet");
  h.idle();
  assert.equal(runs, 1);
  const never = { readyState: "complete", busy: 1, now: 20_000, lastResponse: 1_000 };
  let late = 0;
  const g = settleEnv(never);
  whenScreenSettled(() => late++, g.env, { maxWaitMs: 2_000 });
  g.tick(10); never.busy = 0; g.tick(10);
  assert.equal(late, 0, "a screen still loading after the wait is left alone");
  assert.equal(connectionAllowsExtras({ connection: { saveData: true } }), false);
  assert.equal(connectionAllowsExtras({ connection: { effectiveType: "3g" } }), false);
  assert.equal(connectionAllowsExtras({ connection: { effectiveType: "4g" } }), true);
  assert.equal(connectionAllowsExtras({}), true);
});

test("Google's script loads only on Sign in; Home's guest card is Salapi's own link and loads none", () => {
  const code = source("../components/GoogleSignIn.tsx");
  assert.doesNotMatch(code, /variant|deferred|offstage|whenScreenSettled/, "no Home variant drawn off-stage any more");
  assert.match(code, /if \(button !== "identity" \|\| !container\) return;/);
  assert.doesNotMatch(source("../components/screens/PrototypeHomeScreen.tsx"), /GoogleSignIn|googleSignInConfig/);
  assert.match(source("../components/screens/SignInScreen.tsx"), /<GoogleSignIn config=\{gis\} next=\{next\} fallback/);
});

test("cause cards prefetch their loading frame except with Data Saver or on a 2G/3G-class connection", () => {
  const code = source("../components/screens/PrototypeCausesScreen.tsx");
  assert.equal((code.match(/const prefetch = useConnectionAllowsExtras\(\);/g) ?? []).length, 2, "FeaturedCard and SmallCard");
  assert.equal((code.match(/prefetch=\{prefetch \? undefined : false\}/g) ?? []).length, 2);
  assert.match(source("../lib/ui/useConnectionAllowsExtras.ts"), /useSyncExternalStore\(subscribe, \(\) => connectionAllowsExtras\(\{ connection: connection\(\) \}\), \(\) => true\)/);
});

