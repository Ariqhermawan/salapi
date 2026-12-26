import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import { IDS, loadRegistry, strict } from "./usdc-registry-fixture.mts";
import { addVolumeUnits, countLandingDonors, countSignups, sumDonationTips, sumSalapiUsdcSends, sumVaultContributions, summarizeLandingCauses, vaultContributionKey, type LandingStatsCause } from "../lib/landing-stats.ts";

const V1 = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const V2 = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
const wallet = (letter: string) => `G${letter.repeat(55)}`;
const cause = (contractId: string, id: string, creator: string, total: string, donorCount = 0): LandingStatsCause =>
  ({ contractId, id, creatorWallet: wallet(creator), total, donorCount });

test("the landing counts public causes, distinct organizers and the exact stroops they raised", () => {
  const summary = summarizeLandingCauses([
    cause(V1, "3", "A", "1000000000", 2),
    cause(V2, "3", "A", "25000000", 1), // the same number on another contract is another cause
    cause(V2, "4", "B", "99999999999999999999", 5),
    cause(V2, "4", "B", "99999999999999999999", 5), // a repeated row is counted once
  ]);
  assert.equal(summary.causes, 3);
  assert.equal(summary.organizers, 2);
  assert.equal(summary.raisedStroops, (1_000_000_000n + 25_000_000n + 99_999_999_999_999_999_999n).toString());
  assert.equal(summary.causeDonorFloor, 5);
  assert.deepEqual(summarizeLandingCauses([]), { organizers: 0, causes: 0, raisedStroops: "0", causeDonorFloor: 0 });
});

test("a malformed cause stops the count instead of becoming a figure", () => {
  assert.throws(() => summarizeLandingCauses([cause(V2, "1", "A", "12.5")]));
  assert.throws(() => summarizeLandingCauses([{ ...cause(V2, "1", "A", "1"), creatorWallet: "not-a-wallet" }]));
  assert.throws(() => summarizeLandingCauses([cause(V2, "1", "A", "1", -1)]));
});

test("donors are distinct wallets that gave to a public cause, never fewer than one cause's own count", () => {
  const causes = [cause(V1, "3", "A", "10"), cause(V2, "4", "B", "10")];
  const donations = [
    { contractId: V1, campaignId: "3", wallet: wallet("C") },
    { contractId: V2, campaignId: "4", wallet: wallet("C") }, // one person, two causes: one donor
    { contractId: V2, campaignId: "4", wallet: wallet("D") },
    { contractId: V2, campaignId: "9", wallet: wallet("E") }, // an unlisted or unpublished cause is not counted
    { contractId: V1, campaignId: "4", wallet: wallet("F") }, // the wrong contract is not counted
    { contractId: V2, campaignId: "4", wallet: "bad" },
  ];
  assert.equal(countLandingDonors(causes, donations, 1), 2);
  assert.equal(countLandingDonors(causes, donations, 4), 4);
  assert.equal(countLandingDonors(causes, [], 0), 0);
});

test("the landing reads its figures from the public route and never ships sample numbers", () => {
  const route = readFileSync(new URL("../app/api/public/landing-stats/route.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  // Owner, 11 Dec 2026 (the row sometimes never showed): the route answers with the last published count, one quick
  // read, and counts after the response only when that count is older than 30 s and this instance has none newer.
  assert.match(route, /const read = await readPublishedLandingStatsAt\(\);/);
  assert.match(server, /const published = await readPublishedSnapshot\(\)\.catch\(\(\) => null\);\n  if \(!published\) return readLandingStatsAt\(now\);\n  if \(now - published\.asOf >= FRESH_MS && !\(cached && cached\.expires > now\)\) refreshLandingStatsAfter\(\);\n  return published;/);
  // The seeded row (epoch, no figures) is never served as a count.
  assert.match(server, /if \(error \|\| !data\?\.stats \|\| typeof data\.stats !== "object" \|\| !\(asOf > 0\)\) return null;/);
  assert.match(server, /return Object\.values\(stats\)\.some\(figure => figure !== null\) \? \{ stats, asOf \} : null;/);
  // The daily digest still counts.
  assert.match(server, /export async function readLandingStats\(\): Promise<LandingStats \| null> \{\n  return \(await readLandingStatsAt\(\)\)\?\.stats \?\? null;/);
  assert.match(route, /every\(value => value === null\)[^]*status: 503[^]*no-store/);
  // Live within about a minute (owner, 10 Dec 2026): the landing reads every 30 s, the edge and the server keep 30 s.
  assert.match(route, /max-age=0, s-maxage=30, stale-while-revalidate=60/);
  assert.match(server, /const FRESH_MS = 30_000;/);
  // Both catalogs, as "See all" lists them (browse scope); the catalogs themselves leave unlisted causes out.
  assert.match(server, /publicCauseV1Catalog\(before, true\)/);
  assert.match(server, /publicCauseV2Catalog\(offset, true, deployment\)/);
  assert.match(server, /\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)/);
  assert.match(server, /if \(isLocalPreview\) return null;/);
});

test("a USDC cause's units are counted apart and never added to the XLM figure; XLM-only counts read as before", () => {
  const V3 = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
  const xlmOnly = summarizeLandingCauses([cause(V1, "3", "A", "1000000000", 2), cause(V2, "3", "B", "25000000", 1)]);
  assert.deepEqual(Object.keys(xlmOnly).sort(), ["causeDonorFloor", "causes", "organizers", "raisedStroops"]);
  const mixed = summarizeLandingCauses([cause(V2, "3", "A", "25000000", 1), { ...cause(V3, "3", "C", "20000000", 1), asset: "USDC" }]);
  assert.equal(mixed.raisedStroops, "25000000");
  assert.equal(mixed.raisedUsdcUnits, "20000000");
  assert.equal(mixed.causes, 2);
  assert.equal(mixed.organizers, 2);
});

test("once the phase is `default` the landing's raised figure is USDC, never XLM; phase only [C8]", () => {
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  const js = readFileSync(new URL("../public/landing/landing.js", import.meta.url), "utf8");
  assert.match(server, /const usdc = usdcListedPublicly\(\);/);
  assert.match(server, /if \(usdc\)\n\s+return \{ organizers: summary\.organizers, causes: summary\.causes, raisedStroops: null, raisedUsdcUnits: summary\.raisedUsdcUnits \?\? "0", sentUsdcUnits: sent === null \|\| tips === null \? null : \(BigInt\(sent\) \+ tips\)\.toString\(\), vaultUsdcUnits: vault, donors, signups \};/);
  assert.doesNotMatch(server, /usdcForUser/);
  // A USDC catalog joins only when listed (phase), so `off` and `preview` count exactly what they did. Cause v5's own switch is
  // run in scripts/cause-v5-lists.test.mts.
  assert.match(server, /filter\(deployment => deployment\.wasm !== 1 && counted\(deployment\)\)/);
  assert.match(server, /const counted = [^\n]*=> deployment\.key === "v5" \? causeV5Phase\(\) === "default" : causeDeploymentListed\(deployment\);/);
  assert.match(server, /\.\.\.\(deployment\.asset === "USDC" \? \{ asset: "USDC" as const \} : \{\}\)/);
  // The landing prefers the USDC figure and writes it as dollars; the XLM figure remains for `off`.
  const usdFigure = new Function(`const root = { lang: "en" }; ${js.match(/function numberLocale\(\) \{[^\n]+\}/)![0]}
    ${js.match(/function usdFigure\(units\) \{[^]*?\n {2}\}/)![0]} return usdFigure;`)() as (units: string) => string;
  assert.equal(usdFigure("20000000"), "$2");
  assert.equal(usdFigure("125000000"), "$12.50");
  assert.equal(usdFigure("12345670000000"), "$1,234,567");
  // number-flow rolls the same dollars, truncated the same way, formatted by the page's locale.
  const usdFlow = new Function("usdFigure", `${js.match(/function usdFlow\(units\) \{[^]*?\n {2}\}/)![0]} return usdFlow;`)(usdFigure) as
    (units: string) => { text: string; value: string; format: Intl.NumberFormatOptions; prefix: string };
  for (const units of ["20000000", "125000000", "611100000", "611190000", "12345670000000"]) {
    const flow = usdFlow(units);
    assert.equal(flow.prefix + new Intl.NumberFormat("en-US", flow.format).format(flow.value as unknown as number), usdFigure(units), units);
    assert.equal(flow.text, usdFigure(units));
  }
  assert.match(js, /raised: volume !== null \? usdFlow\(volume\)\n\s+: typeof stats\.raisedUsdcUnits === "string" && UNITS\.test\(stats\.raisedUsdcUnits\) \? usdFlow\(stats\.raisedUsdcUnits\)\n\s+: typeof stats\.raisedStroops === "string"/);
});

test("sign-ups are the accounts the admin panel counts as real or team, and only the count leaves the server", () => {
  const TEAM = "11111111-1111-4111-8111-111111111111";
  const user = (id: string, extra: object = {}) => ({ id, created_at: "2026-12-10T00:00:00Z", email: `${id}@gmail.com`, ...extra });
  const users = [
    user("a"), user("b"), // real
    user(TEAM.toUpperCase()), // team (IDs match case-insensitively): counted
    user("sim", { app_metadata: { synthetic: true } }), // the closed simulation
    user("load", { user_metadata: { is_load_test_user: true } }), // load test
    user("qa", { email: "fixture@salapi.test" }), user("qa2", { email: "x@example.invalid" }), // test e-mail
    user(TEAM.replace(/1$/, "2"), { email: "team@salapi.test" }), // a team ID with a test e-mail is still a test account
  ];
  assert.equal(countSignups(users, new Set([TEAM, TEAM.replace(/1$/, "2")])), 3);
  assert.equal(countSignups(users, new Set()), 3);
  assert.equal(countSignups([], new Set()), 0);
  // An account an admin marked as team in the panel stays counted, one marked as a test account does not.
  const marked = (as: string) => user("a", { app_metadata: { salapi_segment: { as, by: TEAM, at: "2026-12-25T00:00:00Z" } } });
  assert.deepEqual([countSignups([marked("team")], new Set()), countSignups([marked("qa")], new Set())], [1, 0]);
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  assert.match(server, /const \{ users \} = await loadAdminDirectory\(\{ wallets: false \}\);\n\s+return countSignups\(users, teamIds\(\)\);/);
  // A failed read is null for sign-ups alone, and a catalog that cannot be read leaves sign-ups standing.
  assert.match(server, /async function readSignups\(\): Promise<number \| null> \{[^]*?\} catch \{ return null; \}\n\}/);
  assert.match(server, /if \(!causes\) return \{ \.\.\.NONE, signups \};/);
  assert.match(server, /donors,\n\s+signups,\n\s+\};/);
});

// Real encodings from Horizon Testnet (10 Dec 2026): the Circle USDC SAC, the native XLM SAC, the v3 cause contract.
const USDC_SAC = { type: "Address", value: "AAAAEgAAAAFQRc1ewHKado/VrQJQWFLfTwKNzoMOWsUiCbpISDsvAQ==" };
const XLM_SAC = { type: "Address", value: "AAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQ==" };
const CAUSE_V3 = { type: "Address", value: "AAAAEgAAAAESH/GkzaaunQNt0Y3HohSzD/EPtERJQYrQciF9NHV32Q==" };
const TRANSFER = { type: "Sym", value: "AAAADwAAAAh0cmFuc2Zlcg==" };
const DONATE = { type: "Sym", value: "AAAADwAAAAZkb25hdGUAAA==" };
const USDC = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
const ROUTER = "CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW";
const invoke = (call: object[], change: object, successful = true) => ({ type: "invoke_host_function", transaction_successful: successful,
  parameters: call, asset_balance_changes: [{ type: "transfer", ...change }] });

test("only a confirmed USDC Send from this wallet to another Salapi wallet counts, in exact units", () => {
  const [me, friend, stranger, treasury] = ["A", "B", "C", "D"].map(wallet);
  const salapi = new Set([me, friend]);
  const records = [
    invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "1.0000000" }), // a Send: counted
    invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "0.0000001" }), // one unit: counted
    invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "5.0000000" }, false), // failed: never moved
    invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: stranger, amount: "2.0000000" }), // not a Salapi wallet
    invoke([USDC_SAC, TRANSFER], { ...USDC, from: friend, to: me, amount: "3.0000000" }), // received: the sender counts it
    invoke([XLM_SAC, TRANSFER], { asset_type: "native", from: me, to: friend, amount: "81.2143541" }), // XLM Send
    invoke([CAUSE_V3, DONATE], { ...USDC, from: me, to: "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH", amount: "1.0000000" }), // donation
    { type: "payment", transaction_successful: true, ...USDC, from: me, to: friend, amount: "4.0000000" }, // classic: a withdrawal
    { type: "payment", transaction_successful: true, ...USDC, from: treasury, to: me, amount: "100.0000000" }, // the grant
    { type: "create_account", transaction_successful: true, funder: treasury, account: me, starting_balance: "0.0000000" },
  ];
  assert.equal(sumSalapiUsdcSends(records, me, salapi, [ROUTER]), 10_000_001n);
  assert.equal(sumSalapiUsdcSends([], me, salapi, [ROUTER]), 0n);
});

test("an unreadable USDC transfer stops the Send count instead of becoming a figure", () => {
  const [me, friend] = ["A", "B"].map(wallet);
  const salapi = new Set([me, friend]);
  assert.throws(() => sumSalapiUsdcSends([invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "1.5e3" })], me, salapi, [ROUTER]));
  assert.throws(() => sumSalapiUsdcSends([{ ...invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "1" }), asset_balance_changes: [] }], me, salapi, [ROUTER]));
  assert.throws(() => sumSalapiUsdcSends([{ type: "payment" }], me, salapi, [ROUTER]));
  assert.throws(() => sumSalapiUsdcSends([null], me, salapi, [ROUTER]));
});

// The $2.00 tip of 16 Dec 2026 as Horizon Testnet records it (6c03039527f0…): one call to the tip router, three transfers.
const TIPPER = "GBRNAZEXRUO5HQY7TFZXHHWX6Z5GHRNCUVRE3FOMLC7GVY4QYE7G75LK", TIPPED = "GBZKV6ES57B5SWSWOOUNLYHXRFKJHJQHP73JRUOF33RXHPLMJCRGWO57";
const SALAPI_FEE = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const paid = (to: string, amount: string) => ({ type: "transfer", ...USDC, from: TIPPER, to, amount });
const TIP = { type: "invoke_host_function", transaction_successful: true, parameters: [{ value: "AAAAEgAAAAGp6vtONdf21alZ4y/Q5qeN9+z9948Vj+J7CE/frMBgzg==", type: "Address" },
  { value: "AAAADwAAAAN0aXAA", type: "Sym" }, { value: "AAAAEgAAAAAAAAAAYtBkl40d08MfmXNzntf2emPFoqViTZXMWL5q45DBPm8=", type: "Address" },
  { value: "AAAAEgAAAAAAAAAAcqr4ku/D2VpWc6jV4PeJVJOmB3/2mNHF3uNzvWxIoms=", type: "Address" }, { value: "AAAACgAAAAAAAAAAAAAAAAExLQA=", type: "I128" }],
  asset_balance_changes: [paid("CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75", "0.0200000"), paid(SALAPI_FEE, "0.0200000"), paid(TIPPED, "1.9600000")] };

test("a tip through the router counts what reached the organizer, as it is added at once, never its two 1% shares", () => {
  const count = (record: object, salapi = [TIPPER, TIPPED]) => sumSalapiUsdcSends([record], TIPPER, new Set(salapi), [V1, ROUTER]);
  assert.equal(count(TIP), 19_600_000n);
  assert.equal(count(TIP, [TIPPER, TIPPED, SALAPI_FEE]), 19_600_000n, "Salapi's own share is no Send, even to a Salapi wallet");
  assert.equal(count(TIP, [TIPPER]), 0n, "an organizer who is no Salapi wallet");
  assert.equal(count({ ...TIP, asset_balance_changes: [paid(TIPPED, "0.0000040")] }), 40n, "a tip too small for the shares");
  assert.equal(sumSalapiUsdcSends([TIP], TIPPER, new Set([TIPPER, TIPPED]), [V1]), 0n, "the same call on another contract");
  // Without the organizer's transfer in it, or with more than the router ever makes, the record is not a figure.
  for (const changes of [[], TIP.asset_balance_changes.slice(0, 2), [...TIP.asset_balance_changes, paid(TIPPED, "1.0000000")]])
    assert.throws(() => count({ ...TIP, asset_balance_changes: changes }));
});

/** The landing's own count over the real v3 catalog, and a database that answers at most 1,000 rows a read, as Production's does. */
function counting({ rows = {}, payments = {}, unreadable = "" }: { rows?: Record<string, Record<string, unknown>[]>; payments?: Record<string, unknown[]>; unreadable?: string }) {
  const registry = loadRegistry({ v2: null, pin: { v3: IDS.v3, usdcVault: IDS.usdcVault }, env: { SALAPI_USDC_ROLLOUT: "default" } });
  const chain = { unreadable, reads: 0, later: 0 }, kept = new Map<string, unknown>(), organizer = Keypair.random().publicKey();
  const from = (table: string) => {
    let found = rows[table] ?? [], ordered = false;
    const query = { select: () => query, not: () => query, eq: () => query, abortSignal: () => query,
      order: () => { ordered = true; return query; }, limit: (most: number) => { found = found.slice(0, most); return query; },
      range: (first: number, last: number) => { assert.ok(ordered, `${table}: pages need an order`); found = found.slice(first, last + 1); return query; },
      then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: found.slice(0, 1000), error: null }).then(done) };
    return query;
  };
  const media = [{ url: "https://media.example.test/a.jpg", type: "image", mimeType: "image/jpeg", sha256: "a".repeat(64), sizeBytes: 1, cover: true, width: 1, height: 1 }];
  const config = { creator: organizer, beneficiary: organizer, token: IDS.usdcSac, fundingDeadline: "1900000000", recurring: false, organizerFeeBps: 500 };
  const uri = (id: string) => `https://salapi.app/api/public/cause-campaign-v3/metadata/draft-${id}`;
  const published = ["1", "2"].map(id => ({ campaignId: id, contractId: IDS.v3, draftId: `draft-${id}`, metadataHash: "hash", media, metadataJson: JSON.stringify({ version: 1, draftId: `draft-${id}`,
    contractId: IDS.v3, metadataUri: uri(id), title: `Cause ${id}`, category: "Education", summary: "Books.", organizer: { wallet: organizer }, beneficiary: { wallet: organizer, location: "Manila" },
    goal: { asset: "USDC", units: "1000000000", usdCents: 10_000 }, fundingDeadline: config.fundingDeadline, recurring: false, organizerFeeBps: 500, media }) }));
  const load = appRequire({ globals: { Uint8Array, Date: class extends Date { static now() { return super.now() + chain.later; } }, process: { env: registry.env }, fetch: async (url: URL) =>
    new Response(JSON.stringify({ _embedded: { records: payments[/\/accounts\/(G\w+)\/payments/.exec(String(url))![1]] ?? [] } })) }, stubs: {
    "next/server": { after() {} }, "@/lib/local-preview": { isLocalPreview: false },
    // Next's data cache: it keeps what the read returned, and nothing when it threw.
    "next/cache": { revalidateTag() {}, unstable_cache: (read: (...args: unknown[]) => Promise<unknown>) => async (...args: unknown[]) => {
      const key = JSON.stringify(args);
      if (!kept.has(key)) kept.set(key, await read(...args));
      return kept.get(key);
    } },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true }, "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from, rpc: async () => ({ error: null }) }) },
    "@/lib/server/causeDeployments": registry.causes, "@/lib/server/usdcRollout": registry.rollout, "@/lib/server/causeV5Rollout": registry.causeV5Rollout,
    "@/lib/server/vaultDeployments": { publicVaultKey: () => null, vaultDeployment: () => null }, "@/lib/server/adminDirectory": { loadAdminDirectory: async () => ({ users: [] }) },
    "@/lib/server/causeCampaignV1": strict("causeCampaignV1", { publicCauseV1Catalog: async () => ({ ok: true, page: { contractId: IDS.v1, nextBefore: null, causes: [] } }) }),
    "@/lib/server/causeV1Drafts": strict("causeV1Drafts", { readPublishedCauseV2CatalogMetadata: async () => ({ rows: published, hasMore: false }) }),
    "@/lib/server/causeV2Trending": { readCauseV2Trending: async () => null }, "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value },
    "@/lib/server/stellar": strict("stellar", { ...registry.stellar, CONTRACTS: { ...registry.stellar.CONTRACTS as object, tipRouterUsdc: ROUTER, tipRouterUsdcV1: V1 }, sc: { u64: (value: bigint) => value, addr: (value: string) => value }, async readContract(_contract: string, method: string, [id]: unknown[] = []) {
      if (method !== "campaign") return { clock: 1_800_000_000n, version: 2, token: IDS.usdcSac, payout_attestation_key: new Uint8Array(32).fill(1) }[method] ?? null;
      chain.reads++;
      if (String(id) === chain.unreadable) throw new Error("Soroban RPC 429");
      return { id: String(id), metadataUri: uri(String(id)), metadataHash: "hash", title: `Cause ${id}`, category: "Education", summary: "Books.", config, photoCount: 1, createdAt: "1700000000",
        goal: "1000000000", total: "250000000", netTotal: "240000000", state: "Funding", paused: false, unlisted: false, donorCount: 1, stages: [] };
    } }),
  } });
  const { readLandingStatsAt } = load<typeof import("../lib/server/landingStats.ts")>("@/lib/server/landingStats");
  const { causeCatalogGET } = load<typeof import("../lib/server/causePublicRoutes.ts")>("@/lib/server/causePublicRoutes");
  return { chain, kept, count: async () => (await readLandingStatsAt())!.stats, async list() {
    const answer = await causeCatalogGET(new Request("https://salapi.app/x?offset=0&scope=browse"), "v3"), body = await answer.json() as { partial?: true; page: { causes: { id: string }[] } };
    return { edge: answer.headers.get("Vercel-CDN-Cache-Control"), partial: body.partial, ids: body.page.causes.map(item => item.id) };
  } };
}

test("a cause that cannot be read makes no lower total, and the short list is kept for nobody", async () => {
  const whole = counting({});
  assert.deepEqual([(await whole.count()).raisedUsdcUnits, whole.chain.reads], ["500000000", 2], "one read per cause");
  const short = counting({ unreadable: "2" });
  const { causes, raisedUsdcUnits } = await short.count();
  assert.deepEqual([causes, raisedUsdcUnits ?? null, short.chain.reads], [null, null, 3], "asked once more, then no figure: the last good one stays");
  assert.deepEqual([await short.list(), short.kept.size], [{ edge: null, partial: true, ids: ["1"] }, 0]);
  short.chain.unreadable = ""; short.chain.later = 15_000;
  const next = { edge: "max-age=60, stale-while-revalidate=86400", partial: undefined, ids: ["1", "2"] };
  assert.deepEqual(await short.list(), next, "the next visitor gets every cause");
  short.chain.unreadable = "2";
  assert.deepEqual(await short.list(), next, "and that list stays while a cause cannot be read");
});

test("a tip given with a donation counts what the organizer gets, on a public cause only", () => {
  const causes = [cause(V2, "1", "A", "0")], gave = (campaignId: string, tip?: string) => ({ contractId: V2, campaignId, wallet: wallet("B"), ...(tip === undefined ? {} : { tip }) });
  assert.equal(sumDonationTips(causes, [gave("1", "25000000"), gave("1", "0"), gave("1"), gave("2", "50000000")]), 24_500_000n);
  assert.equal(sumDonationTips(causes, [gave("1", "1.5")]), null, "a tip nobody can read is no figure");
});

test("past 1,000 rows every donor is still counted, and so is a Send by the newest wallet", async () => {
  const wallets = Array.from({ length: 1001 }, () => Keypair.random().publicKey()), newest = wallets[1000];
  const { donors, sentUsdcUnits } = await counting({ rows: {
    cause_campaign_v2_operations: wallets.map(wallet_address => ({ wallet_address, contract_id: IDS.v3, campaign_id: "1" })),
    wallets: wallets.map(public_key => ({ public_key })),
    wallet_confirmation_intents: [...Array(1000).fill({ wallet_address: wallets[0] }), { wallet_address: newest }],
  }, payments: { [newest]: [invoke([USDC_SAC, TRANSFER], { ...USDC, from: newest, to: wallets[0], amount: "2.0000000" })] } }).count();
  assert.deepEqual([donors, sentUsdcUnits], [1001, "20000000"]);
});

test("the landing reads Sends from the chain only for wallets that confirmed a USDC Send review", () => {
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  assert.match(server, /\.eq\("action", "username_send"\)\s*\.eq\("payload->>asset", "USDC"\)\.not\("consumed_at", "is", null\)/);
  assert.match(server, /url\.searchParams\.set\("include_failed", "false"\)/);
  // Every tip router Salapi ever used, so moving to a new one never takes the earlier tips out of the volume (PR 745 did).
  const routers = [...readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8").matchAll(/^  (tipRouterUsdc\w*):/gm)].map(([, name]) => name);
  assert.ok(routers.length >= 2);
  for (const name of routers) assert.match(server, new RegExp(`CONTRACTS\\.${name}\\b`), name);
  assert.match(server, /const wallets = usdc \? readSalapiWallets\(\) : Promise\.resolve\(null\);/);
  assert.match(server, /wallets\.then\(salapi => salapi && readConfirmedUsdcSends\(salapi\)\)/);
});

test("the landing reads vault contributions from the public USDC vault itself, one ledger read for every Salapi wallet", () => {
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  assert.match(server, /const vault = vaultDeployment\(publicVaultKey\(\)\);\n\s+if \(!vault\?\.contractId \|\| vault\.asset !== "USDC"\) return null;/);
  assert.match(server, /sumVaultContributions\(vault\.contractId, \[\.\.\.salapi\], keys => server\.getLedgerEntries\(\.\.\.keys\)\)/);
  assert.match(server, /wallets\.then\(salapi => salapi && readVaultContributions\(salapi\)\)/);
});

test("vault contributions add up exactly: no entry is zero, 200 wallets per read, and any answer it cannot account for throws", async () => {
  const vault = Address.contract(Buffer.alloc(32, 7)).toString();
  const other = Address.contract(Buffer.alloc(32, 9)).toString();
  const wallets = Array.from({ length: 205 }, () => Keypair.random().publicKey());
  const amounts = new Map([[wallets[0], 12_500_000n], [wallets[3], 1n], [wallets[204], 30_000_000n]]);
  const entry = (wallet: string, value: xdr.ScVal = nativeToScVal(amounts.get(wallet) ?? 0n, { type: "i128" }), contract = vault) => {
    const key = vaultContributionKey(contract, wallet);
    if (key.type !== "contractData") throw Error("Not a contract data key");
    const { contractData } = key;
    return { key, val: xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ext: xdr.ExtensionPoint.v0(),
      contract: contractData.contract, key: contractData.key, durability: contractData.durability, val: value })) };
  };
  const reads: number[] = [];
  const honest = async (keys: xdr.LedgerKey[]) => {
    reads.push(keys.length);
    const asked = new Set(keys.map(key => key.toXDR("base64")));
    return { entries: [...amounts.keys()].map(wallet => entry(wallet)).filter(item => asked.has(item.key.toXDR("base64"))) };
  };
  assert.equal(await sumVaultContributions(vault, wallets, honest), 42_500_001n);
  assert.deepEqual(reads, [200, 5]);
  assert.equal(await sumVaultContributions(vault, [], honest), 0n);
  const answer = (entries: unknown[]) => async () => ({ entries }) as Awaited<ReturnType<typeof honest>>;
  const one = [wallets[0]];
  for (const [name, entries] of [
    ["another wallet's entry", [entry(wallets[1])]],
    ["the same entry twice", [entry(wallets[0]), entry(wallets[0])]],
    ["another contract's entry", [entry(wallets[0], undefined, other)]],
    ["a value that is not i128", [entry(wallets[0], nativeToScVal(5, { type: "u32" }))]],
    ["a negative amount", [entry(wallets[0], nativeToScVal(-1n, { type: "i128" }))]],
  ] as const) await assert.rejects(sumVaultContributions(vault, one, answer([...entries])), Error, name);
});

test("a confirmed amount is added to a volume figure exactly, and only to a figure that is already a count", () => {
  assert.equal(addVolumeUnits("675300000", 10000000n), "685300000");
  assert.equal(addVolumeUnits("0", 1n), "1");
  // Beyond 2^53: bigint, never a float.
  assert.equal(addVolumeUnits("9007199254740993", 2n), "9007199254740995");
  for (const current of [undefined, null, 675300000, "", "-1", "01", "1.5", "12a"]) assert.equal(addVolumeUnits(current, 1n), null, String(current));
  assert.equal(addVolumeUnits("100", 0n), null);
  assert.equal(addVolumeUnits("100", -5n), null);
});

test("a confirmed write counts the figures again after the response and hands them to open landings (owner, 11 Dec 2026)", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const server = read("../lib/server/landingStats.ts");
  const route = read("../app/api/public/landing-stats/route.ts");
  // After the response, one count at a time per instance, past the 30 s cache; a Send first waits for Horizon.
  assert.match(server, /try \{ after\(run\); \} catch \{ void run\(\); \}/);
  assert.match(server, /if \(refreshing\) \{ refreshAgain = true; return refreshing; \}/);
  assert.match(server, /if \(sendHash\) await horizonHas\(sendHash\);/);
  assert.match(server, /rpc\("publish_landing_stats", \{ p_stats: stats, p_as_of: new Date\(asOf\)\.toISOString\(\) \}\)/);
  // The route says when its figures were counted and where to follow them; no parameter reaches past the cache.
  assert.match(route, /\{ ok: true, stats, asOf: read\.asOf, live \}/);
  assert.match(route, /supabaseConfigured\(\) \? \{ url: SUPABASE_URL\.replace\(\/\\\/\+\$\/, ""\), key: SUPABASE_ANON \}/);
  assert.doesNotMatch(route, /request|searchParams/);
  // Each write that changes a figure, only once the app has confirmed it.
  // A confirmed gift, Vault contribution or USDC Send also carries its exact amount, added before the full count.
  const hooks: Array<[string, RegExp]> = [
    // What reached the other wallet: the whole Send, or the organizer's 98% of a tip-router tip (13 Dec 2026).
    ["../app/actions.ts", /if \(saved\.asset === "USDC"\) refreshLandingStatsAfter\(\{ add: \{ kind: "send", from: payload\.sender, to: payload\.recipient, units: organizerUnits \}, sendHash: result\.hash \}\);/],
    ["../app/cause-v2-actions.ts", /hash, "confirmed", receipt\);\n    refreshLandingStatsAfter\(\{ add: \{ kind: "gift", contractId, campaignId: campaign\.id, unlisted: campaign\.unlisted === true, units: amount \} \}\);\n    return \{ ok: true as const, \.\.\.receipt/],
    ["../app/cause-v2-actions.ts", /if \(receipt\.action === "donate" \|\| receipt\.action === "refund"\) refreshLandingStatsAfter\(\);/],
    ["../app/disaster-v4-actions.ts", /if \(sent\.ok\) \{\n    refreshLandingStatsAfter\(\{ add: \{ kind: "vault", contractId: id, units: amount \} \}\);/],
    ["../app/cause-v1-actions.ts", /refreshLandingStatsAfter\(\);\n  return \{ ok: true as const, campaignId,/],
    ["../lib/server/post-login.ts", /if \(isNewAccount\(account\)\) refreshLandingStatsAfter\(\);/],
  ];
  for (const [file, hook] of hooks) assert.match(read(file), hook, file);
  // A refund (and a gift or refund reconciled late), and a pause, unlist or end (confirmed or reconciled late).
  assert.equal(read("../app/cause-v2-actions.ts").match(/refreshLandingStatsAfter\(\)/g)?.length, 4);
  // The amount goes first, only into a figure the full count counts too, and never stops the full count.
  assert.match(server, /if \(add\) await addToVolume\(add\)\.catch\(\(\) => \{\}\);\n  if \(sendHash\) await horizonHas\(sendHash\);/);
  assert.match(server, /return vault\?\.asset === "USDC" && vault\.contractId === add\.contractId \? "vaultUsdcUnits" : null;/);
  assert.match(server, /return deployment\?\.asset === "USDC" && counted\(deployment\) && !add\.unlisted \? "raisedUsdcUnits" : null;/);
  assert.match(server, /if \(!usdcListedPublicly\(\)\) return null;/);
  assert.match(server, /if \(add\.to === add\.from\) return;\n    const recipient = await admin\.from\("wallets"\)\.select\("public_key"\)\.eq\("public_key", add\.to\)\.limit\(1\)\.abortSignal\(AbortSignal\.timeout\(3_000\)\);\n    if \(recipient\.error \|\| !recipient\.data\?\.length\) return;/);
  assert.match(server, /if \(add\.kind === "gift" && \(await readPublishedCausesByCampaign\(add\.contractId, \[add\.campaignId\]\)\)\.length !== 1\) return;/);
  assert.match(server, /rpc\("publish_landing_stats", \{ p_stats: \{ \[field\]: next, \.\.\.\(tip === null \? \{\} : \{ sentUsdcUnits: tip \}\) \}, p_as_of: new Date\(\)\.toISOString\(\) \}\)/);
  assert.match(read("../app/cause-v2-actions.ts"), /hash, "confirmed", receipt\);\n    \/\/ Pausing, unlisting or ending a cause[^\n]*\n    refreshLandingStatsAfter\(\);/);
  // A count that read nothing never replaces a good one.
  assert.match(server, /if \(Object\.values\(\(await value\)\.stats\)\.every\(figure => figure === null\) && previous\) cached = previous;/);
});

test("the live figures' row is public to read, written only by the server, and only moves forward", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261211120000_landing_stats_snapshot.sql", import.meta.url), "utf8");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /for select to anon, authenticated using \(true\)/);
  assert.match(sql, /grant select on public\.landing_stats_snapshot to anon, authenticated;/);
  assert.match(sql, /grant select, insert, update on public\.landing_stats_snapshot to service_role;/);
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]*to (anon|authenticated)/);
  assert.match(sql, /alter publication supabase_realtime add table public\.landing_stats_snapshot;/);
  assert.match(sql, /s\.as_of < p_as_of and s\.stats is distinct from merged\.stats/);
  assert.match(sql, /s\.stats \|\| jsonb_strip_nulls\(p_stats\)/);
  assert.match(sql, /revoke all on function public\.publish_landing_stats\(jsonb, timestamptz\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.publish_landing_stats\(jsonb, timestamptz\) to service_role;/);
});
