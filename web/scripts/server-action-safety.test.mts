import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as revampMoney from "../lib/i18n/revamp-money.ts";
import * as money from "../lib/money.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as recipientReview from "../lib/recipient-review.ts";
import * as feePolicy from "../lib/arisan-funding-fees.ts";
import { CURRENCY, formatLocalAmount, pesoFromLocal } from "../lib/ui/currency.ts";
import * as stroops from "../lib/format-stroops.ts";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { arisanRoomPage } from "../lib/arisan-list.ts";
import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { walletUiModules } from "./wallet-ui-test-stubs.mts";
import * as spendCheck from "../lib/spend-check.ts";
import * as stellarResultCodes from "../lib/stellar-result-codes.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import * as sendAsset from "../lib/send-asset.ts";
import { confirmationIntentDigest } from "../lib/confirmation-intent.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";
import { localAmountStub } from "./local-amount-stubs.mts";

type Result = { ok: boolean; error?: string; hash?: string; pending?: boolean; value?: unknown; amountStroops?: string; recipient?: string; feeStroops?: string; link?: string; notificationSaved?: boolean; code?: string; reason?: string; spendableStroops?: string | null; reserveStroops?: string | null; limitStroops?: string | null; asset?: string; amountUnits?: string; availableUnits?: string; intentId?: string; tipId?: string | null; routed?: boolean };
type Signer = { publicKey: string; secret: string; demo: boolean };
type Row = { public_key: string; secret_cipher?: string; custody?: string; signer_public_key?: string };
type Read = { data: Row | null; error?: object | null };
const hash = "a".repeat(64);
const otherHash = "b".repeat(64);
const unresolvedKey = "salapi:testnet:unresolved-send:v1";
const arisanSender = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 35)).publicKey();
const reviewedArisan = { code: "234567", roomId: 1, memberTarget: 3, shareStroops: "10000000", depositStroops: "30000000", viewer: arisanSender };

function compile(path: string, jsx = false) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
  }).outputText;
}
function moduleFrom<T>(code: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const sandboxModule = { exports: {} as T };
  runInNewContext(code, { module: sandboxModule, exports: sandboxModule.exports, process: { env: {} }, Buffer, console,
    setTimeout: (fn: () => void) => { fn(); return 1; },
    fetch: () => { throw new Error("No external request is authorized"); },
    require: (name: string) => {
      if (name === "@/components/AvailableWalletBalance") return { default: () => null };
      if (instantTapStub(name, key => dependencies[key])) return instantTapStub(name, key => dependencies[key]); if (!(name in dependencies)) throw new Error(`Unstubbed dependency: ${name}`);
      return dependencies[name];
    }, ...globals });
  return sandboxModule.exports;
}
const walletCode = compile("../lib/server/userWallet.ts");
const stellarCode = compile("../lib/server/stellar.ts");
const actionsCode = compile("../app/actions.ts");
const rolloutCode = compile("../lib/server/usdcRollout.ts");
const usdcSendCode = compile("../lib/server/usdcSend.ts");
const sendCode = compile("../components/screens/SendScreen.tsx", true);

function walletSetup(options: { reads?: Read[]; readThrows?: Error; saveError?: boolean; configured?: boolean; admin?: boolean; signedIn?: boolean; user?: unknown; preview?: boolean; authError?: Error; authThrows?: boolean; clientThrows?: Error } = {}) {
  const reads = [...(options.reads ?? [{ data: { public_key: "saved-public", secret_cipher: "saved-secret" } }])];
  const calls = { reads: 0, mints: 0, upserts: 0, funding: 0, demo: 0, auth: 0, decrypts: 0, keyLoads: 0, readiness: [] as string[], columns: [] as string[], owners: [] as unknown[] };
  const keys: Record<string, string> = { "saved-secret": "saved-public", "new-secret": "new-public", "winner-secret": "winner-public" };
  const admin = { from: (table: string) => {
    assert.equal(table, "wallets");
    return {
      select: (columns: string) => {
        calls.columns.push(columns);
        return { eq: (column: string, owner: unknown) => {
          assert.equal(column, "user_id"); calls.owners.push(owner);
          return { maybeSingle: async () => {
            calls.reads++;
            if (options.readThrows) throw options.readThrows;
            return reads.shift() ?? { data: null };
          } };
        } };
      },
      upsert: async () => { calls.upserts++; return { error: options.saveError ? { message: "Isolated persistence failure" } : null }; },
    };
  } };
  const api = moduleFrom<{ getSigner(): Promise<Signer>; prepareAuthenticatedWallet(): Promise<Signer>; getAuthenticatedSigner(expectedOwnerId?: string): Promise<Signer>; currentArisanPublicKey(): Promise<string | null>;
    getConfirmSigning(intent: { ownerId: string; walletAddress: string; userSignature?: string | null; userSigner?: string | null }): Promise<{ publicKey: string; signing: unknown }> }>(walletCode, {
    "@stellar/stellar-sdk": { StrKey: { isValidEd25519PublicKey: (value: string) => /^G[A-Z2-7]{55}$/.test(value) }, Keypair: {
      random: () => { calls.mints++; return { publicKey: () => "new-public", secret: () => "new-secret" }; },
      fromSecret: (secret: string) => { calls.keyLoads++; return { publicKey: () => keys[secret] ?? "mismatch-public" }; },
    } },
    "@supabase/supabase-js": { isAuthSessionMissingError },
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/stellar": { FRIENDBOT: "https://isolated.invalid", demoPublic: () => { calls.demo++; return "demo-public"; } },
    // Network semantics are exercised with the actual helper in readiness tests.
    // This existing identity suite treats saved/winner fixtures as active.
    "@/lib/server/walletReadiness": { ensureTestnetAccount: async (address: string) => {
      calls.readiness.push(address); if (address === "new-public") calls.funding++; return 1n;
    } },
    "@/lib/supabase/env": { supabaseConfigured: () => options.configured ?? true, supabaseAdminConfigured: () => options.admin ?? true },
    "@/lib/supabase/server": { createSupabaseServer: async () => {
      if (options.clientThrows) throw options.clientThrows;
      return { auth: { getUser: async () => {
      calls.auth++; if (options.authThrows) throw options.authError ?? new Error("Isolated authentication outage");
      return { data: { user: Object.hasOwn(options, "user") ? options.user : (options.signedIn ?? true) ? { id: "isolated-user" } : null }, error: options.authError ?? null };
    } } }; } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/server/walletCrypto": { encryptSecret: (secret: string) => secret, decryptSecret: (cipher: string) => { calls.decrypts++; return cipher; } },
  }, { fetch: async () => { calls.funding++; return { ok: true }; } });
  return { api, calls };
}

test("an anonymous Auth session gets no wallet: nothing is read, minted, funded or lent from the demo signer", async () => {
  const { api, calls } = walletSetup({ user: { id: "isolated-user", is_anonymous: true } });
  await assert.rejects(api.getSigner(), /Sign in/);
  await assert.rejects(api.prepareAuthenticatedWallet(), /Sign in/);
  assert.equal(calls.reads, 0); assert.equal(calls.mints, 0); assert.equal(calls.funding, 0); assert.equal(calls.upserts, 0); assert.equal(calls.demo, 0);
});
test("an existing canonical wallet is identity-checked without minting or funding", async () => {
  const { api, calls } = walletSetup();
  assert.equal((await api.getSigner()).publicKey, "saved-public");
  assert.equal(calls.mints, 0); assert.equal(calls.funding, 0); assert.equal(calls.upserts, 0);
  assert.deepEqual(calls.readiness, ["saved-public"]);
});
test("auth response errors or outages cannot downgrade signing to the shared demo wallet", async () => {
  for (const options of [{ authThrows: true }, { authError: new Error("Isolated unavailable auth"), signedIn: false }]) {
    const { api, calls } = walletSetup(options);
    await assert.rejects(api.getSigner(), /Authentication is unavailable/);
    assert.equal(calls.demo, 0); assert.equal(calls.reads, 0); assert.equal(calls.mints, 0); assert.equal(calls.funding, 0);
  }
});
test("known anonymous sessions and unconfigured auth preserve intentional shared-demo signing", async () => {
  for (const options of [{ authError: new AuthSessionMissingError(), signedIn: false }, { authError: new AuthSessionMissingError(), authThrows: true }, { signedIn: false }, { configured: false }]) {
    const { api, calls } = walletSetup(options);
    assert.equal((await api.getSigner()).demo, true); assert.equal(calls.demo, 1); assert.equal(calls.reads, 0); assert.equal(calls.mints, 0);
  }
});
test("signed-in users cannot fall back to shared demo when wallet custody is unconfigured", async () => {
  const { api, calls } = walletSetup({ admin: false });
  await assert.rejects(api.getSigner(), /Wallet service is unavailable/); assert.equal(calls.demo, 0); assert.equal(calls.mints, 0);
});
test("custody signing can require the same authenticated owner that approved an intent", async () => {
  const { api, calls } = walletSetup({ user: { id: "00000000-0000-4000-8000-000000000001", is_anonymous: false } });
  await assert.rejects(api.getAuthenticatedSigner("different-owner"), /authenticated account changed/);
  assert.equal(calls.auth, 1); assert.equal(calls.reads, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.keyLoads, 0);
});
test("a passkey wallet reads as before, but no server path can use its key; Confirm takes only its owner's signature", async () => {
  const G = "G" + "A".repeat(55), K = "G" + "B".repeat(55), owner = "00000000-0000-4000-8000-000000000001";
  const row = { data: { public_key: G, secret_cipher: "saved-secret", custody: "turnkey", signer_public_key: K } };
  const user = { id: owner, is_anonymous: false };
  // Balances and Home: the address reads as before; its key is never decrypted, and touching it refuses.
  const read = walletSetup({ user, reads: [row] });
  const signer = await read.api.getSigner();
  assert.equal(signer.publicKey, G); assert.equal(signer.demo, false);
  assert.throws(() => signer.secret, /isn't available for passkey wallets yet/);
  assert.equal(read.calls.decrypts, 0); assert.equal(read.calls.keyLoads, 0); assert.equal(read.calls.mints, 0);
  // Every server signer path refuses.
  const privileged = walletSetup({ user, reads: [row] });
  await assert.rejects(privileged.api.getAuthenticatedSigner(owner), /isn't available for passkey wallets yet/);
  assert.equal(privileged.calls.decrypts, 0);
  // Confirm: without the passkey's signature on the review there is nothing to sign with; another key's is refused.
  for (const intent of [{ userSignature: null, userSigner: null }, { userSignature: "c2ln", userSigner: G }, { userSignature: "c2ln", userSigner: "G" + "C".repeat(55) }]) {
    const confirm = walletSetup({ user, reads: [row] });
    await assert.rejects(confirm.api.getConfirmSigning({ ownerId: owner, walletAddress: G, ...intent }), /Approve this with your passkey first/);
    assert.equal(confirm.calls.decrypts, 0);
  }
  const confirm = walletSetup({ user, reads: [row] });
  assert.deepEqual(plainObject(await confirm.api.getConfirmSigning({ ownerId: owner, walletAddress: G, userSignature: "c2ln", userSigner: K })),
    { publicKey: G, signing: { account: G, signer: K, signature: "c2ln" } });
  assert.equal(confirm.calls.decrypts, 0);
  // A server wallet still confirms with its own key, as before.
  const server = walletSetup({ user, reads: [{ data: { public_key: "saved-public", secret_cipher: "saved-secret", custody: "server" } }] });
  assert.deepEqual(plainObject(await server.api.getConfirmSigning({ ownerId: owner, walletAddress: "saved-public" })), { publicKey: "saved-public", signing: "saved-secret" });
  // Another account's review is refused before any wallet read.
  const other = walletSetup({ user, reads: [row] });
  await assert.rejects(other.api.getConfirmSigning({ ownerId: "someone-else", walletAddress: G }), /authenticated account changed/);
  assert.equal(other.calls.reads, 0);
  // So is a review made for another wallet than the account's saved one, whoever would sign: no key is opened for it.
  for (const saved of [row, { data: { public_key: "saved-public", secret_cipher: "saved-secret", custody: "server" } }]) {
    const moved = walletSetup({ user, reads: [saved] });
    await assert.rejects(moved.api.getConfirmSigning({ ownerId: owner, walletAddress: "G" + "D".repeat(55), userSignature: "c2ln", userSigner: K }), /saved wallet is unavailable/);
    assert.equal(moved.calls.decrypts, 0);
  }
});
const plainObject = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

test("wallet read errors fail before mint, persistence or faucet access", async () => {
  const { api, calls } = walletSetup({ reads: [{ data: null, error: { message: "Isolated read failure" } }] });
  await assert.rejects(api.getSigner(), /could not be loaded/);
  assert.equal(calls.mints, 0); assert.equal(calls.upserts, 0); assert.equal(calls.funding, 0);
});
test("wallet upsert errors never return or fund an orphan signer", async () => {
  const { api, calls } = walletSetup({ reads: [{ data: null }], saveError: true });
  await assert.rejects(api.getSigner(), /could not be saved/);
  assert.equal(calls.reads, 1); assert.equal(calls.mints, 1); assert.equal(calls.upserts, 1); assert.equal(calls.funding, 0);
});
test("missing or failed canonical rereads cannot return a transient new key", async () => {
  for (const reread of [{ data: null }, { data: null, error: { message: "Isolated reread failure" } }]) {
    const { api, calls } = walletSetup({ reads: [{ data: null }, reread] });
    await assert.rejects(api.getSigner(), /could not be confirmed/);
    assert.equal(calls.reads, 2); assert.equal(calls.funding, 0);
  }
});
test("canonical key mismatches fail closed both on load and after first-use persistence", async () => {
  const mismatch = { data: { public_key: "someone-else", secret_cipher: "saved-secret" } };
  for (const reads of [[mismatch], [{ data: null }, mismatch]]) {
    const { api, calls } = walletSetup({ reads });
    await assert.rejects(api.getSigner(), /identity mismatch/); assert.equal(calls.funding, 0);
  }
});
test("first-use race losers return the canonical winner without funding discarded keys", async () => {
  const { api, calls } = walletSetup({ reads: [{ data: null }, { data: { public_key: "winner-public", secret_cipher: "winner-secret" } }] });
  assert.equal((await api.getSigner()).publicKey, "winner-public"); assert.equal(calls.funding, 0);
  assert.deepEqual(calls.readiness, ["winner-public"]);
});
test("a first-use winner is funded only after its canonical persisted identity is confirmed", async () => {
  const { api, calls } = walletSetup({ reads: [{ data: null }, { data: { public_key: "new-public", secret_cipher: "new-secret" } }] });
  assert.equal((await api.getSigner()).publicKey, "new-public"); assert.equal(calls.reads, 2); assert.equal(calls.funding, 1);
});
test("Arisan readonly demo fallback exists for unconfigured auth, never signed-in missing wallets", async () => {
  const demo = walletSetup({ configured: false, admin: false });
  assert.equal(await demo.api.currentArisanPublicKey(), "demo-public"); assert.equal(demo.calls.auth, 0);
  for (const options of [{ reads: [{ data: null }] }, { admin: false }, { preview: true }]) {
    const current = walletSetup(options);
    assert.equal(await current.api.currentArisanPublicKey(), null);
    assert.equal(current.calls.demo, 0); assert.equal(current.calls.mints, 0); assert.equal(current.calls.funding, 0);
  }
});

test("Arisan guests use the shared public identity only after confirmed missing sessions", async () => {
  for (const options of [
    { signedIn: false, admin: false },
    { signedIn: false, authError: new AuthSessionMissingError() },
    { authThrows: true, authError: new AuthSessionMissingError() },
  ]) {
    const { api, calls } = walletSetup(options);
    assert.equal(await api.currentArisanPublicKey(), "demo-public");
    assert.equal(calls.auth, 1); assert.equal(calls.demo, 1); assert.equal(calls.reads, 0);
    assert.equal(calls.mints, 0); assert.equal(calls.upserts, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.keyLoads, 0); assert.equal(calls.funding, 0);
  }
});

test("Arisan auth outages and non-session errors never borrow the guest identity", async () => {
  for (const options of [
    { authThrows: true },
    { signedIn: false, authError: new Error("Isolated auth unavailable") },
    { authError: new Error("Isolated invalid token") },
    { authError: new AuthSessionMissingError() },
  ]) {
    const { api, calls } = walletSetup(options);
    assert.equal(await api.currentArisanPublicKey(), null);
    assert.equal(calls.auth, 1); assert.equal(calls.demo, 0); assert.equal(calls.reads, 0);
    assert.equal(calls.mints, 0); assert.equal(calls.upserts, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.funding, 0);
  }
});

test("signed-in Arisan identity reads only the authenticated owner's canonical public column", async () => {
  const { api, calls } = walletSetup({ reads: [{ data: { public_key: "isolated-canonical-public" } }] });
  assert.equal(await api.currentArisanPublicKey(), "isolated-canonical-public");
  assert.equal(calls.auth, 1); assert.equal(calls.reads, 1);
  assert.deepEqual(calls.columns, ["public_key"]); assert.deepEqual(calls.owners, ["isolated-user"]);
  assert.equal(calls.demo, 0); assert.equal(calls.mints, 0); assert.equal(calls.upserts, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.keyLoads, 0); assert.equal(calls.funding, 0);
});

test("signed-in Arisan wallet failures, including session-shaped DB errors, cannot fall back", async () => {
  for (const options of [
    { reads: [{ data: null }] },
    { reads: [{ data: { public_key: "isolated-stale-public" }, error: { message: "Isolated DB failure" } }] },
    { reads: [{ data: { public_key: "" } }] },
    { readThrows: new Error("Isolated DB unavailable") },
    { readThrows: new AuthSessionMissingError() },
    { admin: false },
  ]) {
    const { api, calls } = walletSetup(options);
    assert.equal(await api.currentArisanPublicKey(), null);
    assert.equal(calls.auth, 1); assert.equal(calls.demo, 0); assert.equal(calls.mints, 0);
    assert.equal(calls.upserts, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.keyLoads, 0); assert.equal(calls.funding, 0);
  }
});

test("preview and malformed auth payloads cannot resolve or provision an Arisan identity", async () => {
  for (const options of [{ preview: true, configured: false }, { user: undefined }, { user: {} }, { user: { id: "" } }, { user: { id: 123 } }, { clientThrows: new AuthSessionMissingError() }]) {
    const { api, calls } = walletSetup(options);
    assert.equal(await api.currentArisanPublicKey(), null);
    assert.equal(calls.demo, 0); assert.equal(calls.reads, 0); assert.equal(calls.mints, 0); assert.equal(calls.upserts, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.funding, 0);
    assert.equal(calls.auth, options.preview || options.clientThrows ? 0 : 1);
  }
});

function stellarSetup(options: { status?: "SUCCESS" | "FAILED" | "NOT_FOUND"; statuses?: string[]; sendStatuses?: string[]; onRead?: () => void; sendError?: boolean; pollError?: boolean; prepareError?: boolean; rejected?: boolean; preview?: boolean; networkPassphrase?: string; preparedFee?: string; preparedMaxTime?: string } = {},
  globals: Record<string, unknown> = {}) {
  const calls = { builds: 0, signs: 0, sends: 0, reads: 0, parses: 0, sent: [] as unknown[] };
  class Server {
    async getNetwork() { return { passphrase: options.networkPassphrase ?? "isolated-network" }; }
    async getAccount() { return {}; }
    async prepareTransaction(value: unknown) { if (options.prepareError) throw new Error("Isolated prepare failure"); return value; }
    async sendTransaction(transaction: unknown) {
      calls.sends++; calls.sent.push(transaction); if (options.sendError) throw new Error("Isolated lost submission response");
      return { hash, status: options.sendStatuses?.shift() ?? (options.rejected ? "ERROR" : "PENDING"), errorResult: "Isolated rejection" };
    }
    async getTransaction() {
      calls.reads++; options.onRead?.(); if (options.pollError) throw new Error("Isolated read failure");
      return { status: options.statuses?.shift() ?? options.status ?? "NOT_FOUND", resultXdr: { toXdr: () => "isolated-result" }, returnValue: 7 };
    }
  }
  const signed = () => ({ fee: "100", sign: () => { calls.signs++; }, hash: () => Buffer.from(hash, "hex") });
  class PreparedTransaction {
    source = "isolated-public";
    fee = options.preparedFee ?? "100";
    timeBounds = { minTime: "0", maxTime: options.preparedMaxTime ?? "9999999999" };
    operations = [{ type: "invokeHostFunction", source: undefined, func: {
      type: "hostFunctionTypeInvokeContract",
      invokeContract: { contractAddress: "contract-address-xdr", functionName: { toString: () => "transfer" },
        args: [{ toXdr: () => "expected-arg" }] },
    } }];
    sign() { calls.signs++; }
    hash() { return Buffer.from(hash, "hex"); }
  }
  class Builder {
    constructor() { calls.builds++; }
    addOperation() { return this; } setTimeout() { return this; } build() { return signed(); }
    static buildFeeBumpTransaction() { return signed(); }
    static fromXDR(value: string) { calls.parses++; if (value !== "prepared-xdr") throw new Error("Invalid XDR"); return new PreparedTransaction(); }
  }
  class Contract { call() { return {}; } }
  const api = moduleFrom<{ invoke(...args: unknown[]): Promise<Result>; invokeAs(...args: unknown[]): Promise<Result>; invokeSponsored(...args: unknown[]): Promise<Result>; submittedTransactionStatus(value: unknown): Promise<Result>; submitPreparedContractCallAs(...args: unknown[]): Promise<Result> }>(stellarCode, {
    "@stellar/stellar-sdk": { rpc: { Server }, StrKey, Keypair: { fromSecret: () => ({ publicKey: () => "isolated-public" }) },
      Contract, TransactionBuilder: Builder, Transaction: PreparedTransaction,
      Address: { fromScAddress: () => ({ toString: () => "contract-address-xdr" }) },
      Networks: { TESTNET: "isolated-network" }, BASE_FEE: "100", scValToNative: (value: unknown) => value },
    "@/lib/money": money, "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/stellar-result-codes": stellarResultCodes, "@/lib/arisan-funding-fees": feePolicy,
    "@/lib/disaster-v4-contract": { disasterV4ContractId: () => null },
    "@/lib/usdc": {
      STELLAR_TESTNET_USDC: { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" },
      USDC_TESTNET_SAC: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      usdcToUnitsExact: () => null,
      usdcUnitsToAmount() { throw Error("Unexpected USDC amount conversion"); },
    },
    "@/lib/server/walletReadiness": { getTestnetNativeBalance: async () => { throw Error("Unexpected balance access in isolated submission tests"); } },
  }, { process: { env: { SALAPI_DEMO_SECRET: "isolated-demo-secret", SALAPI_SPONSOR_SECRET: "isolated-sponsor-secret" } }, ...globals });
  return { api, calls };
}
const submitMethods = ["invoke", "invokeAs", "invokeSponsored"] as const;
function argsFor(method: typeof submitMethods[number]) { return method === "invoke" ? ["isolated-contract", "transfer"] : ["isolated-secret", "isolated-contract", "transfer"]; }

test("all three signing paths retain their envelope hash on timeout without claiming failure or success", async () => {
  for (const method of submitMethods) {
    const { api, calls } = stellarSetup(); const result = await api[method](...argsFor(method));
    assert.equal(result.ok, false); assert.equal(result.pending, true); assert.equal(result.hash, hash);
    // A clock that does not move ends at the read ceiling (100 reads after the first); a real one at 30 s (next test).
    assert.match(result.error!, /Do not resubmit/); assert.equal(calls.sends, 1); assert.equal(calls.reads, 101);
  }
});
test("Confirm reads the status every 300 ms, and for at most 30 s after the send", async () => {
  let clock = Date.now(); const pauses: number[] = [];
  const globals = { Date: { now: () => clock }, setTimeout: (fn: () => void, ms: number) => { pauses.push(ms); clock += ms; fn(); return 1; } };
  // Confirmed on the second read: one 300 ms pause, where the earlier loop waited a full second.
  const quick = stellarSetup({ statuses: ["NOT_FOUND", "SUCCESS"] }, globals);
  assert.equal((await quick.api.invokeAs(...argsFor("invokeAs"))).ok, true);
  assert.equal(quick.calls.reads, 2); assert.deepEqual(pauses, [300]);
  // Never found, each read taking 300 ms: 50 pauses fit in 30 s, then the same hash stays pending.
  pauses.length = 0; const start = clock;
  const slow = stellarSetup({ onRead: () => { clock += 300; } }, globals);
  const result = await slow.api.invokeAs(...argsFor("invokeAs"));
  assert.equal(result.pending, true); assert.equal(result.hash, hash); assert.match(result.error!, /Do not resubmit/);
  assert.equal(slow.calls.sends, 1); assert.equal(slow.calls.reads, 51);
  assert.ok(pauses.every(ms => ms === 300)); assert.ok(clock - start >= 30_000 && clock - start < 31_000);
});
test("TRY_AGAIN_LATER offers the same signed envelope again, 1 s apart, at most 3 times, and never signs a new one", async () => {
  const normal = stellarSetup({ status: "SUCCESS" }); await normal.api.invokeAs(...argsFor("invokeAs"));
  const pauses: number[] = [];
  const later = stellarSetup({ sendStatuses: ["TRY_AGAIN_LATER", "PENDING"], status: "SUCCESS" },
    { setTimeout: (fn: () => void, ms: number) => { pauses.push(ms); fn(); return 1; } });
  assert.equal((await later.api.invokeAs(...argsFor("invokeAs"))).ok, true);
  assert.equal(later.calls.sends, 2); assert.equal(later.calls.signs, normal.calls.signs); assert.deepEqual(pauses, [1000]);
  assert.ok(later.calls.sent.every(sent => sent === later.calls.sent[0]), "the identical envelope object, so the identical hash");
  // Still not taken after 3 more offers: pending on the known hash, no status read, nothing re-signed.
  const never = stellarSetup({ sendStatuses: ["TRY_AGAIN_LATER", "TRY_AGAIN_LATER", "TRY_AGAIN_LATER", "TRY_AGAIN_LATER", "PENDING"], status: "SUCCESS" });
  const result = await never.api.invokeAs(...argsFor("invokeAs"));
  assert.equal(result.ok, false); assert.equal(result.pending, true); assert.equal(result.hash, hash); assert.match(result.error!, /Do not resubmit/);
  assert.equal(never.calls.sends, 4); assert.equal(never.calls.reads, 0); assert.equal(never.calls.signs, normal.calls.signs);
  assert.ok(never.calls.sent.every(sent => sent === never.calls.sent[0]));
});
test("submission-response and polling failures preserve known signed identity", async () => {
  for (const options of [{ sendError: true }, { pollError: true }]) {
    const { api, calls } = stellarSetup(options); const result = await api.invokeAs(...argsFor("invokeAs"));
    assert.equal(result.pending, true); assert.equal(result.hash, hash); assert.equal(calls.sends, 1);
  }
});
test("pre-submit rejection, network rejection and confirmed failure are not mislabeled unknown", async () => {
  for (const options of [{ prepareError: true }, { rejected: true }, { status: "FAILED" as const }]) {
    const { api } = stellarSetup(options); const result = await api.invokeAs(...argsFor("invokeAs"));
    assert.equal(result.ok, false); assert.notEqual(result.pending, true);
  }
});
test("readonly reconciliation resolves SUCCESS/FAILED, retains UNKNOWN, and never submits", async () => {
  for (const status of ["SUCCESS", "FAILED", "NOT_FOUND"] as const) {
    const { api, calls } = stellarSetup({ status }); const result = await api.submittedTransactionStatus(hash);
    assert.equal(result.ok, status === "SUCCESS"); assert.equal(result.pending === true, status === "NOT_FOUND");
    assert.equal(result.hash, hash); assert.equal(calls.reads, 1); assert.equal(calls.sends, 0); assert.equal(calls.signs, 0); assert.equal(calls.builds, 0);
  }
});
test("reconciliation rejects malformed hashes and cannot poll real RPC in local preview", async () => {
  const invalid = stellarSetup();
  for (const value of ["", "x".repeat(64), "A".repeat(64), "a".repeat(63), null, 7]) assert.equal((await invalid.api.submittedTransactionStatus(value)).ok, false);
  assert.equal(invalid.calls.reads, 0);
  const local = stellarSetup({ preview: true }); assert.equal((await local.api.submittedTransactionStatus(hash)).ok, false); assert.equal(local.calls.reads, 0);
});

test("prepared signing rechecks Testnet, exact call arguments, expiry and reviewed fee", async () => {
  const expected = { source: "isolated-public", contractId: "contract-address-xdr", method: "transfer",
    args: [{ toXdr: () => "expected-arg" }], feeStroops: "100" };
  const valid = stellarSetup({ status: "SUCCESS" });
  const result = await valid.api.submitPreparedContractCallAs("isolated-secret", "prepared-xdr", expected);
  assert.equal(result.ok, true); assert.equal(valid.calls.parses, 1); assert.equal(valid.calls.signs, 1); assert.equal(valid.calls.sends, 1);
  assert.equal(valid.calls.builds, 0);

  for (const [options, action] of [
    [{ preparedFee: "100" }, { ...expected, feeStroops: "101" }],
    [{}, { ...expected, args: [{ toXdr: () => "altered-arg" }] }],
    [{ preparedMaxTime: "1" }, expected],
    [{ networkPassphrase: "isolated-mainnet" }, expected],
  ] as const) {
    const rejected = stellarSetup(options);
    assert.equal((await rejected.api.submitPreparedContractCallAs("isolated-secret", "prepared-xdr", action)).ok, false);
    assert.equal(rejected.calls.signs, 0); assert.equal(rejected.calls.sends, 0);
  }
});

type UsdcLine = { trustline: boolean; authorized: boolean; availableUnits: string };
type RecipientLine = { trustline: boolean; authorized: boolean; headroomUnits?: string } | null | "unavailable";
/** The tip router's pinned id (CONTRACTS.tipRouterUsdc). */
const TIP_ROUTER = "CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2";
function actionsSetup(options: { authenticatedSignerFails?: boolean; result?: Result; preview?: boolean; reveal?: boolean; viewer?: string | null; viewerResolver?: () => Promise<string | null>; members?: string[]; roomByCode?: number; recipient?: string; signerPublicKey?: string; availableStroops?: string; nativeStroops?: string; spendingSequence?: string[]; spendingUnavailable?: boolean; prototypeToken?: string; v42Contract?: string | null; demoSigner?: boolean; supabase?: boolean;
  /** The USDC rollout switch's environment, read live by the real lib/server/usdcRollout.ts (mutate it to flip). */
  rollout?: Record<string, string>;
  /** This wallet's USDC line on each balance read (null: the line could not be read, so the field is left out). */
  usdcSequence?: (UsdcLine | null)[];
  /** The recipient's USDC line on each Horizon read (null: 404, the account never existed). */
  recipientSequence?: RecipientLine[];
  /** Organizer tips: the row write fails (a missing table or a database error). */
  tipRecordFails?: boolean;
  /** D4: the Send receipt cannot be recorded (a database error), or its table is not there yet (before the migration). */
  receiptFails?: boolean; receiptTableMissing?: boolean;
  /** A Confirm that arrives again: the review was already consumed, and this is its saved receipt ("unavailable": the read fails). */
  consumeUsed?: boolean; ownReceipt?: { status: string; hash: string } | null | "unavailable";
  /** Whether closing the review finds it still open, and the used review with its expiry; "unavailable" is a store that cannot answer. */
  reviewOpen?: boolean | "unavailable"; usedReview?: { expiresAt: string; transactionXdr: string; landed?: boolean | null } | null | "unavailable";
  /** For a marker that names no review: whether one of this wallet's can still go out, and its newest unresolved receipt. */
  liveReview?: boolean | "unavailable"; latestReceipt?: { intent_id: string; transaction_hash?: string } | "unavailable" } = {}) {
  const calls = { signers: 0, sends: 0, status: 0, transferArgs: null as unknown[] | null, receipts: [] as unknown[][], holds: [] as unknown[],
    intentCreates: 0, intentConsumes: 0, prepared: 0, preparedSubmissions: 0,
    preparedXdr: null as string | null, preparedArgs: null as unknown[] | null, submittedArgs: null as unknown[] | null,
    invocations: [] as { contract: string; method: string; args: unknown[] }[], spendingReads: 0,
    usernameCache: [] as unknown[][], registryReads: 0, balanceReads: 0, recipientReads: 0, intentPayloads: [] as unknown[],
    tipRecords: [] as unknown[] };
  const confirmationId = "11111111-1111-4111-8111-111111111111";
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const confirmationWallet = { ownerId, address: arisanSender };
  let currentRecipient = options.recipient ?? Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  let savedIntent: Record<string, unknown> | null = null;
  const dependencies = {
    "@stellar/stellar-sdk": { StrKey },
    "@/lib/server/arisanAuthorization": { authenticatedArisanWallet: async () => ({ ok: true, publicKey: arisanSender }) },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/stellar": { CONTRACTS: { usernameRegistry: "registry", tokenXlmSac: "token", tokenUsdcSac: "usdc-token", tipRouterUsdc: TIP_ROUTER },
      prewarmSubmission: () => {}, // only starts reads: nothing is signed, written or sent
      FRIENDS: ["one", "two"].map(name => ({ label: name, pub: () => `friend-${name}`, secret: () => `isolated-${name}` })),
      paluwaganId: () => "isolated-paluwagan", smartSavingsId: () => "isolated-savings", arisanRoomsId: () => "isolated-arisan",
      arisanRoomsV42Id: () => options.v42Contract ?? null,
      sc: Object.fromEntries(["str", "addr", "i128", "u32", "u64", "sym", "unitVariant", "bytes", "bool"].map(name => [name, (v: unknown) => v])),
      readContract: async (_id: string, method: string) => {
        if (method === "resolve") { calls.registryReads++; return currentRecipient; }
        if (method === "prototype_rooms_version") return 2;
        if (method === "installment_contract_info") return { token: options.prototypeToken ?? "token", cadence_weekly: 604800, cadence_biweekly: 1209600, cadence_monthly: 2592000 };
        if (method === "prototype_room_settings") return { version: 1, time_zone: "UTC", editable: true };
        if (method === "get_room") return { host: arisanSender, name: "Isolated room", code: "234567", member_target: 3, share: 10000000n, cadence: "Weekly", first_kocok: Math.floor(Date.now() / 1000) + 720, join_deadline: Math.floor(Date.now() / 1000) + 600, status: "Open", member_count: 1, round: 0 };
        if (method === "get_members") return options.members ?? ["sender-public", arisanSender, "friend-one", "friend-two"];
        if (method === "members") return options.members ?? [arisanSender, "friend-one", "friend-two"];
        if (method === "recipient_of") return arisanSender;
        if (method === "has_committed") return options.reveal ?? false;
        if (["has_paid", "has_won", "has_revealed"].includes(method)) return false;
        if (method === "locked_of") return 0n;
        if (method === "room_by_code") return options.roomByCode ?? null;
        return 1;
      }, stroopsToPesos: (value: bigint) => Number(value) * 6.5 / 10000000, fmtPeso: (value: number) => String(value),
      txLink: (v: string) => `https://stellar.expert/explorer/testnet/tx/${v}`,
      invokeAs: async (_secret: string, contract: string, method: string, args: unknown[]) => {
        calls.sends++;
        calls.invocations.push({ contract, method, args });
        if (contract === "token" && method === "transfer") calls.transferArgs = args;
        return options.result ?? { ok: false, pending: true, hash, error: "Isolated unknown" };
      },
      prepareContractCallAs: async (source: string, contract: string, method: string, args: unknown[]) => {
        calls.prepared++;
        calls.preparedArgs = [source, contract, method, ...args];
        return { transactionXdr: "isolated-prepared-xdr", feeStroops: "100", maxTime: "9999999999" };
      },
      submitPreparedContractCallAs: async (_secret: string, transactionXdr: string, expected: Record<string, unknown>) => {
        calls.preparedSubmissions++;
        calls.preparedXdr = transactionXdr;
        calls.submittedArgs = [expected.source, expected.contractId, expected.method, ...(expected.args as unknown[] ?? [])];
        return options.result ?? { ok: false, pending: true, hash, error: "Isolated unknown" };
      },
      submittedTransactionStatus: async () => { calls.status++; return options.result ?? { ok: false, pending: true, hash, error: "Isolated unknown" }; } },
    "@/lib/server/userWallet": {
      getSigner: async () => { calls.signers++; return { publicKey: "sender-public", secret: "isolated-secret", demo: options.demoSigner ?? false }; },
      getAuthenticatedSigner: async (expectedOwnerId?: string) => { if (options.authenticatedSignerFails) throw Error("Sign in to use signer controls"); if (expectedOwnerId !== undefined) assert.equal(expectedOwnerId, ownerId); calls.signers++; return { publicKey: options.signerPublicKey ?? arisanSender, secret: "isolated-authenticated-secret", demo: false }; },
      // Confirm's signer for a consumed review: the server-held key here (a passkey wallet's signature is tested apart).
      getConfirmSigning: async (intent: { ownerId: string }) => { assert.equal(intent.ownerId, ownerId); calls.signers++; return { publicKey: options.signerPublicKey ?? arisanSender, signing: "isolated-authenticated-secret" }; },
      currentArisanPublicKey: options.viewerResolver ?? (async () => options.viewer === undefined ? "sender-public" : options.viewer),
    },
    "@/lib/server/walletUsernameCache": { cacheVerifiedWalletUsername: async (...args: unknown[]) => { calls.usernameCache.push(args); } },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => confirmationWallet,
      createConfirmationIntent: async (input: Record<string, unknown>) => {
        calls.intentCreates++;
        calls.intentPayloads.push(input.payload);
        savedIntent = { ...input, id: confirmationId, ownerId, walletAddress: arisanSender,
          expiresAt: "2099-01-01T00:00:00.000Z" };
        return savedIntent;
      },
      consumeConfirmationIntent: async (id: string, action: string) => {
        calls.intentConsumes++;
        if (options.consumeUsed) throw new Error("This confirmation expired or was already used. Review the action again.");
        if (id !== confirmationId || !savedIntent || savedIntent.action !== action) throw new Error("Invalid or unavailable confirmation");
        return savedIntent;
      },
      cancelConfirmationIntent: async () => { if (options.reviewOpen === "unavailable") throw Error("The confirmation service is unavailable."); return options.reviewOpen ?? true; },
      readConsumedConfirmationIntent: async () => { if (options.usedReview === "unavailable") throw Error("The confirmation service is unavailable."); return options.usedReview ?? null; },
      liveConfirmationIntent: async () => { if (options.liveReview === "unavailable") throw Error("The confirmation service is unavailable."); return options.liveReview ?? false; },
    },
    "@/lib/server/accountSpending": { readAccountSpending: async () => {
      calls.spendingReads++;
      if (options.spendingUnavailable) return { ok: false, ownerId, code: "unavailable" };
      // A later read (after a failed submit) may see a lower balance: the fee was charged.
      const available = options.spendingSequence?.[calls.spendingReads - 1] ?? options.availableStroops ?? "999999999999999999";
      return { ok: true, ownerId, balance: { availableStroops: available,
        nativeStroops: options.nativeStroops ?? available, reserveStroops: "10000000", liabilitiesStroops: "0" } }; },
      // One Horizon read with both assets (lib/server/accountSpending.ts); USDC Send reads it, the XLM flows never do.
      readAccountBalances: async () => {
        calls.balanceReads++;
        if (options.spendingUnavailable) return { ok: false, ownerId, code: "unavailable" };
        const available = options.availableStroops ?? "999999999999999999";
        const usdc = options.usdcSequence ? options.usdcSequence[Math.min(calls.balanceReads, options.usdcSequence.length) - 1]
          : { trustline: true, authorized: true, availableUnits: "1000000000000" };
        return { ok: true, ownerId, balance: { availableStroops: available, nativeStroops: options.nativeStroops ?? available,
          reserveStroops: "10000000", liabilitiesStroops: "0" }, ...(usdc ? { usdc } : {}) };
      } },
    "@/lib/usdc-spend-check": usdcSpend, "@/lib/send-asset": sendAsset,
    // The real Send-asset module over the real rollout switch; only Horizon and the session are stand-ins.
    "@/lib/server/usdcSend": moduleFrom(usdcSendCode, {
      "server-only": {},
      "@/lib/server/usdcRollout": moduleFrom(rolloutCode, { "server-only": {} }, { process: { env: options.rollout ?? {} } }),
      "@/lib/server/accountWallet": { readAccountWallet: async () => { throw Error("Send actions never read the page's viewer"); } },
      "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => { throw Error("Send actions never read the harness phase"); } },
      "@/lib/server/usdcWallet": {
        readTestnetAccount: async (address: string) => {
          calls.recipientReads++;
          assert.equal(address, currentRecipient);
          const sequence = options.recipientSequence ?? [{ trustline: true, authorized: true }];
          const line = sequence[Math.min(calls.recipientReads, sequence.length) - 1];
          if (line === "unavailable") throw Error("Stellar Testnet account lookup failed");
          return line === null ? null : { line };
        },
        testnetUsdcBalance: (account: { line: { trustline: boolean; authorized: boolean } }) => ({ ...account.line, balanceUnits: "0" }),
        // The room left under the recipient's limit (lib/server/usdcWallet.ts has its own suite); unknown unless given.
        usdcLineHeadroomUnits: (line: { headroomUnits?: string }) => line.headroomUnits === undefined ? null : BigInt(line.headroomUnits),
      },
    }),
    "@/lib/spend-check": spendCheck,
    // Home's USDC fields (walletState, PR-12); no action here reads Home's balance.
    "@/lib/server/homeUsdcBalance": { homeUsdcFields: async () => { throw Error("Unexpected Home balance read"); }, viewerUsdcPhase: async () => { throw Error("Unexpected Home phase read"); } },
    "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/transactionReceipts": {
      async beginSendReceipt(_secret: string, transactionXdr: string, call: { source: string; method: string }, review: { intentId: string; ownerId: string }) {
        calls.receipts.push(["begin", calls.preparedSubmissions, transactionXdr, call.method, review.intentId]);
        if (options.receiptFails) throw Error("The confirmation service is unavailable. No transaction was submitted.");
        return { intentId: review.intentId, ownerId: review.ownerId, wallet: call.source, hash, recorded: !options.receiptTableMissing };
      },
      async finishSendReceipt(started: { hash: string }, result: { ok: boolean; pending?: boolean }) { calls.receipts.push(["finish", calls.preparedSubmissions, started.hash, result.ok, result.pending ?? false]); },
      async checkOwnSendReceipt(receiptId: string, owner: string, wallet: string) {
        calls.receipts.push(["check", receiptId, owner, wallet]);
        if (options.ownReceipt === "unavailable") throw Error("The confirmation service is unavailable.");
        return options.ownReceipt ?? null;
      }, async latestUnresolvedSendReceipt(_owner: string, _wallet: string, asked: unknown) { calls.holds.push(asked); if (options.latestReceipt === "unavailable") throw Error("The transfer receipts could not be read."); return options.latestReceipt ?? null; } },
    "@/lib/server/organizerTips": { async recordOrganizerTip(input: unknown) { calls.tipRecords.push(input); if (options.tipRecordFails) throw Error("relation \"organizer_tips\" does not exist"); return { id: confirmationId }; } },
    "@/lib/server/arisanGatherings": { saveArisanGathering: async () => ({ ok: true }), notifyArisanScheduleUpdate: async () => ({ ok: true, notifiedMembers: 2 }) },
    "@/lib/money": money, "@/lib/arisan-gatherings": { validArisanMapsUrl: () => true }, "./disaster-actions": {}, "@/lib/supabase/env": { supabaseConfigured: () => options.supabase ?? true }, "@/lib/supabase/admin": {},
    // Arisan open reproduces the dormant create/join path; production closes it (3 Dec 2026).
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false, arisanNewRoomsOpen: true }, "@/lib/arisan-list": { arisanRoomPage },
    "@/lib/recipient-review": { ...recipientReview, recipientReviewError: (resolved: string, expected?: string) => expected !== undefined && resolved !== expected ? "Recipient changed" : null },
    "@/lib/server/arisanCommitment": { deriveArisanSecret: () => new Uint8Array(32), createArisanCommitment: () => new Uint8Array(32) },
    "@/lib/server/xlmDeposit": {},
    "@/lib/server/walletActivity": { currentWalletActivity: async () => { throw Error("Unexpected activity access in isolated submission tests"); } },
  };
  const api = moduleFrom<Record<string, (...args: unknown[]) => Promise<Result>>>(actionsCode, dependencies, { crypto: { getRandomValues: (value: Uint8Array) => value.fill(2), randomUUID: () => "11111111-1111-4111-8111-111111111111" } });
  return { api, calls, setRecipient: (value: string) => { currentRecipient = value; },
    /** Changes the saved intent as a tampered row would look (the digest check is lib/server/confirmationIntent.ts). */
    tamper: (change: (payload: Record<string, unknown>) => void) => { change((savedIntent as { payload: Record<string, unknown> }).payload); } };
}
test("a visitor without a session never registers or renames a username on the shared demo signer", async () => {
  const { api, calls } = actionsSetup({ result: { ok: true, hash }, demoSigner: true });
  for (const method of ["registerUsername", "renameUsername"]) {
    const result = await api[method]("jamal_r");
    assert.equal(result.ok, false, method); assert.equal(result.error, "Sign in to claim a username.", method);
  }
  assert.equal(calls.sends, 0); assert.deepEqual(calls.usernameCache, []);
  // Only a deployment without accounts (offline demo) keeps the demo signer's username path.
  const offline = actionsSetup({ result: { ok: true, hash }, demoSigner: true, supabase: false });
  assert.equal((await offline.api.registerUsername("jamal_r")).ok, true);
});
test("confirmed username claims and renames refresh the suggestion cache", async () => {
  const { api, calls } = actionsSetup({ result: { ok: true, hash } });
  await api.registerUsername("jamal_r");
  await api.renameUsername("jamal_s");
  assert.deepEqual(calls.usernameCache, [["sender-public", "jamal_r"], ["sender-public", "jamal_s"]]);
});
test("Send review refuses an amount over the spendable balance with a typed code, before and after the network fee", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  // Over everything the wallet holds: a balance shortfall, refused before the network is asked to simulate.
  const over = actionsSetup({ recipient, availableStroops: "1000", nativeStroops: "10001000" });
  const balance = await over.api.prepareUsernameSend("jamamam", "20000000", recipient);
  assert.equal(balance.ok, false); assert.equal(balance.code, "insufficient_balance"); assert.equal(balance.reason, "balance");
  assert.equal(balance.spendableStroops, "1000"); assert.equal(over.calls.prepared, 0); assert.equal(over.calls.intentCreates, 0);
  // Enough in total, but Stellar's reserve keeps it out of reach.
  const reserve = actionsSetup({ recipient, availableStroops: "1000", nativeStroops: "10001000" });
  const kept = await reserve.api.prepareUsernameSend("jamamam", "5000", recipient);
  assert.equal(kept.code, "insufficient_balance"); assert.equal(kept.reason, "reserve"); assert.equal(kept.reserveStroops, "10000000");
  // The amount fits but the amount plus the 100-stroop fee does not: refused after prepare, with no intent saved.
  const fee = actionsSetup({ recipient, availableStroops: "1000", nativeStroops: "1000" });
  const withFee = await fee.api.prepareUsernameSend("jamamam", "950", recipient);
  assert.equal(withFee.code, "insufficient_balance"); assert.equal(fee.calls.prepared, 1); assert.equal(fee.calls.intentCreates, 0);
  // It is the fee that does not fit: named, with a limit below the amount refused.
  assert.equal(withFee.reason, "fee"); assert.equal(withFee.feeStroops, "100"); assert.equal(withFee.limitStroops, "900");
  // Exactly the amount plus the fee fits.
  const exact = actionsSetup({ recipient, availableStroops: "1050", nativeStroops: "1050" });
  assert.equal((await exact.api.prepareUsernameSend("jamamam", "950", recipient)).ok, true);
});
/** A decoded Stellar result, as lib/server/stellar.ts turns it into text: result-code names, never XDR. */
function failedSubmission(result: xdr.TransactionResultResult, verb = "failed") {
  const decoded = new xdr.TransactionResult({ feeCharged: 100n, result, ext: xdr.TransactionResultExt.v0() });
  return `Transaction ${verb} on Testnet (${stellarResultCodes.transactionResultCodes(decoded).join(", ")}). hash=${hash}`;
}
test("a Send rejected for its balance at submit says so in words, from the decoded result or a fresh balance read", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  const trapped = xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped()));
  // The network said so: txInsufficientBalance (also inside a fee bump).
  const innerShort = xdr.TransactionResultResult.txFeeBumpInnerFailed(new xdr.InnerTransactionResultPair({ transactionHash: Buffer.alloc(32),
    result: new xdr.InnerTransactionResult({ feeCharged: 100n, result: xdr.InnerTransactionResultResult.txInsufficientBalance(), ext: xdr.InnerTransactionResultExt.v0() }) }));
  for (const error of [failedSubmission(xdr.TransactionResultResult.txInsufficientBalance(), "rejected by"), failedSubmission(innerShort)]) {
    const { api } = actionsSetup({ recipient, result: { ok: false, error } });
    assert.equal((await api.prepareUsernameSend("jamamam", "100", recipient)).ok, true);
    const result = await api.confirmUsernameSend("11111111-1111-4111-8111-111111111111");
    assert.equal(result.ok, false); assert.equal(result.code, "insufficient_balance");
    assert.equal(result.error, "Your balance was too low when this was submitted. Nothing was moved.");
    assert.doesNotMatch(JSON.stringify(result), /resultXdr|tx[A-Z]|op_|invokeHostFunction/);
  }
  // A Soroban balance failure arrives as a trapped call: the balance read after it decides, with today's limit.
  const dropped = actionsSetup({ recipient, result: { ok: false, error: failedSubmission(xdr.TransactionResultResult.txFailed([trapped])) },
    spendingSequence: ["1000", "150"] });
  assert.equal((await dropped.api.prepareUsernameSend("jamamam", "100", recipient)).ok, true);
  const trappedShort = await dropped.api.confirmUsernameSend("11111111-1111-4111-8111-111111111111");
  assert.equal(trappedShort.code, "insufficient_balance"); assert.equal(trappedShort.reason, "fee");
  assert.equal(trappedShort.limitStroops, "50"); assert.equal(trappedShort.spendableStroops, "150");
  // A trapped call while the balance still fits is not a balance answer, and shows no network code.
  const other = actionsSetup({ recipient, result: { ok: false, error: failedSubmission(xdr.TransactionResultResult.txFailed([trapped])) } });
  await other.api.prepareUsernameSend("jamamam", "100", recipient);
  const rejected = await other.api.confirmUsernameSend("11111111-1111-4111-8111-111111111111");
  assert.equal(rejected.code, undefined);
  assert.equal(rejected.error, "Stellar Testnet did not accept this transaction. Review it and try again.");
  const lowFee = actionsSetup({ recipient, result: { ok: false, error: failedSubmission(xdr.TransactionResultResult.txInsufficientFee(), "rejected by") } });
  await lowFee.api.prepareUsernameSend("jamamam", "100", recipient);
  assert.equal((await lowFee.api.confirmUsernameSend("11111111-1111-4111-8111-111111111111")).error, "The Stellar network fee was too low. Nothing was moved; review it again.");
});
test("Send review answers an unreadable balance with a typed code, not a recipient error", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  const { api, calls } = actionsSetup({ recipient, spendingUnavailable: true });
  const result = await api.prepareUsernameSend("jamamam", "100", recipient);
  assert.equal(result.ok, false); assert.equal(result.code, "balance_unavailable");
  assert.equal(result.error, "Your available balance could not be confirmed. No transfer was prepared.");
  assert.equal(calls.prepared, 0); assert.equal(calls.intentCreates, 0);
});
test("Send review prepares one exact transaction without signing and rejects recipient rebinding", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  const { api, calls } = actionsSetup({ recipient });
  const amountStroops = "3595427709";
  const result = await api.prepareUsernameSend("jamamam", amountStroops, recipient);
  assert.equal(result.ok, true);
  assert.equal(result.recipient, recipient); assert.equal(result.amountStroops, amountStroops);
  assert.equal(calls.intentCreates, 1); assert.equal(calls.signers, 0); assert.equal(calls.prepared, 1); assert.equal(calls.preparedSubmissions, 0);
  assert.deepEqual(Array.from(calls.preparedArgs ?? []), [arisanSender, "token", "transfer", arisanSender, recipient, BigInt(amountStroops)]);
  const changed = await api.prepareUsernameSend("jamamam", amountStroops, Keypair.fromRawEd25519Seed(Buffer.alloc(32, 37)).publicKey());
  assert.equal(changed.ok, false); assert.equal(calls.intentCreates, 1); assert.equal(calls.signers, 0); assert.equal(calls.preparedSubmissions, 0);
});
test("Send confirmation rechecks username binding and submits only the saved XDR", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  const { api, calls } = actionsSetup({ recipient, result: { ok: true, hash } });
  const prepared = await api.prepareUsernameSend("jamamam", "3595427709", recipient);
  assert.equal(prepared.ok, true);
  const result = await api.confirmUsernameSend("11111111-1111-4111-8111-111111111111");
  assert.equal(result.ok, true); assert.equal(result.amountStroops, "3595427709");
  assert.equal(result.link, `https://stellar.expert/explorer/testnet/tx/${hash}`);
  assert.equal(calls.preparedXdr, "isolated-prepared-xdr"); assert.equal(calls.preparedSubmissions, 1);
  assert.deepEqual(Array.from(calls.submittedArgs ?? []), [arisanSender, "token", "transfer", arisanSender, recipient, BigInt("3595427709")]);
});
test("Send confirmation rejects changed registry identity or a different authenticated wallet before signing", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
  const changed = actionsSetup({ recipient });
  const prepared = await changed.api.prepareUsernameSend("jamamam", "100", recipient); assert.equal(prepared.ok, true);
  changed.setRecipient(Keypair.fromRawEd25519Seed(Buffer.alloc(32, 37)).publicKey());
  assert.equal((await changed.api.confirmUsernameSend("11111111-1111-4111-8111-111111111111")).ok, false);
  assert.equal(changed.calls.signers, 0); assert.equal(changed.calls.preparedSubmissions, 0);

  const wrongWallet = actionsSetup({ recipient, signerPublicKey: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 38)).publicKey() });
  const second = await wrongWallet.api.prepareUsernameSend("jamamam", "100", recipient); assert.equal(second.ok, true);
  assert.equal((await wrongWallet.api.confirmUsernameSend("11111111-1111-4111-8111-111111111111")).ok, false);
  assert.equal(wrongWallet.calls.signers, 1); assert.equal(wrongWallet.calls.preparedSubmissions, 0);
});
// ── USDC Send (DESIGN.md §1.4, §1.5, §2 PR-11; [C9], [C26]) ──────────────────────────────────────────────────
const sendOwner = "00000000-0000-4000-8000-000000000001";
const usdcPreview = () => ({ SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: `someone-else, ${sendOwner}` });
const sendIntent = "11111111-1111-4111-8111-111111111111";
const sendRecipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 36)).publicKey();
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

test("rollout off (Production today): Send stays XLM for everyone, payload and call unchanged, and a USDC tag is refused unread", async () => {
  const rollouts: Record<string, string>[] = [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "USDC" },
    { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "someone-else" },
    { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "", VERCEL_ENV: "production" }];
  for (const rollout of rollouts) {
    const label = JSON.stringify(rollout);
    // The XLM screen's request (a bare stroops string) and the explicit XLM tag prepare the same transaction.
    for (const amount of ["3595427709", { asset: "XLM", stroops: "3595427709" }]) {
      const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout });
      const result = await api.prepareUsernameSend("jamamam", amount, sendRecipient);
      assert.deepEqual(plain(result), { ok: true, intentId: sendIntent, sender: arisanSender, username: "jamamam", recipient: sendRecipient,
        amountStroops: "3595427709", feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" }, label);
      assert.deepEqual(Array.from(calls.preparedArgs ?? []), [arisanSender, "token", "transfer", arisanSender, sendRecipient, 3595427709n], label);
      // The saved review has exactly today's keys: no asset, so it confirms as XLM whatever the switch says later.
      assert.deepEqual(plain(calls.intentPayloads[0]), { network: "Testnet", username: "jamamam", sender: arisanSender, recipient: sendRecipient,
        amountStroops: "3595427709" }, label);
      assert.equal(calls.spendingReads, 1, label); assert.equal(calls.balanceReads, 0, label); assert.equal(calls.recipientReads, 0, label);
    }
    const usdc = actionsSetup({ recipient: sendRecipient, rollout });
    const refused = await usdc.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5.00" }, sendRecipient);
    assert.deepEqual(plain(refused), { ok: false, code: "send_asset_changed", asset: "XLM", error: "Send now uses Testnet XLM. Review again." }, label);
    assert.equal(usdc.calls.registryReads + usdc.calls.spendingReads + usdc.calls.balanceReads + usdc.calls.recipientReads, 0, label);
    assert.equal(usdc.calls.prepared, 0, label); assert.equal(usdc.calls.intentCreates, 0, label); assert.equal(usdc.calls.signers, 0, label);
  }
});

test("a preview owner's Send is a Circle USDC SAC transfer of exact units, with the asset and units bound into the saved review", async () => {
  const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview() });
  const result = await api.prepareUsernameSend("@JamaMam", { asset: "USDC", usd: "12.34" }, sendRecipient);
  assert.deepEqual(plain(result), { ok: true, asset: "USDC", intentId: sendIntent, sender: arisanSender, username: "jamamam",
    recipient: sendRecipient, amountUnits: "123400000", feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" });
  // $12.34 is 123,400,000 units exactly (cents × 100,000): no quote, and the pinned USDC SAC, never the XLM one.
  assert.deepEqual(Array.from(calls.preparedArgs ?? []), [arisanSender, "usdc-token", "transfer", arisanSender, sendRecipient, 123_400_000n]);
  assert.deepEqual(plain(calls.intentPayloads[0]), { network: "Testnet", username: "jamamam", sender: arisanSender, recipient: sendRecipient,
    asset: "USDC", amountUnits: "123400000" });
  // One Horizon read gives both of this wallet's lines; the recipient's line is read before the simulation.
  assert.equal(calls.balanceReads, 1); assert.equal(calls.recipientReads, 1); assert.equal(calls.spendingReads, 0);
  assert.equal(calls.signers, 0); assert.equal(calls.preparedSubmissions, 0);
  // $1.00 is the floor, and exactly $1.00 is reviewable.
  const floor = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview() });
  assert.equal((await floor.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "1" }, sendRecipient)).amountUnits, "10000000");
  // No CoinGecko quote is read on this path: the actions module has no market-price dependency at all.
  assert.doesNotMatch(actionsCode, /market-prices|marketPrices|getMarketPrices|CoinGecko/);
});

test("[C9] a tag other than the user's current Send asset is refused before anything is read; amounts are never converted", async () => {
  // A page rendered while this owner was on XLM sends stroops: refused, never read as dollars.
  for (const amount of ["153846154", { asset: "XLM", stroops: "153846154" }]) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview() });
    const refused = await api.prepareUsernameSend("jamamam", amount, sendRecipient);
    assert.deepEqual(plain(refused), { ok: false, code: "send_asset_changed", asset: "USDC", error: "Send now uses USDC. Review again." });
    assert.equal(calls.registryReads + calls.spendingReads + calls.balanceReads + calls.recipientReads + calls.prepared + calls.intentCreates, 0);
  }
  // Malformed, mixed or sub-dollar USDC amounts are refused, never rounded (two decimals at most, $1 to $1,000,000,000).
  for (const amount of [{ asset: "USDC", usd: "0.99" }, { asset: "USDC", usd: "0" }, { asset: "USDC", usd: "1.001" }, { asset: "USDC", usd: "1e3" },
    { asset: "USDC", usd: "-5" }, { asset: "USDC", usd: "" }, { asset: "USDC", usd: "1000000000.01" }, { asset: "USDC", usd: 5 },
    { asset: "USDC", stroops: "50000000" }, { asset: "USDC", usd: "5", stroops: "1" }, { asset: "XLM", usd: "5" }, { asset: "EURC", usd: "5" },
    ["USDC", "5"], null, 50000000]) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview() });
    const refused = await api.prepareUsernameSend("jamamam", amount, sendRecipient);
    assert.equal(refused.error, "Enter a valid amount.", JSON.stringify(amount));
    assert.equal(calls.registryReads + calls.balanceReads + calls.recipientReads + calls.prepared, 0, JSON.stringify(amount));
  }
});

test("[C26] a recipient who cannot receive USDC is answered before anything is simulated, saved or signed", async () => {
  for (const [line, reason] of [[{ trustline: false, authorized: false }, "recipient_trustline"], [null, "recipient_trustline"],
    [{ trustline: true, authorized: false }, "recipient_unauthorized"]] as const) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), recipientSequence: [line] });
    const result = await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
    assert.equal(result.code, "usdc_shortfall", JSON.stringify(line)); assert.equal(result.reason, reason);
    assert.equal(result.error, "@jamamam can't receive USDC yet.");
    assert.equal(calls.prepared, 0); assert.equal(calls.intentCreates, 0); assert.equal(calls.signers, 0); assert.equal(calls.preparedSubmissions, 0);
  }
  // An unreadable recipient is never taken for "no trustline", and nothing is prepared.
  const outage = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), recipientSequence: ["unavailable"] });
  const result = await outage.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
  assert.deepEqual(plain(result), { ok: false, error: "The recipient's USDC trustline could not be checked. Nothing was prepared." });
  assert.equal(outage.calls.prepared, 0); assert.equal(outage.calls.intentCreates, 0);
});

test("a recipient whose USDC limit has no room for the amount gets typed copy before anything is simulated, saved or signed", async () => {
  for (const headroomUnits of ["0", "49999999"]) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(),
      recipientSequence: [{ trustline: true, authorized: true, headroomUnits }] });
    const result = await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
    assert.equal(result.code, "usdc_shortfall", headroomUnits); assert.equal(result.reason, "recipient_line_full");
    assert.equal(result.error, "@jamamam can't receive that much USDC right now. Their USDC limit is full.");
    assert.equal(calls.recipientReads, 1);
    assert.equal(calls.prepared, 0); assert.equal(calls.intentCreates, 0); assert.equal(calls.signers, 0); assert.equal(calls.preparedSubmissions, 0);
  }
  // Exactly enough room is reviewable, and a limit Horizon did not report is never refused on a guess.
  for (const line of [{ trustline: true, authorized: true, headroomUnits: "50000000" }, { trustline: true, authorized: true }]) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), recipientSequence: [line] });
    assert.equal((await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient)).ok, true, JSON.stringify(line));
    assert.equal(calls.prepared, 1);
  }
});

test("USDC Send checks the USDC amount against USDC available and the network fee against XLM, each on its own", async () => {
  const cases: [Parameters<typeof actionsSetup>[0], string, string, number][] = [
    [{ usdcSequence: [{ trustline: false, authorized: false, availableUnits: "0" }] }, "no_trustline", "Enable USDC for this wallet first.", 0],
    [{ usdcSequence: [{ trustline: true, authorized: false, availableUnits: "0" }] }, "unauthorized", "Circle has not authorized this wallet's USDC.", 0],
    // $4.00 available: $5.00 is more, and the limit is never "minus the fee".
    [{ usdcSequence: [{ trustline: true, authorized: true, availableUnits: "40000000" }] }, "balance", "That is more than your USDC balance of $4.00.", 0],
    // 50 stroops of XLM against the prepared 100-stroop fee: the fee line (contact support), whatever the USDC amount; the review is not saved.
    [{ availableStroops: "50" }, "fee", "Network fees are running low. Contact Salapi support.", 1],
  ];
  for (const [setup, reason, error, prepared] of cases) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), ...setup });
    const result = await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5.00" }, sendRecipient);
    assert.equal(result.code, "usdc_shortfall", reason); assert.equal(result.reason, reason); assert.equal(result.error, error);
    assert.equal(result.asset, "USDC"); assert.equal(calls.prepared, prepared, reason); assert.equal(calls.intentCreates, 0, reason);
  }
  // The whole USDC balance can be sent while XLM covers exactly the fee: the fee never lowers the USDC limit.
  const exact = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), availableStroops: "100",
    usdcSequence: [{ trustline: true, authorized: true, availableUnits: "50000000" }] });
  assert.equal((await exact.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5.00" }, sendRecipient)).ok, true);
  // A USDC line that could not be read (field left out), or no balance read at all, is "could not be confirmed".
  for (const setup of [{ usdcSequence: [null] }, { spendingUnavailable: true }]) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), ...setup });
    const result = await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
    assert.deepEqual(plain(result), { ok: false, code: "usdc_balance_unavailable", asset: "USDC", error: "Your USDC balance could not be confirmed. Nothing was prepared." });
    assert.equal(calls.prepared, 0);
  }
});

test("USDC confirm submits the saved XDR on the pinned USDC SAC with the saved units, and returns an exact USDC receipt", async () => {
  const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
  assert.equal((await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient)).ok, true);
  const result = await api.confirmUsernameSend(sendIntent, "USDC");
  assert.deepEqual(plain(result), { ok: true, asset: "USDC", to: sendRecipient, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, amountUnits: "50000000" });
  assert.equal(calls.preparedXdr, "isolated-prepared-xdr");
  assert.deepEqual(Array.from(calls.submittedArgs ?? []), [arisanSender, "usdc-token", "transfer", arisanSender, sendRecipient, 50_000_000n]);
  // [C9] The token comes from the payload's asset through a pinned constant: a contract id written into a payload is ignored.
  const tampered = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
  await tampered.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
  tampered.tamper(payload => { payload.contractId = "token"; payload.token = "token"; });
  assert.equal((await tampered.api.confirmUsernameSend(sendIntent, "USDC")).ok, true);
  assert.equal(tampered.calls.submittedArgs?.[1], "usdc-token");
  // An unknown asset, or a USDC review that also names stroops, is not a valid saved review.
  for (const change of [(payload: Record<string, unknown>) => { payload.asset = "EURC"; }, (payload: Record<string, unknown>) => { payload.amountStroops = "50000000"; },
    (payload: Record<string, unknown>) => { payload.amountUnits = "9999999"; }]) {
    const invalid = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
    await invalid.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
    invalid.tamper(change);
    assert.equal((await invalid.api.confirmUsernameSend(sendIntent, "USDC")).error, "The saved transfer details are invalid. Review the transaction again.");
    assert.equal(invalid.calls.signers, 0); assert.equal(invalid.calls.preparedSubmissions, 0);
  }
  // The confirm source names no contract id from the payload.
  const confirm = actionsCode.slice(actionsCode.indexOf("async function confirmUsernameSend"), actionsCode.indexOf("async function cancelUsernameSend"));
  assert.match(confirm, /contractId: sendAssetSac\(saved\.asset\)/);
  assert.doesNotMatch(confirm, /payload\.(?:contractId|token|sac|contract)\b/);
});

test("[C9] a confirm whose reviewed asset differs from the saved one is refused before signing; a pending XLM review confirms as XLM after the flip", async () => {
  // A USDC review confirmed by a screen that reviewed XLM (no asset named) is refused, never sent.
  const usdcReview = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
  await usdcReview.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
  const refused = await usdcReview.api.confirmUsernameSend(sendIntent);
  assert.deepEqual(plain(refused), { ok: false, code: "send_asset_changed", asset: "USDC", error: "Send now uses USDC. Review again." });
  assert.equal(usdcReview.calls.signers, 0); assert.equal(usdcReview.calls.preparedSubmissions, 0); assert.equal(usdcReview.calls.registryReads, 1);
  // An XLM review confirmed by a screen that says USDC: refused too.
  const xlmReview = actionsSetup({ recipient: sendRecipient, result: { ok: true, hash } });
  await xlmReview.api.prepareUsernameSend("jamamam", "3595427709", sendRecipient);
  assert.equal((await xlmReview.api.confirmUsernameSend(sendIntent, "USDC")).code, "send_asset_changed");
  assert.equal(xlmReview.calls.signers, 0); assert.equal(xlmReview.calls.preparedSubmissions, 0);
  // Anything else as the reviewed asset is refused before the single-use review is spent.
  const garbage = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview() });
  await garbage.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
  assert.equal((await garbage.api.confirmUsernameSend(sendIntent, "EURC")).error, "The saved transfer details are invalid. Review the transaction again.");
  assert.equal(garbage.calls.intentConsumes, 0);
  // Reviewed while off, confirmed after this owner joined the preview: the payload has no asset, so it moves XLM.
  const rollout: Record<string, string> = {};
  const pending = actionsSetup({ recipient: sendRecipient, rollout, result: { ok: true, hash } });
  await pending.api.prepareUsernameSend("jamamam", "3595427709", sendRecipient);
  Object.assign(rollout, usdcPreview());
  const confirmed = await pending.api.confirmUsernameSend(sendIntent);
  assert.deepEqual(plain(confirmed), { ok: true, to: sendRecipient, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, amountStroops: "3595427709" });
  assert.deepEqual(Array.from(pending.calls.submittedArgs ?? []), [arisanSender, "token", "transfer", arisanSender, sendRecipient, 3595427709n]);
});

// salapi.app, 20 Dec 2026: a $2 tip went through, its Confirm was sent again, and the second answer ("already used") made the
// Donate screen say "Tip not sent" with Send tip. A Confirm for a review already used answers with the receipt saved before
// its submission: a submission to check, never a refusal that invites a second transfer, and nothing is signed or sent.
test("a Confirm sent again for a review already submitted answers with that submission, never a refusal, and sends nothing", async () => {
  for (const status of ["submitting", "pending", "confirmed"]) {
    const again = actionsSetup({ recipient: sendRecipient, consumeUsed: true, ownReceipt: { status, hash } });
    const result = await again.api.confirmUsernameSend(sendIntent, "USDC", { kind: "tip" });
    assert.deepEqual(plain(result), { ok: false, pending: true, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, receiptId: sendIntent,
      error: `Transaction status is unknown. Do not resubmit. Check Testnet hash ${hash}.` }, status);
    assert.equal(again.calls.preparedSubmissions, 0, status); assert.equal(again.calls.signers, 0, status);
    assert.deepEqual(again.calls.receipts, [["check", sendIntent, "00000000-0000-4000-8000-000000000001", arisanSender]], status);
  }
  // The receipt cannot be read: it may have gone, so the answer is unresolved, with no hash, and still nothing is sent.
  const unread = actionsSetup({ recipient: sendRecipient, consumeUsed: true, ownReceipt: "unavailable" });
  assert.deepEqual(plain(await unread.api.confirmUsernameSend(sendIntent, "USDC")), { ok: false, pending: true, hash: null, link: null, receiptId: null,
    error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." });
  assert.equal(unread.calls.preparedSubmissions, 0);
  // Used a moment ago, its receipt not saved yet: the first Confirm may still be sending.
  const early = actionsSetup({ recipient: sendRecipient, consumeUsed: true, usedReview: { expiresAt: "2099-01-01T00:00:00.000Z", transactionXdr: "isolated-prepared-xdr" } });
  assert.equal((await early.api.confirmUsernameSend(sendIntent, "USDC")).pending, true); assert.equal(early.calls.preparedSubmissions, 0);
  // No receipt, or one that never reached Stellar: nothing was submitted for this review, so the refusal stands.
  for (const ownReceipt of [null, { status: "failed", hash }, { status: "expired", hash }, { status: "cancelled", hash }]) {
    const none = actionsSetup({ recipient: sendRecipient, consumeUsed: true, ownReceipt });
    const result = await none.api.confirmUsernameSend(sendIntent, "USDC");
    assert.equal(result.ok, false); assert.equal("pending" in result, false, JSON.stringify(ownReceipt));
    assert.equal(none.calls.preparedSubmissions, 0); assert.equal(none.calls.signers, 0);
  }
});

test("a USDC Send rejected at submit is answered through usdcSubmitFailure: whose trustline, the USDC limit or the XLM fee, never the XLM answer", async () => {
  const trapped = xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped()));
  const failed = { ok: false, error: failedSubmission(xdr.TransactionResultResult.txFailed([trapped])) };
  const submit = async (setup: Parameters<typeof actionsSetup>[0]) => {
    const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), ...setup });
    assert.equal((await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient)).ok, true);
    return { result: await api.confirmUsernameSend(sendIntent, "USDC"), calls };
  };
  // The recipient removed their trustline after Review: the reread names them.
  const gone = await submit({ result: failed, recipientSequence: [{ trustline: true, authorized: true }, { trustline: false, authorized: false }] });
  assert.equal(gone.result.code, "usdc_shortfall"); assert.equal(gone.result.reason, "recipient_trustline");
  assert.equal(gone.result.error, "@jamamam can't receive USDC yet."); assert.equal(gone.calls.recipientReads, 2);
  // The recipient's limit filled up after Review: the SAC's balance error (#10) would read as this wallet's USDC, but the
  // reread names the recipient's full limit instead.
  const full = await submit({ result: { ok: false, error: "HostError: Error(Contract, #10) resulting balance is not within the allowed range" },
    recipientSequence: [{ trustline: true, authorized: true, headroomUnits: "1000000000" }, { trustline: true, authorized: true, headroomUnits: "10000000" }] });
  assert.equal(full.result.code, "usdc_shortfall"); assert.equal(full.result.reason, "recipient_line_full");
  assert.equal(full.result.error, "@jamamam can't receive that much USDC right now. Their USDC limit is full."); assert.equal(full.calls.recipientReads, 2);
  // This wallet's USDC dropped below the amount: the USDC limit, floored to the cent.
  const spent = await submit({ result: failed, usdcSequence: [{ trustline: true, authorized: true, availableUnits: "50000000" },
    { trustline: true, authorized: true, availableUnits: "12345678" }] });
  assert.equal(spent.result.reason, "balance"); assert.equal(spent.result.error, "That is more than your USDC balance of $1.23.");
  // The SAC's own balance error while the reread still fits: typed USDC, never the XLM insufficient_balance answer.
  const sacBalance = await submit({ result: { ok: false, error: "HostError: Error(Contract, #10)" } });
  assert.equal(sacBalance.result.code, "usdc_balance_refused"); assert.equal(sacBalance.result.reason, "balance");
  // Fee side: the transaction could not pay its XLM fee.
  const feeShort = await submit({ result: { ok: false, error: failedSubmission(xdr.TransactionResultResult.txInsufficientBalance(), "rejected by") } });
  assert.equal(feeShort.result.code, "usdc_balance_refused"); assert.equal(feeShort.result.reason, "fee");
  for (const answer of [gone.result, full.result, spent.result, sacBalance.result, feeShort.result]) {
    assert.notEqual(answer.code, "insufficient_balance");
    assert.doesNotMatch(JSON.stringify(answer), /resultXdr|tx[A-Z]|op_|invokeHostFunction|Error\(Contract/);
  }
});

test("the saved review's digest binds the USDC asset and units: changing either is a different confirmation", () => {
  const base = { action: "username_send" as const, ownerId: sendOwner, walletAddress: arisanSender, transactionXdr: "isolated-prepared-xdr",
    feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
  const payload = { network: "Testnet", username: "jamamam", sender: arisanSender, recipient: sendRecipient, asset: "USDC", amountUnits: "50000000" };
  const digest = confirmationIntentDigest({ ...base, payload });
  assert.notEqual(confirmationIntentDigest({ ...base, payload: { ...payload, amountUnits: "50000001" } }), digest);
  const withoutAsset: Record<string, unknown> = { ...payload };
  delete withoutAsset.asset;
  assert.notEqual(confirmationIntentDigest({ ...base, payload: withoutAsset }), digest);
  assert.notEqual(confirmationIntentDigest({ ...base, payload: { ...payload, asset: "XLM" } }), digest);
});

test("Savings, Paluwagan and Arisan wrappers preserve pending hashes without announcing success", async () => {
  for (const [method, args] of [
    ["smartSavingsDeposit", [{ amount: "100", currency: "tl" }, arisanSender]], ["smartSavingsOpen", [{ amount: "100", currency: "tl" }, arisanSender]],
    ["smartSavingsWithdraw", [arisanSender]], ["paluwaganPayMine", []], ["paluwaganCollect", []],
    ["arisanCreate", [{ name: "Isolated", memberTarget: 4, share: { amount: "100", currency: "en" }, cadence: "Weekly", firstKocok: Math.floor(Date.now() / 1000) + 5 * 86400, joinDeadline: Math.floor(Date.now() / 1000) + 3 * 86400, timeZone: "UTC", editable: true, placeKind: "remote", mapsUrl: "" }]],
    ["arisanJoin", [reviewedArisan]], ["arisanLeave", [1]], ["arisanStart", [1]], ["arisanCancel", [1]], ["arisanCommit", [1]], ["arisanReveal", [1]], ["arisanFinalize", [1]], ["arisanPostpone", [1, 60]],
    ["registerUsername", ["jamamam"]], ["renameUsername", ["jamamam"]],
  ] as [string, unknown[]][]) {
    const { api, calls } = actionsSetup(method === "arisanJoin" ? { roomByCode: 1 } : method === "arisanCreate" ? { v42Contract: "isolated-arisan-v42" } : {}); const result = await api[method](...args);
    assert.equal(result.ok, false, method); assert.equal(result.pending, true, method); assert.equal(result.hash, hash, method); assert.equal(calls.sends, 1, method);
  }
});
test("the older Paluwagan payments need the member's own saved wallet, never the shared demo signer", async () => {
  for (const method of ["paluwaganPayMine", "paluwaganCollect"]) {
    const guest = actionsSetup({ result: { ok: true, hash }, demoSigner: true, authenticatedSignerFails: true });
    const refused = await guest.api[method]();
    assert.equal(refused.ok, false, method); assert.equal(guest.calls.sends, 0, method);
    const member = actionsSetup({ result: { ok: true, hash } });
    assert.equal((await member.api[method]()).ok, true, method); assert.equal(member.calls.sends, 1, method);
  }
});
test("Arisan creation sends the reviewed prototype terms to its dedicated contract entry point", async () => {
  const { api, calls } = actionsSetup({ result: { ok: true, hash, value: 1 }, v42Contract: "isolated-arisan-v42" });
  const now = Math.floor(Date.now() / 1000);
  const result = await api.arisanCreate({ name: "Family circle", memberTarget: 4, share: { amount: "100", currency: "en" }, cadence: "Biweekly", firstKocok: now + 5 * 86400, joinDeadline: now + 3 * 86400, timeZone: "Asia/Jakarta", editable: true, placeKind: "remote", mapsUrl: "" });
  assert.equal(result.ok, true);
  assert.equal(calls.invocations.length, 1);
  const invocation = calls.invocations[0];
  assert.equal(invocation.contract, "isolated-arisan-v42");
  assert.equal(invocation.method, "create_prototype_room");
  assert.equal(invocation.args[0], arisanSender);
  assert.equal(invocation.args[2], "Family circle");
  assert.equal(invocation.args[3], 4);
  assert.equal(invocation.args[5], "Biweekly");
  assert.equal(invocation.args[6], now + 5 * 86400);
  assert.equal(invocation.args[7], now + 3 * 86400);
  assert.equal(invocation.args[8], "Asia/Jakarta");
  assert.equal(invocation.args[9], true);

  const invalid = actionsSetup({ v42Contract: "isolated-arisan-v42" });
  const rejected = await invalid.api.arisanCreate({ name: "Family circle", memberTarget: 4, share: { amount: "100", currency: "en" }, cadence: "Weekly", firstKocok: now + 5 * 86400, joinDeadline: now + 3 * 86400, timeZone: "Pacific/Auckland", editable: true, placeKind: "remote", mapsUrl: "" });
  assert.equal(rejected.ok, false); assert.equal(invalid.calls.signers, 0); assert.equal(invalid.calls.sends, 0);

  const wrongToken = actionsSetup({ prototypeToken: "different-token", v42Contract: "isolated-arisan-v42" });
  const wrongTokenResult = await wrongToken.api.arisanCreate({ name: "Family circle", memberTarget: 4, share: { amount: "100", currency: "en" }, cadence: "Weekly", firstKocok: now + 5 * 86400, joinDeadline: now + 3 * 86400, timeZone: "UTC", editable: true, placeKind: "remote", mapsUrl: "" });
  assert.equal(wrongTokenResult.ok, false); assert.match(wrongTokenResult.error ?? "", /does not support the current prototype schedule/);
  assert.equal(wrongToken.calls.signers, 0); assert.equal(wrongToken.calls.sends, 0);

  const lowBalance = actionsSetup({ availableStroops: "1", v42Contract: "isolated-arisan-v42" });
  const notAffordable = await lowBalance.api.arisanCreate({ name: "Family circle", memberTarget: 4, share: { amount: "100", currency: "en" }, cadence: "Weekly", firstKocok: now + 5 * 86400, joinDeadline: now + 3 * 86400, timeZone: "UTC", editable: true, placeKind: "remote", mapsUrl: "" });
  assert.equal(notAffordable.ok, false); assert.match(notAffordable.error ?? "", /below the full room deposit/);
  assert.equal(lowBalance.calls.signers, 0); assert.equal(lowBalance.calls.sends, 0);

  const noV42 = actionsSetup({ v42Contract: null });
  const notDeployed = await noV42.api.arisanCreate({ name: "Family circle", memberTarget: 4, share: { amount: "100", currency: "en" }, cadence: "Weekly", firstKocok: now + 5 * 86400, joinDeadline: now + 3 * 86400, timeZone: "UTC", editable: true, placeKind: "remote", mapsUrl: "" });
  assert.equal(notDeployed.ok, false); assert.match(notDeployed.error ?? "", /not deployed/);
  assert.equal(noV42.calls.signers, 0); assert.equal(noV42.calls.sends, 0);
});
test("Arisan schedule update is owner-gated, prototype-enabled and notifies only after chain confirmation", async () => {
  const { api, calls } = actionsSetup({ result: { ok: true, hash } });
  const now = Math.floor(Date.now() / 1000);
  const result = await api.arisanUpdateRoomSchedule({ roomId: 1, cadence: "Monthly", firstKocok: now + 7 * 86400, joinDeadline: now + 5 * 86400, timeZone: "UTC" });
  assert.equal(result.ok, true);
  assert.equal(result.notificationSaved, true);
  assert.equal(calls.invocations.length, 1);
  assert.equal(calls.invocations[0].method, "update_room_schedule");
  assert.deepEqual(Array.from(calls.invocations[0].args), [1, arisanSender, "Monthly", now + 7 * 86400, now + 5 * 86400, "UTC"]);
});
test("Arisan list retains matching readonly identity and never obtains a signer to discover rooms", async () => {
  for (const [viewer, expected] of [[arisanSender, 1], [null, 0]] as const) {
    const { api, calls } = actionsSetup({ viewer });
    const result = await api.arisanList() as unknown as { ready: boolean; mine: unknown[] };
    assert.equal(result.ready, true); assert.equal(result.mine.length, expected); assert.equal(calls.signers, 0); assert.equal(calls.sends, 0);
  }
});

test("real Arisan discovery cannot claim personal memberships for guests or auth-outage demo views", async () => {
  for (const [authError, expected] of [[new AuthSessionMissingError(), 0], [new Error("Isolated auth outage"), 0]] as const) {
    const identity = walletSetup({ signedIn: false, authError });
    const { api, calls } = actionsSetup({ viewerResolver: identity.api.currentArisanPublicKey, members: ["demo-public"] });
    const result = await api.arisanList() as unknown as { ready: boolean; mine: unknown[] };
    assert.equal(result.ready, true); assert.equal(result.mine.length, expected);
    assert.equal(calls.signers, 0); assert.equal(calls.sends, 0); assert.equal(identity.calls.auth, 1);
    assert.equal(identity.calls.reads, 0); assert.equal(identity.calls.mints, 0); assert.equal(identity.calls.upserts, 0);
    assert.equal(identity.calls.decrypts, 0); assert.equal(identity.calls.keyLoads, 0); assert.equal(identity.calls.funding, 0);
  }
});
test("room reads use the actual readonly wallet resolver without minting, custody decryption or funding", async () => {
  for (const options of [
    { reads: [{ data: { public_key: "sender-public" } }] },
    { signedIn: false, authError: new AuthSessionMissingError() },
    { signedIn: false, authError: new Error("Isolated auth outage") },
    { reads: [{ data: null }] },
  ]) {
    const identity = walletSetup(options);
    const { api, calls } = actionsSetup({ viewerResolver: identity.api.currentArisanPublicKey, members: ["sender-public", "demo-public"] });
    const room = await api.arisanRoomState(1) as unknown as { ready: boolean; viewer: string | null; code: string | null; canFinalize: boolean };
    assert.equal(room.ready, true); assert.equal(calls.signers, 0); assert.equal(calls.sends, 0);
    assert.equal(identity.calls.mints, 0); assert.equal(identity.calls.upserts, 0); assert.equal(identity.calls.funding, 0);
    assert.equal(identity.calls.decrypts, 0); assert.equal(identity.calls.keyLoads, 0);
    assert.ok(identity.calls.columns.every(column => column === "public_key"));
    if (room.viewer === null) assert.equal(room.code, null);
    assert.equal(room.canFinalize, false);
  }
});

test("legacy Paluwagan read preserves confirmed guest and saved-owner identities without signer or funding", async () => {
  const cases: [Parameters<typeof walletSetup>[0], string][] = [
    [{ reads: [{ data: { public_key: "sender-public" } }] }, "sender-public"],
    [{ signedIn: false, authError: new AuthSessionMissingError() }, "demo-public"],
    [{ configured: false }, "demo-public"],
  ];
  for (const [options, expected] of cases) {
    const identity = walletSetup(options);
    const { api, calls } = actionsSetup({ viewerResolver: identity.api.currentArisanPublicKey, members: ["sender-public", "demo-public", arisanSender] });
    const result = await api.paluwaganState() as unknown as { ready: boolean; seats: { addr: string; label: string }[] };
    assert.equal(result.ready, true);
    assert.equal(result.seats.find(seat => seat.addr === expected)?.label, "Ikaw (You)");
    assert.equal(calls.signers, 0); assert.equal(calls.sends, 0);
    assert.equal(identity.calls.mints, 0); assert.equal(identity.calls.upserts, 0); assert.equal(identity.calls.funding, 0);
    assert.equal(identity.calls.decrypts, 0); assert.equal(identity.calls.keyLoads, 0);
    assert.deepEqual(identity.calls.readiness, []);
    assert.ok(identity.calls.columns.every(column => column === "public_key"));
  }
});

test("legacy Paluwagan read fails closed for missing owner wallet and auth errors without provisioning", async () => {
  for (const options of [
    { reads: [{ data: null }] },
    { admin: false },
    { reads: [{ data: null, error: { message: "Isolated wallet read error" } }] },
    { signedIn: false, authError: new Error("Isolated auth outage") },
    { authThrows: true },
    { clientThrows: new AuthSessionMissingError() },
  ]) {
    const identity = walletSetup(options);
    const { api, calls } = actionsSetup({ viewerResolver: identity.api.currentArisanPublicKey });
    const result = await api.paluwaganState() as unknown as { ready: boolean; error: string };
    assert.equal(result.ready, false); assert.match(result.error, /wallet identity is unavailable/);
    assert.equal(calls.signers, 0); assert.equal(calls.sends, 0); assert.equal(identity.calls.demo, 0);
    assert.equal(identity.calls.mints, 0); assert.equal(identity.calls.upserts, 0); assert.equal(identity.calls.funding, 0);
    assert.equal(identity.calls.decrypts, 0); assert.equal(identity.calls.keyLoads, 0);
    assert.deepEqual(identity.calls.readiness, []);
  }
});
test("friend batches stop at the first unresolved envelope and preserve that hash", async () => {
  for (const method of ["paluwaganFriendsPay", "arisanFriendsJoin", "arisanFriendsCommit", "arisanFriendsReveal"]) {
    const { api, calls } = actionsSetup({ reveal: method === "arisanFriendsReveal" }); const result = await api[method](1);
    assert.equal(result.pending, true, method); assert.equal(result.hash, hash, method); assert.equal(calls.sends, 1, `${method} must not submit friend two`);
  }
});

type Element = { type: string; props: Record<string, unknown> };
function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element; return [node, ...nodes(node.props.children)];
}
function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  return value && typeof value === "object" && "props" in value ? text((value as Element).props.children) : "";
}
function sendSetup(options: { /** What Review's server call answers instead of a review. */ prepare?: Result; offline?: boolean; owner?: string; storage?: Map<string, string>; unavailable?: boolean; transfer?: Result | "throw" | Promise<Result>; status?: Result | "throw" | Promise<Result>; preview?: boolean; serverReceipt?: { receiptId: string; hash: string } | null; receiptStatus?: Result } = {}) {
  const storage = options.storage ?? new Map<string, string>(); const preview = options.preview ?? false;
  const quoteAt = Math.floor(Date.now() / 1000);
  const freshQuote = { status: "fresh", source: "CoinGecko", fetchedAt: quoteAt, assets: {
    xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: quoteAt },
    usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: quoteAt },
  } };
  const calls = { transfers: 0, statuses: 0, writes: 0, localRecords: 0, restores: 0, receiptChecks: [] as unknown[] }; const state: unknown[] = []; const effects: (() => void)[] = []; const transitions: Promise<unknown>[] = []; let cursor = 0;
  const jsx = (type: string, props: Record<string, unknown>) => ({ type, props });
  const hooks = {
    useState: (initial: unknown) => { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], (value: unknown) => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
    useRef: (initial: unknown) => { const i = cursor++; if (!(i in state)) state[i] = { current: initial }; return state[i]; },
    useId: () => "isolated-safety-review-title",
    useCallback: <T extends (...args: never[]) => unknown>(callback: T) => callback,
    useEffect: (effect: () => void) => { const i = cursor++; if (!(i in state)) { state[i] = true; effects.push(effect); } },
    useTransition: () => [false, (callback: () => Promise<unknown>) => { transitions.push(callback()); }],
  };
  const component = moduleFrom<{ default(props: { initialTo: string }): Element }>(sendCode, {
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "react": hooks,
    ...Object.fromEntries(["@/lib/ui/useLocalAmount", "@/lib/local-amount", "@/lib/i18n/local-amount", "@/components/wallet/TypeInRow"]
      .map(name => [name, localAmountStub(name, hooks, { currency: "tl", prices: () => ({ prices: freshQuote }) })])),
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/components/I18nProvider": { useT: () => ({ currency: "tl", t: (v: string) => v }) },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: freshQuote, loading: false, refresh: async () => {} }) },
    "@/lib/market-prices": marketPrices, "@/lib/ui/session-owner": { sessionCookieOwner: () => options.owner ?? null },
    "@/lib/i18n/revamp-money": revampMoney,
    "@/lib/recipient-review": recipientReview,
    "@/components/AccountAvatar": { default: "AccountAvatar" },
    "@/components/useAccountPhoto": { useAccountPhoto: () => ({ profile: null }) },
    "@/components/ui/kit": { ...Object.fromEntries(["AppBar", "IconButton", "Btn", "Avatar", "PoweredByStellar"].map(v => [v, v])), T: {}, Ico: new Proxy({}, { get: () => () => null }) },
    "@/components/ui/SuccessMotion": { default: "SuccessMotion" }, "./SendRevamp.module.css": { default: {} },
    "@/components/ui/TransferMotion": { default: "TransferMotion" },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} }, "@/lib/ui/useReviewRefresh": { useReviewRefresh: () => {}, reviewStale: () => false }, "@/lib/analytics": { track() {}, trackOnce() {}, trackExpected() {}, expectConversion() {}, donationParams: () => ({}) }, "@/lib/ui/currency": { CURRENCY, formatLocalAmount, pesoFromLocal }, "@/lib/money": money, "@/lib/format-stroops": stroops,
    "@/lib/local-preview": { isLocalPreview: preview, PREVIEW_WALLET: { handle: "ariqhermawan", address: "preview-public" }, localPreviewUsername: () => "ariqhermawan", previewUsdcBalanceCents: () => 241_226 },
    "@/lib/local-preview-history": { recordPreviewTransfer: () => { calls.localRecords++; return {}; } },
    "@/lib/ui/typed-before": { takeTypedBefore() {} },
    "@/lib/ui/recent-send-recipients": { listRecentSendRecipients: () => [], listRecentSendRecipientWallets: () => ({}), rememberRecentSendRecipient() {} },
    ...walletUiModules(),
    "@/app/actions": { myHandle: async () => "sender", registerUsername: async () => { throw Error("Unexpected registration"); },
      lookupRecipient: async (username: string) => ({ ok: true, username, address: "recipient-public" }),
      prepareUsernameSend: async (username: string, amountStroops: string, address: string) => options.prepare ?? ({ ok: true, intentId: "11111111-1111-4111-8111-111111111111", username, recipient: address, amountStroops, feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" }),
      confirmUsernameSend: async () => { calls.transfers++; if (options.transfer === "throw") throw Error("Isolated lost action response"); return options.transfer ?? { ok: false, pending: true, hash, error: "Isolated unknown" }; },
      cancelUsernameSend: async () => ({ ok: true }),
      checkSubmittedTransfer: async (value: string) => { calls.statuses++; assert.equal(value, hash); if (options.status === "throw") throw Error("Isolated read error"); return options.status ?? { ok: false, pending: true, hash, error: "Still unknown" }; },
      // D4: a server receipt to restore only when a case names one; a pending result without a receiptId checks by hash.
      unresolvedSendReceipt: async () => { calls.restores++; return options.serverReceipt ?? null; },
      checkSendReceipt: async (id: unknown) => { calls.receiptChecks.push(id); return options.receiptStatus ?? { ok: false, pending: true, hash, error: "Still unknown" }; },
    },
  }, { navigator: { onLine: !options.offline }, AbortController, AbortSignal, URLSearchParams, fetch: async (input: string) => {
    // The verified prefix list knows the typed recipient exactly, as Review needs (Send46.tsx: a known person).
    if (input.startsWith("/api/transfers/recipient-suggestions?")) return { ok: true, json: async () => ({ ok: true, suggestions: [{ username: new URLSearchParams(input.split("?")[1]).get("prefix"), wallet: arisanSender }] }) };
    if (input.startsWith("/api/transfers/recipient-identity?")) return { ok: true, json: async () => ({ profile: null }) };
    throw new Error("No external request is authorized");
  }, window: {}, sessionStorage: {
    getItem: (key: string) => { if (options.unavailable) throw Error("Isolated storage error"); return storage.get(key) ?? null; },
    setItem: (key: string, value: string) => { if (options.unavailable) throw Error("Isolated storage error"); calls.writes++; storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  } });
  function render() { cursor = 0; return component.default({ initialTo: "jamamam" }); }
  let tree = render(); for (const effect of effects.splice(0)) effect(); tree = render();
  async function settle() { while (transitions.length) await Promise.all(transitions.splice(0)); await new Promise(resolve => setImmediate(resolve)); tree = render(); }
  // The kit's Btn and the v4.2 WalletButton are both buttons; the receipt's Share and Done are its own props.
  function button(label: string) { return nodes(tree).find(n => (n.type === "Btn" || n.type === "WalletButton") && text(n) === label); }
  return { calls, storage, get tree() { return tree; }, button, settle,
    begin(handler: () => void) { handler(); tree = render(); },
    async invoke(handler: () => void) { handler(); await settle(); },
    async click(label: string) { await settle(); const current = button(label); assert.ok(current, `Missing button ${label}`); (current.props.onClick as () => void)(); await settle(); },
    // The v4.2 AmountCard reports its text; a plain input reports an event.
    amount(value: string) { const input = nodes(tree).find(n => n.props.id === "send-amount"); assert.ok(input); (input.props.onChange as (event: unknown) => void)(input.type === "AmountCard" ? value : { target: { value } }); tree = render(); },
  };
}

test("unknown Send persists only a hash, blocks retained confirm handlers, and survives remount", async () => {
  const screen = sendSetup(); screen.amount("100"); await screen.click("Review transfer");
  const confirm = screen.button("Send")!.props.onClick as () => void;
  await screen.invoke(confirm); assert.equal(screen.calls.transfers, 1); assert.equal(screen.storage.get(unresolvedKey), hash);
  assert.equal(screen.button("Send"), undefined);
  await screen.invoke(confirm); assert.equal(screen.calls.transfers, 1);
  const restored = sendSetup({ storage: screen.storage }); assert.ok(restored.button("Check submitted transaction"));
  assert.equal(restored.button("Review transfer"), undefined); assert.equal(restored.calls.transfers, 0);
});
test("D4: Confirm records the Send receipt for the reviewed envelope before submitting, and its outcome after", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 37)).publicKey();
  const { api, calls } = actionsSetup({ recipient });
  assert.equal((await api.prepareUsernameSend("jamamam", "100", recipient)).ok, true);
  const result = await api.confirmUsernameSend("11111111-1111-4111-8111-111111111111");
  // Recorded with zero submissions so far, for the same prepared envelope that is then submitted once.
  assert.deepEqual(calls.receipts[0], ["begin", 0, "isolated-prepared-xdr", "transfer", "11111111-1111-4111-8111-111111111111"]);
  assert.deepEqual(calls.receipts[1], ["finish", 1, hash, false, true]);
  assert.equal(calls.preparedSubmissions, 1);
  // A pending answer names its receipt, so Send can check it by receipt after a refresh, sign-out or restart.
  assert.equal(result.pending, true); assert.equal((result as Record<string, unknown>).receiptId, "11111111-1111-4111-8111-111111111111");
});
test("D4: before the receipt migration, a pending Send names no receipt and is checked by hash as before", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 39)).publicKey();
  const { api, calls } = actionsSetup({ recipient, receiptTableMissing: true });
  assert.equal((await api.prepareUsernameSend("jamamam", "100", recipient)).ok, true);
  const result = await api.confirmUsernameSend("11111111-1111-4111-8111-111111111111") as Record<string, unknown>;
  assert.equal(result.pending, true); assert.equal(result.receiptId, null); assert.equal(calls.preparedSubmissions, 1);
});
test("D4: when the Send receipt cannot be recorded, nothing is submitted", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 38)).publicKey();
  const { api, calls } = actionsSetup({ recipient, receiptFails: true });
  assert.equal((await api.prepareUsernameSend("jamamam", "100", recipient)).ok, true);
  const result = await api.confirmUsernameSend("11111111-1111-4111-8111-111111111111");
  assert.equal(result.ok, false); assert.equal(calls.preparedSubmissions, 0);
  // The receipt's own sentence, or (an Error from another realm, as in this VM) the generic one: never a success.
  assert.match(String(result.error), /^(The confirmation service is unavailable\. No transaction was submitted\.|Your transfer could not be confirmed\.)$/);
  assert.equal(calls.receipts.length, 1);
});
const receiptId = "22222222-2222-4222-8222-222222222222";
test("a new Send is not reviewed while an earlier one has no known result, or while that cannot be read; a tip asks about the same organizer", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 40)).publicKey(), usdc = { asset: "USDC", usd: "5" };
  for (const [amount, setup] of [["100", { recipient }], [usdc, { recipient, rollout: usdcPreview() }]] as const) {
    const unread = actionsSetup({ ...setup, latestReceipt: "unavailable" });
    const refused = await unread.api.prepareUsernameSend("jamamam", amount, recipient) as Record<string, unknown>;
    assert.deepEqual([refused.ok, refused.error, refused.pending], [false, "Your earlier transfers could not be checked. Nothing was sent. Try again.", undefined]);
    const found = actionsSetup({ ...setup, latestReceipt: { intent_id: receiptId, transaction_hash: hash } });
    const held = await found.api.prepareUsernameSend("jamamam", amount, recipient) as Record<string, unknown>;
    assert.deepEqual([held.ok, held.pending, held.hash, held.receiptId], [false, true, hash, receiptId]);
    for (const { calls } of [unread, found]) assert.deepEqual([calls.prepared, calls.intentCreates], [0, 0]);
    // A second tip to the same organizer waits as well; only their tips are asked about, so another organizer's never waits.
    const tip = { kind: "tip", organizerWallet: recipient, showUsername: true };
    for (const latestReceipt of ["unavailable", { intent_id: receiptId, transaction_hash: hash }] as const) {
      const tipped = actionsSetup({ ...setup, latestReceipt });
      const answer = await tipped.api.prepareUsernameSend("jamamam", amount, recipient, tip) as Record<string, unknown>;
      assert.deepEqual([answer.ok, answer.receiptId], [false, latestReceipt === "unavailable" ? undefined : receiptId]);
      assert.deepEqual(plain(tipped.calls.holds), [{ tipTo: recipient }]); assert.equal(tipped.calls.prepared, 0);
    }
    assert.deepEqual(plain(found.calls.holds), [{}]);
  }
  for (const locale of ["tl", "id", "vi"] as const) for (const error of ["Your earlier transfers could not be checked. Nothing was sent. Try again.", "An earlier transfer is still being checked. Nothing new was sent."])
    assert.notEqual(revampMoney.moneyMessage(locale, error), error);
});
test("an open Review is not sent while another Send, or another tip to the same organizer, has no known result", async () => {
  const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 40)).publicKey(), usdc = { asset: "USDC", usd: "5" };
  const tip = { kind: "tip", organizerWallet: recipient, showUsername: true };
  for (const context of [undefined, tip]) for (const [latestReceipt, error] of [
    [{ intent_id: receiptId, transaction_hash: hash }, "An earlier transfer is still being checked. Nothing new was sent."],
    ["unavailable", "Your earlier transfers could not be checked. Nothing was sent. Try again."]] as const) {
    // Reviewed while nothing was open; the other one is confirmed on another device before this Send is tapped.
    const options: Parameters<typeof actionsSetup>[0] = { recipient, rollout: usdcPreview(), result: { ok: true, hash } };
    const { api, calls } = actionsSetup(options);
    assert.equal((await api.prepareUsernameSend("jamamam", usdc, recipient, context)).ok, true);
    options!.latestReceipt = latestReceipt;
    const answer = await api.confirmUsernameSend("11111111-1111-4111-8111-111111111111", "USDC", context) as Record<string, unknown>;
    // Not "pending": that is what an answer about this review's own submission says.
    assert.deepEqual([answer.ok, answer.error, answer.pending], [false, error, undefined]);
    assert.equal(calls.preparedSubmissions, 0);
    assert.deepEqual(plain(calls.holds[1]), { ...(context ? { tipTo: recipient } : {}), except: "11111111-1111-4111-8111-111111111111" });
    // Its own receipt was saved before it looked (two at once see each other) and is closed as never submitted.
    assert.deepEqual(calls.receipts.map(row => row[0]), ["begin", "finish"]); assert.deepEqual(calls.receipts[1], ["finish", 0, hash, false, false]);
  }
});
test("Review that finds an earlier Send with no known result offers its check, and sends nothing", async () => {
  const screen = sendSetup({ prepare: { ok: false, pending: true, hash, receiptId, error: "An earlier transfer is still being checked. Nothing new was sent." } as Result });
  screen.amount("100"); await screen.click("Review transfer");
  assert.equal(screen.storage.get(unresolvedKey), `${hash}:${receiptId}`);
  assert.ok(screen.button("Check submitted transaction")); assert.equal(screen.button("Send"), undefined); assert.equal(screen.calls.transfers, 0);
  await screen.click("Check submitted transaction");
  assert.deepEqual(screen.calls.receiptChecks, [receiptId]);
  // Receipts nobody could read: said on the form, with Review still there to try again.
  const unread = sendSetup({ prepare: { ok: false, error: "Your earlier transfers could not be checked. Nothing was sent. Try again." } as Result });
  unread.amount("100"); await unread.click("Review transfer");
  assert.match(text(unread.tree), /Your earlier transfers could not be checked/); assert.ok(unread.button("Review transfer")); assert.equal(unread.storage.has(unresolvedKey), false);
});
test("D4: a pending Send keeps its server receipt id with the hash, and the check reads that receipt, never by hash", async () => {
  const screen = sendSetup({ transfer: { ok: false, pending: true, hash, error: "Isolated unknown", receiptId } as Result });
  screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  assert.equal(screen.storage.get(unresolvedKey), `${hash}:${receiptId}`);
  const restored = sendSetup({ storage: screen.storage });
  await restored.click("Check submitted transaction");
  assert.deepEqual(restored.calls.receiptChecks, [receiptId]); assert.equal(restored.calls.statuses, 0); assert.equal(restored.calls.transfers, 0);
  assert.ok(restored.button("Check submitted transaction")); assert.equal(restored.button("Review transfer"), undefined);
});
test("D4: an unresolved Send from another tab, a sign-out or another device is restored from its server receipt", async () => {
  const screen = sendSetup({ serverReceipt: { receiptId, hash } }); await screen.settle();
  assert.equal(screen.calls.restores, 1); assert.equal(screen.storage.get(unresolvedKey), `${hash}:${receiptId}`);
  assert.ok(screen.button("Check submitted transaction")); assert.equal(screen.button("Review transfer"), undefined);
  // A marker that names no transfer keeps its lock and never becomes this one, which may be another: its own check settles it.
  const lost = sendSetup({ storage: new Map([[unresolvedKey, "unknown"]]), serverReceipt: { receiptId, hash } }); await lost.settle();
  assert.equal(lost.storage.get(unresolvedKey), "unknown"); assert.ok(lost.button("Check submitted transaction"));
  // One that knows its hash gets its receipt.
  const hashed = sendSetup({ storage: new Map([[unresolvedKey, hash]]), serverReceipt: { receiptId, hash } }); await hashed.settle();
  assert.equal(hashed.storage.get(unresolvedKey), `${hash}:${receiptId}`);
  // Nothing unresolved on the server: the form stays as it was.
  const clean = sendSetup(); await clean.settle(); assert.equal(clean.calls.restores, 1); assert.equal(clean.storage.has(unresolvedKey), false);
  // A malformed answer (an error object, a bad hash or receipt id) never locks the form.
  for (const bad of [{ receiptId: "not-a-receipt", hash }, { receiptId, hash: "zz" }, { ok: false, error: "x" } as never]) {
    const screen = sendSetup({ serverReceipt: bad }); await screen.settle();
    assert.equal(screen.storage.has(unresolvedKey), false); assert.ok(screen.button("Review transfer"));
  }
});
test("D4: a receipt that expired before reaching Testnet clears the lock and says nothing was sent", async () => {
  const screen = sendSetup({ storage: new Map([[unresolvedKey, `${hash}:${receiptId}`]]), receiptStatus: { ok: false, expired: true, error: "This transaction expired before it reached Testnet. Nothing was sent." } as Result });
  await screen.click("Check submitted transaction");
  assert.equal(screen.storage.has(unresolvedKey), false); assert.ok(screen.button("Review transfer"));
  assert.match(text(screen.tree), /expired before it reached Testnet\. Nothing was sent/);
  assert.equal(nodes(screen.tree).some(n => n.type === "SuccessMotion" || n.type === "WalletReceipt"), false); assert.equal(screen.calls.transfers, 0);
});
test("D4: a receipt confirmed against the review shows the status-only receipt, still without a new transfer", async () => {
  const screen = sendSetup({ storage: new Map([[unresolvedKey, `${hash}:${receiptId}`]]), receiptStatus: { ok: true, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}` } as Result });
  await screen.click("Check submitted transaction");
  assert.equal(screen.storage.has(unresolvedKey), false); assert.ok(nodes(screen.tree).find(n => n.type === "WalletReceipt"));
  assert.match(text(screen.tree), /No new transfer was submitted by this check/); assert.equal(screen.calls.transfers, 0);
});
test("status checks never transfer and unknown or unavailable results keep Send locked", async () => {
  for (const status of [undefined, "throw" as const]) {
    const screen = sendSetup({ storage: new Map([[unresolvedKey, hash]]), status });
    await screen.click("Check submitted transaction"); assert.equal(screen.calls.transfers, 0); assert.equal(screen.calls.statuses, 1);
    assert.equal(screen.storage.get(unresolvedKey), hash); assert.ok(screen.button("Check submitted transaction"));
    assert.equal(screen.button("Review transfer"), undefined);
  }
});
test("confirmed success removes the lock and shows generic receipt without trusting stored amount or recipient", async () => {
  const screen = sendSetup({ storage: new Map([[unresolvedKey, hash]]), status: { ok: true, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}` } as Result });
  await screen.click("Check submitted transaction"); assert.equal(screen.storage.has(unresolvedKey), false); assert.equal(screen.calls.transfers, 0);
  const receipt = nodes(screen.tree).find(n => n.type === "WalletReceipt");
  assert.ok(receipt); assert.equal(receipt.props.shareLabel, "Share"); assert.equal(receipt.props.doneLabel, "Done"); assert.match(text(screen.tree), /No new transfer was submitted by this check/);
  assert.doesNotMatch(text(screen.tree), /To@jamamam/);
});
test("confirmed failure clears the lock and unlocks amount entry instead of showing success", async () => {
  const screen = sendSetup({ storage: new Map([[unresolvedKey, hash]]), status: { ok: false, error: "Confirmed Testnet failure" } });
  await screen.click("Check submitted transaction"); assert.equal(screen.storage.has(unresolvedKey), false); assert.ok(screen.button("Review transfer"));
  assert.equal(nodes(screen.tree).some(n => n.type === "SuccessMotion" || n.type === "WalletReceipt"), false); assert.equal(screen.calls.transfers, 0);
});
const lostReview = "11111111-1111-4111-8111-111111111111";
test("lost action response leaves a session marker with no fabricated hash or retry control", async () => {
  const screen = sendSetup({ transfer: "throw" }); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  // Asked at once about that very review, and found: its hash is known again. Nothing is sent by asking.
  assert.deepEqual(screen.calls.receiptChecks, [lostReview]); assert.equal(screen.storage.get(unresolvedKey), `${hash}:${lostReview}`);
  assert.equal(screen.button("Send"), undefined); assert.equal(screen.button("Review transfer"), undefined); assert.equal(screen.calls.transfers, 1);
  const restored = sendSetup({ storage: screen.storage }); assert.equal(restored.button("Review transfer"), undefined); assert.equal(restored.calls.transfers, 0);
});
test("a Send whose answer was lost stays locked, with a way to check again, until the server knows", async () => {
  const unread = { ok: false, pending: true, hash: null, error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." } as unknown as Result;
  const screen = sendSetup({ transfer: "throw", receiptStatus: unread }); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  assert.equal(screen.storage.get(unresolvedKey), `unknown:${lostReview}`); assert.equal(screen.button("Review transfer"), undefined);
  assert.match(text(screen.tree), /The connection dropped before Salapi could answer/);
  await screen.click("Check submitted transaction");
  assert.deepEqual(screen.calls.receiptChecks, [lostReview, lostReview]); assert.equal(screen.calls.transfers, 1); assert.equal(screen.button("Review transfer"), undefined);
  // An answer that says "pending" with no hash (the review is used and its receipt not there yet) keeps the same way out.
  const open = sendSetup({ transfer: { ...unread, receiptId: null } as unknown as Result }); open.amount("100"); await open.click("Review transfer"); await open.click("Send");
  assert.equal(open.storage.get(unresolvedKey), `unknown:${lostReview}`); assert.ok(open.button("Check submitted transaction"));
});
test("a Send whose answer was lost unlocks only when the server says nothing was sent, or shows the transfer that was", async () => {
  const unsent = "The connection dropped before this transfer was sent. Nothing left your wallet. Review it again to send it.";
  const none = sendSetup({ transfer: "throw", receiptStatus: { ok: false, unsent: true, error: unsent } as unknown as Result }); none.amount("100"); await none.click("Review transfer"); await none.click("Send");
  assert.equal(none.storage.has(unresolvedKey), false); assert.ok(none.button("Review transfer")); assert.ok(text(none.tree).includes(unsent)); assert.equal(none.calls.transfers, 1);
  const sent = sendSetup({ transfer: "throw", receiptStatus: { ok: true, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}` } as Result }); sent.amount("100"); await sent.click("Review transfer"); await sent.click("Send");
  assert.equal(sent.storage.has(unresolvedKey), false); assert.ok(nodes(sent.tree).find(n => n.type === "WalletReceipt")); assert.equal(sent.calls.transfers, 1);
});
test("a phone that is offline is told before anything is locked or sent", async () => {
  const screen = sendSetup({ offline: true }); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  assert.equal(screen.calls.transfers, 0); assert.equal(screen.storage.has(unresolvedKey), false); assert.ok(screen.button("Send"));
  assert.match(text(screen.tree), /You're offline, so nothing was sent/);
});
test("checkSendReceipt says nothing was sent only when the review can never send", async () => {
  const past = { expiresAt: "2020-01-01T00:00:00.000Z", transactionXdr: "isolated-prepared-xdr" }, now = { ...past, expiresAt: "2099-01-01T00:00:00.000Z" };
  const answer = async (options: Parameters<typeof actionsSetup>[0]) => {
    const { api, calls } = actionsSetup(options); const result = await api.checkSendReceipt(lostReview) as unknown as Record<string, unknown>;
    assert.equal(calls.preparedSubmissions, 0); return result;
  };
  // Still open (closed by asking), closed by an earlier check, or used up long ago with no receipt: nothing was sent, nothing can be.
  for (const options of [{ reviewOpen: true }, { reviewOpen: false, usedReview: { ...now, landed: false } }, { reviewOpen: false, usedReview: past }] as const)
    assert.equal((await answer(options)).unsent, true, JSON.stringify(options));
  // Not this account's: whoever signed in since hears that, never that nothing was sent (25 Dec 2026: the sender paid twice).
  const foreign = await answer({ reviewOpen: false, usedReview: null });
  assert.equal(foreign.foreign, true); assert.equal(foreign.unsent, undefined); assert.match(String(foreign.error), /from another account/);
  // Used a moment ago with no receipt yet, or any read that failed: not known, so never unlocked.
  for (const options of [{ reviewOpen: false, usedReview: now }, { reviewOpen: "unavailable" }, { reviewOpen: false, usedReview: "unavailable" }, { reviewOpen: false, ownReceipt: "unavailable" }] as const) {
    const result = await answer(options); assert.equal(result.pending, true, JSON.stringify(options)); assert.equal(result.hash, null); assert.equal(result.unsent, undefined);
  }
  assert.equal((await answer({ reviewOpen: false, ownReceipt: { status: "confirmed", hash } })).ok, true);
  assert.equal((await answer({ reviewOpen: false, ownReceipt: { status: "pending", hash } })).hash, hash);
});
test("a marker that names no review is settled by this wallet's own reviews and receipts, and stays while any may still go out", async () => {
  const answer = async (options: Parameters<typeof actionsSetup>[0]) => {
    const { api, calls } = actionsSetup(options); const result = await api.checkSendReceipt(null) as unknown as Record<string, unknown>;
    assert.equal(calls.preparedSubmissions, 0); assert.equal(result.unsent, undefined, "it never says that nothing was sent"); return result;
  };
  const none = await answer({}); assert.equal(none.pending, undefined); assert.match(String(none.error), /Check your wallet history/);
  for (const options of [{ liveReview: true }, { liveReview: "unavailable" }, { latestReceipt: "unavailable" }] as const) {
    const result = await answer(options); assert.equal(result.pending, true, JSON.stringify(options)); assert.equal(result.hash, null);
  }
  // The newest receipt may be another transfer's: neither it nor what became of it is ever given for the one that was meant.
  const found = await answer({ reviewOpen: false, latestReceipt: { intent_id: lostReview }, ownReceipt: { status: "pending", hash } });
  assert.equal(found.pending, true); assert.equal(found.hash, null); assert.equal(found.receiptId, undefined);
  for (const status of ["expired", "failed", "confirmed"]) {
    const settled = await answer({ reviewOpen: false, latestReceipt: { intent_id: lostReview }, ownReceipt: { status, hash } });
    assert.equal(settled.ok, false); assert.equal(settled.expired, undefined); assert.equal(settled.pending, undefined); assert.match(String(settled.error), /Check your wallet history/);
  }
  assert.equal((await answer({ liveReview: true, latestReceipt: { intent_id: lostReview }, ownReceipt: { status: "expired", hash } })).pending, true);
  // On the screen: a button to ask (it also asks by itself, e2e/send-connection.spec.ts), and unlocked by the answer.
  const waiting = sendSetup({ storage: new Map([[unresolvedKey, "unknown"]]), receiptStatus: { ok: false, pending: true, hash: null, error: "Still working" } as unknown as Result });
  await waiting.click("Check submitted transaction"); assert.deepEqual(waiting.calls.receiptChecks, [null]);
  assert.equal(waiting.button("Review transfer"), undefined); assert.equal(waiting.storage.get(unresolvedKey), "unknown");
  const free = sendSetup({ storage: new Map([[unresolvedKey, "unknown"]]), receiptStatus: none as unknown as Result });
  await free.click("Check submitted transaction"); assert.ok(free.button("Review transfer")); assert.equal(free.storage.has(unresolvedKey), false); assert.equal(free.calls.transfers, 0);
});
test("a lost Send stays with the account that made it, also after somebody else signed in in this tab", async () => {
  const unread = { ok: false, pending: true, hash: null, error: "The status check is unavailable." } as unknown as Result;
  const mine = sendSetup({ owner: "a", transfer: "throw", receiptStatus: unread }); mine.amount("100"); await mine.click("Review transfer"); await mine.click("Send");
  const { storage } = mine, kept = `unknown:${lostReview}`; assert.equal(storage.get(`${unresolvedKey}:a`), kept);
  // The next account gets the form, asks nothing, and its own transfer leaves the marker alone.
  const other = sendSetup({ owner: "b", storage, transfer: { ok: false, error: "Definitive rejection" } });
  assert.deepEqual(other.calls.receiptChecks, []); other.amount("100"); await other.click("Review transfer"); await other.click("Send");
  assert.equal(other.calls.transfers, 1); assert.equal(storage.get(`${unresolvedKey}:a`), kept);
  const back = sendSetup({ owner: "a", storage, receiptStatus: unread }); await back.click("Check submitted transaction");
  assert.deepEqual(back.calls.receiptChecks, [lostReview]); assert.equal(back.button("Review transfer"), undefined);
  // A marker that names no account, from a build that did not know one: the server says whose it is not.
  const theirs = `unknown:${receiptId}`, shared = new Map([[unresolvedKey, theirs]]), foreign = { ok: false, foreign: true, error: "This transfer was started from another account. Sign in with that account to check it." } as unknown as Result;
  const guest = sendSetup({ owner: "b", storage: shared, receiptStatus: foreign, transfer: { ok: false, error: "Definitive rejection" } }); await guest.click("Check submitted transaction");
  assert.match(text(guest.tree), /started from another account/); assert.equal(shared.get(unresolvedKey), theirs);
  guest.amount("100"); await guest.click("Review transfer"); await guest.click("Send");
  assert.equal(guest.calls.transfers, 1); assert.equal(shared.get(unresolvedKey), theirs);
});
test("a lost Send locks the same open screen again once its account is back from a switch in another tab", async () => {
  const unread = { ok: false, pending: true, hash: null, error: "The status check is unavailable." } as unknown as Result;
  const options: Parameters<typeof sendSetup>[0] = { owner: "a", transfer: "throw", receiptStatus: unread }, kept = `unknown:${lostReview}`;
  const screen = sendSetup(options); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  assert.equal(screen.calls.transfers, 1); assert.equal(screen.storage.get(`${unresolvedKey}:a`), kept);
  // Another tab signs in as B: this screen's check hears that the transfer is not B's, and B gets the form.
  options.owner = "b"; options.receiptStatus = { ok: false, foreign: true, error: "This transfer was started from another account. Sign in with that account to check it." } as unknown as Result;
  await screen.click("Check submitted transaction"); assert.ok(screen.button("Review transfer")); assert.equal(screen.storage.get(`${unresolvedKey}:a`), kept);
  // A signs in again there: Review asks about the first transfer, it never opens a second one.
  options.owner = "a"; options.receiptStatus = unread;
  screen.amount("100"); await screen.click("Review transfer");
  assert.equal(screen.button("Send"), undefined); assert.ok(screen.button("Check submitted transaction"));
  assert.equal(screen.calls.transfers, 1); assert.equal(screen.storage.get(`${unresolvedKey}:a`), kept);
});
test("an answer that arrives after the account changed never unlocks or replaces what another account left", async () => {
  // A's check is answered for B, who signed in meanwhile: that says nothing about A, whose lock is back with A.
  let answer!: (result: Result) => void;
  const kept = `unknown:${lostReview}`, storage = new Map([[`${unresolvedKey}:a`, kept]]);
  const options: Parameters<typeof sendSetup>[0] = { owner: "a", storage, receiptStatus: new Promise<Result>(resolve => { answer = resolve; }) as unknown as Result };
  const screen = sendSetup(options); screen.begin(screen.button("Check submitted transaction")!.props.onClick as () => void);
  options.owner = "b"; answer({ ok: false, foreign: true, error: "This transfer was started from another account." } as unknown as Result); await screen.settle();
  options.owner = "a"; screen.amount("100"); await screen.click("Review transfer");
  assert.equal(screen.button("Send"), undefined); assert.ok(screen.button("Check submitted transaction")); assert.equal(storage.get(`${unresolvedKey}:a`), kept);
  // A's Send is answered "pending" with B signed in, or after a later Send of A's own: neither marker is written over.
  for (const [owner, key] of [["b", `${unresolvedKey}:b`], ["a", `${unresolvedKey}:a`]] as const) {
    let sent!: (result: Result) => void;
    const markers = new Map<string, string>(), other = `unknown:${receiptId}`;
    const sending: Parameters<typeof sendSetup>[0] = { owner: "a", storage: markers, transfer: new Promise<Result>(resolve => { sent = resolve; }) };
    const send = sendSetup(sending); send.amount("100"); await send.click("Review transfer"); send.begin(send.button("Send")!.props.onClick as () => void);
    sending.owner = owner; markers.set(key, other);
    sent({ ok: false, pending: true, hash, receiptId: lostReview, error: "Still checking" } as unknown as Result); await send.settle();
    assert.equal(markers.get(key), other); assert.ok(send.button("Check submitted transaction")); assert.equal(send.calls.transfers, 1);
  }
});
test("a late answer about one transfer leaves the marker of a later one alone", async () => {
  for (const late of [{ ok: false, unsent: true, error: "Nothing left your wallet." }, { ok: false, pending: true, hash: otherHash, receiptId, error: "Still checking" }] as unknown as Result[]) {
    let answer!: (result: Result) => void;
    const storage = new Map([[unresolvedKey, `unknown:${receiptId}`]]);
    const left = sendSetup({ storage, receiptStatus: new Promise<Result>(resolve => { answer = resolve; }) as unknown as Result });
    left.begin(left.button("Check submitted transaction")!.props.onClick as () => void);
    // The person left that screen; a later Send was made, and its answer was lost.
    storage.set(unresolvedKey, `unknown:${lostReview}`);
    answer(late); await left.settle();
    assert.equal(storage.get(unresolvedKey), `unknown:${lostReview}`);
  }
});
test("Send fails before submission when session retention is unavailable", async () => {
  const screen = sendSetup({ unavailable: true }); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  assert.equal(screen.calls.transfers, 0); assert.match(text(screen.tree), /Sending is blocked/);
});
test("definitive Send failures clear the marker and remain retryable without saved-success claims", async () => {
  const screen = sendSetup({ transfer: { ok: false, error: "Definitive rejection" } }); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Send");
  assert.equal(screen.storage.has(unresolvedKey), false); assert.ok(screen.button("Review transfer")); assert.equal(nodes(screen.tree).some(n => n.type === "SuccessMotion" || n.type === "WalletReceipt"), false);
});
test("local preview ignores real unresolved markers and performs no status lookup or marker write", async () => {
  const screen = sendSetup({ preview: true, storage: new Map([[unresolvedKey, otherHash]]) }); screen.amount("100"); await screen.click("Review transfer"); await screen.click("Confirm local demo");
  assert.equal(screen.calls.transfers, 0); assert.equal(screen.calls.statuses, 0); assert.equal(screen.calls.writes, 0); assert.equal(screen.calls.localRecords, 1); assert.equal(screen.storage.get(unresolvedKey), otherHash);
});

test("an in-flight transfer animates waiting, blocks a duplicate, and shows success only after confirmation", async () => {
  let confirm!: (result: Result) => void;
  const response = new Promise<Result>(resolve => { confirm = resolve; });
  const screen = sendSetup({ transfer: response }); screen.amount("100"); await screen.click("Review transfer");
  const submit = screen.button("Send")!.props.onClick as () => void;
  screen.begin(submit);
  const wait = nodes(screen.tree).find(n => n.props.role === "status" && /Sending/.test(text(n)));
  assert.ok(wait); assert.match(text(wait), /Keep this page open/);
  assert.ok(nodes(wait).some(n => n.type === "SendingMark")); assert.ok(nodes(wait).some(n => n.type === "SendingDots"));
  assert.equal(nodes(screen.tree).some(n => n.type === "SuccessMotion" || n.type === "WalletReceipt"), false);
  assert.equal(screen.storage.get(unresolvedKey), `unknown:${lostReview}`);
  assert.equal(screen.button("Send"), undefined);
  screen.begin(submit); assert.equal(screen.calls.transfers, 1);
  confirm({ ok: true, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, to: "recipient-public", amountStroops: "153846154" } as Result);
  await screen.settle();
  assert.equal(nodes(screen.tree).some(n => n.type === "TransferMotion"), false);
  // The v4.2 success screen (ReceiptView success mode): heading, rows, Share and Done.
  const success = nodes(screen.tree).find(n => n.type === "WalletReceipt");
  assert.ok(success); assert.equal(success.props.shareLabel, "Share"); assert.equal(success.props.doneLabel, "Done");
  assert.equal(screen.storage.has(unresolvedKey), false);
  assert.match(text(screen.tree), /15\.3846154\s*Testnet XLM/);
  assert.ok(nodes(screen.tree).some(n => n.type === "ReceiptRoute")); assert.equal(screen.calls.transfers, 1);
});

test("a pending result or lost response stops waiting without ever showing a successful animation", async () => {
  for (const outcome of [{ ok: false, pending: true, hash, error: "Still checking" }, "throw" as const]) {
    let complete!: (result: Result) => void;
    const response = new Promise<Result>(resolve => { complete = resolve; });
    const screen = sendSetup({ transfer: outcome === "throw" ? outcome : response });
    screen.amount("100"); await screen.click("Review transfer");
    const submit = screen.button("Send")!.props.onClick as () => void;
    screen.begin(submit);
    if (outcome !== "throw") complete(outcome);
    await screen.settle();
    assert.equal(nodes(screen.tree).some(n => n.type === "TransferMotion" || n.type === "SuccessMotion" || n.type === "WalletReceipt"), false);
    assert.equal(screen.button("Send"), undefined);
    assert.equal(screen.storage.get(unresolvedKey), outcome === "throw" ? `${hash}:${lostReview}` : hash);
    screen.begin(submit); assert.equal(screen.calls.transfers, 1);
  }
});

test("status reconciliation animates a read-only check, not a new transfer", async () => {
  let complete!: (result: Result) => void;
  const response = new Promise<Result>(resolve => { complete = resolve; });
  const screen = sendSetup({ storage: new Map([[unresolvedKey, hash]]), status: response });
  const check = screen.button("Check submitted transaction")!.props.onClick as () => void;
  screen.begin(check);
  assert.equal(nodes(screen.tree).find(n => n.type === "TransferMotion")?.props.title, "Checking the original transaction…");
  assert.equal(nodes(screen.tree).some(n => n.type === "SuccessMotion" || n.type === "WalletReceipt"), false);
  screen.begin(check); assert.equal(screen.calls.statuses, 1); assert.equal(screen.calls.transfers, 0);
  complete({ ok: true, link: `https://stellar.expert/explorer/testnet/tx/${hash}` } as Result);
  await screen.settle();
  const receipt = nodes(screen.tree).find(n => n.type === "WalletReceipt");
  assert.ok(receipt); assert.equal(receipt.props.shareLabel, "Share"); assert.equal(receipt.props.doneLabel, "Done"); assert.equal(screen.calls.transfers, 0);
});

test("transfer motion remains semantic and honors reduced motion without hiding confirmation", () => {
  const sendSource = readFileSync(new URL("../components/screens/SendScreen.tsx", import.meta.url), "utf8");
  const sendCss = readFileSync(new URL("../components/screens/SendRevamp.module.css", import.meta.url), "utf8");
  const sendingSource = readFileSync(new URL("../components/wallet/SendingMark.tsx", import.meta.url), "utf8");
  const sendingCss = readFileSync(new URL("../components/wallet/SendingMark.module.css", import.meta.url), "utf8");
  const pendingSource = readFileSync(new URL("../components/ui/TransferMotion.tsx", import.meta.url), "utf8");
  const pendingCss = readFileSync(new URL("../components/ui/TransferMotion.module.css", import.meta.url), "utf8");
  const successSource = readFileSync(new URL("../components/ui/SuccessMotion.tsx", import.meta.url), "utf8");
  const successCss = readFileSync(new URL("../components/ui/SuccessMotion.module.css", import.meta.url), "utf8");
  assert.match(pendingSource, /role="status" aria-live="polite"/);
  // Reduced motion stops every animation through the one global switch (globals.css, source index.css); a file keeps
  // a reduced-motion rule only for a still state of its own (the success check drawn in full).
  const globalsCss = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(globalsCss, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}\s*\}/);
  for (const css of [pendingCss, sendingCss, sendCss]) assert.doesNotMatch(css, /prefers-reduced-motion/);
  assert.match(successCss, /prefers-reduced-motion:reduce/);
  assert.match(sendSource, /role="status" aria-live="polite" aria-atomic="true"/);
  // The Sending mark (src/components/SendingMark.tsx) carries the plane and its still drawing for reduced motion.
  assert.match(sendSource, /<SendingMark \/>/); assert.match(sendSource, /<SendingDots \/>/);
  assert.match(sendingSource, /sending\.gif/); assert.match(sendingSource, /sending-still\.png/);
  assert.match(sendingSource, /prefers-reduced-motion: reduce/);
  assert.match(successSource, /role="status"/); assert.match(successCss, /stroke-dashoffset:0/);
  assert.doesNotMatch(pendingSource + successSource, /setTimeout|setInterval/);
  assert.match(successSource, /span className={styles.markWrap}/);
});

// ── Tip the organizer (lib/organizer-tip.ts, app/organizer-tip-actions.ts) ──────────────────────────────────────────
// A tip is a username Send whose saved review carries `context`; the intent digest covers the payload, so the context
// cannot change after review, and Confirm checks it against what the screen reviewed before any signer is read.
const tipContextFor = (organizerWallet: string, showUsername = true) => ({ kind: "tip", organizerWallet, showUsername });

test("a tip review binds its context (organizer wallet, display choice) into the saved payload, for XLM and USDC", async () => {
  const xlm = actionsSetup({ recipient: sendRecipient });
  assert.equal((await xlm.api.prepareUsernameSend("jamamam", "3595427709", sendRecipient, tipContextFor(sendRecipient))).ok, true);
  assert.deepEqual(plain(xlm.calls.intentPayloads[0]), { network: "Testnet", username: "jamamam", sender: arisanSender, recipient: sendRecipient,
    amountStroops: "3595427709", context: tipContextFor(sendRecipient) });
  const usdc = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview() });
  assert.equal((await usdc.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient, tipContextFor(sendRecipient, false))).ok, true);
  assert.deepEqual(plain(usdc.calls.intentPayloads[0]), { network: "Testnet", username: "jamamam", sender: arisanSender, recipient: sendRecipient,
    asset: "USDC", amountUnits: "50000000", context: tipContextFor(sendRecipient, false), tipRouter: TIP_ROUTER });
  // A plain Send's payload is unchanged: no context key at all.
  const send = actionsSetup({ recipient: sendRecipient });
  await send.api.prepareUsernameSend("jamamam", "3595427709", sendRecipient);
  assert.equal("context" in plain(send.calls.intentPayloads[0]), false);
  // A context for a wallet other than the reviewed recipient, or any other shape, is refused before anything is read.
  const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 37)).publicKey();
  for (const bad of [tipContextFor(other), { ...tipContextFor(sendRecipient), kind: "donation" }, { ...tipContextFor(sendRecipient), extra: 1 },
    { kind: "tip", organizerWallet: sendRecipient }, { ...tipContextFor(sendRecipient), showUsername: "yes" }, "tip", null]) {
    const { api, calls } = actionsSetup({ recipient: sendRecipient });
    const result = await api.prepareUsernameSend("jamamam", "3595427709", sendRecipient, bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.equal(calls.registryReads + calls.spendingReads + calls.prepared + calls.intentCreates, 0, JSON.stringify(bad));
  }
});

test("a tip confirms only as the same tip: never as a plain Send, never with another organizer or display choice", async () => {
  const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 37)).publicKey();
  const cases: { prepared?: Record<string, unknown>; reviewed?: unknown; ok: boolean }[] = [
    { prepared: tipContextFor(sendRecipient), reviewed: tipContextFor(sendRecipient), ok: true },
    { prepared: tipContextFor(sendRecipient), reviewed: undefined, ok: false },
    { prepared: undefined, reviewed: tipContextFor(sendRecipient), ok: false },
    { prepared: tipContextFor(sendRecipient, true), reviewed: tipContextFor(sendRecipient, false), ok: false },
    { prepared: tipContextFor(sendRecipient), reviewed: tipContextFor(other), ok: false },
    { prepared: undefined, reviewed: undefined, ok: true },
  ];
  for (const { prepared, reviewed, ok } of cases) {
    const label = JSON.stringify({ prepared, reviewed });
    const { api, calls } = actionsSetup({ recipient: sendRecipient, result: { ok: true, hash } });
    assert.equal((await api.prepareUsernameSend("jamamam", "3595427709", sendRecipient, prepared)).ok, true, label);
    const result = await api.confirmUsernameSend(sendIntent, undefined, reviewed);
    assert.equal(result.ok, ok, label);
    assert.equal(calls.preparedSubmissions, ok ? 1 : 0, label);
    if (!ok) { assert.equal(calls.signers, 0, label); assert.equal(result.error, "The saved transfer details are invalid. Review the transaction again.", label); }
  }
  // Confirm records a confirmed tip on the server, under the reviewed intent's id; a plain Send records nothing.
  const recorded = actionsSetup({ recipient: sendRecipient, result: { ok: true, hash } });
  await recorded.api.prepareUsernameSend("jamamam", "3595427709", sendRecipient, tipContextFor(sendRecipient, false));
  const tipped = await recorded.api.confirmUsernameSend(sendIntent, undefined, tipContextFor(sendRecipient, false));
  assert.equal(tipped.tipId, sendIntent);
  assert.deepEqual(plain(recorded.calls.tipRecords), [{ intentId: sendIntent, ownerId: "00000000-0000-4000-8000-000000000001", tipperWallet: arisanSender,
    organizerWallet: sendRecipient, asset: "XLM", amountUnits: "3595427709", organizerUnits: null, showUsername: false, transactionHash: hash }]);
  // The row write failing (the migration missing, an insert error) never fails the confirmed tip.
  const failing = actionsSetup({ recipient: sendRecipient, result: { ok: true, hash }, tipRecordFails: true });
  await failing.api.prepareUsernameSend("jamamam", "100", sendRecipient, tipContextFor(sendRecipient));
  const kept = await failing.api.confirmUsernameSend(sendIntent, undefined, tipContextFor(sendRecipient));
  assert.equal(kept.ok, true); assert.equal(kept.tipId, null);
  // Pending: nothing is recorded here (the reconcile does it once Stellar confirms the reviewed hash).
  const pending = actionsSetup({ recipient: sendRecipient });
  await pending.api.prepareUsernameSend("jamamam", "100", sendRecipient, tipContextFor(sendRecipient));
  assert.equal((await pending.api.confirmUsernameSend(sendIntent, undefined, tipContextFor(sendRecipient))).pending, true);
  assert.deepEqual(pending.calls.tipRecords, []);
  const sendOnly = actionsSetup({ recipient: sendRecipient, result: { ok: true, hash } });
  await sendOnly.api.prepareUsernameSend("jamamam", "100", sendRecipient);
  const sent = await sendOnly.api.confirmUsernameSend(sendIntent);
  assert.equal("tipId" in plain(sent), false); assert.deepEqual(sendOnly.calls.tipRecords, []);
  // A saved tip whose context was edited after review (as a tampered row would look) no longer matches the reviewed tip.
  const tampered = actionsSetup({ recipient: sendRecipient, result: { ok: true, hash } });
  await tampered.api.prepareUsernameSend("jamamam", "100", sendRecipient, tipContextFor(sendRecipient, false));
  tampered.tamper(payload => { (payload.context as Record<string, unknown>).showUsername = true; });
  assert.equal((await tampered.api.confirmUsernameSend(sendIntent, undefined, tipContextFor(sendRecipient, false))).ok, false);
  assert.equal(tampered.calls.preparedSubmissions, 0);
  // The check runs before the signer is read.
  const confirm = actionsCode.slice(actionsCode.indexOf("async function confirmUsernameSend"), actionsCode.indexOf("async function cancelUsernameSend"));
  assert.ok(confirm.indexOf("sendContextMatches") > 0 && confirm.indexOf("sendContextMatches") < confirm.indexOf("getConfirmSigning"));
});

test("a USDC tip goes through the pinned tip router: one transaction, 98% to the organizer, 1% to the Vault and 1% to Salapi", async () => {
  const { api, calls } = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
  const prepared = await api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient, tipContextFor(sendRecipient, false));
  assert.equal(prepared.ok, true); assert.equal(prepared.routed, true);
  // tip(from, to, amount) on CONTRACTS.tipRouterUsdc with the whole amount: the contract splits it.
  assert.deepEqual(Array.from(calls.preparedArgs ?? []), [arisanSender, TIP_ROUTER, "tip", arisanSender, sendRecipient, 50_000_000n]);
  const result = await api.confirmUsernameSend(sendIntent, "USDC", tipContextFor(sendRecipient, false));
  assert.equal(result.ok, true); assert.equal(result.routed, true); assert.equal(result.tipId, sendIntent);
  assert.deepEqual(Array.from(calls.submittedArgs ?? []), [arisanSender, TIP_ROUTER, "tip", arisanSender, sendRecipient, 50_000_000n]);
  // $5.00: $0.05 to the Vault, $0.05 to Salapi, $4.90 to the organizer. The row keeps the tip and the organizer's part.
  assert.deepEqual(plain(calls.tipRecords), [{ intentId: sendIntent, ownerId: "00000000-0000-4000-8000-000000000001", tipperWallet: arisanSender,
    organizerWallet: sendRecipient, asset: "USDC", amountUnits: "50000000", organizerUnits: "49000000", showUsername: false, transactionHash: hash }]);
  // A plain USDC Send is still a USDC SAC transfer, with no router in its saved review.
  const send = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
  const plainSend = await send.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
  assert.equal("routed" in plain(plainSend), false);
  assert.equal(send.calls.preparedArgs?.[1], "usdc-token"); assert.equal("tipRouter" in plain(send.calls.intentPayloads[0]), false);
  // A saved review naming another router, or a router without a tip, is never submitted.
  const elsewhere = StrKey.encodeContract(Buffer.alloc(32, 9));
  for (const change of [(payload: Record<string, unknown>) => { payload.tipRouter = elsewhere; }, (payload: Record<string, unknown>) => { payload.tipRouter = "router"; }]) {
    const swapped = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
    await swapped.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient, tipContextFor(sendRecipient, false));
    swapped.tamper(change);
    assert.equal((await swapped.api.confirmUsernameSend(sendIntent, "USDC", tipContextFor(sendRecipient, false))).ok, false);
    assert.equal(swapped.calls.preparedSubmissions, 0); assert.deepEqual(swapped.calls.tipRecords, []);
  }
  const stray = actionsSetup({ recipient: sendRecipient, rollout: usdcPreview(), result: { ok: true, hash } });
  await stray.api.prepareUsernameSend("jamamam", { asset: "USDC", usd: "5" }, sendRecipient);
  stray.tamper(payload => { payload.tipRouter = TIP_ROUTER; });
  assert.equal((await stray.api.confirmUsernameSend(sendIntent, "USDC")).ok, false);
  assert.equal(stray.calls.preparedSubmissions, 0);
});
