// Cause v5 withdrawals, end to end over a fake Stellar and a fake database: app/cause-v5-actions.ts with the real
// permit, forward payment, cause wallet, records and views modules. The fake network keeps Stellar's own rules (one
// sequence number, one payment; nothing after its expiry) and can lose any answer, so a double payment would show up as
// money. Nothing leaves the process and every key is made here.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import * as sdk from "@stellar/stellar-sdk";
import { Account, Keypair, MuxedAccount, Networks, type Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { grossForArrival, MIN_WITHDRAW, withdrawSplit } from "../lib/cause-v5-money.ts";
import type { CauseV5ActionCode, CauseV5Exchange, CauseV5OrganizerView } from "../lib/cause-v5-view.ts";
import { expiredUnseen, forwardOutcome, withdrawalNote, withdrawalState, withdrawOutcome } from "../lib/cause-v5-withdrawal.ts";
import * as walletCrypto from "../lib/server/walletCrypto.ts";
import { USDC_TESTNET_ISSUER } from "../lib/wallet-activity.ts";
import { IDS, source, strict, transpiled } from "./usdc-registry-fixture.mts";

process.env.WALLET_ENC_KEY = Buffer.alloc(32, 29).toString("base64");
const key = (byte: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte));
const ORGANIZER = key(1), CAUSE_WALLET = key(2), ATTESTOR = key(3), EXCHANGE = key(4), SALAPI = key(5), PRACTICE = key(6);
const OWNER = "22222222-2222-4222-8222-222222222222", STRANGER = "33333333-3333-4333-8333-333333333333";
const DRAFT = "11111111-1111-4111-8111-111111111111";
const USD = 10_000_000n;
const FIRST_GROSS = grossForArrival(MIN_WITHDRAW, 300);
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();
const hashOf = (transaction: Transaction) => Buffer.from(transaction.hash()).toString("hex");

type Row = Record<string, unknown>;
type Outcome = "ok" | "landed-unseen" | "lost" | "failed" | "refused";
type Setup = { phase?: string; donated?: bigint; fresh?: boolean; tableMissing?: boolean; custody?: string; owner?: string; address?: string;
  practice?: boolean; exchange?: { memoRequired?: boolean; trustline?: boolean; missing?: boolean; limit?: string }; attestorSecret?: string };

/** The columns the migration lets service_role change, and the steps its trigger allows. */
const UPDATABLE = new Set(["status", "withdrawn_at", "forward_attempts", "forward_hash", "forward_inner_hash", "forward_sequence", "forward_max_time",
  "forwarded_at", "seen_at", "updated_at"]);
const STEPS: Record<string, string[]> = { withdrawing: ["withdrawing", "held", "not_withdrawn"], held: ["held", "forwarding"],
  forwarding: ["forwarding", "held", "forwarded"], forwarded: ["forwarded"], not_withdrawn: ["not_withdrawn"] };
const OPEN = ["withdrawing", "held", "forwarding"];

function world(setup: Setup = {}) {
  const calls: string[] = [];
  const chain = {
    now: 1_800_000_000n, sequence: 41n, donated: setup.donated ?? 100n * USD, withdrawn: 0n, count: 0, state: "Open", frozenAt: null as bigint | null,
    transactions: new Map<string, { status: "SUCCESS" | "FAILED"; at: number }>(), exchangePayments: [] as Array<{ amount: string; memo: string; sequence: string; to: string }>,
    withdraw: "ok" as Outcome, forward: "ok" as Outcome, forwards: [] as Transaction[], withdrawSubmits: 0, rpcDown: false, horizonDown: false,
    /** Hashes the RPC does not know, as after its few days of history: every one, or only the exchange payments. */
    forgets: "none" as "none" | "payments" | "all",
    exchange: { memoRequired: false, trustline: true, missing: false, limit: "922337203685.4775807", ...setup.exchange },
    /** Ledgers the RPC node that reads the account is behind. */
    behind: 0n,
    /** Something that happens between the withdrawal and the payment to the exchange. */
    afterWithdraw: () => {},
  };
  const viewer = { ownerId: setup.owner ?? OWNER, address: setup.address ?? ORGANIZER.publicKey(), signedIn: true };
  const env: Record<string, string | undefined> = { SALAPI_CAUSE_V5: setup.phase ?? "preview", WALLET_ENC_KEY: process.env.WALLET_ENC_KEY,
    CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET: setup.attestorSecret ?? ATTESTOR.secret(), ...(setup.practice ? { CAUSE_V5_PRACTICE_EXCHANGE: PRACTICE.publicKey() } : {}) };

  // ── Database ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const tables: Record<string, Row[]> = {
    cause_v5_withdrawals: [],
    cause_wallets: [{ draft_id: DRAFT, owner_id: OWNER, contract_id: IDS.v5, campaign_id: "7", public_key: CAUSE_WALLET.publicKey(), state: "ready",
      secret_cipher: walletCrypto.encryptSecret(CAUSE_WALLET.secret(), `cause-wallet:v5:${CAUSE_WALLET.publicKey()}`) }],
    cause_campaign_v2_drafts: [{ draft_id: DRAFT, owner_id: OWNER, status: "published", contract_id: IDS.v5, campaign_id: "7" }],
    wallets: [{ user_id: OWNER, custody: setup.custody ?? "server" }, { user_id: STRANGER, custody: "server" }],
  };
  function guard(row: Row, change: Row) {
    for (const column of Object.keys(change)) assert.ok(UPDATABLE.has(column), `${column} is not granted`);
    const next = { ...row, ...change };
    assert.ok(STEPS[String(row.status)].includes(String(next.status)), `${row.status} cannot become ${next.status}`);
    if (row.status === "held" && next.status === "forwarding") {
      assert.equal(next.forward_attempts, Number(row.forward_attempts) + 1);
      assert.notEqual(next.forward_hash, row.forward_hash);
      if (row.forward_sequence !== null) assert.equal(next.forward_sequence, row.forward_sequence, "a repeated payment reuses its number");
    }
    return next;
  }
  const from = (name: string) => {
    calls.push(`db:${name}`);
    const rows = tables[name];
    assert.ok(rows, `unexpected table ${name}`);
    const missing = setup.tableMissing && name === "cause_v5_withdrawals";
    const filters: Array<(row: Row) => boolean> = [];
    let change: Row | null = null, inserted: Row | null = null, limit = Infinity, newest: string | null = null;
    const run = async () => {
      await Promise.resolve();
      if (missing) return { data: null, error: { code: "PGRST205", message: "missing" } };
      if (inserted) {
        const row: Row = { id: randomUUID(), status: "withdrawing", withdrawn_at: null, forward_attempts: 0, forward_hash: null, forward_inner_hash: null,
          forward_sequence: null, forward_max_time: null, forwarded_at: null, seen_at: null, created_at: new Date(1_800_000_000_000 + rows.length).toISOString(), ...inserted };
        const same = (other: Row) => other.contract_id === row.contract_id && other.campaign_id === row.campaign_id;
        if (rows.some(other => same(other) && (OPEN.includes(String(other.status)) || other.status !== "not_withdrawn" && other.withdrawal_index === row.withdrawal_index)))
          return { data: null, error: { code: "23505", message: "duplicate" } };
        rows.push(row);
        return { data: [row], error: null };
      }
      let hits = rows.filter(row => filters.every(filter => filter(row)));
      if (change) for (const row of hits) Object.assign(row, guard(row, change));
      const by = newest;
      if (by) hits = hits.toSorted((a, b) => String(b[by]).localeCompare(String(a[by]), "en", { numeric: true }));
      return { data: hits.slice(0, limit).map(row => ({ ...row })), error: null };
    };
    const query = {
      select: () => query, abortSignal: () => query,
      eq(column: string, value: unknown) { filters.push(row => row[column] === value); return query; },
      neq(column: string, value: unknown) { filters.push(row => row[column] !== value); return query; },
      lt(column: string, value: number) { filters.push(row => Number(row[column]) < value); return query; },
      is(column: string, value: unknown) { filters.push(row => row[column] === value); return query; },
      order(column: string) { newest = column; return query; },
      limit(count: number) { limit = count; return query; },
      insert(row: Row) { inserted = row; return query; },
      update(values: Row) { change = values; return query; },
      async maybeSingle() { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; },
      async single() { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; },
      then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return run().then(resolve, reject); },
    };
    return query;
  };

  // ── Stellar ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const campaign = () => ({
    id: 7n, config: { creator: ORGANIZER.publicKey(), cause_wallet: CAUSE_WALLET.publicKey(), token: IDS.usdcSac, organizer_fee_bps: 300, goal: 500n * USD, deadline: 1_900_000_000n },
    title: "Books for Barangay Malaya", category: "Education", summary: "New school books for sixty children in Barangay Malaya.",
    metadata_uri: "https://salapi.app/x", metadata_hash: new Uint8Array(32).fill(9), photo_count: 1, created_at: 1_797_900_000n, kyc_waived: true,
    state: [chain.state], donated: chain.donated, donor_count: 4, tips: 0n, withdrawn: chain.withdrawn, withdrawal_count: chain.count, refunded: 0n, forfeited: 0n,
    income_held: 0n, fee_held: 0n, fee_base: chain.withdrawn, income_claimable: 0n, income_claimed: 0n, proof_count: 0, last_proof_at: null,
    frozen_at: chain.frozenAt, swept_at: null, unlisted: false,
  });
  /** What the network does with an envelope. `apply` moves the money when it lands. */
  function submit(outcome: Outcome, hash: string, apply: () => void) {
    if (outcome === "ok" || outcome === "landed-unseen") { apply(); chain.transactions.set(hash, { status: "SUCCESS", at: Number(chain.now) }); }
    if (outcome === "failed") chain.transactions.set(hash, { status: "FAILED", at: Number(chain.now) });
    return outcome === "ok" ? { ok: true, hash, value: null } : { ok: false, hash, error: "unknown", ...(outcome === "refused" ? {} : { pending: true }) };
  }
  function pay(transaction: Transaction, outcome: Outcome) {
    const [payment] = transaction.operations;
    assert.equal(payment.type, "payment");
    if (payment.type !== "payment") throw new Error("unreachable");
    if ((outcome === "ok" || outcome === "landed-unseen") && (BigInt(transaction.sequence) !== chain.sequence + 1n || BigInt(transaction.timeBounds!.maxTime) < wall()))
      return submit("lost", hashOf(transaction), () => {});
    if (outcome === "failed") chain.sequence += 1n;
    return submit(outcome, hashOf(transaction), () => {
      chain.sequence += 1n;
      chain.exchangePayments.push({ amount: payment.amount, memo: String(transaction.memo.value ?? ""), sequence: transaction.sequence, to: payment.destination });
    });
  }
  const { u64, i128, u32, str, bytes, addr } = { u64: (v: bigint | number) => sdk.nativeToScVal(BigInt(v), { type: "u64" }), i128: (v: bigint) => sdk.nativeToScVal(v, { type: "i128" }),
    u32: (v: number) => sdk.nativeToScVal(v, { type: "u32" }), str: (v: string) => sdk.nativeToScVal(v, { type: "string" }),
    bytes: (v: Uint8Array) => sdk.xdr.ScVal.scvBytes(Buffer.from(v)), addr: (v: string) => new sdk.Address(v).toScVal() };
  const prepared = new Map<string, { gross: bigint; index: number; note: string }>();
  /** The checks of the contract's `withdraw`, permit signature included. */
  function contractWithdraw(args: sdk.xdr.ScVal[]) {
    const [id, gross, note, attestation, signature] = args;
    const permit = sdk.scValToNative(attestation) as Record<string, unknown>;
    assert.equal(sdk.scValToNative(id), 7n);
    assert.ok(ATTESTOR.verify(attestation.toXDR(), Buffer.from(sdk.scValToNative(signature) as Uint8Array)), "the permit is signed by the pinned key");
    assert.equal(permit.domain, "salapi:cause:v5:withdraw:1");
    assert.equal(Buffer.from(permit.network_id as Uint8Array).toString("hex"), sha256(Networks.TESTNET).toString("hex"));
    assert.deepEqual([permit.contract_id, permit.campaign_id, permit.gross, permit.withdrawal_index], [IDS.v5, 7n, sdk.scValToNative(gross), chain.count]);
    assert.equal(Buffer.from(permit.note_hash as Uint8Array).toString("hex"), sha256(String(sdk.scValToNative(note))).toString("hex"));
    assert.equal(permit.issued_at, chain.now);
    assert.equal(permit.expires_at, chain.now + 300n);
    return { gross: sdk.scValToNative(gross) as bigint, index: chain.count, note: String(sdk.scValToNative(note)) };
  }
  const wall = () => chain.now;
  const stellar = strict("stellar", {
    CONTRACTS: { tokenXlmSac: IDS.xlmSac, tokenUsdcSac: IDS.usdcSac, causeCampaignV3Usdc: IDS.v3, causeCampaignV4Usdc: IDS.v4, causeCampaignV5Usdc: IDS.v5, disasterV4Usdc: IDS.usdcVault },
    causeCampaignV1Id: () => IDS.v1, causeCampaignV2Id: () => IDS.v2, disasterV4Id: () => IDS.legacyVault,
    RPC_URL: "https://isolated.invalid", HORIZON: "https://horizon.isolated.invalid",
    NETWORK_FEE_SPONSOR_UNAVAILABLE: "sponsor down", NETWORK_FEE_SPONSOR_DAILY_LIMIT: "sponsor limit", NETWORK_FEE_SPONSOR_FEE_CAP: "sponsor cap",
    sc: { u64, i128, u32, str, bytes, addr },
    async readContract(contractId: string, method: string) {
      calls.push(`read:${method}`);
      assert.equal(contractId, IDS.v5);
      if (chain.rpcDown) throw new Error("RPC down");
      if (method === "version") return 5;
      if (method === "config") return [IDS.usdcSac, IDS.usdcVault, SALAPI.publicKey(), new Uint8Array(ATTESTOR.rawPublicKey())];
      if (method === "clock") return chain.now;
      if (method === "campaign") return campaign();
      throw new Error(`unexpected read ${method}`);
    },
    async prepareContractCallAs(sourceAddress: string, contractId: string, method: string, args: sdk.xdr.ScVal[]) {
      assert.deepEqual([sourceAddress, contractId, method], [ORGANIZER.publicKey(), IDS.v5, "withdraw"]);
      const call = contractWithdraw(args);
      const transaction = new TransactionBuilder(new Account(sourceAddress, "9"), { fee: "100", networkPassphrase: Networks.TESTNET,
        timebounds: { minTime: 0, maxTime: Number(chain.now) + 120 } }).addOperation(new sdk.Contract(contractId).call(method, ...args)).build();
      prepared.set(transaction.toXDR(), call);
      return { transactionXdr: transaction.toXDR(), feeStroops: "100", maxTime: transaction.timeBounds!.maxTime };
    },
    preparedContractCallHashAs(signing: string, xdr: string, expected: { args: sdk.xdr.ScVal[] }) {
      assert.equal(signing, ORGANIZER.secret());
      const [operation] = (TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction).operations;
      const rebuilt = new TransactionBuilder(new Account(ORGANIZER.publicKey(), "9"), { fee: "100", networkPassphrase: Networks.TESTNET })
        .addOperation(new sdk.Contract(IDS.v5).call("withdraw", ...expected.args)).setTimeout(60).build().operations[0];
      assert.equal(JSON.stringify(operation), JSON.stringify(rebuilt), "Confirm rebuilds the very call that was reviewed");
      return createHash("sha256").update(xdr).digest("hex");
    },
    async submitPreparedContractCallAs(_signing: string, xdr: string) {
      chain.withdrawSubmits++;
      const saved = tables.cause_v5_withdrawals.at(-1);
      const hash = createHash("sha256").update(xdr).digest("hex");
      assert.equal(saved?.withdraw_hash, hash, "the hash is saved before the withdrawal is submitted");
      const call = prepared.get(xdr)!;
      const landing = chain.withdraw === "ok" || chain.withdraw === "landed-unseen";
      if (landing && call.index !== chain.count) return submit("failed", hash, () => {});
      return submit(chain.withdraw, hash, () => { chain.withdrawn += call.gross; chain.count += 1; chain.afterWithdraw(); });
    },
    signedPaymentHash: (transaction: Transaction) => { assert.equal(transaction.signatures.length, 1); return hashOf(transaction); },
    async submitSignedPayment(transaction: Transaction) {
      chain.forwards.push(transaction);
      const saved = tables.cause_v5_withdrawals.find(row => row.forward_hash === hashOf(transaction));
      assert.ok(saved && saved.status === "forwarding" && saved.forward_inner_hash === hashOf(transaction), "both hashes are saved before the payment is submitted");
      return pay(transaction, chain.forward);
    },
    async readTransactionForReceipt(hash: string) {
      if (chain.rpcDown) return null;
      const forgotten = chain.forgets === "all" || chain.forgets === "payments" && chain.forwards.some(transaction => hashOf(transaction) === hash);
      const found = forgotten ? undefined : chain.transactions.get(hash);
      return found ? { status: found.status, createdAt: found.at } : { status: "NOT_FOUND", latestLedgerCloseTime: Number(chain.now) };
    },
    async readAccountSequence(address: string) { assert.equal(address, CAUSE_WALLET.publicKey()); if (chain.rpcDown) throw new Error("RPC down"); return chain.sequence; },
    setupUsdcTrustlineAs: async () => { throw new Error("the wallet is ready"); },
  });
  /** The SDK's own expiry clock is the real one: this one follows the ledger. */
  class Builder extends TransactionBuilder {
    setTimeout(seconds: number) {
      (this as unknown as { timebounds: { minTime: number; maxTime: number } }).timebounds = { minTime: 0, maxTime: Number(chain.now) + seconds };
      return this;
    }
  }
  class Server {
    async getNetwork() { return { passphrase: Networks.TESTNET }; }
    async getAccount(address: string) { return new Account(address, (chain.sequence - chain.behind).toString()); }
  }
  async function fakeFetch(url: string) {
    calls.push(`fetch:${url.replace(/^https:\/\/[^/]+/, "")}`);
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (chain.horizonDown) return json({}, 503);
    const transaction = /\/transactions\/([a-f0-9]{64})$/.exec(url)?.[1];
    if (transaction) {
      const found = chain.transactions.get(transaction);
      return found ? json({ hash: transaction, successful: found.status === "SUCCESS" }) : json({}, 404);
    }
    const address = /\/accounts\/(G[A-Z2-7]{55})$/.exec(url)?.[1];
    assert.ok(address, `unexpected request ${url}`);
    if (chain.exchange.missing) return json({}, 404);
    return json({ account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0,
      data: chain.exchange.memoRequired ? { "config.memo_required": "MQ==" } : {},
      balances: [{ asset_type: "native", balance: "5.0000000" }, ...(chain.exchange.trustline ? [{ asset_type: "credit_alphanum4", asset_code: "USDC",
        asset_issuer: USDC_TESTNET_ISSUER, balance: "0.0000000", buying_liabilities: "0.0000000", selling_liabilities: "0.0000000", limit: chain.exchange.limit, is_authorized: true }] : [])] });
  }

  // ── Reviews ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const intents = new Map<string, Record<string, unknown>>();
  const wallet = () => { if (!viewer.signedIn) throw Object.assign(new Error("Sign in"), { code: "guest" }); return { ok: true, ownerId: viewer.ownerId, address: viewer.address }; };
  const stubs: Record<string, unknown> = {
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/stellar": stellar,
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
    "@/lib/server/walletCrypto": walletCrypto,
    "@/lib/server/userWallet": strict("userWallet", { async getConfirmSigning(intent: { walletAddress: string }) {
      assert.equal(intent.walletAddress, ORGANIZER.publicKey());
      return { publicKey: ORGANIZER.publicKey(), signing: ORGANIZER.secret() };
    } }),
    "@/lib/server/confirmationIntent": strict("confirmationIntent", {
      getConfirmationWallet: async () => wallet(),
      async createConfirmationIntent(input: Record<string, unknown>) {
        const id = randomUUID();
        const saved = { id, ownerId: viewer.ownerId, walletAddress: viewer.address, ...input, payload: JSON.parse(JSON.stringify(input.payload)) as unknown, expiresAt: new Date().toISOString() };
        intents.set(id, saved);
        return saved;
      },
      async consumeConfirmationIntent(id: string, action: string) {
        const saved = intents.get(id);
        if (!saved || saved.action !== action || saved.ownerId !== wallet().ownerId) throw new Error("This confirmation expired or was already used.");
        intents.delete(id);
        return saved;
      },
    }),
    "@stellar/stellar-sdk": { ...sdk, TransactionBuilder: Builder, rpc: { ...sdk.rpc, Server } },
  };
  const nodeRequire = createRequire(import.meta.url);
  const loaded = new Map<string, unknown>();
  /** Every module of the app is the real one unless it is stubbed above. */
  function load<T>(path: string): T {
    if (loaded.has(path)) return loaded.get(path) as T;
    const exports = {};
    loaded.set(path, exports);
    const run = compileFunction(transpiled(`../${path}`), ["exports", "require", "process", "fetch", "console", "setTimeout", "Date"], { filename: path });
    run(exports, (name: string) => {
      if (name === "server-only") return {};
      if (Object.hasOwn(stubs, name)) return stubs[name];
      if (name.startsWith("@/")) return load(`${name.slice(2)}.ts`);
      if (name.startsWith("./")) return load(new URL(name, `file:///${path}`).pathname.slice(1).replace(/(?:\.ts)?$/, ".ts"));
      return nodeRequire(name);
    }, { env }, fakeFetch, { error: (...text: unknown[]) => calls.push(`log:${text.join(" ")}`) }, (done: () => void) => setImmediate(done), FakeDate);
    return exports as T;
  }
  // The server's clock and the ledger's are the same here.
  class FakeDate extends Date {
    constructor(...args: unknown[]) { if (args.length) super(...args as [number]); else super(FakeDate.now()); }
    static now() { return Number(chain.now) * 1000; }
  }
  const actions = load<typeof import("../app/cause-v5-actions.ts")>("app/cause-v5-actions.ts");
  const views = load<typeof import("../lib/server/causeV5Views.ts")>("lib/server/causeV5Views.ts");
  return { actions, views, chain, tables, calls, viewer, intents, rows: () => tables.cause_v5_withdrawals };
}
type World = ReturnType<typeof world>;

const TO = { exchange: "other" as CauseV5Exchange, address: EXCHANGE.publicKey(), memo: "123456" };
const FIRST = { routeId: "v5-7", ...TO, grossUnits: FIRST_GROSS.toString(), note: "anything" };

async function review(w: World, input: Partial<typeof FIRST> = {}) {
  const result = await w.actions.causeV5PrepareWithdraw({ ...FIRST, ...input });
  assert.ok(result.ok, JSON.stringify(result.ok ? null : result.code));
  return result;
}
async function withdraw(w: World, input: Partial<typeof FIRST> = {}): Promise<CauseV5OrganizerView> {
  const result = await w.actions.causeV5ConfirmWithdraw((await review(w, input)).intentId);
  assert.ok(result.ok, JSON.stringify(result.ok ? null : result.code));
  return result.view;
}
async function code(result: Promise<{ ok: boolean; code?: CauseV5ActionCode }>) { const answer = await result; return answer.ok ? "ok" : answer.code; }
const state = (view: CauseV5OrganizerView | undefined) => view?.withdrawals[0]?.state;
const paid = (w: World) => w.chain.exchangePayments.map(payment => payment.amount);

// ── Rules ──────────────────────────────────────────────────────────────────────────────────────────────────────────

test("when a payment may be made again: one answer per case", () => {
  const row = { forwardSequence: 42n, forwardMaxTime: 1_000n };
  const missing = (ledgerTime: bigint) => ({ status: "NOT_FOUND" as const, ledgerTime });
  const after = (sequence: bigint, landed: boolean | null = null) => ({ sequence, landed });
  assert.deepEqual(forwardOutcome({ status: "SUCCESS", at: 1 }, row, null), { status: "forwarded" });
  assert.deepEqual(forwardOutcome({ status: "FAILED" }, row, null), { status: "held", sequence: 43n }, "failed on chain: its number is used up");
  assert.deepEqual(forwardOutcome(null, row, after(41n)), { status: "checking" }, "Stellar could not be asked");
  for (const time of [900n, 1_000n, 1_030n]) assert.deepEqual(forwardOutcome(missing(time), row, after(41n)), { status: "checking" }, `it may still land at ${time}`);
  assert.deepEqual(forwardOutcome(missing(1_031n), row, null), { status: "checking" }, "the account could not be read");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(41n)), { status: "held", sequence: 42n }, "expired and its number unused: the SAME number");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(40n)), { status: "checking" }, "an account behind the payment proves nothing");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(42n)), { status: "checking" }, "the number was used and nobody knows by what");
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(42n, true)), { status: "forwarded" });
  assert.deepEqual(forwardOutcome(missing(1_031n), row, after(42n, false)), { status: "held", sequence: 43n });
  assert.equal(expiredUnseen(null, 1n), false);
});

test("the contract's withdraw is settled by its own count when its hash is unknown", () => {
  const row = { index: 2, withdrawMaxTime: 1_000n };
  const late = { status: "NOT_FOUND" as const, ledgerTime: 1_031n };
  assert.equal(withdrawOutcome({ status: "SUCCESS", at: 1 }, row, null), "held");
  assert.equal(withdrawOutcome({ status: "FAILED" }, row, 2), "not_withdrawn");
  assert.equal(withdrawOutcome(late, row, 2), "not_withdrawn");
  assert.equal(withdrawOutcome(late, row, 3), "held", "a permit fits one index, so the count says it landed");
  assert.equal(withdrawOutcome(late, row, 1), "checking");
  assert.equal(withdrawOutcome(late, row, null), "checking");
  assert.equal(withdrawOutcome({ status: "NOT_FOUND", ledgerTime: 1_030n }, row, 2), "checking");
  assert.equal(withdrawOutcome(null, row, 2), "checking");
});

test("states and notes", () => {
  const states = (["withdrawing", "not_withdrawn", "held", "forwarding"] as const).map(status => withdrawalState({ status, first: true, seen: false }));
  assert.deepEqual(states, ["checking", "failed", "not_sent", "checking"]);
  assert.equal(withdrawalState({ status: "forwarded", first: true, seen: false }), "sent");
  assert.equal(withdrawalState({ status: "forwarded", first: true, seen: true }), "arrived");
  assert.equal(withdrawalState({ status: "forwarded", first: false, seen: false }), "arrived");
  assert.deepEqual(withdrawalNote("  Bought 40 books  "), { ok: true, note: "Bought 40 books" });
  assert.deepEqual(withdrawalNote("📚".repeat(140)), { ok: true, note: "📚".repeat(140) }, "140 characters as the contract counts them");
  assert.deepEqual(withdrawalNote("a".repeat(141)), { ok: false, code: "note_too_long" });
  for (const blank of ["", "   ", undefined, 5, "x\ud800"]) assert.deepEqual(withdrawalNote(blank), { ok: false, code: "note_required" });
});

test("the permit has exactly the contract's fields", () => {
  const rust = source("../../contracts/cause-campaign-v5/src/lib.rs"), signer = source("../lib/server/causeV5Attestation.ts");
  const fields = [...rust.slice(rust.indexOf("pub struct WithdrawAttestation {")).split("\n}")[0].matchAll(/^\s+pub (\w+):/gm)].map(match => match[1]);
  const built = signer.slice(signer.indexOf("return causeV2Struct({"), signer.indexOf("});"));
  assert.deepEqual([...built.matchAll(/(\w+): sc\./g)].map(match => match[1]), fields);
  assert.match(rust, /WITHDRAW_ATTESTATION_DOMAIN: &str = "salapi:cause:v5:withdraw:1"/);
  assert.match(rust, /MAX_ATTESTATION_AGE_SECONDS: u64 = 300/);
});

// ── The whole way ──────────────────────────────────────────────────────────────────────────────────────────────────

test("a first withdrawal sends $15 with the memo, and the rest opens once the organizer saw it arrive", async () => {
  const w = world();
  const first = await review(w);
  const split = withdrawSplit(FIRST_GROSS, 300);
  assert.equal(first.first, true);
  assert.equal(first.note, "First small withdrawal to check the address", "the server writes it, whatever was typed");
  assert.equal(first.arriveUnits, split.toCause.toString());
  assert.ok(split.toCause >= 150_000_000n);
  assert.equal(BigInt(first.grossUnits), BigInt(first.arriveUnits) + BigInt(first.vaultUnits) + BigInt(first.salapiUnits) + BigInt(first.organizerUnits));
  assert.equal(w.rows().length, 0, "a review saves no withdrawal");

  const sent = await w.actions.causeV5ConfirmWithdraw(first.intentId);
  assert.ok(sent.ok);
  assert.equal(state(sent.view), "sent");
  assert.deepEqual(w.chain.exchangePayments, [{ amount: "15.0000000", memo: "123456", sequence: "42", to: EXCHANGE.publicKey() }]);
  assert.equal(sent.view.poolUnits, (100n * USD - FIRST_GROSS).toString());
  assert.deepEqual(sent.view.can.withdraw, { allowed: false, reason: "arrival_not_confirmed" });
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "arrival_not_confirmed");
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(first.intentId)), "expired", "a review is used once");

  const seen = await w.actions.causeV5MarkSeen(sent.view.withdrawals[0].id);
  assert.ok(seen.ok);
  assert.equal(state(seen.view), "arrived");
  assert.equal(seen.view.destination?.verified, true);
  assert.deepEqual(seen.view.rule, { kind: "range", minUnits: FIRST_GROSS.toString(), maxUnits: (100n * USD - FIRST_GROSS).toString() });
  assert.deepEqual(seen.view.firstRule.kind, "first", "another address starts over");

  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, grossUnits: (FIRST_GROSS - 1n).toString() })), "invalid_amount");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, grossUnits: (100n * USD).toString() })), "invalid_amount");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, note: " " })), "note_required");
  const rest = await withdraw(w, { grossUnits: seen.view.poolUnits, note: "Bought 40 books" });
  assert.equal(state(rest), "arrived", "a verified address needs no second confirmation");
  assert.equal(rest.poolUnits, "0");
  assert.equal(rest.steps.withdraw, "done");
  assert.equal(rest.steps.proof, "open");
  assert.equal(w.chain.exchangePayments.length, 2);

  const donors = await w.views.publicCauseV5(7n);
  assert.deepEqual(donors?.withdrawals?.map(row => [row.index, row.note]), [[1, "Bought 40 books"], [0, "First small withdrawal to check the address"]]);
  for (const secret of [EXCHANGE.publicKey(), "123456", CAUSE_WALLET.publicKey()]) assert.ok(!JSON.stringify(donors).includes(secret), "the exchange stays private");
});

test("the same address with another memo is a new address; less than $15 left may all go", async () => {
  const w = world({ donated: 10n * USD });
  const all = await review(w, { grossUnits: (10n * USD).toString() });
  assert.equal(all.grossUnits, (10n * USD).toString());
  const view = (await w.actions.causeV5ConfirmWithdraw(all.intentId));
  assert.ok(view.ok);
  await w.actions.causeV5MarkSeen(view.view.withdrawals[0].id);
  w.chain.donated += 100n * USD;
  const other = await review(w, { memo: "123457" });
  assert.equal(other.first, true);
  const known = await review(w, { grossUnits: (50n * USD).toString(), note: "Books" });
  assert.equal(known.first, false);
});

test("an exchange payment nobody saw land is looked up, never sent again", async () => {
  const w = world();
  w.chain.forward = "landed-unseen";
  w.chain.forgets = "payments";
  const view = await withdraw(w);
  assert.equal(state(view), "checking");
  assert.deepEqual(view.can.withdraw, { allowed: false, reason: "withdrawal_in_flight" });
  const id = view.withdrawals[0].id;
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "checking");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, memo: "9" })), "withdrawal_in_flight");
  w.chain.now += 10_000n; // long expired, and still unknown to the RPC: the account's number and Horizon answer
  w.chain.horizonDown = true;
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "checking", "a used number and no Horizon proves nothing");
  w.chain.horizonDown = false;
  const settled = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(settled.ok);
  assert.equal(state(settled.view), "sent");
  assert.equal(w.chain.forwards.length, 1);
  assert.deepEqual(paid(w), ["15.0000000"]);
});

test("a payment that never landed waits for its expiry, then goes again on the same number, once", async () => {
  const w = world();
  w.chain.forward = "lost";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.forward = "ok";
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "checking", "the first one may still land");
  w.chain.now += 149n;
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "checking");
  w.chain.now += 2n;
  const settled = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(settled.ok);
  assert.equal(state(settled.view), "not_sent");
  assert.equal(w.chain.forwards.length, 1, "reconcile sends nothing");
  const answers = await Promise.all([w.actions.causeV5SendAgain(id), w.actions.causeV5SendAgain(id), w.actions.causeV5SendAgain(id)]);
  assert.ok(answers.some(answer => answer.ok));
  assert.equal(w.chain.forwards.length, 2, "three taps, one more payment");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "42"], "the old and the new envelope exclude each other");
  assert.deepEqual(paid(w), ["15.0000000"]);
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "ok", "already sent: nothing more happens");
  assert.equal(w.chain.forwards.length, 2);
});

test("a payment that failed on Stellar goes again on the next number", async () => {
  const w = world();
  w.chain.forward = "failed";
  const view = await withdraw(w);
  assert.equal(state(view), "not_sent");
  w.chain.forward = "ok";
  w.chain.behind = 1n;
  assert.equal(await code(w.actions.causeV5SendAgain(view.withdrawals[0].id)), "unavailable", "a node that has not seen the failure still offers the used number");
  assert.equal(w.chain.forwards.length, 1);
  w.chain.behind = 0n;
  assert.equal(await code(w.actions.causeV5SendAgain(view.withdrawals[0].id)), "ok");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "43"]);
  assert.equal(paid(w).length, 1);
});

test("a payment the sponsor refused after it was saved waits for its expiry too, then goes on the same number", async () => {
  const w = world();
  w.chain.forward = "refused";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.forward = "ok";
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "checking");
  w.chain.now += 151n;
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "ok");
  assert.deepEqual(w.chain.forwards.map(transaction => transaction.sequence), ["42", "42"]);
  assert.equal(paid(w).length, 1);
});

test("a payment whose number something else used is never sent again by the app", async () => {
  const w = world();
  w.chain.forward = "lost";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.sequence += 1n;
  w.chain.forward = "ok";
  for (const wait of [151n, 30n * 86_400n]) {
    w.chain.now += wait;
    assert.equal(await code(w.actions.causeV5SendAgain(id)), "checking");
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "withdrawal_in_flight");
  }
  assert.equal(w.chain.forwards.length, 1);
  // The owner's repair in the migration's header.
  Object.assign(w.rows()[0], { status: "held", forward_sequence: null });
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "ok");
  assert.equal(paid(w).length, 1);
});

test("an unconfirmed address takes one small first payment, however many causes ask", async () => {
  for (const forward of ["ok", "lost", "failed"] as const) {
    const w = world();
    w.chain.forward = forward;
    await withdraw(w);
    w.rows()[0].campaign_id = "8"; // their other cause
    w.chain.count = 0; w.chain.withdrawn = 0n;
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "arrival_not_confirmed", forward);
    assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, memo: "654321" })), "ok", "another account at the exchange is another address");
  }
});

test("a cause wallet that moved on under a repeated payment sends nothing", async () => {
  const w = world();
  w.chain.forward = "lost";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.now += 200n;
  await w.actions.causeV5Reconcile("v5-7");
  w.chain.sequence += 1n;
  w.chain.forward = "ok";
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "unavailable");
  assert.equal(w.chain.forwards.length, 1);
  assert.equal(w.rows()[0].status, "held");
});

test("a withdrawal nobody saw land: found later it goes on, and one that never landed frees the cause", async () => {
  const found = world();
  found.chain.withdraw = "landed-unseen";
  found.chain.forgets = "all";
  const view = await withdraw(found);
  assert.equal(state(view), "checking");
  assert.equal(found.chain.forwards.length, 0);
  assert.equal((await found.views.publicCauseV5(7n))?.withdrawals?.length, 1, "donors see it as soon as the contract counts it");
  found.chain.forgets = "none";
  const settled = await found.actions.causeV5Reconcile("v5-7");
  assert.ok(settled.ok);
  assert.equal(state(settled.view), "not_sent");
  assert.equal(await code(found.actions.causeV5SendAgain(view.withdrawals[0].id)), "ok");
  assert.equal(paid(found).length, 1);

  const lost = world();
  lost.chain.withdraw = "lost";
  assert.equal(state(await withdraw(lost)), "checking");
  assert.equal(await code(lost.actions.causeV5PrepareWithdraw(FIRST)), "withdrawal_in_flight");
  lost.chain.now += 151n;
  const failed = await lost.actions.causeV5Reconcile("v5-7");
  assert.ok(failed.ok);
  assert.equal(state(failed.view), "failed");
  assert.deepEqual(failed.view.can.withdraw, { allowed: true });
  assert.deepEqual((await lost.views.publicCauseV5(7n))?.withdrawals, []);
  lost.chain.withdraw = "ok";
  const again = await withdraw(lost);
  assert.deepEqual(again.withdrawals.map(row => row.state), ["sent"], "a withdrawal that never happened is only told while it is the latest");
  assert.equal(paid(lost).length, 1);
});

test("two reviews confirmed at once withdraw once", async () => {
  const w = world();
  const [a, b] = [await review(w), await review(w)];
  const answers = await Promise.all([code(w.actions.causeV5ConfirmWithdraw(a.intentId)), code(w.actions.causeV5ConfirmWithdraw(b.intentId))]);
  assert.deepEqual(answers.toSorted(), ["ok", "withdrawal_in_flight"]);
  assert.equal(w.chain.withdrawSubmits, 1);
  assert.equal(paid(w).length, 1);
});

test("a review that no longer fits the cause is refused at Confirm, with nothing saved or sent", async () => {
  const counted = world();
  const one = await review(counted);
  counted.chain.count = 1; counted.chain.withdrawn = 1n;
  assert.equal(await code(counted.actions.causeV5ConfirmWithdraw(one.intentId)), "expired");
  const frozen = world();
  const two = await review(frozen);
  frozen.chain.state = "Frozen"; frozen.chain.frozenAt = frozen.chain.now;
  assert.equal(await code(frozen.actions.causeV5ConfirmWithdraw(two.intentId)), "frozen");
  const grown = world({ donated: 10n * USD });
  const three = await review(grown, { grossUnits: (10n * USD).toString() });
  grown.chain.donated = 100n * USD;
  assert.equal(await code(grown.actions.causeV5ConfirmWithdraw(three.intentId)), "invalid_amount");
  const closed = world();
  closed.chain.now = 1_900_000_000n + 5_184_000n;
  assert.equal(await code(closed.actions.causeV5PrepareWithdraw(FIRST)), "withdrawals_closed");
  for (const w of [counted, frozen, grown, closed]) { assert.equal(w.rows().length, 0); assert.equal(w.chain.withdrawSubmits, 0); }
});

test("held money of a frozen cause is not sent on", async () => {
  const w = world();
  w.chain.forward = "failed";
  const id = (await withdraw(w)).withdrawals[0].id;
  w.chain.state = "Frozen"; w.chain.frozenAt = w.chain.now; w.chain.forward = "ok";
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "frozen");
  assert.equal(w.chain.forwards.length, 1);
  // Frozen in the seconds between the two payments of one Confirm.
  const between = world();
  between.chain.afterWithdraw = () => { between.chain.state = "Frozen"; between.chain.frozenAt = between.chain.now; };
  assert.equal(state(await withdraw(between)), "not_sent");
  assert.equal(between.chain.forwards.length, 0);
});

test("an address the exchange cannot credit is refused before anything moves", async () => {
  const muxed = new MuxedAccount(new Account(EXCHANGE.publicKey(), "0"), "77").accountId();
  const own = new MuxedAccount(new Account(ORGANIZER.publicKey(), "0"), "77").accountId();
  const cases: Array<[Setup["exchange"], Partial<typeof FIRST>, string]> = [
    [{}, { memo: "0123" }, "memo_leading_zero"], [{}, { memo: "18446744073709551616" }, "memo_invalid"], [{}, { memo: "a".repeat(29) }, "memo_invalid"],
    [{ memoRequired: true }, { memo: "" }, "memo_required"], [{}, { memo: " ", exchange: "binance" }, "memo_required"], [{}, { address: muxed }, "memo_with_muxed"],
    [{}, { address: ORGANIZER.publicKey() }, "own_wallet"], [{}, { address: CAUSE_WALLET.publicKey() }, "own_wallet"], [{}, { address: own, memo: "" }, "own_wallet"],
    [{}, { address: IDS.v5 }, "not_stellar"], [{}, { address: ORGANIZER.secret() }, "not_stellar"], [{}, { address: "" }, "not_stellar"],
    [{ trustline: false }, {}, "no_trustline"], [{ missing: true }, {}, "no_account"],
  ];
  for (const [exchange, input, expected] of cases) {
    const w = world({ exchange });
    assert.equal(await code(w.actions.causeV5CheckDestination({ ...FIRST, ...input })), expected);
    assert.equal(await code(w.actions.causeV5PrepareWithdraw({ ...FIRST, ...input })), expected);
    assert.equal(w.intents.size, 0);
  }
  for (const input of [{ memo: "" }, { address: muxed, memo: "" }, { memo: "dépôt 42" }]) {
    const w = world();
    assert.equal(await code(w.actions.causeV5CheckDestination({ ...FIRST, ...input })), "ok", JSON.stringify(input));
    assert.equal(state(await withdraw(w, input)), "sent");
    assert.equal(w.chain.exchangePayments[0].to, input.address ?? EXCHANGE.publicKey());
  }
});

test("an exchange account with no room for the money is refused before anything moves", async () => {
  const w = world({ exchange: { limit: "14.9999999" } });
  assert.equal(await code(w.actions.causeV5CheckDestination(FIRST)), "ok", "no amount is known yet");
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unauthorized");
  w.chain.exchange.limit = "15.0000000";
  assert.equal(state(await withdraw(w)), "sent");
});

test("an exchange account that changed since the review: nothing leaves the cause, or the money waits in its wallet", async () => {
  for (const [change, expected] of [[{ memoRequired: true }, "memo_required"], [{ trustline: false }, "no_trustline"], [{ missing: true }, "no_account"]] as const) {
    const early = world();
    const ready = await review(early, { memo: "" });
    Object.assign(early.chain.exchange, change);
    assert.equal(await code(early.actions.causeV5ConfirmWithdraw(ready.intentId)), expected);
    assert.equal(early.chain.withdrawSubmits, 0);
    assert.equal(early.rows().length, 0);
  }
  const w = world();
  const ready = await review(w, { memo: "" });
  w.chain.afterWithdraw = () => { w.chain.exchange.memoRequired = true; };
  const result = await w.actions.causeV5ConfirmWithdraw(ready.intentId);
  assert.ok(result.ok);
  assert.equal(state(result.view), "not_sent");
  assert.equal((await w.views.publicCauseV5(7n))?.withdrawals?.[0].forwarded, false, "donors are not told it was paid out");
  assert.equal(await code(w.actions.causeV5SendAgain(result.view.withdrawals[0].id)), "memo_required");
  assert.equal(w.chain.forwards.length, 0);
});

test("only the cause's organizer, signed in, with a wallet the server can sign for", async () => {
  const guest = world();
  guest.viewer.signedIn = false;
  assert.equal(await code(guest.actions.causeV5Reconcile("v5-7")), "signed_out");
  assert.equal(await code(guest.actions.causeV5PrepareWithdraw(FIRST)), "signed_out");
  assert.equal(await code(guest.actions.causeV5SendAgain(randomUUID())), "signed_out");
  const w = world();
  w.chain.forward = "failed";
  const ready = await review(w);
  const id = (await withdraw(w)).withdrawals[0].id;
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "not_owner");
  assert.equal(await code(w.actions.causeV5ConfirmWithdraw(ready.intentId)), "expired");
  assert.equal(await code(w.actions.causeV5SendAgain(id)), "not_found");
  assert.equal(await code(w.actions.causeV5MarkSeen(id)), "not_found");
  const asked = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(!asked.ok && asked.view === undefined, "a stranger is told nothing of the organizer's page");
  assert.equal(await code(world({ custody: "turnkey" }).actions.causeV5PrepareWithdraw(FIRST)), "passkey_wallet");
  const early = world();
  early.chain.forward = "lost";
  assert.equal(await code(early.actions.causeV5MarkSeen((await withdraw(early)).withdrawals[0].id)), "checking", "nobody has seen money that is still on its way");
  for (const bad of ["v4-7", "7", "v5-0", null, {}] as string[]) assert.equal(await code(w.actions.causeV5Reconcile(bad)), "not_found", String(bad));
});

test("a permit key that is not the contract's own signs nothing", async () => {
  for (const attestorSecret of [SALAPI.secret(), "", `${ATTESTOR.secret()} `]) {
    const w = world({ attestorSecret });
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unavailable");
    assert.equal(w.intents.size, 0);
    assert.ok(!w.calls.some(call => call.includes(ATTESTOR.secret()) || call.includes(SALAPI.secret())), "no key in the log");
  }
});

test("while the switch is off every action refuses before it signs in or reads anything", async () => {
  for (const phase of ["off", "", "on"]) {
    const w = world({ phase });
    assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "not_found");
    assert.equal(await code(w.actions.causeV5Reconcile("v5-7")), "not_found");
    assert.equal(await code(w.actions.causeV5CheckDestination(FIRST)), "unavailable");
    assert.deepEqual(w.calls, []);
    assert.equal(await w.views.publicCauseV5(7n), null);
    assert.deepEqual(w.calls, []);
  }
});

test("before the migration the page still shows the contract's figures, with every button off", async () => {
  const w = world({ tableMissing: true });
  const result = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(result.ok);
  assert.equal(result.view.recordsAvailable, false);
  assert.equal(result.view.poolUnits, (100n * USD).toString());
  for (const capability of Object.values(result.view.can)) assert.deepEqual(capability, { allowed: false, reason: "unavailable" });
  assert.equal(await code(w.actions.causeV5PrepareWithdraw(FIRST)), "unavailable");
  w.chain.count = 1; w.chain.withdrawn = USD;
  assert.equal((await w.views.publicCauseV5(7n))?.withdrawals, null, "unread, never empty");
});

test("the practice exchange has one memo per organizer, and a withdrawal to it is marked as practice", async () => {
  const w = world({ practice: true });
  const page = await w.actions.causeV5Reconcile("v5-7");
  assert.ok(page.ok && page.view.practiceDestination);
  const { address, memo } = page.view.practiceDestination;
  assert.equal(address, PRACTICE.publicKey());
  assert.match(memo, /^[1-9]\d{8}$/);
  const view = await withdraw(w, { address, memo });
  assert.equal(view.withdrawals[0].practice, true);
  assert.equal(world().actions !== undefined && (await withdraw(world())).withdrawals[0].practice, false);
});
