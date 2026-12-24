import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  HOME_TICKER_CAUSES, HOME_TICKER_PER_CAUSE, causeV2TickerOpen, parseTickerCauseIds, readCauseV2TickerPage,
  type CauseV2TickerCampaign, type CauseV2TickerReads,
} from "../lib/cause-v2-recent-donations.ts";
import * as stroopsDisplay from "../lib/format-stroops-display.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as usdcMoney from "../lib/usdc-money.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const NOW = 1_796_352_267n;
const hash = (n: number) => n.toString(16).padStart(64, "0");
const owner = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wallet = (n: number) => `G${String.fromCharCode(65 + (n % 26)).repeat(55)}`;

function campaign(id: string, changes: Partial<CauseV2TickerCampaign> = {}): CauseV2TickerCampaign {
  return { id, state: "Funding", paused: false, unlisted: false, createdAt: String(NOW - 86_400n), goal: "100000000000",
    netTotal: "1000000000", config: { fundingDeadline: String(NOW + 86_400n) }, ...changes };
}

/** A confirmed donation `n` to cause `campaignId`, `minutes` before the clock. */
function donation(n: number, campaignId: string, minutes: number, changes: Record<string, unknown> = {}, receipt: Record<string, unknown> = {}) {
  return { owner_id: owner(n), wallet_address: wallet(n), campaign_id: campaignId, action: "donate", status: "confirmed",
    transaction_hash: hash(n), confirmed_at: new Date((Number(NOW) - minutes * 60) * 1000).toISOString(),
    receipt: { campaignId, action: "donate", amountUsd: "10.00", grossStroops: String(10_000_000 * n), ...receipt }, ...changes };
}

type Fixture = {
  campaigns?: Record<string, CauseV2TickerCampaign | null>;
  operations?: Record<string, unknown[]>;
  displays?: unknown[];
  wallets?: unknown[];
  registry?: Record<string, unknown>;
};

function reads(fixture: Fixture) {
  const calls = { operations: [] as string[], displays: [] as string[][], wallets: [] as string[][], usernameOf: [] as string[] };
  const api: CauseV2TickerReads = {
    async campaigns(ids) { return { now: NOW, campaigns: ids.map(id => fixture.campaigns ? fixture.campaigns[id] ?? null : campaign(id)) }; },
    async operations(id, limit) { calls.operations.push(id); return (fixture.operations?.[id] ?? []).slice(0, limit); },
    async displays(hashes) { calls.displays.push(hashes); return fixture.displays ?? []; },
    async wallets(owners) { calls.wallets.push(owners); return fixture.wallets ?? []; },
    async usernameOf(address) {
      calls.usernameOf.push(address);
      const answer = fixture.registry?.[address];
      if (answer instanceof Error) throw answer;
      return answer ?? null;
    },
  };
  return { api, calls };
}

test("every donor reads Anonymous by default: no opt-in row, an opt-in that is off, or one from another owner", async () => {
  const { api, calls } = reads({
    operations: { "29": [donation(1, "29", 1), donation(2, "29", 2)], "26": [donation(3, "26", 3)] },
    displays: [
      { transaction_hash: hash(2), owner_id: owner(2), show_username: false },
      { transaction_hash: hash(3), owner_id: owner(9), show_username: true },
    ],
    wallets: [{ user_id: owner(9), public_key: wallet(9), username: "someone_else" }],
    registry: { [wallet(9)]: "someone_else" },
  });
  const page = await readCauseV2TickerPage(["29", "26"], api);
  assert.equal(page.now, NOW.toString());
  assert.deepEqual(page.causes.map(cause => [cause.id, cause.recentDonors.map(row => row.display.kind)]),
    [["29", ["anonymous", "anonymous"]], ["26", ["anonymous"]]]);
  assert.deepEqual(calls.usernameOf, [], "no registry read without a matching opt-in");
});

test("an opted-in donor shows their @username only while the registry still gives the donating wallet that name", async () => {
  const operations = { "29": [donation(1, "29", 1), donation(2, "29", 2)], "26": [donation(3, "26", 3), donation(4, "26", 4)] };
  const displays = [1, 2, 3, 4].map(n => ({ transaction_hash: hash(n), owner_id: owner(n), show_username: true }));
  const wallets = [
    { user_id: owner(1), public_key: wallet(1), username: "jamamam" },
    // The registry moved this name on (renamed or released): Anonymous.
    { user_id: owner(2), public_key: wallet(2), username: "old_name" },
    // The registry read fails: Anonymous.
    { user_id: owner(3), public_key: wallet(3), username: "rina_p" },
    // The owner's cached wallet is not the wallet that gave: Anonymous, and the registry is never asked.
    { user_id: owner(4), public_key: wallet(14), username: "moved_wallet" },
  ];
  const { api, calls } = reads({ operations, displays, wallets,
    registry: { [wallet(1)]: "jamamam", [wallet(2)]: "new_name", [wallet(3)]: new Error("RPC down"), [wallet(14)]: "moved_wallet" } });
  const page = await readCauseV2TickerPage(["29", "26"], api);
  assert.deepEqual(page.causes.flatMap(cause => cause.recentDonors.map(row => row.display)), [
    { kind: "public_handle", handle: "jamamam" }, { kind: "anonymous" }, { kind: "anonymous" }, { kind: "anonymous" },
  ]);
  assert.deepEqual(calls.usernameOf.sort(), [wallet(1), wallet(2), wallet(3)].sort(), "only opted-in donating wallets are looked up");
});

test("a registry answer that is not a valid username, or no answer, never names a donor", async () => {
  for (const answer of [null, undefined, "", "Has Spaces", { username: "jamamam" }]) {
    const { api } = reads({ operations: { "29": [donation(1, "29", 1)] },
      displays: [{ transaction_hash: hash(1), owner_id: owner(1), show_username: true }],
      wallets: [{ user_id: owner(1), public_key: wallet(1), username: "jamamam" }], registry: { [wallet(1)]: answer } });
    const page = await readCauseV2TickerPage(["29"], api);
    assert.deepEqual(page.causes[0].recentDonors[0].display, { kind: "anonymous" }, String(answer));
  }
});

test("a failed opt-in or wallet read leaves donors Anonymous; a failed donation or Stellar read fails the page", async () => {
  const operations = { "29": [donation(1, "29", 1)] };
  const optIn = [{ transaction_hash: hash(1), owner_id: owner(1), show_username: true }];
  const named = [{ user_id: owner(1), public_key: wallet(1), username: "jamamam" }];
  for (const broken of ["displays", "wallets"] as const) {
    const { api } = reads({ operations, displays: optIn, wallets: named, registry: { [wallet(1)]: "jamamam" } });
    api[broken] = async () => { throw new Error("Supabase down"); };
    const page = await readCauseV2TickerPage(["29"], api);
    assert.deepEqual(page.causes[0].recentDonors[0].display, { kind: "anonymous" }, broken);
  }
  const failedRows = reads({ operations });
  failedRows.api.operations = async () => { throw new Error("Supabase down"); };
  await assert.rejects(() => readCauseV2TickerPage(["29"], failedRows.api));
  const noClock = reads({ operations });
  noClock.api.campaigns = async ids => ({ now: 0n, campaigns: ids.map(id => campaign(id)) });
  await assert.rejects(() => readCauseV2TickerPage(["29"], noClock.api), /clock/);
});

test("only confirmed donate operations whose receipt names the cause are shown, at the receipt's gross stroops", async () => {
  const { api } = reads({ operations: { "29": [
    donation(1, "29", 1, { status: "pending" }),
    donation(2, "29", 2, { status: "failed" }),
    donation(3, "29", 3, { status: "submitting" }),
    donation(4, "29", 4, { action: "refund" }),
    donation(5, "29", 5, {}, { campaignId: "28" }),
    donation(6, "29", 6, { campaign_id: "28" }),
    donation(7, "29", 7, {}, { action: "release" }),
    donation(8, "29", 8, {}, { grossStroops: "0" }),
    donation(9, "29", 9, { confirmed_at: null }),
    donation(10, "29", 10, { transaction_hash: "not-a-hash" }),
    donation(11, "29", 11),
  ] } });
  // Six rows are read per cause, so the confirmed one past them is not reached: the cause shows nothing rather than a
  // pending gift.
  assert.deepEqual((await readCauseV2TickerPage(["29"], api)).causes, []);
  const { api: confirmed } = reads({ operations: { "29": [
    donation(1, "29", 1, { status: "pending" }), donation(2, "29", 2, { action: "refund" }), donation(3, "29", 3),
  ] } });
  const page = await readCauseV2TickerPage(["29"], confirmed);
  assert.deepEqual(page.causes, [{ id: "29", recentDonors: [
    { id: "1", amountStroops: "30000000", createdAt: String(NOW - 180n), display: { kind: "anonymous" } },
  ] }]);
});

test("at most two donations per cause, newest first, and at most eight causes in the order Home asked", async () => {
  const ids = ["40", "39", "38", "37", "36", "35", "34", "33", "32", "31"];
  const operations = Object.fromEntries(ids.map((id, index) => [id, [
    donation(index * 10 + 1, id, 30), donation(index * 10 + 2, id, 10), donation(index * 10 + 3, id, 20),
  ]]));
  const { api, calls } = reads({ operations });
  const page = await readCauseV2TickerPage(ids, api);
  assert.equal(HOME_TICKER_CAUSES, 8);
  assert.equal(HOME_TICKER_PER_CAUSE, 2);
  assert.deepEqual(page.causes.map(cause => cause.id), ids.slice(0, 8));
  assert.deepEqual(calls.operations, ids.slice(0, 8), "the ninth and tenth causes are never read");
  for (const cause of page.causes) {
    assert.equal(cause.recentDonors.length, 2);
    assert.deepEqual(cause.recentDonors.map(row => row.id), ["1", "2"]);
    assert.deepEqual(cause.recentDonors.map(row => row.createdAt), [String(NOW - 600n), String(NOW - 1200n)]);
  }
});

// Ariq, 25 Dec 2026: the web version's cause popup showed two gifts, the strip's cap. It asks for four of its one cause,
// each under its own transaction hash, which that cause's Activity already shows, so a donor's comment finds its gift.
test("one cause's popup gets its four newest gifts by transaction hash; a cause with fewer has what it has", async () => {
  const gifts = [1, 2, 3, 4, 5, 6].map(n => donation(n, "29", n));
  const { api } = reads({ operations: { "29": [donation(9, "29", 0, { status: "pending" }), ...gifts], "26": gifts.slice(0, 3).map(row => ({ ...row, campaign_id: "26", receipt: { ...row.receipt, campaignId: "26" } })) } });
  const popup = await readCauseV2TickerPage(["29"], api, "v2", 4);
  assert.deepEqual(popup.causes[0].recentDonors.map(row => [row.id, row.amountStroops]), [1, 2, 3, 4].map(n => [hash(n), String(10_000_000 * n)]));
  assert.deepEqual((await readCauseV2TickerPage(["26"], api, "v2", 4)).causes[0].recentDonors.map(row => row.id), [1, 2, 3].map(hash));
  // Nothing else is new in it, and Home's strip keeps its two, by their place.
  assert.doesNotMatch(JSON.stringify(popup), /G[A-Z2-7]{55}|[0-9a-f]{8}-[0-9a-f]{4}-|wallet|owner|receipt/i);
  assert.deepEqual((await readCauseV2TickerPage(["29"], api)).causes[0].recentDonors.map(row => row.id), ["1", "2"]);
});

test("causes that are not open as Home counts them are left out and never read from Supabase", async () => {
  const campaigns: Record<string, CauseV2TickerCampaign | null> = {
    "1": campaign("1"),
    "2": campaign("2", { paused: true }),
    "3": campaign("3", { unlisted: true }),
    "4": campaign("4", { state: "Closed" }),
    "5": campaign("5", { config: { fundingDeadline: String(NOW) } }),
    "6": campaign("6", { netTotal: "100000000000" }),
    "7": campaign("7", { createdAt: String(NOW + 1n) }),
    "8": null,
  };
  const operations = Object.fromEntries(Object.keys(campaigns).map(id => [id, [donation(Number(id), id, 1)]]));
  const { api, calls } = reads({ campaigns, operations });
  const page = await readCauseV2TickerPage(Object.keys(campaigns), api);
  assert.deepEqual(page.causes.map(cause => cause.id), ["1"]);
  assert.deepEqual(calls.operations, ["1"]);
  assert.equal(causeV2TickerOpen(campaign("9"), "10", NOW), false, "a campaign read for another id is not open");
});

test("the page carries no wallet address, owner id or transaction hash, only what the strip prints", async () => {
  const { api } = reads({ operations: { "29": [donation(1, "29", 1), donation(2, "29", 2)] },
    displays: [{ transaction_hash: hash(1), owner_id: owner(1), show_username: true }],
    wallets: [{ user_id: owner(1), public_key: wallet(1), username: "jamamam" }], registry: { [wallet(1)]: "jamamam" } });
  const page = await readCauseV2TickerPage(["29"], api);
  const json = JSON.stringify(page);
  for (const secret of [wallet(1), wallet(2), owner(1), owner(2), hash(1), hash(2)]) assert.equal(json.includes(secret), false, secret);
  assert.doesNotMatch(json, /G[A-Z2-7]{55}|[a-f0-9]{64}|[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.doesNotMatch(json, /wallet|owner|hash|amountUsd|receipt/i);
  for (const cause of page.causes) {
    assert.deepEqual(Object.keys(cause).sort(), ["id", "recentDonors"]);
    for (const row of cause.recentDonors) assert.deepEqual(Object.keys(row).sort(), ["amountStroops", "createdAt", "display", "id"]);
  }
});

test("a donor shown by @username carries their public photo, addressed by @username; Anonymous donors never get one", async () => {
  const operations = { "29": [donation(1, "29", 1), donation(2, "29", 2)], "26": [donation(3, "26", 3)] };
  const displays = [1, 3].map(n => ({ transaction_hash: hash(n), owner_id: owner(n), show_username: true }));
  const wallets = [{ user_id: owner(1), public_key: wallet(1), username: "jamamam" }, { user_id: owner(3), public_key: wallet(3), username: "rina_p" }];
  const asked: string[][] = [];
  const { api } = reads({ operations, displays, wallets, registry: { [wallet(1)]: "jamamam", [wallet(3)]: "rina_p" } });
  let registryDone = false;
  const usernameOf = api.usernameOf;
  api.usernameOf = async address => { await new Promise(resolve => setTimeout(resolve, 5)); registryDone = true; return usernameOf(address); };
  api.photos = async candidates => {
    asked.push([...candidates]);
    assert.equal(registryDone, false, "the photo lookup starts beside the registry reads, not after them");
    // Only @jamamam's wallet has a photo; @rina_p reads initials.
    return new Map(candidates.includes(wallet(1)) ? [[wallet(1), "AAAAAAAAAAAAAAAA"]] : []);
  };
  const page = await readCauseV2TickerPage(["29", "26"], api);
  assert.deepEqual(page.causes.flatMap(cause => cause.recentDonors.map(row => row.display)), [
    { kind: "public_handle", handle: "jamamam", photoUrl: "/api/public/account-photo/jamamam?v=AAAAAAAAAAAAAAAA" },
    { kind: "anonymous" }, { kind: "public_handle", handle: "rina_p" },
  ]);
  // The photo read gets only the opted-in donors' wallets (never an Anonymous donor's), the URL names the @username,
  // and the page itself still carries no wallet address.
  assert.deepEqual(asked, [[wallet(1), wallet(3)]]);
  assert.doesNotMatch(JSON.stringify(page), /G[A-Z2-7]{55}/);

  // A wallet the registry no longer names reads Anonymous, and its photo `v` is never used.
  const renamed = reads({ operations, displays, wallets, registry: { [wallet(1)]: "someone_else", [wallet(3)]: "rina_p" } });
  renamed.api.photos = async () => new Map([[wallet(1), "AAAAAAAAAAAAAAAA"]]);
  const moved = await readCauseV2TickerPage(["29", "26"], renamed.api);
  assert.doesNotMatch(JSON.stringify(moved), /account-photo/);

  const failing = reads({ operations, displays, wallets, registry: { [wallet(1)]: "jamamam", [wallet(3)]: "rina_p" } });
  failing.api.photos = async () => { throw new Error("Photo lookup down"); };
  const fallback = await readCauseV2TickerPage(["29", "26"], failing.api);
  assert.deepEqual(fallback.causes.flatMap(cause => cause.recentDonors.map(row => row.display)),
    [{ kind: "public_handle", handle: "jamamam" }, { kind: "anonymous" }, { kind: "public_handle", handle: "rina_p" }]);
});

test("a donation confirmed after the ledger clock is dated at the clock, so Home's parser keeps it", async () => {
  const { api } = reads({ operations: { "29": [donation(1, "29", -1)] } });
  const page = await readCauseV2TickerPage(["29"], api);
  assert.equal(page.causes[0].recentDonors[0].createdAt, NOW.toString());
});

test("the route accepts one to eight distinct Cause v2 ids and nothing else", () => {
  assert.deepEqual(parseTickerCauseIds("29"), ["29"]);
  assert.deepEqual(parseTickerCauseIds("29,26,1"), ["29", "26", "1"]);
  assert.deepEqual(parseTickerCauseIds("1,2,3,4,5,6,7,8"), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  for (const bad of [null, "", "1,2,3,4,5,6,7,8,9", "0", "01", "-1", "1,1", "1,,2", "v2-1", "1 2", "18446744073709551616", "1;2"])
    assert.equal(parseTickerCauseIds(bad), null, String(bad));
  // Each namespace's route names its key; the shared handler (lib/server/causePublicRoutes.ts) does the work.
  assert.match(source("../app/api/public/cause-campaign-v2/recent-donations/route.ts"), /causeRecentDonationsGET\(request, "v2"\)/);
  assert.match(source("../app/api/public/cause-campaign-v3/recent-donations/route.ts"), /causeRecentDonationsGET\(request, "v3"\)/);
  const route = source("../lib/server/causePublicRoutes.ts");
  assert.match(route, /\[\.\.\.query\.keys\(\)\]\.every\(name => name === "ids" \|\| name === "at" \|\| name === "rows"\) && query\.getAll\("ids"\)\.length === 1/);
  // `at` (Home's Realtime push, ms) is optional, at most once and digits only; it only names an edge copy.
  assert.match(route, /at\.length <= 1 && at\.every\(value => \/\^\\d\{1,13\}\$\/\.test\(value\)\)/);
  // The catalog's edge rule, on ok pages only; errors are never cached.
  assert.match(route, /"Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20"/);
  // Ticker ids name the deployment: every page says which namespace answered, so Home keys its rows `v2-29` / `v3-4`.
  assert.match(route, /result\.ok \? Response\.json\(\{ ok: true, page: \{ deployment: key, \.\.\.result\.page \} \}, \{ status: 200, headers: edge\(noSniff\) \}\)\n\s+: Response\.json\(result, \{ status: 503, headers: noSniff \}\)/);
  const server = source("../lib/server/causeV2Ticker.ts");
  assert.match(server, /\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)/);
  assert.match(server, /\.eq\("show_username", true\)/);
  assert.match(server, /readContract\(CONTRACTS\.usernameRegistry, "username_of", \[sc\.addr\(wallet\)\]\)/);
  // The namespace's deployment token (Cause v2: the XLM SAC, lib/server/causeDeployments.ts).
  assert.match(server, /campaign\.config\.token === deployment\?\.tokenSac/);
});

test("the strip's figure is the prototype's usdShort from the shared quote, or the XLM given without one", () => {
  const amounts = {} as typeof import("../lib/ui/cause-amounts.ts");
  runInNewContext(ts.transpileModule(source("../lib/ui/cause-amounts.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: amounts, require: (name: string) => name === "@/lib/format-stroops-display" ? stroopsDisplay : name === "@/lib/market-prices" ? marketPrices : name === "@/lib/usdc-money" ? usdcMoney : (() => { throw new Error(name); })() });
  const at = Math.floor(Date.now() / 1000);
  const quote = (age = 0, usd = 0.2) => ({ status: "fresh", source: "CoinGecko", fetchedAt: at - age, assets: {
    xlm: { prices: { usd, php: 11, idr: 3200, vnd: 5000 }, updatedAt: at - age },
    usdc: { prices: { usd: 1, php: 56, idr: 16000, vnd: 25000 }, updatedAt: at - age } } }) as never;
  // Copied into this realm: the module ran in its own context.
  const figure = (stroops: string, prices: never | null) => ({ ...amounts.causeTickerAmount(stroops, prices) });
  assert.deepEqual(figure("250000000", quote()), { text: "$5", estimate: true });
  assert.deepEqual(figure("262500000", quote()), { text: "$5.25", estimate: true });
  assert.deepEqual(figure("414296695888", quote(0, 0.1158)), { text: "$4,797.56", estimate: true });
  assert.deepEqual(figure("250000000", null), { text: "25.00 XLM", estimate: false });
  // Past the quote's age limit the estimate is gone, as on the cards.
  assert.deepEqual(figure("250000000", quote(600)), { text: "25.00 XLM", estimate: false });
  // A gift worth less than a cent is never "$0".
  assert.deepEqual(figure("1", quote()), { text: "0.00 XLM", estimate: false });
});
