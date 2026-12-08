import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";
import * as activity from "../lib/wallet-activity.ts";
import * as money from "../lib/money.ts";
import * as feePolicy from "../lib/arisan-funding-fees.ts";
import * as stellarResultCodes from "../lib/stellar-result-codes.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import type { AvailableBalance } from "../lib/available-balance.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const { Asset, Networks, StrKey } = sdk;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(source(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
function load<T>(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const exports = {} as T;
  runInNewContext(compile(path), { exports, BigInt, ...globals, require(name: string) {
    if (instantTapStub(name)) return instantTapStub(name); assert.ok(name in dependencies, `Unexpected dependency ${name} in ${path}`);
    return dependencies[name];
  } });
  return exports;
}

const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const usdc = load<typeof import("../lib/usdc.ts")>("../lib/usdc.ts", { "./wallet-activity": activity }, { URLSearchParams });

test("CONTRACTS.tokenUsdcSac is pinned to Circle Testnet USDC and recomputes from Asset('USDC', issuer) on Testnet", () => {
  const stellar = load<{ CONTRACTS: Record<string, string> }>("../lib/server/stellar.ts", {
    "@stellar/stellar-sdk": sdk, "@/lib/money": money, "@/lib/arisan-funding-fees": feePolicy, "@/lib/usdc": usdc,
    "@/lib/disaster-v4-contract": { disasterV4ContractId: () => null }, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/stellar-result-codes": stellarResultCodes, "@/lib/server/walletReadiness": {},
  }, { Buffer, process: { env: {} } });
  assert.equal(stellar.CONTRACTS.tokenUsdcSac, USDC_SAC);
  assert.equal(new Asset("USDC", USDC_ISSUER).contractId(Networks.TESTNET), stellar.CONTRACTS.tokenUsdcSac);
  assert.equal(usdc.STELLAR_TESTNET_USDC.issuer, USDC_ISSUER);
  assert.ok(StrKey.isValidContract(stellar.CONTRACTS.tokenUsdcSac));
  // The XLM SAC beside it stays the native asset's contract, and the two never coincide.
  assert.equal(stellar.CONTRACTS.tokenXlmSac, Asset.native().contractId(Networks.TESTNET));
  assert.notEqual(stellar.CONTRACTS.tokenUsdcSac, stellar.CONTRACTS.tokenXlmSac);
});

test("the USDC SAC has one literal (lib/wallet-activity.ts) and never comes from env", () => {
  const files: string[] = [];
  const walk = (dir: URL) => { for (const name of readdirSync(dir)) {
    const entry = new URL(name, dir);
    if (statSync(entry).isDirectory()) walk(new URL(`${name}/`, dir)); else if (/\.tsx?$/.test(name)) files.push(entry.pathname);
  } };
  for (const dir of ["../lib/", "../app/", "../components/"]) walk(new URL(dir, import.meta.url));
  const webRoot = new URL("../", import.meta.url).pathname;
  const withLiteral = files.filter(file => readFileSync(file, "utf8").includes(USDC_SAC)).map(file => file.slice(webRoot.length));
  assert.deepEqual(withLiteral, ["lib/wallet-activity.ts"]);
  const stellar = source("../lib/server/stellar.ts");
  assert.match(stellar, /tokenUsdcSac: USDC_TESTNET_SAC,/);
  assert.doesNotMatch(stellar, /tokenUsdcSac:[^\n]*process\.env/);
});

// readAccountBalances: one Horizon account read gives both balances.
const owner = { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", address: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 9)) };
const availableBalance = load<{ availableBalanceFromHorizon(a: unknown, l: unknown, w: string): AvailableBalance | null }>(
  "../lib/available-balance.ts", { "./money": money });
const usdcWallet = load<object>("../lib/server/usdcWallet.ts", { "server-only": {}, "@stellar/stellar-sdk": { Networks, StrKey }, "@/lib/money": money,
  "@/lib/usdc": usdc }, { AbortController, setTimeout, clearTimeout, URLSearchParams });
const native = { asset_type: "native", balance: "100.1234567", selling_liabilities: "0.0000000" };
const usdcLine = (extra: Record<string, unknown> = {}) => ({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_ISSUER,
  balance: "25.0000000", selling_liabilities: "0.0000000", limit: "922337203685.4775807", is_authorized: true, ...extra });
const horizonAccount = (balances: unknown[]) => ({ account_id: owner.address, subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, balances });
const ledger = { _embedded: { records: [{ base_reserve_in_stroops: 5_000_000 }] } };

function balancesHarness(options: { account?: unknown; accountStatus?: number; owner?: unknown; feeSponsored?: boolean } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const api = load<{ readAccountBalances(expected?: string): Promise<Record<string, unknown>>; readAccountSpending: unknown }>(
    "../lib/server/accountSpending.ts", {
      "server-only": {}, "@/lib/available-balance": availableBalance, "./usdcWallet": usdcWallet,
      "./accountWallet": { readAccountWallet: async () => options.owner ?? owner },
      "@/lib/server/stellar": { networkFeeSponsored: () => options.feeSponsored ?? false },
    }, { AbortSignal, fetch: async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("/accounts/")) return { ok: (options.accountStatus ?? 200) === 200, json: async () => options.account ?? horizonAccount([native, usdcLine()]) };
      return { ok: true, json: async () => ledger };
    } });
  return { api, calls };
}

test("the spending read returns the unchanged XLM balance plus the USDC line from the same account read", async () => {
  const { api, calls } = balancesHarness();
  assert.equal(api.readAccountSpending, api.readAccountBalances, "the legacy name is the same read");
  const result = await api.readAccountBalances(owner.address);
  const expected = availableBalance.availableBalanceFromHorizon(horizonAccount([native, usdcLine()]), ledger._embedded.records[0], owner.address)!;
  const plain = JSON.parse(JSON.stringify(result));
  assert.deepEqual({ ...plain, balance: { ...plain.balance, checkedAt: "" } }, { ok: true, ownerId: owner.ownerId,
    balance: { ...JSON.parse(JSON.stringify(expected)), checkedAt: "" }, usdc: { trustline: true, authorized: true, availableUnits: "250000000" } });
  // The trustline is a subentry: 3 × 0.5 XLM reserve, so 98.6234567 XLM available for fees.
  assert.equal(plain.balance.availableStroops, "986234567");
  // Exactly one account read and one ledger read, on the fixed Testnet Horizon host, never cached.
  assert.deepEqual(calls.map(call => call.url), [`https://horizon-testnet.stellar.org/accounts/${owner.address}`,
    "https://horizon-testnet.stellar.org/ledgers?order=desc&limit=1"]);
  for (const call of calls) { assert.equal(call.init.cache, "no-store"); assert.equal(call.init.redirect, "error"); }
});

test("no trustline, an unauthorized line and selling liabilities follow testnetUsdcBalance exactly", async () => {
  const read = async (balances: unknown[]) => JSON.parse(JSON.stringify((await balancesHarness({ account: horizonAccount(balances) }).api.readAccountBalances()).usdc));
  assert.deepEqual(await read([native]), { trustline: false, authorized: false, availableUnits: "0" });
  assert.deepEqual(await read([native, usdcLine({ is_authorized: false })]), { trustline: true, authorized: false, availableUnits: "0" });
  assert.deepEqual(await read([native, usdcLine({ selling_liabilities: "5.0000001" })]), { trustline: true, authorized: true, availableUnits: "199999999" });
  // Another issuer's "USDC" is not Circle's.
  assert.deepEqual(await read([native, usdcLine({ asset_issuer: owner.address })]), { trustline: false, authorized: false, availableUnits: "0" });
});

test("an unreadable USDC line is left out (the design's usdc is never null) and never fails the XLM read", async () => {
  for (const balances of [
    [native, usdcLine(), usdcLine()], // duplicate Circle lines
    [native, usdcLine({ balance: "1e3" })],
    [native, usdcLine({ balance: 25 })],
    [native, usdcLine({ selling_liabilities: "26.0000000" })],
  ]) {
    const result = await balancesHarness({ account: horizonAccount(balances) }).api.readAccountBalances();
    assert.equal(result.ok, true, JSON.stringify(balances));
    // DESIGN §1.5: `usdc: { trustline, authorized, availableUnits }`, non-null. Unreadable is no field at all, which the
    // client parser reads as "could not be confirmed"; it is never null and never a made-up "no trustline".
    assert.equal("usdc" in result, false, JSON.stringify(balances));
    assert.equal("usdc" in JSON.parse(JSON.stringify(result)), false, JSON.stringify(balances));
    assert.equal((result.balance as AvailableBalance).availableStroops, "986234567");
    assert.equal(usdcSpend.usdcSpendingFromResponse(JSON.parse(JSON.stringify(result))), null);
  }
  // Every readable answer carries the non-null shape, "no trustline" included.
  for (const balances of [[native], [native, usdcLine()], [native, usdcLine({ is_authorized: false })]]) {
    const result = JSON.parse(JSON.stringify(await balancesHarness({ account: horizonAccount(balances) }).api.readAccountBalances()));
    assert.ok(usdcSpend.validUsdcSpending(result.usdc), JSON.stringify(balances));
    assert.deepEqual(Object.keys(result.usdc).sort(), ["authorized", "availableUnits", "trustline"]);
  }
});

test("harnesses that stub @/lib/usdc to load lib/server/stellar.ts give it USDC_TESTNET_SAC (CONTRACTS.tokenUsdcSac)", () => {
  // Without the export, CONTRACTS.tokenUsdcSac is undefined inside those suites, and a USDC check they run passes on
  // undefined === undefined. Each inline stub of @/lib/usdc next to a stellar.ts load must carry the SAC.
  // This suite loads stellar.ts with the real lib/usdc.ts (and spells the stub key in its scan), so it is not scanned.
  const files = readdirSync(new URL(".", import.meta.url)).filter(name => /\.(?:mts|mjs)$/.test(name) && name !== "usdc-balances.test.mts");
  const checked: string[] = [];
  for (const name of files) {
    const code = source(`./${name}`);
    if (!/lib\/server\/stellar\.ts/.test(code)) continue;
    for (let at = code.indexOf('"@/lib/usdc": {'); at !== -1; at = code.indexOf('"@/lib/usdc": {', at + 1)) {
      let depth = 0, end = at;
      for (let index = code.indexOf("{", at); index < code.length; index += 1) {
        if (code[index] === "{") depth += 1;
        else if (code[index] === "}" && --depth === 0) { end = index; break; }
      }
      const stub = code.slice(at, end + 1);
      assert.match(stub, new RegExp(`USDC_TESTNET_SAC: "${USDC_SAC}"`), `${name}: the @/lib/usdc stub is missing USDC_TESTNET_SAC`);
      checked.push(name);
    }
  }
  for (const name of ["server-action-safety.test.mts", "prepared-contract-transaction.test.mts", "wallet-readiness.test.mts",
    "arisan-funding-fees-sdk.test.mts", "verify-arisan-funding-abi.mts"]) assert.ok(checked.includes(name), name);
});

test("the XLM failures are exactly as before: wallet changed, owner missing, Horizon or balance unavailable", async () => {
  const changed = balancesHarness();
  assert.deepEqual(JSON.parse(JSON.stringify(await changed.api.readAccountBalances("G-other"))), { ok: false, ownerId: owner.ownerId, code: "wallet-changed" });
  assert.equal(changed.calls.length, 0);
  const guest = balancesHarness({ owner: { ok: false, code: "guest" } });
  assert.deepEqual(await guest.api.readAccountBalances(), { ok: false, code: "guest" });
  assert.equal(guest.calls.length, 0);
  for (const options of [{ accountStatus: 500 }, { account: { ...horizonAccount([native]), account_id: "G-other" } }, { account: horizonAccount([usdcLine()]) }]) {
    assert.deepEqual(JSON.parse(JSON.stringify(await balancesHarness(options).api.readAccountBalances())), { ok: false, ownerId: owner.ownerId, code: "unavailable" },
      JSON.stringify(options));
  }
});

// The route: additive `usdc`, still private, still no query string.
type TestResponse = { body: unknown; status: number; headers: Record<string, string> };
const TestResponse = { json: (body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): TestResponse =>
  ({ body, status: init.status ?? 200, headers: init.headers ?? {} }) };
function routeHarness(read: () => Promise<unknown>) {
  let reads = 0;
  const route = load<{ GET(request: Request): Promise<TestResponse>; dynamic: string }>("../app/api/account/spending/route.ts", {
    "@/lib/server/accountSpending": { readAccountBalances: async () => { reads++; return read(); } },
  }, { Response: TestResponse, URL });
  return { route, reads: () => reads };
}

test("/api/account/spending adds the usdc field, keeps every XLM field, and still refuses a query string", async () => {
  const body = { ok: true, ownerId: owner.ownerId, balance: { availableStroops: "1", nativeStroops: "2", reserveStroops: "1", liabilitiesStroops: "0", checkedAt: "x" },
    usdc: { trustline: true, authorized: true, availableUnits: "250000000" } };
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
  const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  const ok = routeHarness(async () => body);
  const response = await ok.route.GET({ url: "https://salapi.app/api/account/spending" } as Request);
  assert.equal(response.status, 200); assert.deepEqual(plain(response.body), body);
  assert.deepEqual(plain(response.headers), privateHeaders);
  for (const query of ["?owner=x", "?wallet=G", "?x"]) {
    const refused = routeHarness(async () => body);
    const answer = await refused.route.GET({ url: `https://salapi.app/api/account/spending${query}` } as Request);
    assert.equal(answer.status, 400, query); assert.deepEqual(plain(answer.body), { ok: false, code: "invalid_input" });
    assert.equal(refused.reads(), 0, "nothing is read for a refused request");
    assert.deepEqual(plain(answer.headers), privateHeaders);
  }
  const failing = routeHarness(async () => { throw Error("boom"); });
  const failed = await failing.route.GET({ url: "https://salapi.app/api/account/spending" } as Request);
  assert.equal(failed.status, 503); assert.deepEqual(plain(failed.body), { ok: false, code: "unavailable" });
  assert.deepEqual(plain(failed.headers), privateHeaders);
  assert.equal(ok.route.dynamic, "force-dynamic");
});

test("the spending route is per-user and never edge-cached: no shared-cache header, not under /api/public", () => {
  const code = source("../app/api/account/spending/route.ts");
  assert.match(code, /"Cache-Control": "private, no-store"/);
  assert.match(code, /Vary: "Cookie"/);
  assert.match(code, /export const dynamic = "force-dynamic"/);
  assert.doesNotMatch(code, /s-maxage|stale-while-revalidate|CDN-Cache-Control|revalidate\s*=|"public/i);
  assert.doesNotMatch(code, /searchParams|query\.get/);
});

test("the client accepts the spending response with or without usdc, and a bad usdc line never fails the XLM read", () => {
  let validator: ((value: unknown) => boolean) | null = null;
  const hook = load<typeof import("../lib/ui/useSpendingBalance.tsx")>("../lib/ui/useSpendingBalance.tsx", {
    "@/lib/usdc-spend-check": usdcSpend,
    "./useOwnedAccountRead": { useOwnedAccountRead: (_path: string | null, validate: (value: unknown) => boolean) => {
      validator = validate; return { status: "loading", value: null, refresh() {} }; } },
  });
  const balance = { availableStroops: "986234567", nativeStroops: "1001234567", reserveStroops: "15000000", liabilitiesStroops: "0", checkedAt: "x" };
  const legacy = { ok: true as const, ownerId: owner.ownerId, balance };
  const line = { trustline: true, authorized: true, availableUnits: "250000000" };
  assert.equal(hook.validSpendingResponse(legacy), true);
  assert.equal(hook.validSpendingResponse({ ...legacy, usdc: line }), true);
  assert.equal(hook.validSpendingResponse({ ...legacy, usdc: null }), true);
  assert.equal(hook.validSpendingResponse({ ...legacy, usdc: { trustline: "yes" } }), true);
  assert.equal(hook.validSpendingResponse({ ...legacy, balance: { ...balance, availableStroops: "-1" } }), false);
  assert.deepEqual(hook.spendingUsdc({ ...legacy, usdc: line }), line);
  assert.equal(hook.spendingUsdc(legacy), null, "no field: the server could not read the line");
  assert.equal(hook.spendingUsdc({ ...legacy, usdc: null }), null);
  assert.deepEqual(hook.spendingUsdc({ ...legacy, usdc: { trustline: false, authorized: false, availableUnits: "0" } }),
    { trustline: false, authorized: false, availableUnits: "0" }, "only an explicit line says there is no trustline");
  assert.equal(hook.spendingUsdc({ ...legacy, usdc: { trustline: false, authorized: false, availableUnits: "7" } }), null);
  assert.equal(hook.spendingUsdc(null), null);
  // The hook still reads the same path with the same validator, and the E2E harness balance is unchanged.
  hook.useSpendingBalance("/api/account/spending", null);
  assert.equal(validator, hook.validSpendingResponse);
  const harness = hook.useSpendingBalance("/api/account/spending", balance);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.value)), { ok: true, ownerId: "e2e-harness", balance });
});

test("CI runs the USDC suites: test:usdc in the web job and the USDC money test in test:money", () => {
  const scripts = JSON.parse(source("../package.json")).scripts as Record<string, string>;
  for (const file of ["usdc-money", "usdc-spend-check", "usdc-balances", "account-spending-support"])
    assert.match(scripts["test:usdc"], new RegExp(`scripts/${file}\\.test\\.mts`), file);
  assert.match(scripts["test:money"], /scripts\/usdc-money\.test\.mts/);
  assert.match(scripts["test:wallet"], /scripts\/spend-check\.test\.mts/);
  const ci = source("../../.github/workflows/ci.yml");
  assert.match(ci, /run: npm run test:usdc/);
  assert.match(ci, /run: npm run test:money/);
});

test("network fee sponsorship: the flag is added only while Salapi pays the fee, and nothing else in the read changes", async () => {
  const off = await balancesHarness().api.readAccountBalances(owner.address);
  assert.equal("networkFeeSponsored" in off, false, "off: the response is exactly as before");
  const on = await balancesHarness({ feeSponsored: true }).api.readAccountBalances(owner.address);
  assert.equal(on.networkFeeSponsored, true);
  const strip = (value: Record<string, unknown>) => { const { networkFeeSponsored: _flag, ...rest } = JSON.parse(JSON.stringify(value)); void _flag;
    return { ...rest, balance: { ...rest.balance, checkedAt: "" } }; };
  assert.deepEqual(strip(on), strip(off));
});
