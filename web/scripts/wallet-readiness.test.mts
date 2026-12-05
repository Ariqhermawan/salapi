import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as stellarSdk from "@stellar/stellar-sdk";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import * as money from "../lib/money.ts";
import * as feePolicy from "../lib/arisan-funding-fees.ts";
import * as spendCheck from "../lib/spend-check.ts";
import * as stellarResultCodes from "../lib/stellar-result-codes.ts";

// Deterministic isolated fixtures only. No request below may use the network.
const saved = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
const generated = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
const winner = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3));
type Signer = { publicKey: string; secret: string; demo: boolean };
type Row = { public_key: string; secret_cipher: string };
type Snapshot = { publicKey: string; nativeBalance: bigint; ownerId: string | null; account: Record<string, unknown> | null };
type WalletApi = { getSigner(): Promise<Signer>; prepareAuthenticatedWallet(): Promise<Signer>; getAuthenticatedSigner(): Promise<Signer>;
  walletBalanceSnapshot(): Promise<Snapshot> };
type ReadinessApi = { ensureTestnetAccount(address: string): Promise<bigint>; getTestnetNativeBalance(address: string): Promise<bigint>;
  ensureTestnetAccountRead(address: string): Promise<{ nativeStroops: bigint; account: Record<string, unknown> }> };
type FixtureResponse = Response | Error | "hang";

function compile(path: string) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
function load<T>(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const sandboxModule = { exports: {} as T };
  runInNewContext(compile(path), { module: sandboxModule, exports: sandboxModule.exports, Buffer, console,
    process: { env: {} }, AbortController, setTimeout, clearTimeout,
    fetch: () => { throw new Error("External requests are prohibited in readiness tests"); },
    require: (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unstubbed dependency: ${name}`);
      return dependencies[name];
    }, ...globals });
  return sandboxModule.exports;
}
function account(address = saved.publicKey(), balance = "100.0000000") {
  return new Response(JSON.stringify({ account_id: address, balances: [{ asset_type: "native", balance }] }), { status: 200 });
}
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
/** The account JSON Horizon returns with a Circle USDC trustline (`usdc` null: no line), as one read answers it. */
function accountJson(address = saved.publicKey(), usdc: Record<string, unknown> | null = { balance: "0.0000000" }, native = "100.0000000") {
  return { account_id: address, subentry_count: usdc ? 1 : 0, num_sponsoring: 0, num_sponsored: 0, balances: [
    ...(usdc ? [{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_ISSUER, limit: "922337203685.4775807",
      buying_liabilities: "0.0000000", selling_liabilities: "0.0000000", is_authorized: true, ...usdc }] : []),
    { asset_type: "native", balance: native, buying_liabilities: "0.0000000", selling_liabilities: "0.0000000" },
  ] };
}
function trustlined(address = saved.publicKey(), usdc: Record<string, unknown> | null = { balance: "0.0000000" }, native = "100.0000000") {
  return new Response(JSON.stringify(accountJson(address, usdc, native)), { status: 200 });
}
function http(status: number) { return new Response("{}", { status }); }

/** Horizon and Friendbot answers, each in request order. `thenHorizon` answers every Horizon read after the list. */
type Script = FixtureResponse[] | { horizon: FixtureResponse[]; friendbot?: FixtureResponse[]; thenHorizon?: () => FixtureResponse };
const HORIZON = "https://horizon-testnet.stellar.org/accounts/";
const FRIENDBOT = "https://friendbot.stellar.org/?addr=";

/**
 * Isolated network on a virtual clock: no request leaves the process and no test waits in real time. A plain list
 * answers requests in order (either host); a script routes Horizon and Friendbot separately. `settle` runs a call,
 * advancing the clock to the next timer whenever everything else is idle.
 */
function network(script: Script, abortImmediately = false) {
  const routed = !Array.isArray(script);
  const queue = Array.isArray(script) ? [...script] : [];
  const horizon = routed ? [...script.horizon] : [];
  const friendbot = routed ? [...(script.friendbot ?? [])] : [];
  const calls: { url: string; options: RequestInit }[] = [];
  const deadlines: number[] = [];
  const timers = new Map<number, { at: number; callback: () => void }>();
  let clears = 0, now = 1_790_000_000_000, ids = 0;
  const readiness = load<ReadinessApi>("../lib/server/walletReadiness.ts", {
    "@stellar/stellar-sdk": { StrKey }, "@/lib/money": money,
  }, {
    Date: { now: () => now },
    fetch: async (url: string, options: RequestInit) => {
      calls.push({ url, options });
      assert.ok(options.signal); assert.equal(options.cache, "no-store"); assert.equal(options.redirect, "error");
      assert.ok(url.startsWith(HORIZON) || url.startsWith(FRIENDBOT));
      let result: FixtureResponse | undefined;
      if (!routed) { assert.ok(queue.length, `Unexpected request ${url}`); result = queue.shift(); }
      else if (url.startsWith(FRIENDBOT)) { assert.ok(friendbot.length, `Unexpected Friendbot request ${url}`); result = friendbot.shift(); }
      else {
        result = horizon.shift() ?? (!Array.isArray(script) ? script.thenHorizon?.() : undefined);
        assert.ok(result, `Unexpected Horizon request ${url}`);
      }
      if (result instanceof Error) throw result;
      if (result === "hang") return new Promise<Response>((_resolve, reject) => {
        options.signal!.addEventListener("abort", () => reject(new Error("Isolated timeout")), { once: true });
      });
      return result!;
    },
    setTimeout: (callback: () => void, ms: number) => {
      deadlines.push(ms);
      if (abortImmediately) { queueMicrotask(callback); return 0; }
      const id = ++ids; timers.set(id, { at: now + ms, callback }); return id;
    },
    clearTimeout: (timer: number) => { clears++; timers.delete(timer); },
  });
  async function settle<T>(work: Promise<T>): Promise<T> {
    let done = false;
    const tracked = work.finally(() => { done = true; });
    tracked.catch(() => {});
    const started = now;
    while (!done) {
      for (let turn = 0; turn < 25 && !done; turn++) await new Promise(resolve => setImmediate(resolve));
      if (done) break;
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      assert.ok(next, "Readiness is waiting on nothing");
      timers.delete(next[0]); now = Math.max(now, next[1].at); next[1].callback();
      assert.ok(now - started <= 60_000, "Readiness must stay bounded");
    }
    // Let cleanups the call started on its way out (the faucet request it let go) finish first.
    for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setImmediate(resolve));
    return tracked;
  }
  return { readiness, calls, deadlines, settle,
    get clears() { return clears; }, get remaining() { return queue.length + horizon.length + friendbot.length; },
    get now() { return now; }, get pendingTimers() { return timers.size; },
    horizonReads: () => calls.filter(call => call.url.startsWith(HORIZON)).length,
    faucetCalls: () => calls.filter(call => call.url.startsWith(FRIENDBOT)) };
}

test("existing Testnet accounts, including actual zero/low balance, never call Friendbot", async () => {
  for (const balance of ["0.0000000", "0.0000001", "100.0000000"]) {
    const fixture = network([account(saved.publicKey(), balance)]);
    assert.equal(await fixture.readiness.ensureTestnetAccount(saved.publicKey()), money.nativeBalanceToStroops(balance));
    assert.equal(fixture.calls.length, 1); assert.equal(fixture.clears, 1); assert.deepEqual(fixture.deadlines, [4000]);
  }
});

test("has-trustline readiness: an account with a Circle USDC line is ready on one read, its native balance unchanged", async () => {
  for (const usdc of [{ balance: "0.0000000" }, { balance: "100.0000000" }, { balance: "5.0000000", is_authorized: false }]) {
    const fixture = network([trustlined(saved.publicKey(), usdc, "9999.5000000")]);
    assert.equal(await fixture.readiness.ensureTestnetAccount(saved.publicKey()), 99_995_000_000n);
    assert.equal(fixture.calls.length, 1); assert.equal(fixture.faucetCalls().length, 0);
  }
  // The read variant hands back that same answer's account JSON, so Home's USDC line needs no second read (PR-12).
  const fixture = network([trustlined(saved.publicKey(), { balance: "12.5000000" })]);
  const read = await fixture.readiness.ensureTestnetAccountRead(saved.publicKey());
  assert.equal(read.nativeStroops, 1_000_000_000n);
  assert.deepEqual(JSON.parse(JSON.stringify(read.account)), accountJson(saved.publicKey(), { balance: "12.5000000" }));
  assert.equal(fixture.calls.length, 1); assert.equal(fixture.faucetCalls().length, 0);
});

test("only explicit Horizon404 permits funding, then readiness is confirmed on the same address", async () => {
  const fixture = network({ horizon: [http(404), account()], friendbot: [http(200)] });
  assert.equal(await fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())), 1_000_000_000n);
  assert.deepEqual(fixture.calls.map(call => call.url), [
    `https://horizon-testnet.stellar.org/accounts/${saved.publicKey()}`,
    `https://friendbot.stellar.org/?addr=${saved.publicKey()}`,
    `https://horizon-testnet.stellar.org/accounts/${saved.publicKey()}`,
  ]);
  // Read (4 s), faucet (15 s: it answers only once its transaction is in a ledger), one 1 s pause, read (4 s).
  assert.equal(fixture.remaining, 0); assert.equal(fixture.clears, 3); assert.deepEqual(fixture.deadlines, [4000, 15000, 1000, 4000]);
  assert.equal(fixture.pendingTimers, 0);
});

test("Horizon outages, rejection and malformed successes never authorize funding or fabricate zero", async () => {
  const broken = [http(503), http(429), http(401), new Error("Isolated lost response"), new Response("not-json"),
    new Response("{}"), account(winner.publicKey()),
    new Response(JSON.stringify({ account_id: saved.publicKey(), balances: [] })),
    new Response(JSON.stringify({ account_id: saved.publicKey(), balances: [{ asset_type: "native", balance: "1.0000000" }, { asset_type: "native", balance: "2.0000000" }] })),
  ];
  for (const response of broken) {
    const fixture = network([response]);
    await assert.rejects(fixture.readiness.ensureTestnetAccount(saved.publicKey()), /unavailable/);
    assert.equal(fixture.calls.length, 1); assert.equal(fixture.clears, 1);
  }
});

test("native balance rejects non-decimal, negative, rounded extra precision and overflowing amounts", async () => {
  for (const balance of ["-1.0000000", "1e3", "NaN", "1.00000001", "01.0000000", " 1.0", "922337203685.4775808"]) {
    const fixture = network([account(saved.publicKey(), balance)]);
    await assert.rejects(fixture.readiness.getTestnetNativeBalance(saved.publicKey()), /unavailable/);
    assert.equal(fixture.calls.length, 1);
  }
  const fixture = network([account(saved.publicKey(), "922337203685.4775807")]);
  assert.equal(await fixture.readiness.getTestnetNativeBalance(saved.publicKey()), 9_223_372_036_854_775_807n);
});

test("read-only balance404 is a missing-account error, distinct from provider outage, and never funds", async () => {
  const fixture = network([http(404)]);
  await assert.rejects(fixture.readiness.getTestnetNativeBalance(saved.publicKey()), { name: "WalletAccountMissingError" });
  assert.equal(fixture.calls.length, 1);
});

test("stellar native-balance wrapper preserves true zero and propagates missing/outage instead of false zero", async () => {
  for (const [response, error] of [[account(saved.publicKey(), "0.0000000"), null], [http(404), /not yet active/], [http(503), /unavailable/]] as const) {
    const fixture = network([response]);
    const stellar = load<{ getNativeBalance(address: string): Promise<bigint> }>("../lib/server/stellar.ts", {
      "@stellar/stellar-sdk": stellarSdk, "@/lib/money": money, "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/stellar-result-codes": stellarResultCodes, "@/lib/arisan-funding-fees": feePolicy, "@/lib/disaster-v4-contract": { disasterV4ContractId: () => null },
      "@/lib/usdc": {
        STELLAR_TESTNET_USDC: { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" },
        USDC_TESTNET_SAC: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
        usdcToUnitsExact: () => null,
        usdcUnitsToAmount() { throw Error("Unexpected USDC amount conversion"); },
      },
      "@/lib/server/walletReadiness": fixture.readiness,
    });
    if (error) await assert.rejects(stellar.getNativeBalance(saved.publicKey()), error);
    else assert.equal(await stellar.getNativeBalance(saved.publicKey()), 0n);
    assert.equal(fixture.calls.length, 1);
  }
});

test("faucet HTTP rejection or lost result is accepted only after canonical-account verification", async () => {
  for (const result of [http(400), http(429), http(503), new Error("Isolated ambiguous faucet response")]) {
    const fixture = network({ horizon: [http(404), account()], friendbot: [result] });
    assert.equal(await fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())), 1_000_000_000n);
    assert.equal(fixture.calls.length, 3);
  }
});

test("faucet success alone never claims ready, rejected/unconfirmed funding is actionable", async () => {
  for (const [result, message] of [[http(200), /funding is not confirmed yet/], [http(400), /funding could not be confirmed/],
    [http(429), /funding could not be confirmed/], [new Error("Isolated faucet timeout"), /funding could not be confirmed/]] as const) {
    const fixture = network({ horizon: [http(404)], friendbot: [result], thenHorizon: () => http(404) });
    await assert.rejects(fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())), message);
    assert.equal(fixture.faucetCalls().length, 1, "one faucet request per setup, never a second funding");
  }
  const fixture = network({ horizon: [http(404)], friendbot: [http(200)], thenHorizon: () => http(503) });
  await assert.rejects(fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())), /balance is unavailable/);
});

// ── Funding confirmed late (2026-12-04, a new Google account landed on Wallet setup while Friendbot's funding was
// still closing: its wallet row and funding both succeeded, the single Horizon read 4 s later did not see it yet).
test("funded late: Horizon is read with backoff until the new account shows up funded", async () => {
  const fixture = network({ horizon: [http(404), http(404), http(404), http(404), account(saved.publicKey(), "10000.0000000")], friendbot: [http(200)] });
  const started = fixture.now;
  assert.equal(await fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())), 100_000_000_000n);
  assert.equal(fixture.faucetCalls().length, 1); assert.equal(fixture.horizonReads(), 5);
  // Pauses of 1, 1, 2 and 2 s: confirmed 6 s after the faucet request, well inside the 20 s budget.
  assert.equal(fixture.now - started, 6_000);
  assert.equal(fixture.pendingTimers, 0);
});

test("Friendbot's own reply timing out is not a failure when the account turns up funded", async () => {
  const fixture = network({ horizon: [http(404), http(404), http(404), account()], friendbot: ["hang"] });
  const started = fixture.now;
  assert.equal(await fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())), 1_000_000_000n);
  assert.equal(fixture.now - started, 4_000, "confirmed by Horizon while the faucet reply was still outstanding");
  const [faucet] = fixture.faucetCalls();
  assert.equal(faucet.options.signal!.aborted, true, "the outstanding faucet request is let go once Horizon confirms");
  assert.equal(fixture.pendingTimers, 0);

  // The faucet's own 15 s deadline passing first changes nothing either: reads at 1, 2, 4, 6, 9, 12 and 16 s.
  let reads = 0;
  const late = network({ horizon: [http(404)], friendbot: ["hang"], thenHorizon: () => ++reads === 7 ? account() : http(404) });
  const lateStart = late.now;
  assert.equal(await late.settle(late.readiness.ensureTestnetAccount(saved.publicKey())), 1_000_000_000n);
  assert.equal(late.now - lateStart, 16_000);
  assert.equal(late.faucetCalls().length, 1);
});

test("truly failing: an account that never shows up stops at the bounded deadline with the existing error", async () => {
  for (const faucet of ["hang", http(503), new Error("Isolated lost faucet response")] as const) {
    const fixture = network({ horizon: [http(404)], friendbot: [faucet], thenHorizon: () => http(404) });
    const started = fixture.now;
    await assert.rejects(fixture.settle(fixture.readiness.ensureTestnetAccount(saved.publicKey())),
      /Testnet funding could not be confirmed\. Your wallet address is saved\. Retry wallet setup\./);
    const waited = fixture.now - started;
    assert.ok(waited >= 20_000 && waited <= 21_500, `bounded wait, got ${waited} ms`);
    assert.ok(fixture.horizonReads() <= 12, `backoff, not a hot loop: ${fixture.horizonReads()} reads`);
    assert.equal(fixture.faucetCalls().length, 1);
    assert.equal(fixture.pendingTimers, 0);
  }
});

test("a definite faucet refusal ends the wait early, after a grace for another setup's funding", async () => {
  const refused = network({ horizon: [http(404)], friendbot: [http(429)], thenHorizon: () => http(404) });
  const started = refused.now;
  await assert.rejects(refused.settle(refused.readiness.ensureTestnetAccount(saved.publicKey())), /funding could not be confirmed/);
  assert.ok(refused.now - started <= 6_000, `refusal does not hold the person for the whole budget: ${refused.now - started} ms`);

  // "Already funded" (a concurrent or earlier setup of the same address won): confirmed inside the grace.
  const concurrent = network({ horizon: [http(404), http(404), account()], friendbot: [http(400)] });
  assert.equal(await concurrent.settle(concurrent.readiness.ensureTestnetAccount(saved.publicKey())), 1_000_000_000n);
  assert.equal(concurrent.faucetCalls().length, 1);
});

test("a Horizon outage while funding is in flight is read through, and stays bounded when it lasts", async () => {
  const blip = network({ horizon: [http(404), http(503), new Error("Isolated reset"), "hang", account()], friendbot: [http(200)] });
  const started = blip.now;
  assert.equal(await blip.settle(blip.readiness.ensureTestnetAccount(saved.publicKey())), 1_000_000_000n);
  assert.ok(blip.now - started <= 20_000);

  const hung = network({ horizon: [http(404)], friendbot: [http(200)], thenHorizon: () => "hang" });
  const hungStart = hung.now;
  await assert.rejects(hung.settle(hung.readiness.ensureTestnetAccount(saved.publicKey())), /balance is unavailable/);
  assert.ok(hung.now - hungStart <= 21_500, `each read has a deadline inside the budget: ${hung.now - hungStart} ms`);
  assert.equal(hung.pendingTimers, 0);
});

test("invalid or caller-shaped addresses fail before network access", async () => {
  for (const value of ["", "not-an-address", `${saved.publicKey()}?addr=another`, "https://attacker.invalid/", winner.publicKey().slice(0, -1)]) {
    const fixture = network([]);
    await assert.rejects(fixture.readiness.ensureTestnetAccount(value), /address is invalid/);
    assert.equal(fixture.calls.length, 0);
  }
});

test("network timeout is bounded and cannot be interpreted as missing/zero", async () => {
  const fixture = network(["hang"], true);
  await assert.rejects(fixture.readiness.ensureTestnetAccount(saved.publicKey()), /unavailable/);
  assert.deepEqual(fixture.deadlines, [4000]); assert.equal(fixture.calls.length, 1); assert.equal(fixture.clears, 1);
});

function walletFixture(options: { initial?: Row | null; raceWinner?: Row; responses?: Script;
  user?: unknown; authError?: Error; authThrows?: Error; clientThrows?: Error;
  configured?: boolean; adminConfigured?: boolean; preview?: boolean; readError?: boolean; saveError?: boolean; demoPublicKey?: string } = {}) {
  let row = options.initial === undefined ? { public_key: saved.publicKey(), secret_cipher: `cipher:${saved.secret()}` } : options.initial;
  const net = network(options.responses ?? [account(row?.public_key ?? generated.publicKey())]);
  const calls = { mints: 0, upserts: 0, decrypts: 0, reads: 0, demos: 0, auth: 0, encrypted: 0,
    submittedRows: [] as Row[], owners: [] as unknown[] };
  const api = load<WalletApi>("../lib/server/userWallet.ts", {
    "@stellar/stellar-sdk": { Keypair: { fromSecret: (secret: string) => Keypair.fromSecret(secret), random: () => { calls.mints++; return calls.mints === 1 ? generated : winner; } } },
    "@supabase/supabase-js": { isAuthSessionMissingError },
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/server/stellar": { demoPublic: () => { calls.demos++; return options.demoPublicKey ?? "isolated-demo"; } },
    "@/lib/server/walletReadiness": net.readiness,
    "@/lib/supabase/env": { supabaseConfigured: () => options.configured ?? true, supabaseAdminConfigured: () => options.adminConfigured ?? true },
    "@/lib/supabase/server": { createSupabaseServer: async () => {
      if (options.clientThrows) throw options.clientThrows;
      return { auth: { getUser: async () => {
        calls.auth++; if (options.authThrows) throw options.authThrows;
        return { data: { user: Object.hasOwn(options, "user") ? options.user : { id: "verified-owner" } }, error: options.authError ?? null };
      } } };
    } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => {
      assert.equal(table, "wallets");
      return { select: () => ({ eq: (column: string, owner: unknown) => {
        assert.equal(column, "user_id"); calls.owners.push(owner);
        return { maybeSingle: async () => { calls.reads++; return { data: row, error: options.readError ? { message: "Isolated DB error" } : null }; } };
      } }), upsert: async (value: Row & { user_id: string }, settings: { onConflict: string; ignoreDuplicates: boolean }) => {
        calls.upserts++; assert.equal(value.user_id, "verified-owner"); assert.equal(settings.onConflict, "user_id"); assert.equal(settings.ignoreDuplicates, true);
        calls.submittedRows.push({ public_key: value.public_key, secret_cipher: value.secret_cipher });
        if (!options.saveError) row ??= options.raceWinner ?? { ...value };
        return { error: options.saveError ? { message: "Isolated failed save" } : null };
      } };
    } }) },
    "@/lib/server/walletCrypto": { encryptSecret: (secret: string) => { calls.encrypted++; return `cipher:${secret}`; },
      decryptSecret: (cipher: string) => { calls.decrypts++; assert.ok(cipher.startsWith("cipher:")); return cipher.slice(7); } },
  });
  return { api, calls, net, get row() { return row; } };
}

test("strict readiness rejects guest, unconfigured, malformed and unavailable auth before custody/network", async () => {
  for (const options of [{ user: null }, { user: null, authError: new AuthSessionMissingError() },
    { configured: false }, { user: undefined }, { user: {} }, { user: { id: "" } }, { user: { id: 123 } },
    { authError: new Error("Isolated auth unavailable") }, { authThrows: new Error("Isolated auth unavailable") },
    { authThrows: new AuthSessionMissingError() }, { clientThrows: new AuthSessionMissingError() }, { preview: true }]) {
    const fixture = walletFixture(options);
    await assert.rejects(fixture.api.prepareAuthenticatedWallet());
    assert.equal(fixture.calls.demos, 0); assert.equal(fixture.calls.reads, 0); assert.equal(fixture.calls.mints, 0);
    assert.equal(fixture.calls.upserts, 0); assert.equal(fixture.net.calls.length, 0);
  }
});

test("existing canonical identities/ciphers survive readiness and zero balance without mint or funding", async () => {
  const fixture = walletFixture({ responses: [account(saved.publicKey(), "0.0000000")] });
  const before = { ...fixture.row! };
  const signer = await fixture.api.prepareAuthenticatedWallet();
  assert.equal(signer.publicKey, saved.publicKey()); assert.equal(signer.secret, saved.secret()); assert.equal(signer.demo, false);
  assert.deepEqual(fixture.row, before); assert.deepEqual(fixture.calls.owners, ["verified-owner"]);
  assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0); assert.equal(fixture.calls.encrypted, 0); assert.equal(fixture.net.calls.length, 1);
});

test("new authenticated wallet is persisted before funding and uses canonical identity", async () => {
  const fixture = walletFixture({ initial: null, responses: [http(404), http(200), account(generated.publicKey())] });
  const result = await fixture.net.settle(fixture.api.prepareAuthenticatedWallet());
  assert.equal(result.publicKey, generated.publicKey()); assert.equal(fixture.row!.public_key, result.publicKey);
  assert.equal(fixture.calls.mints, 1); assert.equal(fixture.calls.upserts, 1); assert.equal(fixture.calls.reads, 2);
  assert.ok(fixture.net.calls.every(call => call.url.includes(generated.publicKey())));
});

test("first-use race loser verifies/funds only persisted winner, never discarded key", async () => {
  const fixture = walletFixture({ initial: null, raceWinner: { public_key: winner.publicKey(), secret_cipher: `cipher:${winner.secret()}` },
    responses: [http(404), http(400), account(winner.publicKey())] });
  assert.equal((await fixture.net.settle(fixture.api.prepareAuthenticatedWallet())).publicKey, winner.publicKey());
  assert.ok(fixture.net.calls.every(call => call.url.includes(winner.publicKey())));
  assert.equal(fixture.row!.public_key, winner.publicKey()); assert.equal(fixture.calls.mints, 1);
});

test("parallel first-use requests resolve one canonical wallet, not their two generated keypairs", async () => {
  const fixture = walletFixture({ initial: null, responses: [account(generated.publicKey()), account(generated.publicKey())] });
  const results = await Promise.all([fixture.api.prepareAuthenticatedWallet(), fixture.api.prepareAuthenticatedWallet()]);
  assert.equal(fixture.calls.mints, 2); assert.equal(fixture.calls.upserts, 2);
  assert.equal(results[0].publicKey, generated.publicKey()); assert.equal(results[1].publicKey, generated.publicKey());
  assert.equal(fixture.row!.public_key, generated.publicKey());
  assert.ok(fixture.net.calls.every(call => call.url.includes(generated.publicKey())));
});

test("failed funding retry preserves exact saved key/cipher and does not mint or replace it", async () => {
  let funded = false;
  const fixture = walletFixture({ initial: null, responses: { horizon: [http(404)], friendbot: [http(503)],
    thenHorizon: () => funded ? account(generated.publicKey()) : http(404) } });
  await assert.rejects(fixture.net.settle(fixture.api.prepareAuthenticatedWallet()), /funding/);
  const preserved = { ...fixture.row! };
  // The faucet's transaction lands after the first setup gave up: a retry reads the same saved address.
  funded = true;
  assert.equal((await fixture.net.settle(fixture.api.prepareAuthenticatedWallet())).publicKey, preserved.public_key);
  assert.deepEqual(fixture.row, preserved); assert.equal(fixture.calls.upserts, 1); assert.equal(fixture.calls.mints, 1);
  assert.equal(fixture.calls.encrypted, 1); assert.ok(fixture.net.calls.every(call => call.url.includes(preserved.public_key)));
  assert.equal(fixture.net.faucetCalls().length, 1, "an account found on retry is never funded again");
});

test("no duplicate wallet: a user with a saved row whose funding lands late gets that row back, never a new key", async () => {
  // Sign-in while the faucet is still closing, then the setup screen's check, then a transaction: one row throughout.
  const existing = { public_key: saved.publicKey(), secret_cipher: `cipher:${saved.secret()}` };
  let reads = 0;
  const fixture = walletFixture({ initial: existing, responses: { horizon: [http(404)], friendbot: ["hang"],
    thenHorizon: () => ++reads >= 3 ? account(saved.publicKey(), "10000.0000000") : http(404) } });
  for (let attempt = 0; attempt < 3; attempt++)
    assert.equal((await fixture.net.settle(fixture.api.prepareAuthenticatedWallet())).publicKey, saved.publicKey());
  assert.deepEqual(fixture.row, existing);
  assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0); assert.equal(fixture.calls.encrypted, 0);
  assert.equal(fixture.net.faucetCalls().length, 1, "only the first, still-missing read asked the faucet");
});

test("signed-in getSigner verifies readiness, no false wallet success on Horizon failure", async () => {
  const fixture = walletFixture({ responses: [http(503)] });
  await assert.rejects(fixture.api.getSigner(), /unavailable/);
  assert.equal(fixture.calls.demos, 0); assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0);
});

test("wallet balance snapshot reuses canonical readiness with exactly one Horizon read and no custody fields", async () => {
  const fixture = walletFixture({ responses: [account(saved.publicKey(), "123.4567890")] });
  const result = await fixture.api.walletBalanceSnapshot();
  assert.equal(result.publicKey, saved.publicKey()); assert.equal(result.nativeBalance, 1_234_567_890n);
  // The owner and the public account JSON of that same read (PR-12), never a secret or a cipher.
  assert.deepEqual(Object.keys(result).sort(), ["account", "nativeBalance", "ownerId", "publicKey"]);
  assert.equal(result.ownerId, "verified-owner");
  assert.deepEqual(JSON.parse(JSON.stringify(result.account)), { account_id: saved.publicKey(), balances: [{ asset_type: "native", balance: "123.4567890" }] });
  assert.doesNotMatch(JSON.stringify(result.account), /secret|cipher|S[A-Z2-7]{55}/);
  assert.equal(fixture.net.calls.length, 1); assert.equal(fixture.net.remaining, 0);
  assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0); assert.equal(fixture.calls.demos, 0);
});

test("confirmed guest balance uses one Horizon read without provisioning a wallet", async () => {
  const fixture = walletFixture({ user: null, demoPublicKey: saved.publicKey(), responses: [account(saved.publicKey(), "0.0000001")] });
  const result = await fixture.api.walletBalanceSnapshot();
  assert.equal(result.publicKey, saved.publicKey()); assert.equal(result.nativeBalance, 1n);
  // [C25] The demo signer is nobody's wallet: no owner and no account JSON, so no USDC figure can come from it.
  assert.equal(result.ownerId, null); assert.equal(result.account, null);
  assert.equal(fixture.net.calls.length, 1); assert.equal(fixture.calls.demos, 1);
  assert.equal(fixture.calls.reads, 0); assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0);
});

test("wallet balance snapshot preserves first-use canonical winner and confirmed post-faucet balance", async () => {
  const fixture = walletFixture({ initial: null, raceWinner: { public_key: winner.publicKey(), secret_cipher: `cipher:${winner.secret()}` },
    responses: [http(404), http(200), account(winner.publicKey(), "987.6543210")] });
  const result = await fixture.net.settle(fixture.api.walletBalanceSnapshot());
  assert.equal(result.publicKey, winner.publicKey()); assert.equal(result.nativeBalance, 9_876_543_210n);
  assert.equal(fixture.net.calls.length, 3); assert.ok(fixture.net.calls.every(call => call.url.includes(winner.publicKey())));
  assert.equal(fixture.calls.reads, 2); assert.equal(fixture.calls.upserts, 1); assert.equal(fixture.calls.mints, 1);
});

test("wallet balance snapshot cannot use demo identity or Horizon on auth or custody failures", async () => {
  for (const options of [{ authError: new Error("Auth unavailable") }, { authThrows: new Error("Auth unavailable") },
    { readError: true }, { adminConfigured: false }, { preview: true },
    { initial: { public_key: winner.publicKey(), secret_cipher: `cipher:${saved.secret()}` } }]) {
    const fixture = walletFixture({ ...options, responses: [] });
    await assert.rejects(fixture.api.walletBalanceSnapshot());
    assert.equal(fixture.net.calls.length, 0); assert.equal(fixture.calls.demos, 0);
    assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0);
  }
});

test("D3 authenticated signer remains read-only and never triggers readiness/funding/provisioning", async () => {
  const user = { id: "11111111-1111-4111-8111-111111111111", is_anonymous: false };
  const fixture = walletFixture({ responses: [], user });
  assert.equal((await fixture.api.getAuthenticatedSigner()).publicKey, saved.publicKey());
  assert.equal(fixture.net.calls.length, 0); assert.equal(fixture.calls.mints, 0); assert.equal(fixture.calls.upserts, 0);
  const missing = walletFixture({ initial: null, responses: [], user });
  await assert.rejects(missing.api.getAuthenticatedSigner(), /unavailable/);
  assert.equal(missing.net.calls.length, 0); assert.equal(missing.calls.mints, 0);
});

test("custody read/save/key mismatches stop before network readiness", async () => {
  for (const options of [{ readError: true }, { initial: null, saveError: true }, { adminConfigured: false },
    { initial: { public_key: winner.publicKey(), secret_cipher: `cipher:${saved.secret()}` } },
    { initial: { public_key: saved.publicKey(), secret_cipher: "invalid-cipher" } }]) {
    const fixture = walletFixture({ ...options, responses: [] });
    await assert.rejects(fixture.api.prepareAuthenticatedWallet());
    assert.equal(fixture.net.calls.length, 0); assert.equal(fixture.calls.demos, 0);
  }
});

type WalletState = { address: string; pesos: number; pesoLabel: string; nativeStroops?: string;
  asset?: "USDC"; usdcUnits?: string; xlmAvailableStroops?: string } | { ok: false; error: string };

/**
 * Home's USDC fields (lib/server/homeUsdcBalance.ts), the real module over the real rollout switch and the real Circle
 * USDC line parser. Only the latest-ledger read (base reserve) is a counted stand-in; it may only run for a USDC user.
 */
function homeUsdcModule(options: { env?: Record<string, string>; harnessPhase?: "default" | null; fees?: "fail" }, calls: { fees: number; harness: number }) {
  const rollout = load("../lib/server/usdcRollout.ts", { "server-only": {} }, { process: { env: options.env ?? {} } });
  const usdcWallet = load<Record<string, unknown>>("../lib/server/usdcWallet.ts", {
    "server-only": {}, "@stellar/stellar-sdk": stellarSdk, "@/lib/money": money,
    "@/lib/usdc": load("../lib/usdc.ts", { "./wallet-activity": { USDC_TESTNET_ISSUER: USDC_ISSUER, USDC_TESTNET_SAC: "isolated-sac" } }),
  });
  return load("../lib/server/homeUsdcBalance.ts", {
    "server-only": {}, "@/lib/available-balance": load("../lib/available-balance.ts", { "./money": money }),
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => { calls.harness++; return options.harnessPhase ?? null; } },
    "@/lib/server/usdcRollout": rollout,
    "@/lib/server/usdcWallet": { ...usdcWallet, readTestnetFeeParameters: async () => {
      calls.fees++; if (options.fees === "fail") throw new Error("Isolated ledger outage");
      return { baseReserveStroops: 5_000_000n, baseFeeStroops: 100n };
    } },
  });
}

function walletStateFixture(options: { wallet?: ReturnType<typeof walletFixture>; preview?: boolean;
  signerError?: Error; balanceError?: Error; formatError?: Error; balance?: bigint;
  env?: Record<string, string>; harnessPhase?: "default" | null; fees?: "fail" } = {}) {
  const previewWallet = { address: "isolated-preview", pesos: 500, pesoLabel: "₱500", handle: "preview" };
  const calls = { signers: 0, balances: 0, submissions: 0, db: 0, fees: 0, harness: 0 };
  function prohibited() { calls.submissions++; throw new Error("No unrelated action, signer transaction or DB write is authorized"); }
  const api = load<{ walletState(): Promise<WalletState>;
    topUpSandbox(): Promise<{ nativeStroops: string }>;
    withdrawSandbox(requested: number): Promise<{ nativeStroops: string }> }>("../app/actions.ts", {
    "@/lib/server/stellar": {
      getNativeBalance: async (address: string) => {
        calls.balances++; if (options.balanceError) throw options.balanceError;
        return options.wallet ? options.wallet.net.readiness.getTestnetNativeBalance(address) : options.balance ?? 1_000_000_000n;
      },
      stroopsToPesos: (amount: bigint) => Number(amount) / 10_000_000 * 6.5,
      fmtPeso: (amount: number) => { if (options.formatError) throw options.formatError; return `₱${amount}`; },
      invokeAs: prohibited, readContract: prohibited,
    },
    "@/lib/server/userWallet": {
      getSigner: async () => {
        calls.signers++; if (options.signerError) throw options.signerError;
        return options.wallet ? options.wallet.api.getSigner() : { publicKey: saved.publicKey(), secret: "isolated-secret-not-public", demo: false };
      },
      walletBalanceSnapshot: async () => {
        calls.signers++; if (options.signerError) throw options.signerError;
        if (options.wallet) {
          const result = await options.wallet.api.walletBalanceSnapshot();
          calls.balances++; return result;
        }
        calls.balances++; if (options.balanceError) throw options.balanceError;
        return { publicKey: saved.publicKey(), nativeBalance: options.balance ?? 1_000_000_000n };
      },
    },
    "@/lib/money": money, "./disaster-actions": {}, "@/lib/supabase/env": {},
    "@/lib/supabase/admin": { createSupabaseAdmin: () => { calls.db++; throw new Error("Unexpected DB access"); } },
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false, PREVIEW_WALLET: previewWallet },
    "@/lib/arisan-list": {}, "@/lib/recipient-review": {}, "@/lib/server/xlmDeposit": {},
    "@/lib/server/walletActivity": {}, "@/lib/server/arisanCommitment": {}, "@/lib/server/confirmationIntent": {},
    "@/lib/arisan-gatherings": { validArisanMapsUrl: () => { throw new Error("Unexpected Maps validation in wallet readiness action"); } },
    "@/lib/spend-check": spendCheck,
    "@/lib/server/accountSpending": { readAccountSpending: async () => { throw new Error("Unexpected spending read in wallet readiness action"); } },
    // USDC Send (app/actions.ts, PR-11) loads these; nothing here sends.
    "@/lib/usdc-spend-check": {}, "@/lib/send-asset": {}, "@/lib/server/usdcSend": {}, "@/lib/server/organizerTips": {},
    "@/lib/server/homeUsdcBalance": homeUsdcModule(options, calls),
    "@/lib/server/walletUsernameCache": { cacheVerifiedWalletUsername: async () => {} },
    "@stellar/stellar-sdk": { StrKey }, "@/lib/server/arisanAuthorization": { authenticatedArisanWallet: prohibited },
  });
  return { api, calls, previewWallet };
}

test("actual walletState action keeps preview shape and performs no signer, balance or submission work", async () => {
  const fixture = walletStateFixture({ preview: true });
  assert.equal(await fixture.api.walletState(), fixture.previewWallet);
  assert.deepEqual(fixture.calls, { signers: 0, balances: 0, submissions: 0, db: 0, fees: 0, harness: 0 });
});

test("actual walletState action preserves canonical successful zero balance and exposes exact raw stroops", async () => {
  const wallet = walletFixture({ responses: [account(saved.publicKey(), "0.0000000")] });
  const fixture = walletStateFixture({ wallet });
  const result = await fixture.api.walletState();
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { address: saved.publicKey(), pesos: 0, pesoLabel: "₱0", nativeStroops: "0" });
  assert.equal(fixture.calls.signers, 1); assert.equal(fixture.calls.balances, 1); assert.equal(fixture.calls.submissions, 0);
  assert.equal(wallet.calls.mints, 0); assert.equal(wallet.calls.upserts, 0);
  assert.equal(wallet.net.calls.length, 1); assert.equal(wallet.net.remaining, 0);
});

test("wallet reads and sandbox result DTOs preserve bigint precision for market display without changing transaction math", async () => {
  const raw = 9_223_372_036_854_775_807n;
  const fixture = walletStateFixture({ balance: raw });
  const wallet = await fixture.api.walletState();
  assert.ok("nativeStroops" in wallet);
  assert.equal(wallet.nativeStroops, raw.toString());
  // Isolated top-up's fetch is prohibited and caught by its sandbox path.
  // These assertions cannot fund any account or move a token.
  assert.equal((await fixture.api.topUpSandbox()).nativeStroops, raw.toString());
  assert.equal((await fixture.api.withdrawSandbox(50)).nativeStroops, raw.toString());
  assert.equal(fixture.calls.submissions, 0); assert.equal(fixture.calls.db, 0);
});

test("actual walletState action returns expected fault envelope without rejecting, exposing diagnostics or fake zero", async () => {
  for (const options of [{ signerError: new Error("private secret and custody/provider detail") },
    { balanceError: new Error("private provider credential") }, { formatError: new Error("private formatting diagnostic") }]) {
    const fixture = walletStateFixture(options);
    const result = await fixture.api.walletState();
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { ok: false, error: "Your wallet balance is unavailable." });
    assert.equal("address" in result, false); assert.equal("pesos" in result, false); assert.equal("secret" in result, false);
    assert.equal(fixture.calls.submissions, 0); assert.equal(fixture.calls.db, 0);
    if (options.signerError) assert.equal(fixture.calls.balances, 0);
  }
});

test("actual walletState readiness failure is a structured retry state, never a successful balance", async () => {
  for (const responses of [[http(503)], { horizon: [http(404)], friendbot: [http(429)], thenHorizon: () => http(404) }] as Script[]) {
    const wallet = walletFixture({ responses });
    const fixture = walletStateFixture({ wallet });
    const result = await wallet.net.settle(fixture.api.walletState());
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { ok: false, error: "Your wallet balance is unavailable." });
    assert.equal(fixture.calls.balances, 0); assert.equal(fixture.calls.submissions, 0);
    assert.equal(wallet.calls.mints, 0); assert.equal(wallet.calls.upserts, 0);
  }
});

// ── Home's USDC (USDC migration PR-12) ────────────────────────────────────────────────────────────────────────────
const PREVIEW_OWNER = { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "verified-owner" };
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

test("off: a wallet with no USDC (no line, or a line at zero) gets the exact DTO as before, from one Horizon read", async () => {
  for (const usdc of [null, { balance: "0.0000000" }]) for (const env of [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "nonsense" }] as Record<string, string>[]) {
    const wallet = walletFixture({ responses: [trustlined(saved.publicKey(), usdc, "10000.0000000")] });
    const fixture = walletStateFixture({ wallet, env });
    assert.deepEqual(json(await fixture.api.walletState()),
      { address: saved.publicKey(), pesos: 65000, pesoLabel: "₱65000", nativeStroops: "100000000000" });
    assert.equal(wallet.net.calls.length, 1, "no request beyond the readiness read");
    assert.equal(fixture.calls.fees, 0, "no ledger read on the off path");
  }
});

test("[C10] off: a wallet that holds USDC gets usdcUnits from the same Horizon read, and nothing that makes it USDC-first", async () => {
  for (const env of [{}, { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "someone-else" }] as Record<string, string>[]) {
    const wallet = walletFixture({ responses: [trustlined(saved.publicKey(), { balance: "100.0000000" })] });
    const fixture = walletStateFixture({ wallet, env });
    const result = json(await fixture.api.walletState());
    assert.equal(result.usdcUnits, "1000000000"); assert.equal(result.nativeStroops, "1000000000");
    assert.equal("asset" in result, false); assert.equal("xlmAvailableStroops" in result, false);
    assert.equal(wallet.net.calls.length, 1); assert.equal(fixture.calls.fees, 0);
  }
  // A sub-cent holding still counts as held; a line Circle has not authorized has nothing spendable to show.
  const dust = walletFixture({ responses: [trustlined(saved.publicKey(), { balance: "0.0000001" })] });
  assert.equal(json(await walletStateFixture({ wallet: dust }).api.walletState()).usdcUnits, "1");
  const frozen = walletFixture({ responses: [trustlined(saved.publicKey(), { balance: "5.0000000", is_authorized: false })] });
  assert.equal("usdcUnits" in json(await walletStateFixture({ wallet: frozen }).api.walletState()), false);
});

test("a USDC user (preview owner, or anyone in default) gets USDC first and the XLM available for network fees", async () => {
  for (const options of [{ env: PREVIEW_OWNER }, { env: { SALAPI_USDC_ROLLOUT: "default" } }, { harnessPhase: "default" as const }]) {
    const wallet = walletFixture({ responses: [trustlined(saved.publicKey(), { balance: "100.0000000" }, "10000.0000000")] });
    const fixture = walletStateFixture({ wallet, ...options });
    const result = json(await fixture.api.walletState());
    assert.equal(result.asset, "USDC"); assert.equal(result.usdcUnits, "1000000000");
    // 10,000 XLM less the reserve: (2 + 1 trustline subentry) × 0.5 XLM.
    assert.equal(result.xlmAvailableStroops, "99985000000");
    assert.equal(result.nativeStroops, "100000000000");
    assert.equal(wallet.net.calls.length, 1); assert.equal(fixture.calls.fees, 1, "one ledger read, only for a USDC user");
  }
  // No line yet (before the grant): USDC first at zero. An unreadable ledger leaves the XLM figure out, never a guess.
  const fresh = walletFixture({ responses: [trustlined(saved.publicKey(), null)] });
  const result = json(await walletStateFixture({ wallet: fresh, env: PREVIEW_OWNER, fees: "fail" }).api.walletState());
  assert.equal(result.asset, "USDC"); assert.equal(result.usdcUnits, "0"); assert.equal("xlmAvailableStroops" in result, false);
  // A USDC line Horizon reports malformed is left out (Home shows the balance as unavailable), not read as zero.
  const broken = walletFixture({ responses: [trustlined(saved.publicKey(), { balance: "not-a-number" })] });
  const unreadable = json(await walletStateFixture({ wallet: broken, env: PREVIEW_OWNER }).api.walletState());
  assert.equal(unreadable.asset, "USDC"); assert.equal("usdcUnits" in unreadable, false);
  const offBroken = walletFixture({ responses: [trustlined(saved.publicKey(), { balance: "not-a-number" })] });
  assert.deepEqual(Object.keys(json(await walletStateFixture({ wallet: offBroken }).api.walletState())).sort(), ["address", "nativeStroops", "pesoLabel", "pesos"]);
});

test("[C25] a guest on the demo signer never gets a USDC field, in any phase, whatever the demo account holds", async () => {
  for (const options of [{}, { env: { SALAPI_USDC_ROLLOUT: "default" } }, { env: PREVIEW_OWNER }, { harnessPhase: "default" as const }]) {
    const wallet = walletFixture({ user: null, demoPublicKey: saved.publicKey(), responses: [trustlined(saved.publicKey(), { balance: "250.0000000" })] });
    const fixture = walletStateFixture({ wallet, ...options });
    const result = json(await fixture.api.walletState());
    assert.deepEqual(Object.keys(result).sort(), ["address", "nativeStroops", "pesoLabel", "pesos"]);
    assert.equal(fixture.calls.fees, 0); assert.equal(wallet.calls.mints, 0); assert.equal(wallet.calls.upserts, 0);
  }
});

test("[C25] Home's one wallet action flags the 100 Testnet USDC sign-in offer only while the phase is not off", async () => {
  const run = async (phase: "off" | "preview" | "default" | Error) => {
    const calls = { wallet: 0, handle: 0, phase: 0 };
    const api = load<{ homeWalletOverview(): Promise<Record<string, unknown>> }>("../app/home-read-actions.ts", {
      "./actions": { walletState: async () => { calls.wallet++; return { ok: false, error: "Your wallet balance is unavailable." }; },
        myHandle: async () => { calls.handle++; return null; } },
      "@/lib/server/homeUsdcBalance": { viewerUsdcPhase: async () => { calls.phase++; if (phase instanceof Error) throw phase; return phase; } },
    });
    return { result: json(await api.homeWalletOverview()), calls };
  };
  const off = await run("off");
  // Off: the exact answer Home had before PR-12, from the same two reads.
  assert.deepEqual(off.result, { wallet: { ok: false, error: "Your wallet balance is unavailable." }, handle: null });
  assert.deepEqual(off.calls, { wallet: 1, handle: 1, phase: 1 });
  for (const phase of ["preview", "default"] as const) assert.equal((await run(phase)).result.usdcSignInGrant, true);
  assert.equal("usdcSignInGrant" in (await run(new Error("Isolated cookie failure"))).result, false);
});
