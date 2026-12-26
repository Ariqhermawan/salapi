// The fee ledger (lib/server/feeLedger.ts): the real loader and cron over a fake Horizon that answers what Stellar Testnet
// answered on 25 Dec 2026, 01.34 WIB (scripts/fee-ledger.fixture.json, public chain data), and a fake table with the
// migration's key, checks and grants. Nothing leaves the process.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Account, Address, Asset, Claimant, Keypair, nativeToScVal, Networks, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { FeeMove } from "../lib/admin-fee-wallets.ts";
import type { FeeLedger } from "../lib/admin-money.ts";
import { appRequire } from "./app-require.ts";

type Json = Record<string, unknown>;
type Sponsored = [hash: string, paging: string, at: string, charged: string, source: number, bump: 0 | 1 | string, call: string, ...args: unknown[]];
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const FIX = JSON.parse(read("./fee-ledger.fixture.json")) as { wallets: Record<string, { balances: Json[]; payments: Json[] }>; sponsor: { address: string; balance: string }; addresses: string[]; sponsored: Sponsored[] };
const SPONSOR = FIX.sponsor.address, [MAIN, SECOND, FORMER] = Object.keys(FIX.wallets);
const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", USDC = new Asset("USDC", ISSUER);
const V2 = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH", V3 = "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55", V5 = "CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const key = (byte: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte)).publicKey();
const [ORGANIZER, DONOR, OTHER] = [key(21), key(22), key(23)];
const hashOf = (n: number) => n.toString(16).padStart(64, "0");
const sum = (rows: readonly { units: bigint }[]) => rows.reduce((total, row) => total + row.units, 0n);

// ── Stellar's records ──
type Op = ReturnType<typeof Operation.payment>;
/** A sponsored transaction as Horizon lists it. `bump`: the hash of the person's own transaction inside the sponsor's. */
function sponsoredTx(tx: { hash: string; paging: string; at: string; charged: string; source: string; bump: string | null; operations: Op[] }, extra: Json = {}): Json {
  const builder = new TransactionBuilder(new Account(tx.source, "7"), { fee: "100", networkPassphrase: Networks.TESTNET }).setTimeout(0);
  for (const operation of tx.operations) builder.addOperation(operation);
  const inner = builder.build(), envelope = tx.bump === null ? inner : TransactionBuilder.buildFeeBumpTransaction(SPONSOR, "100", inner, Networks.TESTNET);
  return { hash: tx.hash, paging_token: tx.paging, created_at: tx.at, successful: true, source_account: tx.source, fee_account: SPONSOR, fee_charged: tx.charged,
    envelope_xdr: envelope.toXDR(), ...(tx.bump === null ? {} : { inner_transaction: { hash: tx.bump } }), ...extra };
}
const call = (contract: string, fn: string, ...args: xdr.ScVal[]) => Operation.invokeContractFunction({ contract, function: fn, args });
const addr = (value: string) => new Address(value).toScVal(), u64 = (value: string) => nativeToScVal(BigInt(value), { type: "u64" }), i128 = (value: string | bigint) => nativeToScVal(BigInt(value), { type: "i128" });
const sandwich = (account: string, main: Op) => [Operation.beginSponsoringFutureReserves({ sponsoredId: account, source: SPONSOR }), main, Operation.endSponsoringFutureReserves({ source: account })];

function fromFixture([hash, paging, at, charged, source, bump, fn, ...args]: Sponsored): Json {
  const who = FIX.addresses[source], named = (value: unknown) => FIX.addresses[Number(value)];
  const operations = fn === "createAccount" ? sandwich(named(args[0]), Operation.createAccount({ destination: named(args[0]), startingBalance: "0" }))
    : fn === "changeTrust" ? sandwich(who, Operation.changeTrust({ asset: USDC }))
    : fn === "payment" ? [Operation.payment({ destination: named(args[0]), amount: String(args[1]), asset: USDC })]
    : [call(named(args[0]), fn, ...args.slice(1).map((value, i) => typeof value === "string" && value.startsWith("@") ? addr(named(value.slice(1))) : typeof value === "string" ? i ? i128(value) : u64(value)
      : value === null ? xdr.ScVal.scvVoid() : nativeToScVal(value)))];
  return sponsoredTx({ hash, paging, at, charged, source: who, bump: bump === 0 ? null : bump === 1 ? hashOf(Number(BigInt(paging) % 1_000_003n)) : bump, operations });
}
/** Friendbot made the sponsor's account with 10,000 XLM: the only transaction in its list that somebody else paid for. */
const TOP_UP: Json = { hash: "cb16bbca610b3225911a5888108c3b8f1bf589d0c4dc0c42824c827474709552", paging_token: "26370416297656320", created_at: "2026-12-08T09:40:54Z", successful: true,
  source_account: OTHER, fee_account: OTHER, fee_charged: "100",
  envelope_xdr: sponsoredTx({ hash: "", paging: "", at: "", charged: "", source: OTHER, bump: null, operations: [Operation.createAccount({ destination: SPONSOR, startingBalance: "10000" })] }).envelope_xdr };
const TOP_UP_EFFECTS = [{ account: SPONSOR, type: "account_created", starting_balance: "10000.0000000" }, { account: OTHER, type: "account_debited", asset_type: "native", amount: "10000.0000000" }, { account: SPONSOR, type: "signer_created" }];
const HISTORY = [TOP_UP, ...FIX.sponsored.map(fromFixture)];
const LAST = BigInt(String(HISTORY.at(-1)!.paging_token));

const move = (from: string, to: string, units: bigint): Json => ({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, type: "transfer", from, to, amount: `${units / 10_000_000n}.${String(units % 10_000_000n).padStart(7, "0")}` });
const contractOp = (n: number, source: string, parameters: xdr.ScVal[], changes: Json[]): Json => ({ id: `${28_000_000_000_000_001n + BigInt(n) * 4096n}`, paging_token: `${28_000_000_000_000_001n + BigInt(n) * 4096n}`, transaction_successful: true, source_account: source,
  type: "invoke_host_function", created_at: "2026-12-26T01:00:00Z", transaction_hash: hashOf(n), parameters: parameters.map(value => ({ value: value.toXDR("base64"), type: value.type.slice(3) })), asset_balance_changes: changes });
const sym = (value: string) => nativeToScVal(value, { type: "symbol" });

// ── The world ──
const NUMBERS = ["event_id", "units", "amount_units", "tip_units", "campaign_id"];
const sql = read("../supabase/migrations/20261225110000_fee_ledger.sql");
const KINDS = [.../kind in \(([^)]+)\)/.exec(sql)![1].matchAll(/'(\w+)'/g)].map(([, kind]) => kind);
type World = ReturnType<typeof world>;
/** `rows`: what an earlier build left in the table. `contracts`: the contracts this build knows. */
function world(setup: { env?: Record<string, string>; missing?: boolean; rows?: Json[]; contracts?: Record<string, string>; stubs?: Record<string, unknown> } = {}) {
  const rows: Json[] = setup.rows ?? [], saved: Record<string, Json[]> = {}, errors: string[] = [], asked: string[] = [];
  const db = { missing: setup.missing ?? false, noReads: false, inserts: 0, failInsert: (() => false) as () => boolean, unreadable: "" };
  const clock = { ahead: 0, perRead: 0 };
  class FakeDate extends Date {
    constructor(...args: unknown[]) { if (args.length) super(...args as [string]); else super(Date.now() + clock.ahead); }
    static now() { return Date.now() + clock.ahead; }
  }
  const chain = {
    down: (() => 0) as (path: string) => number, hold: Promise.resolve(), onBalance: (() => {}) as (account: string) => void,
    sponsoring: 0, usdc: new Map(Object.entries(FIX.wallets).map(([address, wallet]) => [address, BigInt(String(wallet.balances[0].balance).replace(".", ""))])), xlm: BigInt(FIX.sponsor.balance.replace(".", "")),
    lists: new Map<string, Json[]>([...Object.entries(FIX.wallets).map(([address, wallet]): [string, Json[]] => [address, [...wallet.payments]]), [SPONSOR, [...HISTORY]]]),
    effects: new Map<string, Json[]>([[String(TOP_UP.hash), TOP_UP_EFFECTS]]), operations: new Map<string, Json>(),
  };

  const store = (row: Json) => {
    for (const column of NUMBERS) if (row[column] !== null) { assert.equal(typeof row[column], "string", `${column} must be sent as text`); assert.ok(BigInt(row[column] as string) < 2n ** 63n); }
    assert.ok(/^G[A-Z2-7]{55}$/.test(String(row.account)) && BigInt(row.event_id as string) > 0n && Number(row.leg) >= 0 && KINDS.includes(String(row.kind)) && BigInt(row.units as string) !== 0n && /^[a-f0-9]{64}$/.test(String(row.tx_hash)), "a check of the table");
    for (const column of ["amount_units", "tip_units"]) assert.ok(row[column] === null || BigInt(row[column] as string) > 0n, `${column} is above 0`);
    if (!rows.some(old => old.account === row.account && old.event_id === row.event_id && old.leg === row.leg)) rows.push({ ...row, occurred_at: String(row.occurred_at).replace(/(\.\d+)?Z$/, "+00:00") });
  };
  const from = (name: string) => {
    const filters: Array<(row: Json) => boolean> = [], orders: string[] = [];
    let columns: string[] = [], window: [number, number] = [0, 999], added: Json[] | null = null;
    const run = async () => {
      await new Promise(resolve => setImmediate(resolve));
      if (name === "fee_ledger" && db.missing || name === "fee_ledger_reads" && db.noReads) return { data: null, error: { code: "PGRST205" } };
      if (db.unreadable === name) return { data: null, error: { code: "57014" } };
      // One statement: all of it or nothing.
      if (added && name === "fee_ledger_reads") {
        for (const row of added) assert.ok(/^G[A-Z2-7]{55}$/.test(String(row.account)) && row.read_at === new Date(String(row.read_at)).toISOString(), "a check of the table");
        saved[name] = [...(saved[name] ?? []).filter(old => !added!.some(row => row.account === old.account)), ...added.map(row => ({ ...row, read_at: String(row.read_at).replace("Z", "+00:00") }))];
        return { data: null, error: null };
      }
      if (added) { if ((db.inserts++, db.failInsert())) return { data: null, error: { code: "57014" } }; added.forEach(store); return { data: null, error: null }; }
      const by = (a: Json, b: Json) => orders.reduce((found, column) => found || (NUMBERS.includes(column) ? Number(BigInt(a[column] as string) - BigInt(b[column] as string)) : a[column]! < b[column]! ? -1 : a[column]! > b[column]! ? 1 : 0), 0);
      const found = (name === "fee_ledger" ? rows : saved[name] ?? []).filter(row => filters.every(filter => filter(row))).sort(by).slice(window[0], Math.min(window[1] + 1, window[0] + 1000));
      // As PostgREST answers: a bigint is a JSON number, rounded past 2^53, unless it was asked for as text.
      return { data: found.map(row => Object.fromEntries(columns.map(column => { const [bare, cast] = column.split("::"); return [bare, name === "fee_ledger" && NUMBERS.includes(bare) && row[bare] !== null && cast !== "text" ? Number(row[bare]) : row[bare]]; }))), error: null };
    };
    const query = {
      select: (list: string) => { columns = list.split(",").map(column => column.trim()); return query; },
      upsert: (list: Json[], options: Json) => { assert.deepEqual(options, ({ fee_ledger: { onConflict: "account,event_id,leg", ignoreDuplicates: true }, fee_ledger_reads: { onConflict: "account" } } as Json)[name], "only the ledger is written, and when it was read"); assert.ok(list.length); added = list.map(row => ({ ...row })); return query; },
      eq: (column: string, value: unknown) => { filters.push(row => row[column] === value); return query; },
      in: (column: string, values: unknown[]) => { assert.ok(values.length <= 100, "the address of the request stays short"); filters.push(row => values.includes(row[column])); return query; },
      order: (column: string) => { orders.push(column); return query; }, range: (first: number, last: number) => { window = [first, last]; return query; }, abortSignal: () => query,
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject),
    };
    return query;
  };

  async function fetch(input: string): Promise<Response> {
    const url = new URL(input), path = url.pathname.slice(1), [kind, id, list] = path.split("/"), json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    assert.equal(url.origin, "https://horizon-testnet.stellar.org");
    asked.push(path + url.search);
    await new Promise(resolve => setImmediate(resolve)); await chain.hold;
    const status = chain.down(path + url.search);
    if (status) return json({}, status);
    if (list) clock.ahead += clock.perRead;
    if (kind === "ledgers") return json({ _embedded: { records: [{ base_reserve_in_stroops: 5_000_000 }] } });
    if (kind === "operations") return chain.operations.has(id) ? json(chain.operations.get(id)) : json({ type: "https://stellar.org/horizon-errors/not_found" }, 404);
    if (kind === "transactions") {
      const effects = (chain.effects.get(id) ?? []).map((effect, n): Json => ({ ...effect, paging_token: `${n + 1}` })), after = Number(url.searchParams.get("cursor") ?? 0);
      return json({ _embedded: { records: effects.slice(after, after + Math.min(200, Number(url.searchParams.get("limit") ?? 10))) } });
    }
    assert.equal(kind, "accounts");
    if (!list) {
      chain.onBalance(id);
      const usdc = chain.usdc.get(id), xlm = id === SPONSOR ? chain.xlm : 100_000_000n, amount = (units: bigint) => move(id, id, units).amount;
      return json({ account_id: id, sequence: "7", subentry_count: 1, num_sponsoring: id === SPONSOR ? chain.sponsoring : 0, num_sponsored: 0, balances: [...(usdc === undefined ? [] : [{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, balance: amount(usdc), is_authorized: true }]), { asset_type: "native", balance: amount(xlm), selling_liabilities: "0.0000000" }] });
    }
    assert.equal(list, id === SPONSOR ? "transactions" : "payments");
    assert.equal(url.searchParams.get("include_failed"), id === SPONSOR ? "true" : null, "the sponsor pays for failed transactions too");
    assert.equal(url.searchParams.get("order"), "asc");
    const cursor = BigInt(url.searchParams.get("cursor")!), limit = Number(url.searchParams.get("limit"));
    return json({ _embedded: { records: chain.lists.get(id)!.filter(record => BigInt(String(record.paging_token)) > cursor).slice(0, limit) } });
  }

  const load = appRequire({ globals: { fetch, Date: FakeDate, console: { ...console, error: (...parts: unknown[]) => errors.push(parts.join(" ")) }, process: { ...process, env: { NETWORK_FEE_SPONSOR_PUBLIC: SPONSOR, CRON_SECRET: "s".repeat(40), ...setup.env } } },
    stubs: { ...(setup.contracts && { "@/lib/server/stellar": { CONTRACTS: setup.contracts } }), "@/lib/supabase/env": { supabaseAdminConfigured: () => true }, "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) }, ...setup.stubs } });
  const { loadFeeLedger, forgetFeeLedger } = load<{ loadFeeLedger(options?: { cron?: boolean; stored?: boolean }): Promise<FeeLedger>; forgetFeeLedger(): void }>("@/lib/server/feeLedger");
  const cron = (auth = `Bearer ${"s".repeat(40)}`, query = "") => load<{ GET(request: Request): Promise<Response> }>("@/app/api/cron/fee-ledger/route").GET(new Request(`https://salapi.app/api/cron/fee-ledger${query}`, { headers: { authorization: auth } }));
  /** The next transaction of the sponsor's list, and its fee out of the balance. */
  const sponsor = (n: number, source: string, operations: Op[], extra: Json = {}) => {
    const bump = extra.fee_account === undefined && source !== SPONSOR ? hashOf(n + 500) : null;
    chain.lists.get(SPONSOR)!.push(sponsoredTx({ hash: hashOf(n), paging: String(LAST + BigInt(n) * 4096n), at: "2026-12-26T01:00:00Z", charged: "300", source, bump, operations }, extra));
    if ((extra.fee_account ?? SPONSOR) === SPONSOR) chain.xlm -= 300n;
    return hashOf(n);
  };
  return { rows, saved, errors, asked, db, clock, chain, load, loadFeeLedger, forgetFeeLedger, cron, sponsor };
}
const gaps = (ledger: FeeLedger) => ledger.accounts.map(account => account.gap);
const cursors = (w: World, account: string) => w.asked.filter(path => path.startsWith(`accounts/${account}/`)).map(path => new URLSearchParams(path.split("?")[1]).get("cursor"));
const at = (ledger: FeeLedger, hash: string) => ledger.rows.filter(row => row.hash === hash);
const PROVEN = [0n, 0n, 0n, 0n];

// ── Replay of the real history ──

test("the whole history gives 13 fees of 2.1099997 USDC, 728 network fees of 11.9852184 XLM, and every balance to the last unit", async () => {
  const w = world(), ledger = await w.loadFeeLedger();
  const fees = ledger.rows.filter(row => row.kind !== "network_fee" && row.kind !== "other"), gas = ledger.rows.filter(row => row.kind === "network_fee");
  assert.equal(fees.length, 13); assert.equal(sum(fees), 21_099_997n);
  assert.deepEqual([MAIN, SECOND, FORMER].map(wallet => sum(fees.filter(row => row.account === wallet))), [0n, 4_999_999n, 16_099_998n]);
  assert.equal(gas.length, 728); assert.equal(sum(gas), -119_852_184n);
  assert.deepEqual(ledger.accounts, [{ address: MAIN, held: 0n, gap: 0n }, { address: SECOND, held: 4_999_999n, gap: 0n }, { address: FORMER, held: 1_156_099_998n, gap: 0n }, { address: SPONSOR, held: 99_880_147_816n, gap: 0n }]);
  assert.equal(ledger.caughtUp, true); assert.deepEqual(w.errors, []);
  assert.equal(w.rows.length, 24 + 728 + 1, "24 USDC moves of the wallets, 728 network fees, 1 top-up"); assert.equal(ledger.rows.length, w.rows.length);
  assert.ok(ledger.rows.every((row, i) => !i || ledger.rows[i - 1].at >= row.at), "newest first");
  // Not one plain transfer counts as a fee, and the money that came in with the account is a row of its own.
  assert.equal(sum(ledger.rows.filter(row => row.kind === "other" && row.account === FORMER)), 1_140_000_000n);
  assert.deepEqual(ledger.rows.filter(row => row.kind === "other" && row.account === SPONSOR).map(row => row.units), [100_000_000_000n]);
});

test("each fee names its payer, its act and the amount it was taken from; what is not known stays empty", async () => {
  const { rows } = await world().loadFeeLedger();
  const short = (wallet: string | null) => wallet && wallet.slice(0, 6);
  assert.deepEqual(rows.filter(row => row.kind !== "network_fee" && row.kind !== "other").reverse().map(row => [row.at.slice(0, 16), row.kind, row.units, row.amountUnits, row.tipUnits, short(row.payerWallet), short(row.toWallet), row.campaignId]), [
    ["2026-12-13T16:24", "tip", 100_000n, 10_000_000n, null, "GDWYDM", "GCDEID", null],
    ["2026-12-16T06:03", "tip", 200_000n, 20_000_000n, null, "GBRNAZ", "GBZKV6", null],
    ["2026-12-19T19:23", "tip", 200_000n, 20_000_000n, null, "GDWYDM", "GDIC5G", null],
    // The app has no gift on record for Cause v3 #1, so how much this was taken from is not known.
    ["2026-12-20T06:24", "cause_withdrawal", 5_400_000n, null, null, "GDWYDM", null, "1"],
    ["2026-12-22T22:30", "gift_tip", 200_000n, 500_000_000n, 20_000_000n, "GDIATE", null, "1"],
    ["2026-12-22T22:32", "cause_withdrawal", 1_612_903n, 161_290_322n, null, "GDWYDM", null, "1"],
    ["2026-12-22T22:34", "cause_withdrawal", 3_387_096n, 338_709_678n, null, "GDWYDM", null, "1"],
    ...[["2026-12-24T02:40", 1_612_903n, 161_290_322n], ["2026-12-24T02:42", 2_150_537n, 215_053_762n], ["2026-12-24T02:44", 1_236_559n, 123_655_916n]]
      .flatMap(([when, units, gross]) => [0, 1].map(() => [when, "cause_withdrawal", units, gross, null, "GDWYDM", null, "1"])),
  ]);
});

test("each network fee names whom it was paid for and what they did", async () => {
  const w = world(), inner = FIX.sponsored.filter(row => row[6] === "payment").map(row => row[5]);
  // The app's own records say what a plain payment was for.
  w.saved.cause_v5_withdrawals = inner.slice(0, 5).map(hash => ({ forward_inner_hash: hash }));
  w.saved.cause_v5_income_sends = [{ forward_inner_hash: inner[5] }];
  w.saved.ramp_orders = [{ payment_inner_hash: inner[6] }];
  const { rows } = await w.loadFeeLedger(), gas = rows.filter(row => row.kind === "network_fee"), acts: Record<string, number> = {};
  for (const row of gas) acts[row.action!] = (acts[row.action!] ?? 0) + 1;
  assert.deepEqual(acts, { donate: 365, open_account: 101, claim_username: 96, send: 74, vault_gift: 51, withdraw: 13, cause_setting: 6, post_proof: 6, create_cause: 5, claim: 4, trustline: 4, tip: 3 });
  const opened = gas.filter(row => row.action === "open_account");
  assert.ok(opened.every(row => row.payerWallet !== SPONSOR) && new Set(opened.map(row => row.payerWallet)).size === 101, "a new account is whom it was opened for, not the sponsor");
  const gift = gas.find(row => row.hash.startsWith("ded68d89"))!;
  assert.deepEqual([gift.units, gift.amountUnits, gift.tipUnits, gift.campaignId], [-1_591_573n, 500_000_000n, 20_000_000n, "1"], "the fee is what the ledger took, not what was offered");
  assert.ok(gas.filter(row => row.action === "donate" && row.contractId === V2).every(row => row.amountUnits! > 0n && row.tipUnits === null));
  // Without the app's records the same seven are payments like any other.
  assert.equal((await world().loadFeeLedger()).rows.filter(row => row.action === "send").length, 81);
});

// ── The proof ──

test("a second run adds nothing, starts exactly at the newest stored row, and reads it back exactly", async () => {
  const w = world(), first = await w.loadFeeLedger(), count = w.rows.length;
  w.asked.length = 0; w.db.inserts = 0;
  const second = await w.loadFeeLedger();
  assert.deepEqual(second.rows, first.rows); assert.equal(w.rows.length, count); assert.equal(w.db.inserts, 0);
  assert.deepEqual(gaps(second), PROVEN);
  // Above 2^53 a JSON number would send ...720 for ...721.
  assert.ok(LAST > 2n ** 53n);
  const exactly = (account: string) => String(w.rows.filter(row => row.account === account).reduce((max, row) => BigInt(row.event_id as string) > max ? BigInt(row.event_id as string) : max, 0n));
  assert.deepEqual(cursors(w, SPONSOR), [String(LAST)]); assert.deepEqual(cursors(w, FORMER), [exactly(FORMER)]); assert.deepEqual(cursors(w, SECOND), ["27536401134329857"]);
  assert.deepEqual(cursors(w, MAIN), ["0"], "a wallet with no USDC move yet is read from its first");
});

test("a fee copied before its contract was known here: the balance still adds up, so the cron says it, until the owner empties the table", async () => {
  const older = Object.fromEntries(Object.entries(appRequire()<{ CONTRACTS: Record<string, string> }>("@/lib/server/stellar").CONTRACTS).filter(([, id]) => id !== V5));
  const fees = (rows: readonly { kind: string; units: bigint }[]) => sum(rows.filter(row => row.kind !== "network_fee" && row.kind !== "other"));
  const before = world({ contracts: older }), wrong = await before.loadFeeLedger();
  assert.deepEqual(gaps(wrong), PROVEN); assert.equal(fees(wrong.rows), 11_099_999n, "the six halves of three withdrawals are missing, and no gap tells");
  const after = world({ rows: before.rows }), answer = await after.cron();
  assert.equal(answer.status, 503); assert.equal((await answer.json()).caughtUp, false);
  assert.match(after.errors.join("\n"), /GBPAVU\w+ has 3 stored rows that are something else by today's rules/);
  assert.equal(fees((await after.loadFeeLedger()).rows), 11_099_999n, "a stored row is never changed by the app");
  after.rows.length = 0;
  assert.equal((await after.cron()).status, 200); assert.equal(fees((await after.loadFeeLedger()).rows), 21_099_997n);
});

test("a missing row shows as a gap of exactly its amount, and the cron finds it again", async () => {
  const w = world(); await w.loadFeeLedger();
  const lost = w.rows.findIndex(row => row.account === FORMER && row.kind === "tip"), [row] = w.rows.splice(lost, 1), count = w.rows.length;
  const fee = w.rows.findIndex(other => other.account === SPONSOR && other.action === "donate"), [gas] = w.rows.splice(fee, 1);
  const seen = await w.loadFeeLedger();
  assert.deepEqual(gaps(seen), [0n, 0n, BigInt(row.units as string), BigInt(gas.units as string)]);
  assert.equal(seen.caughtUp, true, "everything new was read: only the proof says a row is gone");
  assert.equal(w.rows.length, count - 1, "a page view does not read the whole history again");
  assert.match(w.errors.join("\n"), new RegExp(`differs from Stellar by ${row.units} units`));
  const healed = await w.loadFeeLedger({ cron: true });
  assert.deepEqual(gaps(healed), PROVEN); assert.equal(w.rows.length, count + 1);
});

test("a transaction that lands between the two reads is read before a gap is believed", async () => {
  const w = world(); await w.loadFeeLedger();
  let landed = false;
  w.chain.onBalance = account => { if (account !== SPONSOR || landed) return; landed = true; w.sponsor(1, DONOR, [call(USDC_SAC, "transfer", addr(DONOR), addr(OTHER), i128("5"))]); };
  // The list is answered before the balance is asked, so the first round sees the new balance without its row.
  const ledger = await w.loadFeeLedger();
  assert.ok(landed); assert.deepEqual(gaps(ledger), PROVEN); assert.equal(at(ledger, hashOf(1)).length, 1); assert.deepEqual(w.errors, []);
});

// ── A page that opens at once ──

test("a page opens from the table and asks Stellar nothing; what the read behind it proved is good for 45 seconds", async () => {
  const w = world();
  assert.equal((await w.loadFeeLedger({ stored: true })).stored, undefined, "an empty table is not shown as an empty ledger"); assert.equal(w.rows.length, 753);
  w.forgetFeeLedger(); w.sponsor(1, DONOR, [call(USDC_SAC, "transfer", addr(DONOR), addr(OTHER), i128("5"))]); w.asked.length = 0;
  const quick = await w.loadFeeLedger({ stored: true });
  assert.equal(quick.stored, true); assert.deepEqual(w.asked, []); assert.equal(quick.rows.length, 753); assert.deepEqual(quick.accounts.map(account => account.held), [0n, 4_999_999n, 1_156_099_998n, 99_880_147_816n]);
  // Two pages at once read Stellar once, and the next ones not at all, until 45 seconds have passed.
  const [one, two] = await Promise.all([w.loadFeeLedger(), w.loadFeeLedger()]); assert.equal(one, two); assert.equal(at(one, hashOf(1)).length, 1); assert.equal(w.asked.filter(path => path === `accounts/${SPONSOR}`).length, 1);
  w.asked.length = 0; w.clock.ahead += 40_000; assert.equal(await w.loadFeeLedger({ stored: true }), one);
  w.clock.ahead += 6_000; const later = await w.loadFeeLedger({ stored: true }); assert.equal(later.stored, true); assert.deepEqual(later.rows, one.rows); assert.deepEqual(w.asked, []);
  // Who asks for it fresh always gets it fresh.
  assert.notEqual(await w.loadFeeLedger(), one); assert.ok(w.asked.length);
});

/** What the money pages make of the stored ledger: is a flow a lower bound, and since which day is nothing known. */
async function deskOn(w: World) {
  const { deskOf } = w.load<typeof import("../lib/admin-money-desk.ts")>("@/lib/admin-money-desk"), accounts = { users: [], person: (wallet: string) => ({ wallet, userId: null, username: null, segment: "unknown" as const }) };
  const ledger = await w.loadFeeLedger({ stored: true }), D = deskOf({ ledger, accounts: null, causes: new Map(), now: new Date(Date.now() + w.clock.ahead) }, ledger, accounts);
  return { ledger, D, partial: D.partial, seen: D.seen };
}
const DAY = 86_400_000, wib = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

test("a stored ledger is as old as the wallet that was read longest ago, whatever moved in another: the days since are not zeros", async () => {
  const w = world(); w.clock.ahead = Date.parse("2026-12-25T10:00:00Z") - Date.now(); w.clock.perRead = 300;
  const first = Date.now() + w.clock.ahead, read = await w.loadFeeLedger(); w.forgetFeeLedger();
  // When the run began: what happened while it read on may not be in it.
  const reads = w.saved.fee_ledger_reads, began = Date.parse(String(reads[0].read_at));
  assert.deepEqual(reads.map(row => [row.account, row.read_at]).sort(), [MAIN, SECOND, FORMER, SPONSOR].map(account => [account, reads[0].read_at]).sort()); assert.ok(began >= first && began < first + 300); assert.equal(Date.parse(read.readAt), began, "this server's own proof is as old as the table's");
  // Nothing moved for hours, and that is known: today's zero is a zero, without a proof of this server.
  let { ledger, partial, seen } = await deskOn(w); assert.equal(Date.parse(ledger.readAt), began); assert.deepEqual([partial, seen], [{ fees: false, gas: false }, { fees: null, gas: null }]);
  // Six days on the gas wallet's list does not answer, and the fee wallets are read whole.
  w.clock.ahead += 6 * DAY; w.chain.down = path => path.startsWith(`accounts/${SPONSOR}/`) ? 503 : 0; assert.equal((await w.loadFeeLedger()).caughtUp, false);
  ({ ledger, partial, seen } = await deskOn(w)); assert.equal(Date.parse(ledger.readAt), began); assert.deepEqual([partial, seen], [{ fees: true, gas: true }, { fees: "2026-12-25", gas: "2026-12-25" }]);
  assert.ok(w.saved.fee_ledger_reads.every(row => row.account === SPONSOR ? Date.parse(String(row.read_at)) === began : Date.parse(String(row.read_at)) >= began + 6 * DAY));
  // The list is read to its end, and does not add up to what Stellar says the wallet holds: that is no proof of the days since.
  const main = () => w.saved.fee_ledger_reads.find(row => row.account === MAIN)!.read_at, before = main();
  w.chain.down = () => 0; w.chain.usdc.set(MAIN, 5n); const short = await w.loadFeeLedger(); assert.deepEqual([short.caughtUp, gaps(short)], [true, [5n, 0n, 0n, 0n]]);
  assert.equal(main(), before); assert.ok(w.saved.fee_ledger_reads.every(row => row.account === MAIN || Date.parse(String(row.read_at)) === Date.parse(short.readAt))); w.chain.usdc.set(MAIN, 0n);
  // Proven to the end by this server, whatever the table says.
  w.chain.down = () => 0; const { readAt } = await w.loadFeeLedger(); w.saved.fee_ledger_reads = []; w.clock.ahead += 60_000;
  ({ ledger, partial, seen } = await deskOn(w)); assert.equal(ledger.readAt, readAt); assert.deepEqual([ledger.accounts[0].held, partial, seen], [0n, { fees: false, gas: false }, { fees: null, gas: null }]);
});

test("without its table, or when that fails, a wallet counts as read up to its newest row, one without a row as never read, and nothing else changes", async () => {
  for (const broken of [{ noReads: true }, { unreadable: "fee_ledger_reads" }]) {
    const w = world(); Object.assign(w.db, broken); w.clock.ahead = Date.parse("2026-12-25T10:00:00Z") - Date.now();
    const read = await w.loadFeeLedger(); assert.equal(read.caughtUp, true); assert.deepEqual(gaps(read), PROVEN); assert.equal(w.rows.length, 753); assert.match(w.errors.join("\n"), /last whole reads could not be stored: (PGRST205|57014)/);
    w.forgetFeeLedger(); const { ledger, D, partial, seen } = await deskOn(w); assert.match(w.errors.join("\n"), /last whole reads could not be loaded: (PGRST205|57014)/);
    const newest = [SECOND, FORMER, SPONSOR].map(account => Math.max(...w.rows.filter(row => row.account === account).map(row => Date.parse(String(row.occurred_at))))), oldest = Math.min(...newest); assert.ok(oldest < Math.max(...newest));
    assert.equal(Date.parse(ledger.readAt), oldest);
    // The main wallet has no row: what it holds is not known, and no day of the fees is known to be whole.
    assert.deepEqual(ledger.accounts.map(({ held, gap }) => [held, gap]), [[null, null], [4_999_999n, 0n], [1_156_099_998n, 0n], [99_880_147_816n, 0n]]);
    assert.deepEqual([partial, seen.gas], [{ fees: true, gas: true }, wib(oldest)]); assert.ok(seen.fees! < D.rows.fees[0].day); assert.ok(D.rows.fees.every(row => !row.vault), "nor what the other half of a fee did");
  }
});

test("only a proven ledger is kept, and not when money left meanwhile", async () => {
  const w = world(); await w.loadFeeLedger(); w.forgetFeeLedger(); assert.equal((await w.loadFeeLedger({ stored: true })).stored, true);
  w.chain.usdc.set(MAIN, 5n); assert.deepEqual(gaps(await w.loadFeeLedger()), [5n, 0n, 0n, 0n]); assert.equal((await w.loadFeeLedger({ stored: true })).stored, true, "a gap");
  w.chain.usdc.set(MAIN, 0n); w.chain.down = () => 503; await w.loadFeeLedger(); assert.equal((await w.loadFeeLedger({ stored: true })).stored, true, "Horizon was down");
  w.chain.down = () => 0; const reading = w.loadFeeLedger(); w.forgetFeeLedger(); assert.deepEqual(gaps(await reading), PROVEN); assert.equal((await w.loadFeeLedger({ stored: true })).stored, true, "read before the money left");
});

test("Ringkasan and Gas fee say the same number of days, from the table and read fresh, above the sponsor's floor", async () => {
  const real = (wallet: string) => ({ wallet, userId: "00000000-0000-4000-8000-000000000002", username: "dewi", segment: "real" as const });
  // 9,988 XLM held, 104 of it locked for the 101 wallets and 4 USDC lines it opened, and the sponsor stops at 9,800.
  const w = world({ env: { NETWORK_FEE_SPONSOR_MIN_XLM: "9800" }, stubs: {
    "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: "admin", userId: "00000000-0000-4000-8000-000000000001", email: null, adminIds: new Set(), folded: new Set() }) },
    "@/lib/server/accountSegments": { teamIds: () => new Set(), readAccounts: async () => ({ users: [], person: real }) }, "@/lib/server/adminUserDetail": { loadCauseTitles: async () => new Map() },
  } });
  w.chain.sponsoring = 206; w.clock.ahead = Date.parse("2026-12-24T17:30:00Z") - Date.now(); await w.loadFeeLedger(); w.forgetFeeLedger();
  const { GET } = w.load<{ GET(request: Request): Promise<Response> }>("@/app/admin/route");
  const days = async (path: string) => /Cukup untuk ([^.]+?)(?: dengan pemakaian|\.)/.exec((await (await GET(new Request(`https://admin.salapi.app${path}`, { headers: { host: "admin.salapi.app" } }))).text()).replace(/<style>[^]*?<\/style>|<[^>]+>/g, ""))?.[1];
  const said = []; for (const path of ["/", "/?section=gas-fee", "/?fresh=1", "/?section=gas-fee&fresh=1", "/"]) said.push(await days(path));
  assert.match(said[0]!, /^sekitar [1-9]\d* hari$/); assert.deepEqual(said, Array(5).fill(said[0]));
});

test("Ringkasan, Fee masuk and Gas fee answer while Stellar is silent, and name the address that has them read fresh", async () => {
  let moves: FeeMove[] = [];
  const w = world({ stubs: {
    "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: "admin", userId: "00000000-0000-4000-8000-000000000001", email: null, adminIds: new Set(), folded: new Set() }) },
    "@/lib/server/accountSegments": { teamIds: () => new Set(), readAccounts: async () => ({ users: [], person: (wallet: string) => ({ wallet, userId: null, username: null, segment: "unknown" }) }) },
    "@/lib/server/adminUserDetail": { loadCauseTitles: async () => new Map() }, "@/lib/server/adminSnapshot": { readSnapshotState: async () => null },
    // A move under way asks Stellar how it went.
    "@/lib/server/adminFeeWallets": { loadFeeWallets: async () => { await w.chain.hold; return { wallets: [], moves, sponsored: true, now: new Date() }; } },
  } });
  await w.loadFeeLedger(); w.forgetFeeLedger(); w.asked.length = 0;
  const { GET } = w.load<{ GET(request: Request): Promise<Response> }>("@/app/admin/route");
  const get = async (path: string) => { const response = await GET(new Request(`https://admin.salapi.app${path}`, { headers: { host: "admin.salapi.app" } })), page = await response.text(); return { status: response.status, live: /<main[^>]* data-live="([^"]*)"/.exec(page)?.[1] ?? null, page }; };
  let speak = () => {}; w.chain.hold = new Promise(done => { speak = done; });
  const paths = ["/", "/?section=fee-wallets&src=tip", "/?section=gas-fee"], lives = ["/?fresh=1", "/?section=fee-wallets&amp;src=tip&amp;fresh=1", "/?section=gas-fee&amp;fresh=1"];
  for (const [i, path] of paths.entries()) { const page = await get(path); assert.equal(page.status, 200); assert.equal(page.live, lives[i]); }
  assert.deepEqual(w.asked, [], "Stellar was not even asked");
  speak(); for (const path of ["/?section=gas-fee&fresh=1", "/?section=fee-wallets&fresh=1"]) assert.equal((await get(path)).live, null);
  // Read a moment ago: a filter needs nobody but the database, and says nothing about reading again.
  w.asked.length = 0; for (const path of paths) assert.equal((await get(path)).live, null, path); assert.deepEqual(w.asked, []);
  // Money on its way out, or gone a moment before: what a wallet holds is read again.
  const now = Date.now() + w.clock.ahead, sent = (seconds: number) => new Date(now - seconds * 1_000).toISOString(), base = { id: "a", actorId: "a", wallet: MAIN, destination: OTHER, destinationName: null, memo: "", units: 5n, failure: null, expiresAt: now, hash: hashOf(9), createdAt: sent(400) };
  for (const [status, ago, live] of [["sending", 300, lives[1]], ["done", 20, lives[1]], ["done", 300, null]] as const) { moves = [{ ...base, status, sentAt: sent(ago) }]; assert.equal((await get(paths[1])).live, live, `${status} ${ago}`); }
  moves = [];
  w.clock.ahead += 46_000; for (const [i, path] of paths.entries()) assert.equal((await get(path)).live, lives[i]);
});

// ── When something fails ──

test("an insert that fails stops that account there, and the next run goes on without a hole", async () => {
  const w = world();
  // The sponsor's list is four pages. Everything of its second page fails.
  let pages = 0;
  w.db.failInsert = () => ++pages > 3;
  const cut = await w.loadFeeLedger(), stored = w.rows.filter(row => row.account === SPONSOR);
  assert.equal(cut.caughtUp, false); assert.equal(stored.length, 200);
  assert.deepEqual(stored.map(row => row.tx_hash), HISTORY.slice(0, 200).map(row => row.hash), "a whole page and nothing after it");
  assert.equal(cut.rows.filter(row => row.account === SPONSOR).length, 200, "only what is stored is shown");
  assert.notEqual(gaps(cut)[3], 0n);
  w.db.failInsert = () => false; w.asked.length = 0;
  const next = await w.loadFeeLedger();
  assert.equal(cursors(w, SPONSOR)[0], String(HISTORY[199].paging_token)); assert.deepEqual(gaps(next), PROVEN); assert.equal(next.caughtUp, true);
  assert.equal(w.rows.length, 753);
});

test("runs at the same moment write every row once and both end proven", async () => {
  const w = world(), ledgers = await Promise.all([w.loadFeeLedger({ cron: true }), w.loadFeeLedger(), w.loadFeeLedger()]);
  for (const ledger of ledgers) { assert.deepEqual(gaps(ledger), PROVEN); assert.equal(ledger.rows.length, 753); }
  assert.equal(new Set(w.rows.map(row => `${row.account}:${row.event_id}:${row.leg}`)).size, 753); assert.equal(w.rows.length, 753);
});

test("Horizon down or refusing (429): the stored rows, not caught up, and no proof", async () => {
  for (const status of [503, 429]) {
    const w = world(); await w.loadFeeLedger();
    w.chain.down = () => status;
    const ledger = await w.loadFeeLedger();
    assert.equal(ledger.caughtUp, false); assert.deepEqual(gaps(ledger), [null, null, null, null]); assert.deepEqual(ledger.accounts.map(account => account.held), [null, null, null, null]);
    assert.equal(sum(ledger.rows.filter(row => row.kind === "network_fee")), -119_852_184n);
  }
  // Only one page refused: what came before it is kept.
  const w = world(); w.chain.down = path => path.includes(`cursor=${HISTORY[399].paging_token}`) ? 429 : 0;
  assert.equal((await w.loadFeeLedger()).caughtUp, false); assert.equal(w.rows.filter(row => row.account === SPONSOR).length, 400);
});

test("a slow Horizon: a page view stores what it read and stops in time; the cron reads on to the end", async () => {
  const view = world(); view.clock.perRead = 1_500;
  const ledger = await view.loadFeeLedger();
  const kept = view.rows.filter(row => row.account === SPONSOR).length;
  assert.equal(ledger.caughtUp, false); assert.ok(kept < 729); assert.deepEqual(view.rows.filter(row => row.account === SPONSOR).map(row => row.tx_hash), HISTORY.slice(0, kept).map(row => row.hash));
  assert.ok(view.asked.length < 14, "it does not read on after its time");
  const cron = world(); cron.clock.perRead = 1_500;
  assert.equal((await cron.loadFeeLedger({ cron: true })).caughtUp, true);
});

test("a table that is missing or cannot be read is an error, never an empty ledger; the cron says 503", async () => {
  const w = world({ missing: true });
  await assert.rejects(w.loadFeeLedger(), /table does not exist yet/); assert.deepEqual(w.asked, [], "Horizon is not asked for rows that cannot be kept");
  const response = await w.cron(); assert.equal(response.status, 503); assert.equal((await response.json()).ok, false);
  const broken = world(); broken.db.unreadable = "fee_ledger"; await assert.rejects(broken.loadFeeLedger(), /unavailable/, "another failure is not called a missing table");
});

test("a record of the app that cannot be read stops the run instead of writing a guess", async () => {
  for (const table of ["network_fee_sponsorships", "ramp_orders"]) {
    const w = world(); w.db.unreadable = table;
    const ledger = await w.loadFeeLedger();
    assert.equal(ledger.caughtUp, false); assert.ok(w.rows.filter(row => row.account === SPONSOR).length < 729);
    w.db.unreadable = ""; assert.deepEqual(gaps(await w.loadFeeLedger()), PROVEN);
  }
});

test("without the sponsor's address its rows stay, and the ledger does not claim to be complete", async () => {
  const w = world(); await w.loadFeeLedger();
  const env = world({ env: { NETWORK_FEE_SPONSOR_PUBLIC: "" } }); env.rows.push(...w.rows);
  // Past the 1,000 rows the database gives in one answer.
  for (let n = 1; n <= 1_500; n++) env.rows.push({ ...w.rows.find(row => row.kind === "network_fee")!, account: OTHER, event_id: String(n) });
  const ledger = await env.loadFeeLedger();
  assert.equal(ledger.caughtUp, false); assert.equal(ledger.accounts.length, 3); assert.equal(ledger.rows.length, 753 + 1_500);
});

// ── Transactions the history has not had yet ──

test("a withdrawal pays 0.25 USDC in its second operation: the fee, who paid it and what they took out", async () => {
  const w = world(), id = 28_000_000_000_000_001n, pay = (n: bigint, to: string, amount: string): Json => ({ ...move(DONOR, to, 0n), id: String(id + n), paging_token: String(id + n), transaction_successful: true, source_account: DONOR, type: "payment", created_at: "2026-12-26T01:00:00Z", transaction_hash: hashOf(9), amount });
  w.chain.operations.set(String(id), pay(0n, OTHER, "12.5000000")); w.chain.lists.get(MAIN)!.push(pay(1n, MAIN, "0.2500000")); w.chain.usdc.set(MAIN, 2_500_000n);
  const hash = w.sponsor(9, DONOR, [Operation.payment({ destination: OTHER, amount: "12.5", asset: USDC }), Operation.payment({ destination: MAIN, amount: "0.25", asset: USDC })]);
  const ledger = await w.loadFeeLedger();
  assert.deepEqual(at(ledger, hash).map(row => [row.kind, row.action, row.units, row.amountUnits, row.payerWallet, row.toWallet]).sort(), [["network_fee", "withdraw", -300n, 127_500_000n, DONOR, OTHER], ["withdrawal_fee", null, 2_500_000n, 127_500_000n, DONOR, OTHER]], "what they withdrew: the 12.5 that arrived and the fee");
  assert.deepEqual(gaps(ledger), PROVEN);
});

test("0.25 USDC from somebody as the second operation of any other transaction is their own money, not a fee", async () => {
  const id = 28_000_000_000_000_001n, base = { transaction_successful: true, created_at: "2026-12-26T01:00:00Z", transaction_hash: hashOf(9) };
  for (const first of [{ type: "manage_data", source_account: OTHER }, { ...move(DONOR, OTHER, 50_000_000n), type: "payment" }, { ...move(OTHER, DONOR, 50_000_000n), type: "payment", asset_code: "EURC" }]) {
    const w = world(); w.chain.operations.set(String(id), { ...first, id: String(id) });
    w.chain.lists.get(FORMER)!.push({ ...move(OTHER, FORMER, 2_500_000n), ...base, type: "payment", source_account: OTHER, id: String(id + 1n), paging_token: String(id + 1n) }); w.chain.usdc.set(FORMER, 1_156_099_998n + 2_500_000n);
    const ledger = await w.loadFeeLedger();
    assert.deepEqual(at(ledger, hashOf(9)).map(row => [row.kind, row.units, row.payerWallet]), [["other", 2_500_000n, OTHER]]); assert.deepEqual(gaps(ledger), PROVEN);
    assert.equal((await w.loadFeeLedger({ cron: true })).caughtUp, true, "and the cron agrees with itself");
  }
});

test("one operation with two transfers to the same wallet is two rows, and only the fee among them is a fee", async () => {
  const w = world();
  // The former wallet's owner gives to a cause and tips, sent by somebody else: 5 + 1 USDC out, 1% of the tip back in.
  w.chain.lists.get(FORMER)!.push(contractOp(1, OTHER, [addr(V5), sym("donate"), u64("4"), addr(FORMER), i128("50000000"), i128("10000000")],
    [move(FORMER, V5, 50_000_000n), move(FORMER, V5, 9_800_000n), move(V5, SECOND, 100_000n), move(V5, FORMER, 100_000n), move(FORMER, FORMER, 7n)]));
  // Sent a USDC and an equal one in one path payment, and paid out of another asset once.
  const path = (n: number, from: string, to: string, extra: Json): Json => ({ ...contractOp(n, from, [], []), type: "path_payment_strict_receive", from, to, ...extra });
  w.chain.lists.get(FORMER)!.push(path(2, OTHER, FORMER, { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, amount: "2.0000000", source_asset_type: "native", source_amount: "9.0000000" }),
    path(3, FORMER, OTHER, { asset_type: "native", amount: "8.0000000", source_asset_type: "credit_alphanum4", source_asset_code: "USDC", source_asset_issuer: ISSUER, source_amount: "1.5000000" }));
  w.chain.usdc.set(FORMER, 1_156_099_998n - 50_000_000n - 9_800_000n + 100_000n + 20_000_000n - 15_000_000n);
  const ledger = await w.loadFeeLedger();
  assert.deepEqual(at(ledger, hashOf(1)).map(row => [row.leg, row.kind, row.units, row.tipUnits, row.payerWallet]), [[0, "other", -50_000_000n, null, FORMER], [1, "other", -9_800_000n, null, FORMER], [2, "gift_tip", 100_000n, 10_000_000n, FORMER]]);
  assert.deepEqual([2, 3].map(n => at(ledger, hashOf(n)).map(row => [row.kind, row.units])), [[["other", 20_000_000n]], [["other", -15_000_000n]]]);
  assert.deepEqual(gaps(ledger), PROVEN);
});

test("a release and a refund: the amount comes from the chain or from gifts that prove it, or it stays empty", async () => {
  const w = world(), release = (n: number, contract: string, campaign: string, fee: bigint, net: bigint, fn = "release_testnet") => w.chain.lists.get(FORMER)!.push(contractOp(n, fn === "refund" ? OTHER : ORGANIZER, [addr(contract), sym(fn), u64(campaign), ...(fn === "refund" ? [addr(DONOR)] : [])],
    [move(contract, OTHER, fee), move(contract, FORMER, fee), move(contract, fn === "refund" ? DONOR : ORGANIZER, net)]));
  const gift = (n: number, campaign: string, amount: string, extra: Json = {}): Json => ({ operation_id: String(n), contract_id: V3, campaign_id: campaign, action: "donate", status: "confirmed", amount_stroops: amount, ...extra });
  // Cause v3 keeps the organizer's fee back. Rounded a gift at a time, 1% of these two is 150 + 151, not 1% of their sum.
  w.saved.cause_campaign_v2_operations = [gift(1, "7", "15049"), gift(2, "7", "15050"), gift(3, "7", "900", { status: "submitted" }), gift(4, "7", "900", { action: "rate" }), gift(5, "8", "20000"), gift(6, "8", "20000")];
  release(1, V3, "7", 301n, 28_000n); release(2, V3, "8", 200n, 19_000n);
  // Cause v2 pays everybody in the release itself, a Cause v5 refund too.
  release(3, V2, "5", 100n, 9_800n); release(4, V5, "4", 50n, 4_900n, "refund");
  // The sweep of a stopped cause has no equal half beside it: in the balance, not a fee.
  w.chain.lists.get(SECOND)!.push(contractOp(5, OTHER, [addr(V5), sym("sweep"), u64("4")], [move(V5, SECOND, 777n)])); w.chain.usdc.set(SECOND, 4_999_999n + 777n);
  w.chain.usdc.set(FORMER, 1_156_099_998n + 651n);
  const ledger = await w.loadFeeLedger();
  assert.deepEqual([1, 2, 3, 4, 5].map(n => at(ledger, hashOf(n)).map(row => [row.kind, row.units, row.amountUnits, row.payerWallet, row.campaignId])[0]), [["cause_withdrawal", 301n, 30_099n, ORGANIZER, "7"],
    ["cause_withdrawal", 200n, null, ORGANIZER, "8"], ["cause_withdrawal", 100n, 10_000n, ORGANIZER, "5"], ["cause_refund", 50n, 5_000n, DONOR, "4"], ["other", 777n, null, V5, null]]);
  assert.deepEqual(gaps(ledger), PROVEN);
});

test("the sponsor's own XLM: a top-up and money taken out are rows beside the fees, a failed transaction is still paid for", async () => {
  const w = world();
  const topUp = w.sponsor(1, OTHER, [Operation.payment({ destination: SPONSOR, amount: "50", asset: Asset.native() })], { fee_account: OTHER });
  const taken = w.sponsor(2, SPONSOR, [Operation.payment({ destination: OTHER, amount: "20", asset: Asset.native() })]);
  const failed = w.sponsor(3, DONOR, [call(V2, "donate", u64("1"), addr(DONOR), i128("10000000"))], { successful: false });
  const legacy = w.sponsor(4, DONOR, [call(XLM_SAC, "transfer", addr(DONOR), addr(OTHER), i128("70000000"))]);
  const unknown = w.sponsor(5, DONOR, [call(V2, "constructor", u64("3"))]), key = w.sponsor(6, DONOR, sandwich(DONOR, Operation.setOptions({ homeDomain: "example.test" }) as unknown as Op));
  const panel = w.sponsor(7, SECOND, [Operation.payment({ destination: OTHER, amount: "0.1", asset: USDC })]), back = w.sponsor(8, ORGANIZER, [Operation.payment({ destination: DONOR, amount: "3", asset: USDC })]);
  w.chain.effects.set(topUp, [{ account: SPONSOR, type: "account_credited", asset_type: "native", amount: "50.0000000" }, { account: SPONSOR, type: "account_credited", asset_type: "credit_alphanum4", amount: "1.0000000" }, { account: OTHER, type: "account_debited", asset_type: "native", amount: "50.0000000" }]);
  w.chain.effects.set(taken, [{ account: SPONSOR, type: "account_debited", asset_type: "native", amount: "20.0000000" }, { account: OTHER, type: "account_credited", asset_type: "native", amount: "20.0000000" }]);
  w.chain.xlm += 300_000_000n;
  w.saved.cause_v5_returns = [{ payment_inner_hash: hashOf(508) }];
  w.saved.network_fee_sponsorships = [{ outer_hash: legacy, wallet_address: ORGANIZER }];
  const ledger = await w.loadFeeLedger(), brief = (hash: string) => at(ledger, hash).map(row => [row.leg, row.kind, row.action, row.units, row.amountUnits, row.payerWallet]);
  assert.deepEqual(brief(topUp), [[0, "other", null, 500_000_000n, null, null]]);
  assert.deepEqual(brief(taken), [[0, "network_fee", "send", -300n, null, SPONSOR], [1, "other", null, -200_000_000n, null, null]]);
  assert.deepEqual(brief(failed), [[0, "network_fee", "donate", -300n, null, DONOR]], "nothing but the fee moved");
  assert.deepEqual(brief(legacy), [[0, "network_fee", "send", -300n, null, ORGANIZER]], "XLM is not written as USDC; the app's record names the wallet");
  assert.deepEqual(brief(unknown), [[0, "network_fee", "constructor", -300n, null, DONOR]], "a call without a name keeps its own"); assert.equal(brief(key)[0][2], "setOptions");
  assert.deepEqual(brief(panel), [[0, "network_fee", "send", -300n, 1_000_000n, SECOND]], "money moved from the panel is Salapi's own, not a person's");
  assert.deepEqual(brief(back), [[0, "network_fee", "refund", -300n, 30_000_000n, ORGANIZER]]);
  assert.deepEqual(gaps(ledger), PROVEN);
});

test("XLM sent to the sponsor through the token contract, in a transaction it paid for itself, is a row too", async () => {
  const w = world(), sent = w.sponsor(1, DONOR, [call(XLM_SAC, "transfer", addr(DONOR), addr(SPONSOR), i128("50000000"))]);
  w.chain.effects.set(sent, [{ account: DONOR, type: "account_debited", asset_type: "native", amount: "5.0000000" }, { account: SPONSOR, type: "account_credited", asset_type: "native", amount: "5.0000000" }]); w.chain.xlm += 50_000_000n;
  const between = w.sponsor(2, DONOR, [call(XLM_SAC, "transfer", addr(DONOR), addr(OTHER), i128("50000000"))]);
  const ledger = await w.loadFeeLedger();
  assert.deepEqual(at(ledger, sent).map(row => [row.leg, row.kind, row.units]), [[0, "network_fee", -300n], [1, "other", 50_000_000n]]); assert.deepEqual(gaps(ledger), PROVEN);
  assert.ok(!w.asked.some(path => path.startsWith(`transactions/${between}/`)), "a transfer between two people costs no other read");
});

test("strangers who only name the sponsor in their own transactions cost nothing and hold nobody up", async () => {
  const w = world(); await w.loadFeeLedger(); w.asked.length = 0;
  for (let n = 1; n <= 250; n++) w.sponsor(n, OTHER, [Operation.createClaimableBalance({ asset: Asset.native(), amount: "0.0000001", claimants: [new Claimant(SPONSOR)] }) as unknown as Op], { fee_account: OTHER });
  const real = w.sponsor(251, DONOR, [call(USDC_SAC, "transfer", addr(DONOR), addr(OTHER), i128("5"))]);
  w.clock.perRead = 200;
  const ledger = await w.loadFeeLedger();
  assert.equal(ledger.caughtUp, true); assert.equal(at(ledger, real).length, 1); assert.deepEqual(gaps(ledger), PROVEN);
  assert.equal(w.asked.filter(path => path.startsWith("transactions/")).length, 0);
  // An envelope that cannot be read, or a contract of their own, could have moved the sponsor's XLM: those are looked up.
  const odd = [w.sponsor(252, OTHER, [Operation.bumpSequence({ bumpTo: "9" }) as unknown as Op], { fee_account: OTHER, envelope_xdr: "of a later protocol" }), w.sponsor(253, OTHER, [call(V2, "anything")], { fee_account: OTHER })];
  assert.equal((await w.loadFeeLedger()).caughtUp, true);
  assert.deepEqual(w.asked.filter(path => path.startsWith("transactions/")).map(path => path.split("/")[1]).sort(), odd.sort());
});

test("a transaction with more than 200 effects is added up to its last one", async () => {
  const w = world(), many = w.sponsor(1, OTHER, [Operation.payment({ destination: SPONSOR, amount: "0.0000001", asset: Asset.native() })], { fee_account: OTHER });
  w.chain.effects.set(many, Array.from({ length: 200 }, () => [{ account: OTHER, type: "account_debited", asset_type: "native", amount: "0.0000001" }, { account: SPONSOR, type: "account_credited", asset_type: "native", amount: "0.0000001" }]).flat()); w.chain.xlm += 200n;
  const ledger = await w.loadFeeLedger();
  assert.deepEqual(at(ledger, many).map(row => row.units), [200n]); assert.deepEqual(gaps(ledger), PROVEN);
});

// ── The cron and the table ──

test("the cron runs only with the exact bearer secret, answers amounts as text, and is an error while anything is unproven", async () => {
  const w = world();
  assert.equal((await w.cron("")).status, 401); assert.equal((await w.cron(`Bearer ${"x".repeat(40)}`)).status, 401); assert.equal((await w.cron(undefined, "?x=1")).status, 401);
  assert.equal(w.asked.length, 0);
  assert.equal((await world({ env: { CRON_SECRET: "short" } }).cron("Bearer short")).status, 503);
  const good = await w.cron(); assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), { ok: true, caughtUp: true, rows: 753, accounts: [[MAIN, "0"], [SECOND, "4999999"], [FORMER, "1156099998"], [SPONSOR, "99880147816"]].map(([address, held]) => ({ address, held, gap: "0" })) });
  w.chain.xlm += 5n;
  const off = await w.cron(); assert.equal(off.status, 503); assert.equal((await off.json()).accounts[3].gap, "5");
  assert.equal((JSON.parse(read("../vercel.json")) as { crons: { path: string; schedule: string }[] }).crons.find(cron => cron.path === "/api/cron/fee-ledger")?.schedule, "10 * * * *");
});

test("the table is only ever added to, by the server alone", () => {
  const reads = read("../supabase/migrations/20261226031000_fee_ledger_reads.sql").replace(/--.*$/gm, "").replace(/\s+/g, " ");
  assert.match(reads, /account text primary key/); assert.match(reads, /enable row level security; revoke all on table public\.fee_ledger_reads from public, anon, authenticated, service_role; grant select, insert, update on table public\.fee_ledger_reads to service_role;/); assert.doesNotMatch(reads, /create policy|\bdelete\b|\bdrop\b/i);
  const run = sql.replace(/--.*$/gm, "").replace(/\s+/g, " ");
  assert.match(run, /revoke all on public\.fee_ledger from public, anon, authenticated, service_role; grant select, insert on public\.fee_ledger to service_role;/);
  assert.match(run, /primary key \(account, event_id, leg\)/); assert.match(run, /units bigint not null check \(units <> 0\)/);
  assert.doesNotMatch(run, /create policy|\bupdate\b|\bdelete\b|\bdrop\b/i);
});
