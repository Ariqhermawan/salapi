import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { addVolumeUnits, countLandingDonors, countSignups, sumSalapiUsdcSends, sumVaultContributions, summarizeLandingCauses, vaultContributionKey, type LandingStatsCause } from "../lib/landing-stats.ts";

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
  assert.match(server, /if \(usdc\)\n\s+return \{ organizers: summary\.organizers, causes: summary\.causes, raisedStroops: null, raisedUsdcUnits: summary\.raisedUsdcUnits \?\? "0", sentUsdcUnits: sent, vaultUsdcUnits: vault, donors, signups \};/);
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
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  assert.match(server, /const \{ users \} = await loadAdminDirectory\(\);\n\s+return countSignups\(users, new Set\(\[\.\.\.parseAdminIds\(process\.env\.SALAPI_ADMIN_USER_IDS\), \.\.\.parseAdminIds\(process\.env\.SALAPI_TEAM_USER_IDS\)\]\)\);/);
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
  assert.equal(sumSalapiUsdcSends(records, me, salapi), 10_000_001n);
  assert.equal(sumSalapiUsdcSends([], me, salapi), 0n);
});

test("an unreadable USDC transfer stops the Send count instead of becoming a figure", () => {
  const [me, friend] = ["A", "B"].map(wallet);
  const salapi = new Set([me, friend]);
  assert.throws(() => sumSalapiUsdcSends([invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "1.5e3" })], me, salapi));
  assert.throws(() => sumSalapiUsdcSends([{ ...invoke([USDC_SAC, TRANSFER], { ...USDC, from: me, to: friend, amount: "1" }), asset_balance_changes: [] }], me, salapi));
  assert.throws(() => sumSalapiUsdcSends([{ type: "payment" }], me, salapi));
  assert.throws(() => sumSalapiUsdcSends([null], me, salapi));
});

test("the landing reads Sends from the chain only for wallets that confirmed a USDC Send review", () => {
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  assert.match(server, /\.eq\("action", "username_send"\)\s*\.eq\("payload->>asset", "USDC"\)\.not\("consumed_at", "is", null\)/);
  assert.match(server, /url\.searchParams\.set\("include_failed", "false"\)/);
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
  assert.match(server, /rpc\("publish_landing_stats", \{ p_stats: \{ \[field\]: next \}, p_as_of: new Date\(\)\.toISOString\(\) \}\)/);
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
