// Cause v5 cause wallets (20261220140000_cause_wallets.sql, lib/server/causeWallet.ts) and the exchange forward payment
// (lib/server/causeForwardPayment.ts). Isolated fixtures only: no request leaves the process, every key is made here,
// nothing is signed for a real account and nothing is submitted to a network.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import * as sdk from "@stellar/stellar-sdk";
import { Account, Asset, BASE_FEE, Keypair, Memo, MuxedAccount, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import * as walletActivity from "../lib/wallet-activity.ts";
import * as walletCrypto from "../lib/server/walletCrypto.ts";
import { appRequire } from "./app-require.ts";
import { strict } from "./usdc-registry-fixture.mts";

// This file runs in its own process (node --test); walletCrypto reads the key from the environment on each call.
process.env.WALLET_ENC_KEY = Buffer.alloc(32, 29).toString("base64");

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

const USDC = new Asset("USDC", walletActivity.USDC_TESTNET_ISSUER);
const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 81));
const exchange = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 82));
const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 83));
const muxed = new MuxedAccount(new Account(exchange.publicKey(), "0"), "9007199254740993").accountId();
const U64_MAX = 18_446_744_073_709_551_615n;

// ── Migration ──────────────────────────────────────────────────────────────────────────────────────────────────────

const MIGRATION = "20261220140000_cause_wallets.sql";
/** What Postgres runs: comments dropped, split on ";" outside $$ bodies, whitespace collapsed. (No "--" inside this
 *  file's SQL, and no ";" inside its string literals.) */
function statementsOf(sql: string): string[] {
  const code = sql.split("\n").map(line => line.replace(/--.*$/, "")).join("\n");
  const out: string[] = [];
  let current = "";
  let body = false;
  for (let i = 0; i < code.length; i++) {
    if (code.startsWith("$$", i)) { body = !body; current += "$$"; i++; }
    else if (code[i] === ";" && !body) { out.push(current); current = ""; }
    else current += code[i];
  }
  assert.equal(body, false, "unterminated $$ body");
  return [...out, current].map(statement => statement.replace(/\s+/g, " ").trim()).filter(Boolean);
}

test("the migration is additive, sorts after the draft tables and runs exactly these statements", () => {
  const all = readdirSync(new URL("supabase/migrations/", root)).filter(name => name.endsWith(".sql")).sort();
  for (const dependency of ["20261130140000_cause_campaign_v2.sql", "20261220130000_cause_v4_claim_fee.sql"])
    assert.ok(all.includes(dependency) && dependency < MIGRATION, `${dependency} sorts before it`);
  assert.equal(new Set(all.map(name => name.slice(0, 14))).size, all.length, "one file per schema_migrations version");
  assert.deepEqual(statementsOf(read(`supabase/migrations/${MIGRATION}`)), [
    "begin",
    // Every check is named, so a later migration can find and replace it.
    "create table if not exists public.cause_wallets ( id uuid primary key default gen_random_uuid(), draft_id uuid not null unique references public.cause_campaign_v2_drafts (draft_id) on delete restrict, owner_id uuid not null, contract_id text constraint cause_wallets_contract_id_check check (contract_id ~ '^C[A-Z2-7]{55}$'), campaign_id bigint constraint cause_wallets_campaign_id_check check (campaign_id > 0), public_key text not null unique constraint cause_wallets_public_key_check check (public_key ~ '^G[A-Z2-7]{55}$'), secret_cipher text not null constraint cause_wallets_cipher_check check (secret_cipher ~ '^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'), state text not null default 'pending' constraint cause_wallets_state_check check (state in ('pending', 'ready')), created_at timestamptz not null default now(), ready_at timestamptz, constraint cause_wallets_ready_check check (state = 'pending' or (contract_id is not null and campaign_id is not null and ready_at is not null)) )",
    // Write-once, for every role: the key, draft and owner never change, a recorded contract or campaign never changes,
    // and 'ready' never goes back. A plain (invoker) function with an empty search_path, like the newer migrations.
    "create or replace function public.cause_wallets_write_once() returns trigger language plpgsql security invoker set search_path = '' as $$ begin if new.draft_id is distinct from old.draft_id or new.owner_id is distinct from old.owner_id or new.public_key is distinct from old.public_key or new.secret_cipher is distinct from old.secret_cipher or old.contract_id is not null and new.contract_id is distinct from old.contract_id or old.campaign_id is not null and new.campaign_id is distinct from old.campaign_id or old.state = 'ready' and new.state is distinct from 'ready' then raise exception 'cause_wallets rows are write-once: the key, the draft and the recorded cause never change'; end if; return new; end; $$",
    "drop trigger if exists cause_wallets_write_once on public.cause_wallets",
    "create trigger cause_wallets_write_once before update on public.cause_wallets for each row execute function public.cause_wallets_write_once()",
    "alter table public.cause_wallets enable row level security",
    // service_role too: Supabase's default privileges would otherwise leave it delete.
    "revoke all on public.cause_wallets from public, anon, authenticated, service_role",
    "grant select, insert, update (contract_id, campaign_id, state, ready_at) on public.cause_wallets to service_role",
    "drop policy if exists \"cause_wallets_no_client_access\" on public.cause_wallets",
    "create policy \"cause_wallets_no_client_access\" on public.cause_wallets as restrictive for all to anon, authenticated using (false) with check (false)",
    "commit",
  ]);
  // The draft table the Cause v2/v3/v4 publish path writes, and its key.
  assert.match(read("lib/server/causeDeployments.ts"), /draftsTable: "cause_campaign_v2_drafts"/);
  assert.match(read("supabase/migrations/20261130140000_cause_campaign_v2.sql"), /cause_campaign_v2_drafts \(\s*draft_id uuid primary key/);
});

test("the cipher format check refuses a raw Stellar secret and accepts encryptSecret's blob", () => {
  const check = /^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/;
  assert.ok(read(`supabase/migrations/${MIGRATION}`).includes(`secret_cipher ~ '${check.source}'`));
  assert.match(walletCrypto.encryptSecret(wallet.secret(), "cause-wallet:v5:x"), check);
  assert.doesNotMatch(wallet.secret(), check);
});

test("a cipher blob with a shortened authentication tag is refused", () => {
  const [iv, tag, body] = walletCrypto.encryptSecret("isolated").split(":");
  const short = Buffer.from(tag, "base64").subarray(0, 4).toString("base64");
  assert.throws(() => walletCrypto.decryptSecret([iv, short, body].join(":")), /decryption failed/);
  assert.equal(walletCrypto.decryptSecret([iv, tag, body].join(":")), "isolated");
});

// ── Source boundaries ──────────────────────────────────────────────────────────────────────────────────────────────

function sources(directory: string): string[] {
  return readdirSync(new URL(directory, root)).flatMap(name => {
    const path = `${directory}${name}`;
    if (statSync(new URL(path, root)).isDirectory()) return sources(`${path}/`);
    return /\.(ts|tsx|mts|mjs|js|sql)$/.test(name) ? [path] : [];
  });
}

test("only causeWallet.ts, account deletion's row count, a return's address, the admin panel's owner of a wallet, the receipt check and the migration name the table, and causeWallet.ts returns no secret", () => {
  const files = ["app/", "components/", "lib/", "scripts/", "supabase/"].flatMap(sources)
    .filter(path => !["scripts/cause-wallet.test.mts", "scripts/account-deletion.test.mts"].includes(path));
  assert.deepEqual(files.filter(path => /cause_wallets|cause-wallet/.test(read(path))),
    ["lib/server/accountDeletion.ts", "lib/server/accountSegments.ts", "lib/server/causeReceipts.ts", "lib/server/causeV5Returns.ts", "lib/server/causeWallet.ts", "scripts/account-segments.test.mts", "scripts/cause-receipts.test.mts", "scripts/cause-v5-create.test.mts", "scripts/cause-v5-return.test.mts", "scripts/cause-v5-world.mts", `supabase/migrations/${MIGRATION}`]);
  // Account deletion only asks whether the owner has a row; it never reads a key column.
  assert.deepEqual(read("lib/server/accountDeletion.ts").match(/from\("cause_wallets"\)[^;]*;/g),
    ['from("cause_wallets").select("draft_id").eq("owner_id", userId).limit(1);']);
  // A return only asks for the address that pays it.
  assert.deepEqual(read("lib/server/causeV5Returns.ts").match(/from\("cause_wallets"\)\.select\([^)]*\)/g), ['from("cause_wallets").select("public_key")']);
  // The admin panel asks who created the cause behind a wallet: the address and its owner, never a key column.
  assert.deepEqual(read("lib/server/accountSegments.ts").match(/from\("cause_wallets"\)\.select\([^)]*\)/g), ['from("cause_wallets").select("public_key, owner_id")']);
  // The receipt check asks which address belongs to which cause, to compare a payment with Stellar; never a key column.
  assert.deepEqual(read("lib/server/causeReceipts.ts").match(/from\("cause_wallets"\)\.select\([^)]*\)/g), ['from("cause_wallets").select("id,contract_id,campaign_id::text,public_key")']);
  // package.json names only this test file (its suite entry).
  assert.deepEqual(read("package.json").match(/cause_wallets|cause-wallet[^"\s]*/g), ["cause-wallet.test.mts"]);
  const code = read("lib/server/causeWallet.ts");
  assert.deepEqual([...code.matchAll(/decryptSecret\(([^)]*)\)/g)].map(match => match[1]),
    ["row.secret_cipher, associatedData(row.public_key"]);
  assert.deepEqual(code.match(/^export .*$/gm)?.map(line => line.replace(/\(.*$/, "")), [
    "export async function causeWalletForDraft", "export async function ensureCauseWalletReady", "export async function ensureCauseWalletReadyFor",
    "export async function sendCauseForward", "export async function sendCauseReturn",
  ]);
  // The signers answer only whether Stellar confirmed the payment, and take the id of a saved row: no amount or address.
  assert.deepEqual([...code.matchAll(/^export async function \w+[\s\S]*?\): Promise<([^>]+)>/gm)].map(match => match[1]),
    ["{ publicKey: string }", "{ publicKey: string }", "void", "boolean", "boolean"]);
  assert.match(code, /sendCauseForward\(\{ withdrawalId, ownerId, reviewed \}: \{ withdrawalId: string; ownerId: string; reviewed: string \}\)/);
  assert.match(code, /sendCauseReturn\(\{ returnId \}: \{ returnId: string \}\)/);
  assert.equal(code.match(/\.sign\(/g)?.length, 1);
  assert.equal(code.match(/submitSignedPayment\(/g)?.length, 1);
  assert.match(code, /const putBack = await save\([^\n]*\n  if \(!putBack\) return false;\n  const sent = await submitSignedPayment\(/, "the hashes are saved before the payment is submitted, and one that could not be saved is not");
  for (const path of ["lib/server/causeWallet.ts", "lib/server/causeForwardPayment.ts"]) {
    assert.doesNotMatch(read(path), /console\./, path);
    assert.match(read(path), /^import "server-only";/, path);
  }
});

test("the forward payment builder is an inventoried money path and stellar.ts keeps its two-operation USDC payment", () => {
  assert.match(read("scripts/check-money-path.mjs"), /"lib\/server\/causeForwardPayment\.ts"/);
  assert.match(read("lib/server/stellar.ts"), /transaction\.operations\.length !== 2/);
});

// ── Forward payment builder ────────────────────────────────────────────────────────────────────────────────────────

type ForwardMemo = { type: "none" } | { type: "id"; value: bigint } | { type: "text"; value: string };
type Payment = { source: string; destination: string; amountStroops: bigint; memo: ForwardMemo };
type ForwardApi = {
  prepareCauseForwardPayment(input: Payment & { maxTimeSeconds: number }): Promise<{ xdr: string; hash: string; sequence: string; maxTime: string }>;
  parsedCauseForwardPayment(xdr: string, expected: Payment & { hash: string }): sdk.Transaction;
};

function forwardModule(passphrase = Networks.TESTNET) {
  const rpcCalls: string[] = [];
  class Server {
    async getNetwork() { rpcCalls.push("getNetwork"); return { passphrase }; }
    async getAccount(address: string) { rpcCalls.push(`getAccount:${address}`); return new Account(address, "41"); }
  }
  const api = appRequire({ stubs: {
    "@stellar/stellar-sdk": { rpc: { ...sdk.rpc, Server } },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/stellar": { RPC_URL: "https://isolated.invalid" },
  } })<ForwardApi>("@/lib/server/causeForwardPayment");
  return { api, rpcCalls };
}

const base: Payment = { source: wallet.publicKey(), destination: exchange.publicKey(), amountStroops: 150_000_000n,
  memo: { type: "id", value: 123_456n } };

test("builds one Circle USDC payment with the memo, an expiry and the hash to record", async () => {
  const { api, rpcCalls } = forwardModule();
  const before = Math.floor(Date.now() / 1000);
  const prepared = await api.prepareCauseForwardPayment({ ...base, maxTimeSeconds: 120 });
  const parsed = TransactionBuilder.fromXDR(prepared.xdr, Networks.TESTNET) as sdk.Transaction;
  assert.equal(parsed.operations.length, 1);
  const [payment] = parsed.operations;
  assert.equal(payment.type, "payment");
  if (payment.type !== "payment") return;
  assert.equal(payment.destination, exchange.publicKey());
  assert.equal(payment.source, undefined);
  assert.ok(payment.asset.equals(USDC));
  assert.equal(payment.amount, "15.0000000");
  assert.equal(parsed.source, wallet.publicKey());
  assert.equal(parsed.fee, BASE_FEE);
  assert.equal(parsed.memo.type, "id");
  assert.equal(parsed.memo.value, "123456");
  assert.equal(prepared.sequence, "42");
  assert.equal(parsed.sequence, "42");
  assert.equal(prepared.maxTime, parsed.timeBounds?.maxTime);
  const maxTime = BigInt(prepared.maxTime);
  assert.ok(maxTime >= BigInt(before + 120) && maxTime <= BigInt(before + 122), prepared.maxTime);
  assert.equal(prepared.hash, Buffer.from(parsed.hash()).toString("hex"));
  assert.deepEqual(rpcCalls, ["getNetwork", `getAccount:${wallet.publicKey()}`]);
  // What the later signer does: the recorded row's fields accept exactly this envelope.
  assert.equal(api.parsedCauseForwardPayment(prepared.xdr, { ...base, hash: prepared.hash }).operations.length, 1);
});

test("an M (muxed) destination is accepted by the installed SDK, without a memo", async () => {
  const { api } = forwardModule();
  const prepared = await api.prepareCauseForwardPayment({ ...base, destination: muxed, memo: { type: "none" }, maxTimeSeconds: 60 });
  const parsed = TransactionBuilder.fromXDR(prepared.xdr, Networks.TESTNET) as sdk.Transaction;
  const [payment] = parsed.operations;
  assert.equal(payment.type === "payment" && payment.destination, muxed);
  assert.equal(parsed.memo.type, "none");
  // A memo with an M destination is refused before any request, for MEMO_ID and MEMO_TEXT alike.
  for (const memo of [{ type: "id", value: 1n }, { type: "text", value: "1" }] as ForwardMemo[]) {
    const { api: fresh, rpcCalls } = forwardModule();
    await assert.rejects(fresh.prepareCauseForwardPayment({ ...base, destination: muxed, memo, maxTimeSeconds: 60 }), /invalid/);
    assert.deepEqual(rpcCalls, []);
  }
});

test("memo bounds: MEMO_ID up to u64 max, MEMO_TEXT 1 to 28 UTF-8 bytes", async () => {
  const { api } = forwardModule();
  const text28 = "é".repeat(14); // 28 bytes, 14 characters
  for (const memo of [{ type: "id", value: 0n }, { type: "id", value: U64_MAX }, { type: "text", value: text28 },
    { type: "text", value: "a".repeat(28) }, { type: "none" }] as ForwardMemo[]) {
    const prepared = await api.prepareCauseForwardPayment({ ...base, memo, maxTimeSeconds: 60 });
    assert.equal(api.parsedCauseForwardPayment(prepared.xdr, { ...base, memo, hash: prepared.hash }).memo.type, memo.type);
  }
  const { api: refusing, rpcCalls } = forwardModule();
  for (const memo of [{ type: "id", value: U64_MAX + 1n }, { type: "id", value: -1n }, { type: "id", value: 5 },
    { type: "text", value: "é".repeat(14) + "a" }, { type: "text", value: "a".repeat(29) }, { type: "text", value: "" },
    { type: "hash", value: "00" }, null] as unknown as ForwardMemo[])
    await assert.rejects(refusing.prepareCauseForwardPayment({ ...base, memo, maxTimeSeconds: 60 }), /invalid/, JSON.stringify(memo, (_, v) => typeof v === "bigint" ? `${v}n` : v));
  assert.deepEqual(rpcCalls, []);
});

test("refuses bad amounts, destinations, lifetimes and a non-Testnet RPC", async () => {
  const { api, rpcCalls } = forwardModule();
  const selfMuxed = new MuxedAccount(new Account(wallet.publicKey(), "0"), "7").accountId();
  for (const change of [{ amountStroops: 0n }, { amountStroops: -1n }, { amountStroops: 9_223_372_036_854_775_808n },
    { amountStroops: 150_000_000 }, { destination: wallet.publicKey() }, { destination: selfMuxed },
    { destination: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" }, { destination: "binance" },
    { source: muxed }, { maxTimeSeconds: 0 }, { maxTimeSeconds: 301 }, { maxTimeSeconds: 1.5 }, { maxTimeSeconds: Number.NaN }])
    await assert.rejects(api.prepareCauseForwardPayment({ ...base, maxTimeSeconds: 60, ...change } as Payment & { maxTimeSeconds: number }), /invalid/);
  assert.deepEqual(rpcCalls, []);
  const { api: mainnet } = forwardModule(Networks.PUBLIC);
  await assert.rejects(mainnet.prepareCauseForwardPayment({ ...base, maxTimeSeconds: 60 }), /not connected to Testnet/);
});

test("the output fits the sponsor fee-bump path: signed by the cause wallet, wrapped, inner hash unchanged", async () => {
  const { api } = forwardModule();
  const prepared = await api.prepareCauseForwardPayment({ ...base, maxTimeSeconds: 60 });
  const inner = api.parsedCauseForwardPayment(prepared.xdr, { ...base, hash: prepared.hash });
  inner.sign(wallet);
  const bump = TransactionBuilder.buildFeeBumpTransaction(other.publicKey(), BASE_FEE, inner, Networks.TESTNET);
  assert.equal(Buffer.from(bump.innerTransaction.hash()).toString("hex"), prepared.hash);
  assert.equal(bump.fee, "200");
  assert.equal(bump.innerTransaction.source, wallet.publicKey());
});

// ── Forward payment parser: each envelope below carries its own valid hash, so only the named rule can refuse it ──

function envelope({ operations = [Operation.payment({ destination: exchange.publicKey(), asset: USDC, amount: "15" })],
  memo = Memo.id("123456") as sdk.Memo, network = Networks.TESTNET, source = wallet.publicKey(), fee = BASE_FEE, timeout = 60,
  maxTime = undefined as number | undefined } = {}) {
  const builder = new TransactionBuilder(new Account(source, "41"), { fee, networkPassphrase: network,
    ...maxTime === undefined ? {} : { timebounds: { minTime: 0, maxTime } } });
  for (const operation of operations) builder.addOperation(operation);
  builder.addMemo(memo);
  const transaction = (maxTime === undefined ? builder.setTimeout(timeout) : builder).build();
  return { xdr: transaction.toXDR(), hash: Buffer.from(transaction.hash()).toString("hex") };
}

test("the parser refuses an expired envelope or one that lives more than 300 s (30 s of clock skew allowed)", () => {
  const { api } = forwardModule();
  const now = Math.floor(Date.now() / 1000);
  for (const maxTime of [now + 5, now + 300, now + 325]) {
    const candidate = envelope({ maxTime });
    assert.equal(api.parsedCauseForwardPayment(candidate.xdr, { ...base, hash: candidate.hash }).timeBounds?.maxTime, `${maxTime}`);
  }
  for (const maxTime of [0, now - 60, now, now + 400, now + 86_400]) {
    const candidate = envelope({ maxTime });
    assert.throws(() => api.parsedCauseForwardPayment(candidate.xdr, { ...base, hash: candidate.hash }), /expired or lives too long/, `${maxTime - now}`);
  }
});

test("the parser accepts the exact recorded forward and refuses every other envelope", () => {
  const { api } = forwardModule();
  const pay = (changes: Record<string, unknown> = {}) =>
    Operation.payment({ destination: exchange.publicKey(), asset: USDC, amount: "15", ...changes } as Parameters<typeof Operation.payment>[0]);
  const exact = envelope();
  assert.equal(api.parsedCauseForwardPayment(exact.xdr, { ...base, hash: exact.hash }).operations.length, 1);
  const refused: Array<[string, { xdr: string; hash: string }, Partial<Payment>?]> = [
    ["an extra payment", envelope({ operations: [pay(), pay({ destination: other.publicKey(), amount: "1" })] })],
    ["an extra non-payment operation", envelope({ operations: [pay(), Operation.bumpSequence({ bumpTo: "99" })] })],
    ["a native asset", envelope({ operations: [pay({ asset: Asset.native() })] })],
    ["another issuer's USDC", envelope({ operations: [pay({ asset: new Asset("USDC", other.publicKey()) })] })],
    ["another asset code", envelope({ operations: [pay({ asset: new Asset("USDT", walletActivity.USDC_TESTNET_ISSUER) })] })],
    ["another source", envelope({ source: other.publicKey() })],
    ["an operation source", envelope({ operations: [pay({ source: other.publicKey() })] })],
    ["another destination", envelope({ operations: [pay({ destination: other.publicKey() })] })],
    ["another amount", envelope({ operations: [pay({ amount: "15.0000001" })] })],
    ["another MEMO_ID", envelope({ memo: Memo.id("123457") })],
    ["a MEMO_TEXT of the same digits", envelope({ memo: Memo.text("123456") })],
    ["no memo", envelope({ memo: Memo.none() })],
    ["no expiry", envelope({ timeout: 0 })],
    ["a higher inner fee", envelope({ fee: "1000" })],
    ["the Mainnet passphrase", envelope({ network: Networks.PUBLIC })],
    ["a recorded hash of another envelope", { xdr: exact.xdr, hash: envelope({ memo: Memo.id("1") }).hash }],
    ["a memo when the recorded row has none", envelope(), { memo: { type: "none" } }],
    ["a memo with an M destination", envelope({ operations: [pay({ destination: muxed })] }), { destination: muxed }],
    ["text where the row has another text", envelope({ memo: Memo.text("deposit") }), { memo: { type: "text", value: "deposlt" } }],
    ["garbage", { xdr: "AAAA", hash: exact.hash }],
  ];
  for (const [name, candidate, expected = {}] of refused)
    assert.throws(() => api.parsedCauseForwardPayment(candidate.xdr, { ...base, ...expected, hash: candidate.hash }), /does not match|invalid|expired/, name);
  // A MEMO_TEXT is compared as UTF-8 text, so the matching one passes.
  const text = envelope({ memo: Memo.text("dépôt 42") });
  assert.equal(api.parsedCauseForwardPayment(text.xdr, { ...base, memo: { type: "text", value: "dépôt 42" }, hash: text.hash }).memo.type, "text");
});

// ── Cause wallet storage (fake Supabase, fake chain) ──────────────────────────────────────────────────────────────

type Row = Record<string, unknown> & { draft_id: string; public_key: string; secret_cipher: string };
type WalletApi = {
  causeWalletForDraft(input: { draftId: string; ownerId: string }): Promise<{ publicKey: string }>;
  ensureCauseWalletReady(input: { draftId: string; contractId: string; campaignId: bigint }): Promise<{ publicKey: string }>;
};

const DRAFT = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const STRANGER = "33333333-3333-4333-8333-333333333333";
const CONTRACT = sdk.StrKey.encodeContract(Buffer.alloc(32, 84));
const OTHER_CONTRACT = sdk.StrKey.encodeContract(Buffer.alloc(32, 85));
const UPDATABLE = new Set(["contract_id", "campaign_id", "state", "ready_at"]);
type Draft = { owner_id: string; status: string; contract_id: string; campaign_id: string | null };
/** A Cause v2/v3/v4 draft after markCauseV1Published: published, its contract and campaign recorded as text. */
const PUBLISHED: Draft = { owner_id: OWNER, status: "published", contract_id: CONTRACT, campaign_id: "7" };
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

/** The supabase-js calls causeWallet.ts makes, over in-memory rows. Update only touches the columns the grant allows,
 *  and refuses what the write-once trigger refuses. */
function fakeSupabase(drafts: Record<string, Draft>) {
  const rows: Row[] = [];
  const calls = { upserts: 0, updates: [] as Record<string, unknown>[] };
  const from = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let columns = "";
    let update: Record<string, unknown> | null = null;
    let returning = false;
    const source = (): Array<Record<string, unknown>> => table === "cause_campaign_v2_drafts"
      ? Object.entries(drafts).map(([draft_id, draft]) => ({ draft_id, ...draft }))
      : (assert.equal(table, "cause_wallets"), rows);
    const project = (row: Record<string, unknown>) => Object.fromEntries(columns.split(",")
      .map(column => column.trim().replace(/::text$/, "")).map(column => [column, row[column]]));
    const run = async () => {
      await tick();
      const hits = source().filter(row => filters.every(filter => filter(row)));
      if (!update) return { data: hits.map(project), error: null };
      for (const key of Object.keys(update)) assert.ok(UPDATABLE.has(key), `update of ${key} is not granted`);
      const changes = update;
      for (const row of hits) for (const column of ["contract_id", "campaign_id"])
        if (row[column] !== null && column in changes && changes[column] !== row[column]) return { data: null, error: { message: "write-once" } };
      if (hits.some(row => row.state === "ready" && "state" in changes && changes.state !== "ready")) return { data: null, error: { message: "write-once" } };
      calls.updates.push(changes);
      for (const row of hits) Object.assign(row, changes);
      return { data: returning ? hits.map(row => ({ draft_id: row.draft_id })) : null, error: null };
    };
    const query = {
      select(selected: string) { if (update) returning = true; else columns = selected; return query; },
      eq(column: string, value: unknown) { filters.push(row => row[column] === value); return query; },
      is(column: string, value: null) { filters.push(row => row[column] === value); return query; },
      update(values: Record<string, unknown>) { update = values; return query; },
      async upsert(row: Row, settings: { onConflict: string; ignoreDuplicates: boolean }) {
        assert.deepEqual(settings, { onConflict: "draft_id", ignoreDuplicates: true });
        assert.deepEqual(Object.keys(row).sort(), ["draft_id", "owner_id", "public_key", "secret_cipher"]);
        calls.upserts++;
        await tick();
        // insert ... on conflict (draft_id) do nothing
        if (!rows.some(existing => existing.draft_id === row.draft_id))
          rows.push({ ...row, contract_id: null, campaign_id: null, state: "pending", ready_at: null });
        return { error: null };
      },
      async maybeSingle() { const { data } = await run(); return { data: data?.[0] ?? null, error: null }; },
      then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return run().then(resolve, reject); },
    };
    return query;
  };
  return { client: { from }, rows, calls };
}

function walletModule({ drafts = { [DRAFT]: PUBLISHED } as Record<string, Draft>, line = "no_trustline", trustline = { ok: true, hash: "a".repeat(64), value: null } as unknown } = {}) {
  const db = fakeSupabase(drafts);
  const chain = { mints: 0, accounts: [] as string[], lineReads: 0, trustlines: [] as string[], secrets: new Set<string>(), line };
  const api = appRequire({ stubs: {
    "@stellar/stellar-sdk": { Keypair: {
      random: () => { chain.mints++; return Keypair.random(); },
      fromSecret: (secret: string) => Keypair.fromSecret(secret),
    } },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => db.client },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
    "@/lib/server/userWallet": { ensureWalletAccount: async (signer: { publicKey: string; secret: string; demo: boolean }) => {
      assert.equal(Keypair.fromSecret(signer.secret).publicKey(), signer.publicKey);
      assert.equal(signer.demo, false);
      chain.secrets.add(signer.secret);
      chain.accounts.push(signer.publicKey);
      return 0n;
    } },
    "@/lib/server/causeUsdcLines": { usdcLineState: async () => { chain.lineReads++; return chain.line; } },
    "@/lib/server/stellar": { setupUsdcTrustlineAs: async (secret: string, source: string) => {
      assert.equal(Keypair.fromSecret(secret).publicKey(), source);
      chain.trustlines.push(source);
      return trustline;
    } },
    // Only the two payments use these (scripts/cause-v5-withdraw.test.mts and cause-v5-return.test.mts); creating a wallet never touches them.
    "@/lib/server/causeForwardPayment": strict("forward payment", {}), "@/lib/server/causeV5Destination": strict("destination", {}),
    "@/lib/server/causeV5Withdrawals": strict("withdrawals", {}), "@/lib/server/causeV5Returns": strict("returns", {}),
  } })<WalletApi>("@/lib/server/causeWallet");
  return { api, db, chain };
}

/** No value the module hands back (results, error messages) may contain a secret it decrypted. */
function assertKeyless(value: unknown, secrets: Set<string>) {
  const message = (value as { message?: unknown } | null)?.message;
  const text = typeof message === "string" ? message : JSON.stringify(value, (_, v) => typeof v === "bigint" ? `${v}` : v);
  assert.ok(text && text !== "{}", "nothing to check");
  for (const secret of secrets) assert.ok(!text.includes(secret), "a secret leaked");
  assert.doesNotMatch(text, /\bS[A-Z2-7]{55}\b/);
}

test("causeWalletForDraft: concurrent first calls end with one row, one key, bound to its public key", async () => {
  const { api, db, chain } = walletModule();
  const [first, second] = await Promise.all([
    api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER }), api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER }),
  ]);
  assert.deepEqual(Object.keys(first), ["publicKey"]);
  assert.equal(first.publicKey, second.publicKey);
  assert.equal(db.rows.length, 1);
  assert.equal(db.calls.upserts, 2);
  assert.equal(chain.mints, 2, "the losing candidate is discarded, never stored");
  // A retry later reuses the row.
  assert.equal((await api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER })).publicKey, first.publicKey);
  assert.equal(db.rows.length, 1);
  const [row] = db.rows;
  assert.equal(row.public_key, first.publicKey);
  assert.equal(row.owner_id, OWNER);
  assert.equal(row.state, "pending");
  // The cipher decrypts only with this key's associated data.
  const secret = walletCrypto.decryptSecret(row.secret_cipher, `cause-wallet:v5:${first.publicKey}`);
  assert.equal(Keypair.fromSecret(secret).publicKey(), first.publicKey);
  assert.throws(() => walletCrypto.decryptSecret(row.secret_cipher));
  assert.throws(() => walletCrypto.decryptSecret(row.secret_cipher, `cause-wallet:v5:${other.publicKey()}`));
  assertKeyless(first, new Set([secret]));
});

test("causeWalletForDraft refuses another owner's draft, a missing draft and malformed ids before writing", async () => {
  const { api, db, chain } = walletModule();
  await assert.rejects(api.causeWalletForDraft({ draftId: DRAFT, ownerId: STRANGER }), /not found/);
  await assert.rejects(api.causeWalletForDraft({ draftId: "44444444-4444-4444-8444-444444444444", ownerId: OWNER }), /not found/);
  for (const input of [{ draftId: "draft-1", ownerId: OWNER }, { draftId: DRAFT, ownerId: "" }])
    await assert.rejects(api.causeWalletForDraft(input), /invalid/);
  assert.equal(db.rows.length, 0);
  assert.equal(chain.mints, 0);
});

test("ensureCauseWalletReady records the cause, creates the account and trustline, marks ready, and is idempotent", async () => {
  const { api, db, chain } = walletModule();
  const { publicKey } = await api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  const ready = await api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n });
  assert.deepEqual(structuredClone(ready), { publicKey });
  assert.deepEqual(chain.accounts, [publicKey]);
  assert.deepEqual(chain.trustlines, [publicKey]);
  const [row] = db.rows;
  assert.equal(row.contract_id, CONTRACT);
  assert.equal(row.campaign_id, "7");
  assert.equal(row.state, "ready");
  assert.match(String(row.ready_at), /^\d{4}-\d\d-\d\dT/);
  assertKeyless(ready, chain.secrets);
  // Again: nothing more on chain or in the table.
  assert.deepEqual(structuredClone(await api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n })), { publicKey });
  assert.equal(chain.accounts.length, 1);
  assert.equal(chain.trustlines.length, 1);
  assert.equal(db.calls.updates.length, 2);
  // Arguments that are not the draft's own cause are refused.
  for (const input of [{ contractId: CONTRACT, campaignId: 8n }, { contractId: OTHER_CONTRACT, campaignId: 7n }])
    await assert.rejects(api.ensureCauseWalletReady({ draftId: DRAFT, ...input }), /not published as this campaign/);
});

test("ensureCauseWalletReady requires the draft published as exactly this contract and campaign, by the wallet's owner", async () => {
  const drafts: Record<string, Draft> = { [DRAFT]: { ...PUBLISHED, status: "submitted", campaign_id: null } };
  const { api, db, chain } = walletModule({ drafts });
  await api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  const args = { draftId: DRAFT, contractId: CONTRACT, campaignId: 7n };
  for (const draft of [
    { ...PUBLISHED, status: "submitted", campaign_id: null }, // launch sent, not confirmed yet
    { ...PUBLISHED, status: "prepared", campaign_id: null },
    { ...PUBLISHED, status: "failed" },
    { ...PUBLISHED, contract_id: OTHER_CONTRACT }, // published on another deployment
    { ...PUBLISHED, campaign_id: "8" }, // published as another campaign
    { ...PUBLISHED, owner_id: STRANGER }, // not the wallet owner's draft
  ]) {
    drafts[DRAFT] = draft;
    await assert.rejects(api.ensureCauseWalletReady(args), /not published as this campaign/, JSON.stringify(draft));
  }
  // Nothing was recorded or touched on chain by any refusal.
  assert.equal(db.rows[0].contract_id, null);
  assert.equal(db.calls.updates.length, 0);
  assert.equal(chain.accounts.length + chain.trustlines.length + chain.lineReads, 0);
  drafts[DRAFT] = PUBLISHED;
  assert.equal((await api.ensureCauseWalletReady(args)).publicKey, db.rows[0].public_key);
  assert.equal(db.rows[0].state, "ready");
});

test("a wallet recorded for one cause is never moved, in code and by the write-once rule", async () => {
  const drafts: Record<string, Draft> = { [DRAFT]: PUBLISHED };
  const { api, db, chain } = walletModule({ drafts, line: "unauthorized" });
  await api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  // The first try records the cause, then stops (the line is frozen): pending, recorded as campaign 7.
  await assert.rejects(api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n }), /cannot hold USDC/);
  assert.equal(db.rows[0].campaign_id, "7");
  // Even if the draft then read campaign 8, the wallet stays bound to 7.
  drafts[DRAFT] = { ...PUBLISHED, campaign_id: "8" };
  await assert.rejects(api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 8n }), /another cause/);
  assert.equal(db.rows[0].campaign_id, "7");
  assert.equal(chain.accounts.length, 1);
});

test("ensureCauseWalletReady skips a trustline that exists, and stays pending (keyless errors) when a step fails", async () => {
  const existing = walletModule({ line: "ok" });
  await existing.api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  await existing.api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n });
  assert.equal(existing.chain.trustlines.length, 0);
  assert.equal(existing.db.rows[0].state, "ready");

  const failing = walletModule({ trustline: { ok: false, error: "USDC setup could not be confirmed. Refresh the wallet state before trying again." } });
  await failing.api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  const error = await failing.api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n }).then(() => null, value => value);
  assert.match(error.message, /USDC setup could not be confirmed/);
  assertKeyless(error, failing.chain.secrets);
  assert.equal(failing.db.rows[0].state, "pending");
  assert.equal(failing.db.rows[0].contract_id, CONTRACT, "the cause is recorded before the chain steps");

  const frozen = walletModule({ line: "unauthorized" });
  await frozen.api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  await assert.rejects(frozen.api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n }), /cannot hold USDC/);
  assert.equal(frozen.db.rows[0].state, "pending");

  // A cipher that does not decrypt for its row's key is the same keyless error, before any chain step.
  const swapped = walletModule();
  await swapped.api.causeWalletForDraft({ draftId: DRAFT, ownerId: OWNER });
  swapped.db.rows[0].secret_cipher = walletCrypto.encryptSecret(other.secret(), `cause-wallet:v5:${other.publicKey()}`);
  const swapError = await swapped.api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 7n }).then(() => null, value => value);
  assert.match(swapError.message, /cause wallet is unavailable/);
  assertKeyless(swapError, new Set([other.secret()]));
  assert.equal(swapped.chain.accounts.length, 0);
});

test("ensureCauseWalletReady refuses bad input and a draft with no cause wallet", async () => {
  const { api, chain } = walletModule();
  for (const input of [{ draftId: "x", contractId: CONTRACT, campaignId: 1n }, { draftId: DRAFT, contractId: wallet.publicKey(), campaignId: 1n },
    { draftId: DRAFT, contractId: CONTRACT, campaignId: 0n }, { draftId: DRAFT, contractId: CONTRACT, campaignId: 1 },
    { draftId: DRAFT, contractId: CONTRACT, campaignId: 9_223_372_036_854_775_808n }])
    await assert.rejects(api.ensureCauseWalletReady(input as { draftId: string; contractId: string; campaignId: bigint }), /invalid/);
  await assert.rejects(api.ensureCauseWalletReady({ draftId: DRAFT, contractId: CONTRACT, campaignId: 1n }), /no cause wallet/);
  assert.equal(chain.accounts.length, 0);
});
