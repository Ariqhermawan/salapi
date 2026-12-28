import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { Asset, Networks, StrKey } from "@stellar/stellar-sdk";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import * as activity from "../lib/wallet-activity.ts";
import * as muxedActivity from "../lib/server/walletActivityMuxed.ts";
import * as money from "../lib/money.ts";
import type { WalletActivityItem, WalletActivityPageResult, WalletActivityResult } from "../lib/wallet-activity.ts";
import * as spendCheck from "../lib/spend-check.ts";
import * as priceHistory from "../lib/market-price-history.ts";
import { pinnedRegistry } from "./usdc-registry-fixture.mts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const address = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
const other = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 8));
const contract = StrKey.encodeContract(Buffer.alloc(32, 9));
const hash = "a".repeat(64), createdAt = "2026-10-06T13:29:27Z";
const record = (overrides: Record<string, unknown> = {}) => ({ id: "100", paging_token: "100", transaction_successful: true, transaction_hash: hash,
  created_at: createdAt, type: "payment", asset_type: "native", from: address, to: other, amount: "1.0000001", ...overrides });
const sacRecord = (changes: unknown[] = [{ asset_type: "native", type: "transfer", from: address, to: other, amount: "446.1538462" }], overrides: Record<string, unknown> = {}) => record({ type: "invoke_host_function", asset_balance_changes: changes, ...overrides });
const code = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function isolated<T>(source: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const exports = {};
  runInNewContext(source, { exports, Error, URL, AbortSignal, TextDecoder, ...globals,
    require(name: string) { if (instantTapStub(name, key => dependencies[key])) return instantTapStub(name, key => dependencies[key]); if (!(name in dependencies)) throw Error(`Forbidden activity dependency: ${name}`); return dependencies[name]; } });
  return exports as T;
}

test("native XLM normalization preserves exact stroops, including beyond Number precision", () => {
  assert.equal(activity.activityXlmToStroops("446.1538462"), "4461538462");
  assert.equal(activity.activityXlmToStroops("0.0000001"), "1");
  assert.equal(activity.activityXlmToStroops("9007199254.7409931"), "90071992547409931");
  assert.equal(activity.activityStroopsToXlm("4461538462"), "446.1538462");
  assert.equal(activity.activityStroopsToXlm("1"), "0.0000001");
  assert.equal(activity.activityStroopsToXlm("90071992547409931"), "9007199254.7409931");
  assert.equal(activity.activityStroopsToXlm("10000000"), "1");
});

test("malformed, negative, fractional-stroop, exponent, zero and numeric money values are rejected", () => {
  for (const raw of [null, undefined, {}, 1, -1, "0", "0.0000000", "-1", "+1", "1e4", " 1", "1 ", "01", ".1", "1.", "1.12345678", "9".repeat(33)]) assert.equal(activity.activityXlmToStroops(raw), null);
});

test("bounded uint64 pagination accepts only canonical numeric tokens", () => {
  for (const raw of ["1", "21706575735451649", "18446744073709551615"]) assert.equal(activity.isWalletActivityCursor(raw), true);
  for (const raw of [null, undefined, 1, {}, [], "0", "01", "-1", "18446744073709551616", "9".repeat(21), "100&limit=200", "https://evil.test", "now", " 1"]) assert.equal(activity.isWalletActivityCursor(raw), false);
});

test("classic payments normalize both directions and retain receipt identity", () => {
  const sent = activity.normalizeWalletActivity([record()], address)[0];
  assert.deepEqual(sent, { id: "100:payment", hash, createdAt, direction: "sent", amountStroops: "10000001", counterparty: other, kind: "payment", asset: activity.XLM_ACTIVITY_ASSET, fee: { status: "unavailable" } });
  const received = activity.normalizeWalletActivity([record()], other)[0];
  assert.equal(received.direction, "received"); assert.equal(received.counterparty, address); assert.equal(received.amountStroops, sent.amountStroops);
});

test("activity filters use confirmed direction and verified donation contexts", () => {
  const sent = activity.normalizeWalletActivity([record()], address)[0];
  const donated: WalletActivityItem = { ...sent, id: "donation", context: { type: "campaign-donation", contractId: contract, referenceId: "1", title: null } };
  const disaster: WalletActivityItem = { ...sent, id: "disaster", context: { type: "disaster-contribution", contractId: contract, referenceId: null, title: null } };
  const received = activity.normalizeWalletActivity([record({ from: other, to: address })], address)[0];
  const topup = activity.normalizeWalletActivity([record({ type: "create_account", funder: other, account: address, starting_balance: "10.0000000" })], address)[0];
  const withdrawal: WalletActivityItem = { ...sent, id: "withdrawal", context: { type: "wallet-withdrawal", referenceId: null, title: null } };
  const items = [sent, donated, disaster, received, topup, withdrawal];
  assert.deepEqual(activity.filterWalletActivity(items, "all").map(item => item.id), items.map(item => item.id));
  assert.deepEqual(activity.filterWalletActivity(items, "donated").map(item => item.id), ["donation", "disaster"]);
  assert.deepEqual(activity.filterWalletActivity(items, "sent").map(item => item.id), [sent.id]);
  assert.deepEqual(activity.filterWalletActivity(items, "received").map(item => item.id), [received.id]);
  assert.deepEqual(activity.filterWalletActivity(items, "topup").map(item => item.id), [topup.id]);
  assert.deepEqual(activity.filterWalletActivity(items, "withdraw").map(item => item.id), [withdrawal.id]);
});

test("actual SAC-style native balance events, not classic-only payment fields, support sender and recipient", () => {
  for (const wallet of [address, other]) {
    const result = activity.normalizeWalletActivity([sacRecord()], wallet);
    assert.equal(result.length, 1); assert.equal(result[0].amountStroops, "4461538462"); assert.equal(result[0].kind, "soroban-transfer");
    assert.equal(result[0].direction, wallet === address ? "sent" : "received");
    assert.equal(result[0].counterparty, wallet === address ? other : address);
  }
});

test("SAC events preserve per-event identities and support public contract counterparties", () => {
  const changes = [{ asset_type: "native", type: "transfer", from: address, to: contract, amount: "10.0000000" },
    { asset_type: "native", type: "transfer", from: other, to: address, amount: "0.5000000" }];
  const result = activity.normalizeWalletActivity([sacRecord(changes), sacRecord(changes)], address);
  assert.equal(result.length, 2); assert.equal(result[0].counterparty, contract); assert.equal(result[1].direction, "received");
  assert.deepEqual(result.map(item => item.id), ["100:sac-0", "100:sac-1"]);
});

test("failed, non-native, unrelated, self and nontransfer records never become successful wallet payments", () => {
  assert.deepEqual(activity.normalizeWalletActivity([record({ transaction_successful: false }), record({ asset_type: "credit_alphanum4" }),
    record({ from: other, to: contract }), record({ to: address }), sacRecord([{ asset_type: "native", type: "mint", to: address, amount: "500" }]),
    sacRecord([{ asset_type: "credit_alphanum4", type: "transfer", from: address, to: other, amount: "500" }]),
    record({ type: "manage_data", source_account: address }), sacRecord([])], address), []);
});

test("history never guesses a transfer from source-account or missing SAC events", () => {
  assert.deepEqual(activity.normalizeWalletActivity([sacRecord([], { source_account: address, amount: "500", to: other })], address), []);
  assert.throws(() => activity.normalizeWalletActivity([sacRecord([], { asset_balance_changes: undefined })], address), /Missing Stellar/);
  assert.throws(() => activity.normalizeWalletActivity([sacRecord([{ asset_type: "native", type: "transfer", from: address, to: other, amount: "invalid" }])], address), /Invalid native/);
});

test("native account creation funding and path source/destination values are distinct", () => {
  assert.equal(activity.normalizeWalletActivity([record({ type: "create_account", funder: other, account: address, starting_balance: "10000.0000000" })], address)[0].amountStroops, "100000000000");
  // A fee-sponsored wallet is created with 0 XLM: no money moved, so no "+0 XLM" row, and the page still loads.
  assert.deepEqual(activity.normalizeWalletActivity([record({ type: "create_account", funder: other, account: address, starting_balance: "0.0000000" }), record({ from: other, to: address })], address).map(item => item.kind), ["payment"]);
  assert.throws(() => activity.normalizeWalletActivity([record({ type: "create_account", funder: other, account: address, starting_balance: "-1.0000000" })], address), /Invalid native/);
  const path = record({ type: "path_payment_strict_send", source_asset_type: "native", source_amount: "10.0000000", amount: "9.5000000" });
  assert.equal(activity.normalizeWalletActivity([path], address)[0].amountStroops, "100000000");
  assert.equal(activity.normalizeWalletActivity([path], other)[0].amountStroops, "95000000");
});

test("a public receipt shows what one confirmed transaction moved, and nothing it cannot vouch for", () => {
  const hash = "7".repeat(64), cause = "G" + "A".repeat(55), exchange = "G" + "B".repeat(55), contract = "C" + "A".repeat(55);
  const usdc = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER };
  const op = { transaction_hash: hash, transaction_successful: true, created_at: "2026-12-22T22:34:32Z", transaction: { memo_type: "id", memo: "238605902" } };
  const payment = { ...op, ...usdc, type: "payment", from: cause, to: exchange, amount: "31.5000003" };
  assert.deepEqual(activity.publicTransaction([payment], hash), { createdAt: "2026-12-22T22:34:32Z", memo: "238605902",
    moves: [{ from: cause, to: exchange, amountStroops: "315000003", asset: activity.USDC_ACTIVITY_ASSET }] });
  // A contract call: each transfer it made, and no memo.
  const call = { ...op, transaction: { memo_type: "none" }, type: "invoke_host_function", asset_balance_changes: [
    { ...usdc, type: "transfer", from: contract, to: cause, amount: "4.4599999" }, { ...usdc, type: "mint", to: cause, amount: "9.0000000" }] };
  assert.deepEqual(activity.publicTransaction([call], hash), { createdAt: "2026-12-22T22:34:32Z", memo: null,
    moves: [{ from: contract, to: cause, amountStroops: "44599999", asset: activity.USDC_ACTIVITY_ASSET }] });
  // Failed, another transaction's, someone else's "USDC", nothing moved, or not Horizon's answer: no figure.
  for (const records of [[{ ...payment, transaction_successful: false }], [{ ...payment, transaction_hash: "8".repeat(64) }],
    [{ ...payment, asset_issuer: exchange }], [{ ...op, type: "set_options" }], [], null, {}, [null], [{ ...payment, created_at: "soon" }]])
    assert.equal(activity.publicTransaction(records, hash), null);
});

test("malformed provider receipts are errors, not an apparently empty wallet", () => {
  for (const change of [{ id: "not-a-number" }, { transaction_hash: "not-a-hash" }, { created_at: "bad-date" }, { transaction_successful: undefined }, { amount: "1.00000001" }])
    assert.throws(() => activity.normalizeWalletActivity([record(change)], address));
  assert.throws(() => activity.normalizeWalletActivity([null], address));
  assert.throws(() => activity.normalizeWalletActivity(Array.from({ length: 31 }, () => record()), address));
});

type Options = { preview?: boolean; configured?: boolean; adminConfigured?: boolean; authResult?: unknown; authThrow?: unknown;
  clientThrow?: unknown; dbResult?: unknown; dbThrow?: unknown; fetchThrow?: unknown; response?: Response; records?: unknown[]; feeReceipts?: Record<string, unknown>; withdrawalGate?: Promise<void>;
  phase?: "off" | "preview" | "default"; valuationThrow?: unknown;
  /** This owner's usdc_grants transactions (hash → treasury), as readSalapiGrantTransactions answers them; a read that
   *  fails. The real reader has its own suite (wallet-activity-grant.test.mts). */
  grants?: Map<string, string>; grantsThrow?: unknown; /** The payment partner's orders can't be read. */ rampUnread?: boolean;
  /** SALAPI_USDC_ROLLOUT_OWNERS for `phase` (the vault this viewer's `/vault` shows), the dev/CI harness phase cookie, or a
   *  phase read that fails. */
  owners?: string; harnessPhase?: "default" | null; phaseThrow?: unknown;
  /** What the tip fold returns for the rows it is given (organizerTips.ts has its own suite); default: the rows as they are. */
  fold?: (items: WalletActivityItem[]) => WalletActivityItem[];
  /** The names read for the page, before its labels. */
  identities?: { address: string; handle: string | null; photoUrl: string | null }[];
  /** The cause each of these transactions gives back, as readCauseReturns answers it (its own suite: cause-v5-return.test.mts). */
  returns?: Map<string, WalletActivityItem["context"]> };
const serverCode = code("../lib/server/walletActivity.ts");
/** The real grant marking (lib/server/walletActivityGrant.ts); its database read is replaced per test in setup. */
const grantMarking = isolated<{ markSalapiGrants(items: WalletActivityItem[], grants: Map<string, string>): WalletActivityItem[] }>(
  code("../lib/server/walletActivityGrant.ts"), { "server-only": {}, "@/lib/supabase/admin": { createSupabaseAdmin() { throw Error("Forbidden grant read"); } } },
  { Map, RegExp });
const returnMarking = isolated<{ markCauseReturns(items: WalletActivityItem[], returns: Map<string, WalletActivityItem["context"]>): WalletActivityItem[] }>(
  code("../lib/server/walletActivityReturn.ts"), { "server-only": {}, "@/lib/supabase/admin": {}, "./causeDeployments": {}, "./causeV5Rollout": {} }, { Map, Set, RegExp });
/** The real PR-13 valuation module, with its own Supabase admin unconfigured (no price or receipt read is reachable
 *  here; lib/server/marketPriceHistory.ts has its own suite in market-price-history.test.mts). */
function valuationModule(calls: { valuations: unknown[] }, options: Options) {
  const real = isolated<{ activityValuesAtTime(...args: unknown[]): Promise<unknown>; withValuesAtTime(...args: unknown[]): unknown }>(
    code("../lib/server/marketPriceHistory.ts"), {
      "server-only": {}, "next/server": { after() { throw Error("No fill is reachable without Supabase"); } },
      "@/lib/local-preview": { isLocalPreview: false }, "@/lib/supabase/env": { supabaseAdminConfigured: () => false },
      "@/lib/supabase/admin": { createSupabaseAdmin() { throw Error("Forbidden price history read"); } },
      "@/lib/market-price-history": priceHistory,
    }, { process: { env: {} }, Date, Math, Number, Set, Map, Promise, String });
  return { ...real, async activityValuesAtTime(...args: unknown[]) {
    calls.valuations.push(args[3]);
    if ("valuationThrow" in options) throw options.valuationThrow;
    return real.activityValuesAtTime(...args);
  } };
}
function setup(options: Options = {}) {
  const verifiedOwner = (options.authResult as { data?: { user?: { id?: string } } } | undefined)?.data?.user?.id ?? "authenticated-a";
  const calls = { auth: 0, admin: 0, tables: [] as string[], columns: [] as string[], filters: [] as unknown[], network: [] as { url: URL; init: RequestInit }[], forbidden: [] as string[], valuations: [] as unknown[],
    vaults: [] as unknown[], grantReads: [] as unknown[], order: [] as string[], tipped: [] as string[][] };
  // The real vault registry and rollout switch (lib/server/vaultDeployments.ts currentVaultKey) for the same phase; the
  // phase is read as lib/server/vaultViewer.ts viewerRolloutPhase reads it (the harness cookie, else the switch).
  const registry = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: options.phase ?? "off", SALAPI_USDC_ROLLOUT_OWNERS: options.owners ?? "" } });
  const forbid = (name: string): never => { calls.forbidden.push(name); throw Error(`Forbidden ${name}`); };
  const guard = <T extends object>(value: T, label: string): T => new Proxy(value, { get(target, property, receiver) {
    return Reflect.has(target, property) ? Reflect.get(target, property, receiver) : forbid(`${label}.${String(property)}`);
  } });
  const query = guard({ select(columns: string) { calls.columns.push(columns); return query; }, eq(column: string, value: unknown) { calls.filters.push({ column, value }); return query; },
    async maybeSingle() { if ("dbThrow" in options) throw options.dbThrow; return "dbResult" in options ? options.dbResult : { data: { public_key: address }, error: null }; } }, "query");
  const api = isolated<{ currentWalletActivity(cursor?: unknown, detail?: { hash: string; operationId: string; itemId: string }): Promise<WalletActivityResult>; readWalletActivityPage(address: string, cursor?: string | null): Promise<WalletActivityPageResult> }>(serverCode, {
    "server-only": {}, "@stellar/stellar-sdk": { StrKey }, "@supabase/supabase-js": { isAuthSessionMissingError }, "../wallet-activity": activity,
    "./walletActivityIdentity": { readActivityIdentities: async () => { calls.order.push("identities"); return options.identities ?? []; } },
    "./walletActivityContext": { attachActivityContexts: (items: unknown) => items, readActivityContextTitles: async (items: unknown) => items,
      // A title only for a cause it was asked about, as the real one reads them.
      resolveActivityContextTitles: async (asked: WalletActivityItem[]) => { const known = new Set(asked.flatMap(item => item.context?.referenceId ?? []));
        return (items: WalletActivityItem[]) => items.map(item => item.context?.referenceId && known.has(item.context.referenceId) ? { ...item, context: { ...item.context, title: `Cause ${item.context.referenceId}` } } : item); },
      // The real marking has its own suite (wallet-activity-context.test.mts); here only which vault it is given, and
      // that the page returns what it returns.
      markArchivedVaultRows: (items: WalletActivityItem[], vault: unknown) => { calls.vaults.push(vault);
        return vault === "usdc-v4" ? items.map(item => ({ ...item, marked: vault })) : items; } },
    "./vaultDeployments": { currentVaultKey: registry.vaults.currentVaultKey },
    "./vaultViewer": { async viewerRolloutPhase() { if ("phaseThrow" in options) throw options.phaseThrow;
      return options.harnessPhase ?? registry.rollout.usdcRolloutPhase(); } },
    "./walletActivityMuxed": muxedActivity,
    "./walletActivityWithdrawal": { attachConfirmedWalletWithdrawals: async (_owner: string, _wallet: string, items: unknown) => { calls.order.push("withdrawals"); await options.withdrawalGate; calls.order.push("withdrawals-done"); return items; } },
    "./walletActivityGrant": { markSalapiGrants: grantMarking.markSalapiGrants, async readSalapiGrantTransactions(owner: string, wallet: string) {
      calls.grantReads.push([owner, wallet]); if ("grantsThrow" in options) throw options.grantsThrow; return options.grants ?? new Map(); } },
    // Its own suite is ramp-orders.test.mts.
    "./walletActivityTopup": { markRampOrders: (items: WalletActivityItem[]) => items, readRampOrders: async () => options.rampUnread ? null : new Map() },
    "./walletActivityReturn": { markCauseReturns: returnMarking.markCauseReturns, readCauseReturns: async () => options.returns ?? new Map() },
    "./organizerTips": { attachOrganizerTips: async (_wallet: string, items: WalletActivityItem[]) => { calls.tipped.push(items.map(item => item.id));
      return { items: options.fold ? options.fold(items) : items, withheld: new Set<string>() }; } },
    "./marketPriceHistory": valuationModule(calls, options), "./usdcRollout": { usdcForUser: registry.rollout.usdcForUser },
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/supabase/env": { supabaseConfigured: () => options.configured ?? true, supabaseAdminConfigured: () => options.adminConfigured ?? true },
    "@/lib/supabase/server": { async createSupabaseServer() { if ("clientThrow" in options) throw options.clientThrow;
      return { auth: guard({ async getUser() { calls.auth++; if ("authThrow" in options) throw options.authThrow; return "authResult" in options ? options.authResult : { data: { user: { id: "authenticated-a" } }, error: null }; } }, "auth") }; } },
    "@/lib/supabase/admin": { createSupabaseAdmin() { calls.admin++; return guard({ from(table: string) { calls.tables.push(table); return query; } }, "admin"); } },
  }, { fetch: async (url: URL, init: RequestInit) => { calls.network.push({ url, init }); if ("fetchThrow" in options) throw options.fetchThrow;
    if (url.pathname.startsWith("/transactions/")) {
      const receipt = options.feeReceipts?.[url.pathname.split("/").at(-1)!];
      if (receipt instanceof Error) throw receipt;
      return receipt === undefined ? new Response("{}", { status: 404 }) : new Response(JSON.stringify(receipt), { status: 200 });
    }
    return options.response ?? new Response(JSON.stringify({ _embedded: { records: options.records ?? [sacRecord()] } }), { status: 200 }); } });
  async function invoke(cursor?: unknown) {
    const result = await api.currentWalletActivity(cursor);
    assert.deepEqual(calls.forbidden, []);
    assert.ok(calls.columns.every(column => column === "public_key")); assert.ok(calls.tables.every(table => table === "wallets"));
    assert.ok(calls.filters.every(filter => JSON.stringify(filter) === JSON.stringify({ column: "user_id", value: verifiedOwner })));
    return result;
  }
  return { api, invoke, calls };
}

test("actual current-wallet function authorizes verified getUser identity and selects public_key only", async () => {
  const screen = setup(); const result = await screen.invoke(); assert.equal(result.ok, true); assert.equal(result.address, address); assert.equal(result.ownerId, "authenticated-a");
  assert.equal(screen.calls.auth, 1); assert.equal(screen.calls.admin, 1); assert.equal(screen.calls.network.length, 1);
  const { url, init } = screen.calls.network[0];
  assert.equal(url.origin, "https://horizon-testnet.stellar.org"); assert.equal(url.pathname, `/accounts/${address}/payments`);
  assert.equal(url.searchParams.get("limit"), "30"); assert.equal(url.searchParams.get("include_failed"), "false"); assert.equal(url.searchParams.get("order"), "desc");
  assert.equal(url.searchParams.get("join"), "transactions");
  assert.equal(init.method, "GET"); assert.equal(init.redirect, "error"); assert.equal(init.cache, "no-store"); assert.ok(init.signal);
  assert.deepEqual({ ...init.headers }, { Accept: "application/json" });
});

test("PR-13 values XLM rows only for a USDC viewer (a preview owner, everyone in default); an XLM viewer's rows are untouched", async () => {
  const owner = "authenticated-a";
  const usdcRecord = sacRecord([{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, type: "transfer", from: address, to: other, amount: "5.0000000" }], { id: "101", paging_token: "99" });
  // A viewer still on XLM (off, even when listed; preview but not an owner; a phase that cannot be read): the rows are
  // exactly as before, with no `usdAtTime` key at all, so every screen keeps today's display.
  for (const options of [{ phase: "off" as const, owners: owner }, { phase: "preview" as const, owners: "someone-else" },
    { phase: "default" as const, phaseThrow: Error("cookies unavailable") }]) {
    const screen = setup({ ...options, records: [sacRecord(), usdcRecord] }); const result = await screen.invoke();
    assert.equal(result.ok, true); if (!result.ok) continue;
    assert.ok(result.items.length === 2 && result.items.every(item => !("usdAtTime" in item)), JSON.stringify(options));
    assert.deepEqual(screen.calls.valuations, [false], JSON.stringify(options));
  }
  // A USDC viewer (owner decision, 7 Dec 2026: dollars only, never the rows' XLM): a preview owner, everyone in `default`,
  // and the dev/CI harness phase. Every XLM row gets a verdict (here null: no price is readable, so "Value unavailable");
  // a USDC row never does.
  for (const options of [{ phase: "preview" as const, owners: `someone-else,${owner}` }, { phase: "default" as const }, { harnessPhase: "default" as const }]) {
    const valued = setup({ ...options, records: [sacRecord(), usdcRecord] }); const result = await valued.invoke();
    assert.equal(result.ok, true);
    assert.deepEqual(valued.calls.valuations, [true], JSON.stringify(options));
    if (result.ok) {
      assert.deepEqual(result.items.map(item => [item.asset.code, item.usdAtTime]), [["XLM", null], ["USDC", undefined]]);
      assert.ok(!("usdAtTime" in result.items[1]));
    }
    // The page's own reads are unchanged: wallets only, by the verified owner, from the one getUser call.
    assert.ok(valued.calls.tables.every(table => table === "wallets")); assert.equal(valued.calls.auth, 1);
  }
  // A valuation that throws never fails the page or hides a movement: its XLM rows read "Value unavailable".
  const failing = setup({ phase: "default", valuationThrow: Error("price history offline") }); const fallback = await failing.invoke();
  assert.equal(fallback.ok, true); if (fallback.ok) assert.deepEqual(fallback.items.map(item => item.usdAtTime), [null]);
  assert.ok(failing.calls.tables.every(table => table === "wallets"));
});

test("the sign-up grant is named by this owner's usdc_grants hash and treasury; a USDC viewer never sees Friendbot's XLM row", async () => {
  const treasury = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 10));
  const grantHash = "b".repeat(64), laterHash = "c".repeat(64);
  const usdc = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER };
  // Newest first: a later USDC payment from the same treasury (a referral reward, say), the grant, then Friendbot's
  // create_account that opened the wallet.
  const records = [
    record({ id: "103", paging_token: "103", transaction_hash: laterHash, ...usdc, from: treasury, to: address, amount: "5.0000000" }),
    record({ id: "102", paging_token: "102", transaction_hash: grantHash, ...usdc, from: treasury, to: address, amount: "100.0000000" }),
    record({ id: "101", paging_token: "101", type: "create_account", funder: other, account: address, starting_balance: "10000.0000000" }),
  ];
  const grants = new Map([[grantHash, treasury]]);
  const shape = (items: WalletActivityItem[]) => items.map(item => ({ kind: item.kind, asset: item.asset.code, grant: item.grant,
    valued: "usdAtTime" in item }));

  // A USDC viewer (a preview owner, everyone in default): the grant (its own hash, its own treasury) is marked; the later
  // payment from that treasury is not; Friendbot's XLM row is gone (owner decision, 7 Dec 2026: no XLM at all).
  for (const options of [{ phase: "default" as const }, { phase: "preview" as const, owners: "authenticated-a" }]) {
    const usdcViewer = setup({ ...options, records, grants }); const result = await usdcViewer.invoke();
    assert.equal(result.ok, true); if (!result.ok) return;
    assert.deepEqual(shape(result.items), [
      { kind: "payment", asset: "USDC", grant: undefined, valued: false },
      { kind: "payment", asset: "USDC", grant: true, valued: false },
    ], JSON.stringify(options));
    assert.deepEqual(usdcViewer.calls.grantReads, [["authenticated-a", address]]);
  }
  // Its receipt page (/activity/<id>) reads the same way: the Friendbot row's own receipt is not there for this viewer.
  const detail = { hash: "a".repeat(64), operationId: "101", itemId: "101:creation" };
  const receiptPage = (phase: "off" | "default") => setup({ phase, grants, response: new Response(JSON.stringify(records[2]), { status: 200 }) })
    .api.currentWalletActivity(null, detail);
  const hidden = await receiptPage("default");
  assert.equal(hidden.ok, true); if (hidden.ok) assert.deepEqual(hidden.items, []);
  const shown = await receiptPage("off");
  assert.equal(shown.ok, true); if (shown.ok) assert.deepEqual(shown.items.map(item => item.kind), ["account-created"]);

  // A viewer still on XLM (off, or preview but not an owner): the Friendbot row reads exactly as before (no dollars);
  // the grant keeps its name.
  for (const options of [{ phase: "off" as const }, { phase: "preview" as const, owners: "someone-else" }]) {
    const xlmViewer = setup({ ...options, records, grants }); const before = await xlmViewer.invoke();
    assert.equal(before.ok, true); if (!before.ok) return;
    assert.deepEqual(shape(before.items).map(row => [row.kind, row.grant, row.valued]),
      [["payment", undefined, false], ["payment", true, false], ["account-created", undefined, false]], JSON.stringify(options));
  }

  // A grant hash sent by another wallet is not the grant; an unreadable grants table never fails the page.
  for (const options of [{ grants: new Map([[grantHash, other]]) }, { grantsThrow: Error("usdc_grants offline") }]) {
    const screen = setup({ phase: "default", records, ...options }); const page = await screen.invoke();
    assert.equal(page.ok, true); if (page.ok) assert.ok(page.items.every(item => item.grant === undefined), JSON.stringify(Object.keys(options)));
  }
});

test("payment partner orders that can't be read leave the page whole, and the page says its labels were not read", async () => {
  const [read, unread] = [await setup({ records: [record()] }).invoke(), await setup({ records: [record()], rampUnread: true }).invoke()];
  assert.ok(read.ok && unread.ok);
  assert.deepEqual([read.items.length, unread.items.length, read.labelsUnread, unread.labelsUnread], [1, 1, undefined, true]);
});

test("a refund paid from a stopped cause's own wallet carries its cause and the cause's title", async () => {
  const hash = "d".repeat(64);
  const records = [record({ id: "102", paging_token: "102", transaction_hash: hash, asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, from: other, to: address, amount: "28.5000000" })];
  const refund = { type: "campaign-refund" as const, contractId: "C".repeat(56), referenceId: "7", title: null, causeVersion: 5 as const };
  const result = await setup({ phase: "default", records, returns: new Map([[hash, refund]]) }).invoke();
  assert.ok(result.ok);
  assert.deepEqual([result.items[0].context?.type, result.items[0].context?.title, result.items[0].amountStroops], ["campaign-refund", "Cause 7", "285000000"]);
});

test("CB76 vault rows are marked for the archive link only for a viewer whose /vault is the USDC vault; off returns the rows untouched", async () => {
  const owner = "authenticated-a";
  // Off (and an unknown or production-empty preview, which resolve to off), or a preview viewer not on the owners list:
  // CB76 is still this viewer's vault, so the rows come back exactly as read.
  for (const options of [{}, { phase: "off" as const, owners: owner }, { phase: "preview" as const, owners: "someone-else" }]) {
    const screen = setup({ ...options, records: [sacRecord()] }); const result = await screen.invoke();
    assert.equal(result.ok, true); if (!result.ok) continue;
    assert.deepEqual(screen.calls.vaults, ["legacy-v4"], JSON.stringify(options));
    assert.ok(result.items.every(item => !("marked" in item)), JSON.stringify(options));
    // The decision reads no extra session: the verified user from this request's one getUser call.
    assert.equal(screen.calls.auth, 1);
  }
  // A preview owner, everyone in `default`, and the dev/CI harness phase: the USDC vault is current, so CB76's rows are marked.
  for (const options of [{ phase: "preview" as const, owners: `someone-else,${owner}` }, { phase: "default" as const }, { harnessPhase: "default" as const }]) {
    const screen = setup({ ...options, records: [sacRecord()] }); const result = await screen.invoke();
    assert.equal(result.ok, true); if (!result.ok) continue;
    assert.deepEqual(screen.calls.vaults, ["usdc-v4"], JSON.stringify(options));
    assert.ok(result.items.length === 1 && result.items.every(item => (item as { marked?: unknown }).marked === "usdc-v4"), JSON.stringify(options));
    assert.equal(screen.calls.auth, 1);
  }
  // A phase that cannot be read keeps today's links, and never fails the page.
  const unreadable = setup({ phase: "default", phaseThrow: Error("cookies unavailable") }); const kept = await unreadable.invoke();
  assert.equal(kept.ok, true); assert.deepEqual(unreadable.calls.vaults, ["legacy-v4"]);
});

test("guest and confirmed missing auth sessions never query custody, demo accounts or Horizon", async () => {
  for (const options of [{ configured: false }, { authResult: { data: { user: null }, error: null } },
    { authResult: { data: { user: null }, error: new AuthSessionMissingError() } }, { authThrow: new AuthSessionMissingError() }]) {
    const screen = setup(options); const result = await screen.invoke(); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, "unauthenticated");
    assert.equal(screen.calls.admin, 0); assert.equal(screen.calls.network.length, 0);
  }
});

test("auth outage, malformed user and nonmissing auth failures fail closed without custody reads", async () => {
  for (const options of [{ clientThrow: Error("offline") }, { clientThrow: new AuthSessionMissingError() }, { authThrow: Error("offline") }, { authResult: { data: { user: {} }, error: null } },
    { authResult: { data: { user: null }, error: Error("offline") } }, { authResult: { data: { user: { id: "authenticated-a" } }, error: new AuthSessionMissingError() } }]) {
    const screen = setup(options); const result = await screen.invoke(); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, "unavailable");
    assert.equal(result.ownerId, null); assert.equal(screen.calls.admin, 0); assert.equal(screen.calls.network.length, 0);
  }
});

test("local preview and invalid action cursors stop before auth, providers or writes", async () => {
  for (const raw of ["https://evil.test", { address: other }, 1, [], "100&limit=200", ""]) {
    const screen = setup(); const result = await screen.invoke(raw); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, "invalid-cursor");
    assert.equal(screen.calls.auth, 0); assert.equal(screen.calls.admin, 0); assert.equal(screen.calls.network.length, 0);
  }
  const preview = setup({ preview: true }); const result = await preview.invoke(); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, "local-preview");
  assert.equal(preview.calls.auth, 0); assert.equal(preview.calls.network.length, 0);
});

test("signed-in no-wallet is a successful no-wallet state, never a created or funded wallet", async () => {
  const screen = setup({ dbResult: { data: null, error: null } }); const result = await screen.invoke();
  assert.equal(result.ok, true); assert.equal(result.ownerId, "authenticated-a"); assert.equal(result.address, null); if (result.ok) { assert.equal(result.items.length, 0); assert.equal(result.nextCursor, null); }
  assert.equal(screen.calls.network.length, 0);
});

test("custody read failures never appear as successful empty histories or shared demo identities", async () => {
  for (const options of [{ adminConfigured: false }, { dbThrow: Error("offline") }, { dbResult: { data: null, error: Error("offline") } }]) {
    const screen = setup(options); const result = await screen.invoke(); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, "unavailable");
    assert.equal(result.ownerId, "authenticated-a"); assert.equal(result.address, null); assert.equal(screen.calls.network.length, 0);
  }
});

test("checksum-invalid or secret-like saved wallet identities cannot become query targets", async () => {
  for (const raw of [undefined, "G".repeat(56), StrKey.encodeEd25519SecretSeed(Buffer.alloc(32, 11)), `${address} `, address.toLowerCase(), contract]) {
    const screen = setup({ dbResult: { data: { public_key: raw }, error: null } }); const result = await screen.invoke(); assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "invalid-wallet"); assert.equal(result.ownerId, "authenticated-a"); assert.equal(result.address, null); assert.equal(screen.calls.network.length, 0);
  }
});

test("provider HTTP errors, outages, missing response body, malformed JSON and huge bodies are errors", async () => {
  for (const options of [{ fetchThrow: Error("timeout") }, { response: new Response("{}", { status: 404 }) }, { response: new Response("{}", { status: 429 }) },
    { response: new Response(null, { status: 200 }) }, { response: new Response("not-json") }, { response: new Response(" ".repeat(512_001)) },
    { response: new Response(JSON.stringify({ _embedded: { records: "wrong" } })) }]) {
    const screen = setup(options); const result = await screen.invoke(); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, "unavailable");
    assert.equal(result.ownerId, "authenticated-a"); assert.equal(result.address, address);
  }
});

test("provider paging is cursor-based, strict descending and does not follow untrusted next links", async () => {
  const records = Array.from({ length: 30 }, (_, index) => record({ id: String(100 - index), paging_token: String(100 - index) }));
  const screen = setup({ records }); const result = await screen.invoke("101"); assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.nextCursor, "71");
  assert.equal(screen.calls.network[0].url.searchParams.get("cursor"), "101"); assert.equal(screen.calls.network.length, 1);
  for (const rows of [[record({ paging_token: "https://evil.test" })], [record(), record()], [record({ paging_token: "102" })]]) {
    const broken = setup({ records: rows }); assert.equal((await broken.invoke("101")).ok, false);
  }
});

test("confirmed empty Horizon page is distinct from provider failure", async () => {
  const result = await setup({ records: [] }).invoke(); assert.equal(result.ok, true);
  if (result.ok) { assert.equal(result.address, address); assert.equal(result.items.length, 0); assert.equal(result.nextCursor, null); }
});

test("native-empty pages can still have more pages without inventing history", async () => {
  const records = Array.from({ length: 30 }, (_, index) => record({ id: String(100 - index), paging_token: String(100 - index), asset_type: "credit_alphanum4" }));
  const result = await setup({ records }).invoke(); assert.equal(result.ok, true); if (result.ok) { assert.equal(result.items.length, 0); assert.equal(result.nextCursor, "71"); }
});

test("exported Server Action accepts only the cursor and delegates to the current request identity", async () => {
  const calls: unknown[] = [];
  const forbidden = new Proxy({}, { get() { return () => { throw Error("Forbidden action dependency"); }; } });
  const result: WalletActivityResult = { ok: true, ownerId: "authenticated-a", address, items: [], nextCursor: null };
  const api = isolated<{ walletActivity(cursor?: unknown, extraWallet?: string): Promise<WalletActivityResult> }>(code("../app/actions.ts"), {
    "@/lib/server/walletActivity": { async currentWalletActivity(cursor: unknown) { calls.push(cursor); return result; } },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/stellar": forbidden, "@/lib/money": money, "@/lib/server/userWallet": forbidden,
    "./disaster-actions": forbidden, "@/lib/supabase/env": forbidden, "@/lib/supabase/admin": forbidden,
    "@/lib/local-preview": { isLocalPreview: false }, "@/lib/arisan-list": forbidden, "@/lib/recipient-review": forbidden,
    "@/lib/server/xlmDeposit": forbidden, "@/lib/server/arisanCommitment": forbidden, "@/lib/server/confirmationIntent": forbidden,
    "@/lib/server/walletUsernameCache": { cacheVerifiedWalletUsername: async () => {} },
    "@/lib/arisan-gatherings": { validArisanMapsUrl: () => { throw Error("Unexpected Maps validation in wallet history action"); } },
    "@/lib/spend-check": spendCheck,
    "@/lib/server/accountSpending": { readAccountSpending: async () => { throw Error("Unexpected spending read in wallet history action"); } },
    // USDC Send (app/actions.ts, PR-11) loads these; nothing here sends.
    "@/lib/usdc-spend-check": {}, "@/lib/send-asset": {}, "@/lib/server/usdcSend": {}, "@/lib/server/organizerTips": {}, "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/transactionReceipts": {}, "@/lib/server/homeUsdcBalance": {},
    "@stellar/stellar-sdk": { StrKey }, "@/lib/server/arisanAuthorization": forbidden,
  });
  assert.equal(await api.walletActivity(undefined, other), result); assert.equal(await api.walletActivity("99", other), result);
  assert.deepEqual(calls, [null, "99"]);
});

test("direct unauthenticated exported Server Action reaches actual authorization and denies custody/Horizon", async () => {
  for (const options of [{ configured: false }, { authResult: { data: { user: null }, error: null } }, { authThrow: new AuthSessionMissingError() }]) {
    const backend = setup(options);
    const forbidden = new Proxy({}, { get() { return () => { throw Error("Forbidden action dependency"); }; } });
    const api = isolated<{ walletActivity(cursor?: string): Promise<WalletActivityResult> }>(code("../app/actions.ts"), {
      "@/lib/server/walletActivity": backend.api, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/stellar": forbidden, "@/lib/money": money, "@/lib/server/userWallet": forbidden,
      "./disaster-actions": forbidden, "@/lib/supabase/env": forbidden, "@/lib/supabase/admin": forbidden,
      "@/lib/local-preview": { isLocalPreview: false }, "@/lib/arisan-list": forbidden, "@/lib/recipient-review": forbidden,
      "@/lib/server/xlmDeposit": forbidden, "@/lib/server/arisanCommitment": forbidden, "@/lib/server/confirmationIntent": forbidden,
      "@/lib/server/walletUsernameCache": { cacheVerifiedWalletUsername: async () => {} },
      "@/lib/arisan-gatherings": { validArisanMapsUrl: () => { throw Error("Unexpected Maps validation in wallet history action"); } },
      "@/lib/spend-check": spendCheck,
      "@/lib/server/accountSpending": { readAccountSpending: async () => { throw Error("Unexpected spending read in wallet history action"); } },
      // USDC Send (app/actions.ts, PR-11) loads these; nothing here sends.
      "@/lib/usdc-spend-check": {}, "@/lib/send-asset": {}, "@/lib/server/usdcSend": {}, "@/lib/server/organizerTips": {}, "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/transactionReceipts": {}, "@/lib/server/homeUsdcBalance": {},
      "@stellar/stellar-sdk": { StrKey }, "@/lib/server/arisanAuthorization": forbidden,
    });
    const result = await api.walletActivity("99"); assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "unauthenticated");
    assert.equal(result.ownerId, null); assert.equal(result.address, null); assert.equal(backend.calls.admin, 0); assert.equal(backend.calls.network.length, 0); assert.deepEqual(backend.calls.forbidden, []);
  }
});

test("cookie-switch race binds returned history to server-verified owner B, never caller-requested owner A", async () => {
  const backend = setup({ authResult: { data: { user: { id: "authenticated-b" } }, error: null }, dbResult: { data: { public_key: other }, error: null } });
  const forbidden = new Proxy({}, { get() { return () => { throw Error("Forbidden action dependency"); }; } });
  const api = isolated<{ walletActivity(cursor?: string | null, callerOwner?: string): Promise<WalletActivityResult> }>(code("../app/actions.ts"), {
    "@/lib/server/walletActivity": backend.api, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/stellar": forbidden, "@/lib/money": money, "@/lib/server/userWallet": forbidden,
    "./disaster-actions": forbidden, "@/lib/supabase/env": forbidden, "@/lib/supabase/admin": forbidden,
    "@/lib/local-preview": { isLocalPreview: false }, "@/lib/arisan-list": forbidden, "@/lib/recipient-review": forbidden,
    "@/lib/server/xlmDeposit": forbidden, "@/lib/server/arisanCommitment": forbidden, "@/lib/server/confirmationIntent": forbidden,
    "@/lib/server/walletUsernameCache": { cacheVerifiedWalletUsername: async () => {} },
    "@/lib/arisan-gatherings": { validArisanMapsUrl: () => { throw Error("Unexpected Maps validation in wallet history action"); } },
    "@/lib/spend-check": spendCheck,
    "@/lib/server/accountSpending": { readAccountSpending: async () => { throw Error("Unexpected spending read in wallet history action"); } },
    // USDC Send (app/actions.ts, PR-11) loads these; nothing here sends.
    "@/lib/usdc-spend-check": {}, "@/lib/send-asset": {}, "@/lib/server/usdcSend": {}, "@/lib/server/organizerTips": {}, "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/transactionReceipts": {}, "@/lib/server/homeUsdcBalance": {},
    "@stellar/stellar-sdk": { StrKey }, "@/lib/server/arisanAuthorization": forbidden,
  });
  const result = await api.walletActivity(null, "authenticated-a");
  assert.equal(result.ok, true); assert.equal(result.ownerId, "authenticated-b"); assert.equal(result.address, other);
  assert.deepEqual(backend.calls.filters.map(filter => ({ ...filter as object })), [{ column: "user_id", value: "authenticated-b" }]);
  assert.equal(backend.calls.network[0].url.pathname, `/accounts/${other}/payments`);
  if (result.ok) assert.equal(result.items[0].direction, "received");
});

test("verified owner binding survives no-wallet and signed-in provider or custody failures", async () => {
  for (const options of [{ dbResult: { data: null, error: null } }, { dbResult: { data: null, error: Error("offline") } }, { fetchThrow: Error("offline") }]) {
    const screen = setup({ ...options, authResult: { data: { user: { id: "authenticated-b" } }, error: null } });
    const result = await screen.invoke(); assert.equal(result.ownerId, "authenticated-b");
    assert.notEqual(result.ownerId, "authenticated-a");
  }
});

test("public provider reader has no session owner and performs no auth or custody lookup", async () => {
  const screen = setup({ configured: false }); const result = await screen.api.readWalletActivityPage(address);
  assert.equal(result.ok, true); assert.equal("ownerId" in result, false);
  assert.equal(screen.calls.auth, 0); assert.equal(screen.calls.admin, 0); assert.equal(screen.calls.network.length, 1);
});

test("Testnet USDC is a verified Circle issuer plus its network-derived SAC, not a USDC code alias", () => {
  assert.equal(StrKey.isValidEd25519PublicKey(activity.USDC_TESTNET_ISSUER), true);
  assert.equal(new Asset("USDC", activity.USDC_TESTNET_ISSUER).contractId(Networks.TESTNET), activity.USDC_TESTNET_SAC);
  const usdc = record({ id: "99", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, amount: "50.0000001" });
  const spoof = record({ id: "98", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: other });
  const mainnet = record({ id: "97", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" });
  const result = activity.normalizeWalletActivity([record(), usdc, spoof, mainnet], address);
  assert.deepEqual(result.map(item => [item.asset.code, item.amountStroops]), [["XLM", "10000001"], ["USDC", "500000001"]]);
  const incoming = activity.normalizeWalletActivity([usdc], other)[0];
  assert.equal(incoming.direction, "received"); assert.equal(incoming.asset.issuer, activity.USDC_TESTNET_ISSUER);
});

test("SAC USDC identity is issuer-bound or the verified contract, never a contradictory event", () => {
  const transfer = { type: "transfer", from: address, to: other, amount: "2.0000001" };
  const result = activity.normalizeWalletActivity([sacRecord([
    { ...transfer, asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER },
    { ...transfer, contract_id: activity.USDC_TESTNET_SAC },
    { ...transfer, asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: other, contract_id: activity.USDC_TESTNET_SAC },
    { ...transfer, asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, contract_id: contract },
    { ...transfer, asset_type: "credit_alphanum4", asset_code: "USDC" },
  ])], address);
  assert.equal(result.length, 2); assert.ok(result.every(item => item.asset.code === "USDC" && item.amountStroops === "20000001"));
});

const transaction = (overrides: Record<string, unknown> = {}) => ({ hash, successful: true, fee_charged: "12345", fee_account: address, source_account: other, resource_fee: "99999", ...overrides });

test("actual fees are transaction-wide in XLM, independent of sender/receiver and token amount", () => {
  const joined = record({ transaction: transaction() });
  const sent = activity.normalizeWalletActivity([joined], address)[0];
  const received = activity.normalizeWalletActivity([joined], other)[0];
  assert.deepEqual(sent.fee, { status: "available", amountStroops: "12345", payer: address, paidByWallet: true, transactionHash: hash, feeBump: false });
  assert.equal(received.fee.status, "available"); if (received.fee.status === "available") assert.equal(received.fee.paidByWallet, false);
  assert.equal(sent.amountStroops, "10000001"); assert.equal(received.amountStroops, "10000001");
  const receiverPays = activity.normalizeWalletActivity([record({ transaction: transaction({ fee_account: other }) })], other)[0];
  assert.equal(receiverPays.fee.status, "available"); if (receiverPays.fee.status === "available") assert.equal(receiverPays.fee.paidByWallet, true);
});

test("self payments do not invent transfers; a real self swap retains both distinct asset movements and one fee", () => {
  assert.deepEqual(activity.normalizeWalletActivity([record({ to: address, transaction: transaction() })], address), []);
  const result = activity.normalizeWalletActivity([record({ type: "path_payment_strict_send", to: address,
    source_asset_type: "native", source_amount: "10.0000000", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, amount: "1.0000000", transaction: transaction() })], address);
  assert.deepEqual(result.map(item => [item.direction, item.asset.code, item.amountStroops]), [["sent", "XLM", "100000000"], ["received", "USDC", "10000000"]]);
  const fees = new Map(result.filter(item => item.fee.status === "available").map(item => [item.hash, item.fee]));
  assert.equal(fees.size, 1); assert.deepEqual(result[0].fee, result[1].fee);
});

test("inner zero fee is unavailable until an outer fee-bump receipt is read, never inner+outer+resource sum", () => {
  const outer = "b".repeat(64);
  assert.deepEqual(activity.normalizeWalletActivityFee(transaction({ fee_charged: "0", fee_bump_transaction: { hash: outer } }), hash, address), { status: "unavailable" });
  const result = activity.normalizeWalletActivityFee(transaction({ hash: outer, fee_account: other, fee_charged: "321", inner_transaction: { hash, fee_charged: "999" }, resource_fee: "888" }), hash, address);
  assert.deepEqual(result, { status: "available", amountStroops: "321", payer: other, paidByWallet: false, transactionHash: outer, feeBump: true });
});

test("missing, malformed, unrelated or unconfirmed fee receipts stay explicitly unavailable", () => {
  for (const raw of [undefined, {}, transaction({ fee_account: undefined }), transaction({ fee_account: contract }), transaction({ successful: false }),
    transaction({ hash: "c".repeat(64) }), transaction({ fee_charged: "1.5" }), transaction({ fee_charged: "-1" }), transaction({ fee_charged: Number.MAX_SAFE_INTEGER + 1 }),
    transaction({ fee_bump_transaction: { hash: "malformed" } }), transaction({ inner_transaction: { hash: "malformed" } })])
    assert.deepEqual(activity.normalizeWalletActivityFee(raw, hash, address), { status: "unavailable" });
});

test("joined fee reads avoid N+1 requests and missing fees never erase confirmed asset movements", async () => {
  const joined = setup({ records: [record({ transaction: transaction() })] });
  const result = await joined.invoke(); assert.equal(result.ok, true); if (result.ok) assert.equal(result.items[0].fee.status, "available");
  assert.equal(joined.calls.network.length, 1);
  const missing = await setup({ records: [record({ transaction: transaction({ fee_account: "G".repeat(56) }) })] }).invoke();
  assert.equal(missing.ok, true); if (missing.ok) { assert.equal(missing.items.length, 1); assert.equal(missing.items[0].fee.status, "unavailable"); }
});

test("outer fee-bump lookup is fixed-host, read-only and deduplicated across SAC movements", async () => {
  const outer = "b".repeat(64);
  const joined = sacRecord([{ asset_type: "native", type: "transfer", from: address, to: other, amount: "1" }, { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, type: "transfer", from: other, to: address, amount: "2" }],
    { transaction: transaction({ fee_charged: "0", fee_bump_transaction: { hash: outer } }) });
  const screen = setup({ records: [joined], feeReceipts: { [outer]: transaction({ hash: outer, fee_account: other, fee_charged: "321", inner_transaction: { hash } }) } });
  const result = await screen.invoke(); assert.equal(result.ok, true);
  if (result.ok) { assert.equal(result.items.length, 2); assert.ok(result.items.every(item => item.fee.status === "available" && item.fee.amountStroops === "321" && !item.fee.paidByWallet)); }
  assert.equal(screen.calls.network.length, 2);
  assert.equal(screen.calls.network[1].url.href, `https://horizon-testnet.stellar.org/transactions/${outer}`);
  assert.equal(screen.calls.network[1].init.method, "GET"); assert.equal(screen.calls.network[1].init.redirect, "error");
  const unavailable = await setup({ records: [joined], feeReceipts: { [outer]: Error("Isolated fee outage") } }).invoke();
  assert.equal(unavailable.ok, true); if (unavailable.ok) assert.ok(unavailable.items.every(item => item.fee.status === "unavailable"));
});

test("a confirmed fee-bump receipt is read once per instance; a failed read is asked again", async () => {
  const outer = "c".repeat(64);
  const joined = sacRecord([{ asset_type: "native", type: "transfer", from: address, to: other, amount: "1" }],
    { transaction: transaction({ fee_charged: "0", fee_bump_transaction: { hash: outer } }) });
  const feeReceipts: Record<string, unknown> = { [outer]: Error("Brief fee outage") };
  const screen = setup({ records: [joined], feeReceipts });
  const failed = await screen.invoke(); assert.equal(failed.ok, true); if (failed.ok) assert.equal(failed.items[0].fee.status, "unavailable");
  assert.equal(screen.calls.network.length, 2);
  feeReceipts[outer] = transaction({ hash: outer, fee_account: other, fee_charged: "321", inner_transaction: { hash } });
  const first = await screen.invoke();
  assert.equal(screen.calls.network.length, 4, "A failed receipt is never kept");
  const again = await screen.invoke();
  assert.equal(screen.calls.network.length, 5, "Only the history page is read again");
  assert.ok(first.ok && again.ok); if (first.ok && again.ok) {
    assert.deepEqual(again.items.map(item => item.fee), first.items.map(item => item.fee));
    assert.equal(again.items[0].fee.status, "available");
  }
});

test("the answer names only this wallet and the people its final rows still show", async () => {
  const identities = [address, other].map(wallet => ({ address: wallet, handle: "someone", photoUrl: null }));
  const named = await setup({ identities }).invoke();
  assert.ok(named.ok && named.items.some(item => item.counterparty === other));
  assert.deepEqual(named.ok && named.identities?.map(entry => entry.address), [address, other]);
  const unnamed = await setup({ identities, fold: items => items.map(item => ({ ...item, counterparty: null, fee: { status: "unavailable" as const } })) }).invoke();
  assert.deepEqual(unnamed.ok && unnamed.identities?.map(entry => entry.address), [address]);
  assert.doesNotMatch(JSON.stringify(unnamed), new RegExp(other));
});

test("names, titles, values and grants are read beside the withdrawal and tip labels, not after them", async () => {
  let release!: () => void;
  const withdrawalGate = new Promise<void>(resolve => { release = resolve; });
  const screen = setup({ withdrawalGate });
  const pending = screen.invoke();
  for (let index = 0; index < 30; index++) await Promise.resolve();
  assert.deepEqual(screen.calls.order, ["identities", "withdrawals"], "Identities start while the withdrawal labels are still pending");
  assert.equal(screen.calls.grantReads.length, 1);
  release(); const result = await pending;
  assert.equal(result.ok, true); assert.deepEqual(screen.calls.order, ["identities", "withdrawals", "withdrawals-done"]);
});

test("fee-bump reads have a strict page request budget and never follow transaction links", async () => {
  const records = Array.from({ length: 12 }, (_, index) => record({ id: String(100 - index), paging_token: String(100 - index), transaction_hash: String(index + 1).padStart(64, "a"),
    transaction: transaction({ hash: String(index + 1).padStart(64, "a"), fee_charged: "0", fee_bump_transaction: { hash: String(index + 1).padStart(64, "b") }, _links: { self: { href: "https://evil.test" } } }) }));
  const screen = setup({ records }); const result = await screen.invoke(); assert.equal(result.ok, true);
  assert.equal(screen.calls.network.length, 9); assert.ok(screen.calls.network.every(call => call.url.origin === "https://horizon-testnet.stellar.org"));
  if (result.ok) assert.ok(result.items.every(item => item.fee.status === "unavailable"));
});

test("a receipt gives the tip fold its whole operation, so a tip router tip reads what the tipper paid; only the opened movement is shown", async () => {
  const usdc = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: activity.USDC_TESTNET_ISSUER, type: "transfer", from: address };
  const feeWallet = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 11));
  // One tip router invoke: 1% to the Vault, 1% to Salapi, 98% to the organizer, all from the tipper.
  const operation = sacRecord([{ ...usdc, to: contract, amount: "0.0100000" }, { ...usdc, to: feeWallet, amount: "0.0100000" },
    { ...usdc, to: other, amount: "0.9800000" }], { id: "101", paging_token: "101" });
  const opened = (itemId: string, fold?: Options["fold"]) => {
    const screen = setup({ fold, response: new Response(JSON.stringify(operation), { status: 200 }) });
    return { screen, result: screen.api.currentWalletActivity(null, { hash, operationId: "101", itemId }) };
  };
  // The fold sees every movement of the operation and folds the two fee transfers into the organizer's row.
  const fold = (items: WalletActivityItem[]) => items.filter(item => item.counterparty === other)
    .map(item => ({ ...item, amountStroops: "10000000", tip: { anonymous: false, vaultUnits: "100000", salapiUnits: "100000" } }));
  const tip = opened("101:sac-2", fold);
  const folded = await tip.result;
  assert.equal(tip.screen.calls.tipped.length, 1);
  assert.deepEqual([...tip.screen.calls.tipped[0]].sort(), ["101:sac-0", "101:sac-1", "101:sac-2"]);
  assert.equal(folded.ok, true); if (!folded.ok) return;
  assert.deepEqual(folded.items.map(item => [item.id, item.amountStroops, item.tip?.vaultUnits]), [["101:sac-2", "10000000", "100000"]]);
  // Any other movement of the operation: still that movement alone, as before.
  const leg = await opened("101:sac-0").result;
  assert.equal(leg.ok, true); if (leg.ok) assert.deepEqual(leg.items.map(item => item.id), ["101:sac-0"]);
  // A movement id the operation does not have is not found, and the fold is given no rows.
  const missing = opened("101:sac-7");
  const none = await missing.result;
  assert.equal(none.ok, true); if (none.ok) assert.equal(none.items.length, 0);
  assert.equal(missing.screen.calls.tipped.flat().length, 0);
});
