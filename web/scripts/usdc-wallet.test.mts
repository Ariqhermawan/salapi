import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Networks, StrKey } from "@stellar/stellar-sdk";
import ts from "typescript";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(source(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function moduleFrom<T>(code: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const exports = {};
  runInNewContext(code, { exports, ...globals, require(name: string) {
    if (!(name in dependencies)) throw Error(`Unexpected USDC test dependency: ${name}`);
    return dependencies[name];
  } });
  return exports as T;
}

const walletActivity = {
  USDC_TESTNET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
};
const usdc = moduleFrom<{
  STELLAR_TESTNET_USDC: { code: string; issuer: string; network: string; decimals: number };
  USDC_WITHDRAWAL_FEE_WALLET: string;
  usdcToUnitsExact(input: unknown): bigint | null;
  usdcUnitsToAmount(value: bigint | string): string;
  usdcPaymentRequestUri(destination: string): string;
}>(compile("../lib/usdc.ts"), { "./wallet-activity": walletActivity }, { URLSearchParams });
const money = moduleFrom<{ nativeBalanceToStroops(balance: string): bigint | null }>(compile("../lib/money.ts"), {});
const server = moduleFrom<{
  testnetUsdcBalance(account: Record<string, unknown>): { trustline: boolean; authorized: boolean; balanceUnits: string; limitUnits: string | null };
  hasNetworkFeeBalance(account: Record<string, unknown>, params: { baseReserveStroops: bigint; baseFeeStroops: bigint }, operationCount: number, additionalSubentries?: number): boolean;
  readTestnetFeeParameters(): Promise<{ baseReserveStroops: bigint; baseFeeStroops: bigint }>;
}>(compile("../lib/server/usdcWallet.ts"), {
  "server-only": {},
  "@stellar/stellar-sdk": { Networks, StrKey },
  "@/lib/money": money,
  "@/lib/usdc": usdc,
}, { AbortController, setTimeout, clearTimeout, BigInt, URLSearchParams });

const address = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 17));
const feeWallet = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const account = (overrides: Record<string, unknown> = {}) => ({
  account_id: address,
  sequence: "1",
  subentry_count: 3,
  num_sponsoring: 0,
  num_sponsored: 0,
  balances: [{ asset_type: "native", balance: "3.00002" }],
  ...overrides,
});

test("USDC amount conversion keeps seven decimal places and rejects ambiguous or excessive values", () => {
  assert.equal(usdc.STELLAR_TESTNET_USDC.code, "USDC");
  assert.equal(usdc.STELLAR_TESTNET_USDC.issuer, walletActivity.USDC_TESTNET_ISSUER);
  assert.equal(usdc.STELLAR_TESTNET_USDC.network, "Stellar Testnet");
  assert.equal(usdc.usdcToUnitsExact("20"), 200_000_000n);
  assert.equal(usdc.usdcToUnitsExact("0.0000001"), 1n);
  assert.equal(usdc.usdcToUnitsExact("0.2500000"), 2_500_000n);
  assert.equal(usdc.usdcToUnitsExact(" 1 "), 10_000_000n);
  assert.equal(usdc.usdcUnitsToAmount("2500000"), "0.25");
  for (const input of ["", "01", "1.", "1.00000000", "-1", "1e2", 1, "922337203685.4775808"]) {
    assert.equal(usdc.usdcToUnitsExact(input), null, String(input));
  }
});

test("Receive SEP-7 URI binds destination, Circle issuer and Testnet without a guessed memo", () => {
  const uri = new URL(usdc.usdcPaymentRequestUri(address));
  assert.equal(uri.protocol, "web+stellar:"); assert.equal(uri.pathname, "pay");
  assert.equal(uri.searchParams.get("destination"), address);
  assert.equal(uri.searchParams.get("asset_code"), "USDC");
  assert.equal(uri.searchParams.get("asset_issuer"), usdc.STELLAR_TESTNET_USDC.issuer);
  assert.equal(uri.searchParams.get("network_passphrase"), Networks.TESTNET);
  assert.deepEqual([...uri.searchParams.keys()].sort(), ["asset_code", "asset_issuer", "destination", "network_passphrase"]);
  assert.throws(() => usdc.usdcPaymentRequestUri("not-an-address"));
  assert.equal(StrKey.isValidEd25519PublicKey(feeWallet), true);
  assert.equal(usdc.USDC_WITHDRAWAL_FEE_WALLET, feeWallet);
});

test("only the exact authorized Circle trustline balance net of selling liabilities is spendable", () => {
  const exact = server.testnetUsdcBalance(account({ balances: [
    { asset_type: "native", balance: "100" },
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER,
      balance: "20.1234567", selling_liabilities: "2.1234567", is_authorized: true },
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: address, balance: "999" },
  ] }));
  assert.deepEqual(JSON.parse(JSON.stringify(exact)), { trustline: true, authorized: true, balanceUnits: "180000000", limitUnits: null });
  assert.deepEqual(JSON.parse(JSON.stringify(server.testnetUsdcBalance(account({ balances: [
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: address, balance: "999" },
  ] })))), { trustline: false, authorized: false, balanceUnits: "0", limitUnits: null });
});

test("the trustline limit is reported in exact units for headroom checks, and an unreadable limit is unknown, not a failure", () => {
  const line = (limit: unknown) => server.testnetUsdcBalance(account({ balances: [
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER,
      balance: "20", selling_liabilities: "0", is_authorized: true, ...(limit === undefined ? {} : { limit }) },
  ] }));
  // Horizon's default limit is i64::MAX units.
  assert.equal(line("922337203685.4775807").limitUnits, "9223372036854775807");
  assert.equal(line("1000").limitUnits, "10000000000");
  assert.equal(line("0.0000001").limitUnits, "1");
  for (const unreadable of [undefined, null, 1000, "", "1e3", "-1", "922337203685.4775808", "1.00000001"]) {
    const result = line(unreadable);
    assert.equal(result.limitUnits, null, String(unreadable));
    assert.equal(result.balanceUnits, "200000000", "the balance read is unchanged by the limit");
  }
});

test("unauthorized and encumbered Circle USDC trustlines never produce spendable balance", () => {
  const unauthorized = server.testnetUsdcBalance(account({ balances: [
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER,
      balance: "20", selling_liabilities: "0", is_authorized: false },
  ] }));
  assert.deepEqual(JSON.parse(JSON.stringify(unauthorized)), { trustline: true, authorized: false, balanceUnits: "0", limitUnits: null });

  const noAuthorizationFlag = server.testnetUsdcBalance(account({ balances: [
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER, balance: "20" },
  ] }));
  assert.deepEqual(JSON.parse(JSON.stringify(noAuthorizationFlag)), { trustline: true, authorized: false, balanceUnits: "0", limitUnits: null });

  assert.throws(() => server.testnetUsdcBalance(account({ balances: [
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER,
      balance: "2", selling_liabilities: "2.0000001", is_authorized: true },
  ] })), /available balance/);
  assert.throws(() => server.testnetUsdcBalance(account({ balances: [
    { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: walletActivity.USDC_TESTNET_ISSUER,
      balance: "2", selling_liabilities: "not-a-number", is_authorized: true },
  ] })), /available balance/);
});

test("wallet readiness includes minimum reserve, sponsored subentries and each operation fee", () => {
  const params = { baseReserveStroops: 5_000_000n, baseFeeStroops: 100n };
  assert.equal(server.hasNetworkFeeBalance(account(), params, 2), true); // 2.5 XLM reserve + two 100-stroop fees.
  assert.equal(server.hasNetworkFeeBalance(account({ balances: [{ asset_type: "native", balance: "2.50001" }] }), params, 2), false);
  assert.equal(server.hasNetworkFeeBalance(account({ balances: [{ asset_type: "native", balance: "3.00001" }] }), params, 1, 1), true);
  assert.equal(server.hasNetworkFeeBalance(account({ balances: [{ asset_type: "native", balance: "3.00000" }] }), params, 1, 1), false);
  assert.equal(server.hasNetworkFeeBalance(account({ num_sponsoring: 2, num_sponsored: 2, balances: [{ asset_type: "native", balance: "2.50002" }] }), params, 2), true);
  assert.equal(server.hasNetworkFeeBalance(account({ balances: [{ asset_type: "credit_alphanum4", balance: "999" }] }), params, 1), false);
  assert.equal(server.hasNetworkFeeBalance(account(), params, 0), false);
});

function feeParametersApi(ledger: unknown) {
  const globals = {
    AbortController,
    setTimeout,
    clearTimeout,
    BigInt,
    fetch: async (url: string, options: { cache: string; redirect: string; signal: AbortSignal }) => {
      assert.equal(url, "https://horizon-testnet.stellar.org/ledgers?order=desc&limit=1");
      assert.equal(options.cache, "no-store"); assert.equal(options.redirect, "error");
      return { ok: true, headers: { get: () => "128" }, json: async () => ({ _embedded: { records: [ledger] } }) };
    },
  };
  return moduleFrom<{ readTestnetFeeParameters(): Promise<{ baseReserveStroops: bigint; baseFeeStroops: bigint }> }>(compile("../lib/server/usdcWallet.ts"), {
    "server-only": {}, "@stellar/stellar-sdk": { Networks, StrKey }, "@/lib/money": money, "@/lib/usdc": usdc,
  }, globals);
}

// Horizon reports both stroop amounts as JSON numbers; a string reserve rejected every live ledger read.
test("the fee reserve calculation reads current Testnet ledger parameters from Horizon", async () => {
  const api = feeParametersApi({ base_reserve_in_stroops: 5_000_000, base_fee_in_stroops: 100 });
  assert.deepEqual(JSON.parse(JSON.stringify(await api.readTestnetFeeParameters(), (_key, value) => typeof value === "bigint" ? value.toString() : value)), {
    baseReserveStroops: "5000000", baseFeeStroops: "100",
  });
});

test("fee parameters reject ledger reserves that are not positive safe integers", async () => {
  for (const reserve of ["5000000", 0, -1, 1.5, 1_000_000_000_001, null, undefined]) {
    await assert.rejects(feeParametersApi({ base_reserve_in_stroops: reserve, base_fee_in_stroops: 100 }).readTestnetFeeParameters(),
      /Invalid Stellar Testnet fee parameters/);
  }
});

test("scoped Add money and Withdraw screens contain no native-XLM token label; Receive names exactly XLM and USDC; no legacy XLM deposit path", () => {
  // Receive49.tsx 55 and 106: the address takes XLM and USDC on Stellar (native XLM needs no trustline).
  const receive = source("../components/screens/ReceiveScreen.tsx");
  assert.match(receive, /w\("Send only XLM or USDC on Stellar Testnet to this address\."\)/);
  assert.doesNotMatch(receive, /XlmDepositPanel|walletDepositAddress|xlmDepositDetails/);
  const paths = [
    "../components/screens/TopUpScreen.tsx",
    "../components/screens/UsdcFaucetScreen.tsx",
    "../components/screens/UsdcWithdrawScreen.tsx",
    "../components/screens/PrototypeTopUpScreen.tsx",
    "../components/screens/PrototypeWithdrawScreen.tsx",
  ];
  for (const path of paths) assert.doesNotMatch(source(path), /\bXLM\b|XlmDepositPanel|walletDepositAddress/,
    `${path} should show USDC only; the lower-case Stellar mark is network branding`);
  assert.doesNotMatch(source("../app/actions.ts"), /walletDepositAddress|xlmDepositDetails/);
});

test("USDC withdrawal review and receipt disclose the Salapi fee and fee wallet", () => {
  const withdraw = source("../components/screens/UsdcWithdrawScreen.tsx");
  assert.match(withdraw, /<span className=\{kit\.rowLabel\}>\{w\("Salapi withdrawal fee"\)\}<\/span>/);
  // The fee wallet stays disclosed on the review and the receipt, in the short form, and copies in full from the receipt.
  assert.match(withdraw, /<ListRow label=\{w\("Fee destination"\)\} value=\{shortAddress\(prepared\.feeDestination\)\} \/>/);
  assert.match(withdraw, /<CopyRow label=\{w\("Fee destination"\)\} shown=\{shortAddress\(receipt\.feeDestination\)\} text=\{receipt\.feeDestination\}/);
  assert.doesNotMatch(withdraw, /w\("Network fee"\)[^\n]*(?:prepared|receipt)\.feeUsdc/);
});
