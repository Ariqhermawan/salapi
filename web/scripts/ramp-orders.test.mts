// Add money and Withdraw through the payment partner: app/ramp-actions.ts and the order reads run over the real partner and
// order modules, against a fake test anchor (its own HTTP answers and a real SEP-10 challenge), a fake Stellar that keeps
// sequence numbers and expiry, and a fake table that enforces the migration's grants, checks and moves. Any answer can get
// lost, so a double payment would show up as money. Nothing leaves the process and every key is made here.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import * as sdk from "@stellar/stellar-sdk";
import { Account, type FeeBumpTransaction, Keypair, MuxedAccount, Networks, Operation, TransactionBuilder, type Transaction, WebAuth } from "@stellar/stellar-sdk";
import type { RampOrder, RampResult } from "../lib/ramp.ts";
import { rampView } from "../lib/ramp-view.ts";
import { filterWalletActivity, USDC_ACTIVITY_ASSET, USDC_TESTNET_ISSUER, USDC_TESTNET_SAC, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { appRequire } from "./app-require.ts";

type Row = Record<string, unknown>;
const key = (byte: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte));
const PERSON = key(1), PARTNER = key(2), PARTNER_IN = key(3).publicKey(), PARTNER_OUT = key(4).publicKey(), OTHER = key(5), SPONSOR = key(6);
const OWNER = "11111111-1111-4111-8111-111111111111", STRANGER = "22222222-2222-4222-8222-222222222222";
const DOMAIN = "testanchor.stellar.org";
/** The partner's published signing key. The real module must ask for exactly this one; the fake partner signs with its own. */
const PINNED = "GCHLHDBOKG2JWMJQBTLSL5XG6NO7ESXI2TAQKZXCXWXB5WI2X6W233PR";
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
const dollars = (units: bigint) => `${units / 10_000_000n}.${(units % 10_000_000n).toString().padStart(7, "0")}`;
const unitsOf = (amount: string) => { const [whole, part = ""] = amount.split("."); return BigInt(whole) * 10_000_000n + BigInt(part.padEnd(7, "0")); };
const hashOf = (transaction: Transaction | FeeBumpTransaction) => Buffer.from(transaction.hash()).toString("hex");
const bumpOf = (inner: Transaction) => TransactionBuilder.buildFeeBumpTransaction(SPONSOR.publicKey(), "200", inner, Networks.TESTNET);

const SQL = readFileSync(new URL("../supabase/migrations/20261224140000_ramp_orders.sql", import.meta.url), "utf8");
const UPDATABLE = new Set(/grant select, insert, update \(([^)]+)\)/.exec(SQL)![1].split(",").map(column => column.trim()));
/** The moves, read from the trigger itself: `old.status = 'x' and new.status in (…)`. */
const MOVES = Object.fromEntries([...SQL.matchAll(/old\.status = '(\w+)' and new\.status in \(([^)]+)\)/g)].map(([, from, to]) => [from, to.split(",").map(word => word.trim().replaceAll("'", ""))]));
const ONCE = ["partner_order_id", "memo", "partner_account", "pay_by", "fee_units", "sent_at"];
const PAYMENT = ["payment_attempts", "transaction_hash", "payment_inner_hash", "payment_sequence", "payment_max_time"];
const EMPTY: Row = { partner_order_id: null, fee_units: null, get_units: null, status: "started", memo: null, partner_account: null, pay_by: null, transaction_hash: null,
  payment_inner_hash: null, payment_sequence: null, payment_max_time: null, payment_attempts: 0, sent_at: null, completed_at: null };

type Challenge = "ok" | "payment" | "other account" | "other network" | "other key" | "other domain" | "expired";
type Paid = "ok" | "landed-unseen" | "lost" | "late" | "failed" | "refused";

function world(setup: { phase?: string; owners?: string; missing?: boolean } = {}) {
  const env: Record<string, string | undefined> = { SALAPI_RAMP: setup.phase ?? "default", SALAPI_USDC_ROLLOUT_OWNERS: setup.owners };
  const clock = { ahead: 0 };
  class FakeDate extends Date {
    constructor(...args: unknown[]) { if (args.length) super(...args as [string]); else super(Date.now() + clock.ahead); }
    static now() { return Date.now() + clock.ahead; }
  }
  const viewer = { ownerId: OWNER, address: PERSON.publicKey(), signedIn: true, passkey: false };
  const rows: Row[] = [], failures: string[] = [], labels: string[] = [];

  // ── The table ────────────────────────────────────────────────────────────────────────────────────────────────
  const open = (row: Row) => String(row.status) in MOVES;
  function checks(row: Row) {
    const status = String(row.status), known = (...columns: string[]) => columns.every(column => row[column] !== null);
    assert.ok(status !== "processing" || row.kind === "deposit"); assert.ok(!["review", "sending", "sent"].includes(status) || row.kind === "withdraw");
    assert.ok(!["processing", "review", "sending", "sent", "done"].includes(status) || known("partner_order_id"), `${status} needs a partner order`);
    assert.ok(!["review", "sending", "sent"].includes(status) || known("fee_units", "get_units", "memo", "partner_account", "pay_by"), `${status} needs figures`);
    assert.ok(!["sending", "sent"].includes(status) || known(...PAYMENT), `${status} needs a payment`);
    assert.equal(status === "done", row.completed_at !== null); assert.ok(status !== "done" || known("get_units", "transaction_hash")); assert.ok(status !== "sent" || known("sent_at"));
  }
  function guard(row: Row, change: Row): Row {
    for (const column of Object.keys(change)) assert.ok(UPDATABLE.has(column), `${column} is not granted`);
    const next = { ...row, ...change }, differs = (column: string) => String(next[column]) !== String(row[column]);
    assert.ok(!differs("status") || MOVES[String(row.status)]?.includes(String(next.status)), `${row.status} cannot become ${next.status}`);
    assert.ok(!(next.status === "cancelled" && row.status === "started" && row.kind === "deposit" && row.partner_order_id !== null), "this deposit is with the partner already");
    for (const column of ONCE) assert.ok(row[column] === null || !differs(column), `${column} is recorded once`);
    const credit = row.kind === "deposit" && row.status === "processing" && next.status === "done";
    assert.ok(row.get_units === null || !differs("get_units") || credit, "get_units is recorded once");
    if (row.status === "review" && next.status === "sending") {
      assert.equal(next.payment_attempts, Number(row.payment_attempts) + 1); assert.notEqual(next.transaction_hash, row.transaction_hash);
    } else assert.ok(!PAYMENT.some(column => differs(column) && !((credit || row.status === "sending" && next.status === "sent") && column === "transaction_hash")), "a sent payment never changes");
    checks(next);
    return next;
  }
  const db = { down: false };
  const from = (name: string) => {
    assert.equal(name, "ramp_orders");
    const filters: Array<(row: Row) => boolean> = [];
    let change: Row | null = null, added: Row | null = null, sort: [string, boolean] | null = null, limit = Infinity;
    const run = async (): Promise<{ data: Row[] | null; error: { code: string } | null }> => {
      await new Promise(resolve => setImmediate(resolve));
      if (setup.missing) return { data: null, error: { code: "PGRST205" } };
      if (db.down) return { data: null, error: { code: "57014" } };
      if (added) {
        const row: Row = { id: randomUUID(), ...EMPTY, created_at: new FakeDate().toISOString(), updated_at: new FakeDate().toISOString(), ...added };
        checks(row);
        if (rows.some(other => other.id === row.id || open(other) && other.owner_id === row.owner_id && other.kind === row.kind)) return { data: null, error: { code: "23505" } };
        rows.push(row);
        return { data: [{ ...row }], error: null };
      }
      let found = rows.filter(row => filters.every(filter => filter(row)));
      if (change) for (const row of found) Object.assign(row, guard(row, change));
      if (sort) { const [by, up] = sort; found = [...found].sort((a, b) => (String(a[by]) < String(b[by]) ? -1 : 1) * (up ? 1 : -1)); }
      return { data: found.slice(0, limit).map(row => ({ ...row })), error: null };
    };
    const one = async () => { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; };
    const query = { select: () => query, insert: (row: Row) => { added = row; return query; }, update: (row: Row) => { change = row; return query; },
      eq: (column: string, value: unknown) => { filters.push(row => row[column] === value); return query; },
      is: (column: string, value: null) => query.eq(column, value),
      gte: (column: string, value: string) => { filters.push(row => row[column] !== null && Date.parse(String(row[column])) >= Date.parse(value)); return query; },
      in: (column: string, values: unknown[]) => { filters.push(row => values.includes(row[column])); return query; },
      order: (by: string, { ascending }: { ascending: boolean }) => { sort = [by, ascending]; return query; }, limit: (count: number) => { limit = count; return query; },
      abortSignal: () => query, maybeSingle: one, single: one, then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject) };
    return query;
  };

  // ── Stellar ──────────────────────────────────────────────────────────────────────────────────────────────────
  const chain = {
    now: BigInt(Math.floor(Date.now() / 1000)), sequence: 41n, balance: 1_000_000_000n, trustline: true, authorized: true, limit: "922337203685.4775807", noAccount: false, sponsored: true, xlm: "10.0000000",
    outcome: "ok" as Paid, submits: 0, payments: [] as Array<{ to: string; amount: string; memo: string }>, transactions: new Map<string, { status: "SUCCESS" | "FAILED"; at: number; bump?: FeeBumpTransaction }>(),
    /** The sponsor's fee-bump never lands and the payment in it does; hashes no node answers for; the RPC forgot everything. */
    innerOnly: false, silent: new Set<string>(), forgets: false,
    late: [] as Array<() => void>, operations: new Map<string, Row[]>(), beforeSubmit: () => {}, account: () => {},
  };
  /** As the public RPC answers (checked on Testnet, 24 Dec 2026): a fee-bump is found by its own hash and by the one inside it. */
  const answerOf = (hash: string) => {
    if (chain.silent.has(hash)) return null;
    const found = chain.forgets ? undefined : chain.transactions.get(hash);
    return found ? { status: found.status, createdAt: found.at, feeBump: !!found.bump, envelopeXdr: found.bump?.toEnvelope() }
      : { status: "NOT_FOUND", latestLedgerCloseTime: Number(chain.now), oldestLedgerCloseTime: Number(chain.forgets ? chain.now : chain.now - 86_400n) };
  };
  const networkHash = (inner: Transaction) => hashOf(chain.sponsored ? bumpOf(inner) : inner);
  async function submitSignedPayment(signed: Transaction) {
    const hash = networkHash(signed), row = rows.find(item => item.transaction_hash === hash);
    assert.ok(row && row.status === "sending" && row.payment_inner_hash === hashOf(signed), "both hashes are saved before the payment leaves");
    assert.equal(signed.signatures.length, 1); assert.ok(PERSON.verify(signed.hash(), signed.signatures[0].signature as unknown as Buffer), "signed by the person's own wallet");
    assert.ok(Number(signed.timeBounds!.maxTime) * 1000 <= Date.parse(String(row.pay_by)), "it never outlives the partner's own deadline");
    chain.beforeSubmit();
    if (chain.outcome === "refused") return { ok: false as const, error: load<{ NETWORK_FEE_SPONSOR_DAILY_LIMIT: string }>("@/lib/server/stellar").NETWORK_FEE_SPONSOR_DAILY_LIMIT };
    chain.submits++;
    const land = () => {
      if (BigInt(signed.sequence) !== chain.sequence + 1n || BigInt(signed.timeBounds!.maxTime) < chain.now) return;
      chain.sequence++;
      const bump = chain.sponsored && !chain.innerOnly ? bumpOf(signed) : undefined;
      for (const known of new Set([hashOf(signed), hashOf(bump ?? signed)])) chain.transactions.set(known, { status: chain.outcome === "failed" ? "FAILED" : "SUCCESS", at: Number(chain.now), bump });
      if (chain.outcome === "failed") return;
      const payment = signed.operations[0] as Operation.Payment;
      chain.payments.push({ to: payment.destination, amount: payment.amount, memo: String(signed.memo.value) });
      chain.balance -= unitsOf(payment.amount);
      const order = [...partner.orders.values()].find(item => item.memo === String(signed.memo.value) && item.kind === "withdrawal");
      if (order && partner.pays) Object.assign(order, { status: "completed", hash });
    };
    if (chain.outcome === "late") chain.late.push(land); else if (chain.outcome !== "lost") land();
    if (chain.outcome === "ok") return { ok: true as const, hash, value: null };
    return chain.outcome === "failed" ? { ok: false as const, hash, error: "Transaction failed" } : { ok: false as const, pending: true as const, hash, error: "unknown" };
  }

  // ── The partner ──────────────────────────────────────────────────────────────────────────────────────────────
  type PartnerOrder = { id: string; kind: "deposit" | "withdrawal"; status: string; amount: string; memo: string | null; hash: string | null; account: string; to: string; memoType: string; out: bigint | null; fee: bigint | null };
  const partner = {
    challenge: "ok" as Challenge, signIns: 0, signInsAsked: 0, orders: new Map<string, PartnerOrder>(), forms: [] as Row[], made: [] as Row[], reads: 0,
    /** Steps whose answer gets lost after they happened, and steps the partner refuses. */
    lose: new Set<string>(), refuse: new Set<string>(), tokens: new Set<string>(), pays: true, down: false, hangs: false,
    /** What a deposit's transaction shows on Stellar, before it is stored there. */
    credit: (operation: Row) => operation as Row | null, tweak: (() => {}) as (answer: Row) => void, afterForm: () => {}, afterOrder: async () => {},
  };
  const jwt = (claims: Row) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${randomUUID().replaceAll("-", "")}`;
  function challenge(account: string): Row {
    const kind = partner.challenge, network = kind === "other network" ? Networks.PUBLIC : Networks.TESTNET;
    const signer = kind === "other key" ? OTHER : PARTNER, client = kind === "other account" ? OTHER.publicKey() : account;
    const good = WebAuth.buildChallengeTx(signer, client, kind === "other domain" ? "evil.example" : DOMAIN, 900, network, kind === "other domain" ? "evil.example" : DOMAIN);
    if (kind !== "payment" && kind !== "expired") return { transaction: good, network_passphrase: Networks.TESTNET };
    const now = Math.floor(Date.now() / 1000);
    const builder = new TransactionBuilder(new Account(PARTNER.publicKey(), "-1"), { fee: "100", networkPassphrase: network,
      timebounds: kind === "expired" ? { minTime: now - 2000, maxTime: now - 1000 } : { minTime: now - 10, maxTime: now + 900 } })
      .addOperation(Operation.manageData({ name: `${DOMAIN} auth`, value: Buffer.alloc(48, 7).toString("base64"), source: account }));
    if (kind === "payment") builder.addOperation(Operation.payment({ destination: OTHER.publicKey(), asset: sdk.Asset.native(), amount: "5", source: account }));
    const built = builder.build();
    built.sign(PARTNER);
    return { transaction: built.toXDR(), network_passphrase: Networks.TESTNET };
  }
  /** The partner works on its orders: a deposit is paid out, as its own contract transfer with no memo. */
  function work() {
    for (const order of partner.orders.values()) if (order.kind === "deposit" && order.status === "pending_user_transfer_start" && partner.pays) {
      const hash = Buffer.from(randomUUID().replaceAll("-", "").repeat(2)).toString("utf8").slice(0, 64);
      const operation = partner.credit({ id: "26000000000000001", type: "invoke_host_function", transaction_hash: hash, transaction_successful: true, created_at: new FakeDate().toISOString().replace(/\.\d+Z/, "Z"),
        asset_balance_changes: [{ type: "transfer", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, contract_id: USDC_TESTNET_SAC, from: PARTNER_OUT, to: order.account, amount: dollars(order.out!), destination_muxed_id: order.memo }] });
      if (operation) chain.operations.set(hash, [operation]);
      Object.assign(order, { status: "completed", hash });
    }
  }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  async function fetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(String(input)), post = init.method === "POST", body = post ? JSON.parse(String(init.body)) as Row : {};
    assert.equal(init.redirect, "error"); assert.equal(init.cache, "no-store"); assert.ok(init.signal);
    const token = /^Bearer (.+)$/.exec(new Headers(init.headers).get("authorization") ?? "")?.[1] ?? "";
    if (url.origin === "https://horizon-testnet.stellar.org") {
      const hash = /^\/transactions\/([a-f0-9]{64})(?:\/operations)?$/.exec(url.pathname)?.[1];
      assert.ok(hash, `unexpected Horizon read ${url.pathname}`);
      if (!url.pathname.endsWith("/operations")) {
        const found = chain.transactions.get(hash);
        return found ? json({ hash, successful: found.status === "SUCCESS", created_at: new Date(found.at * 1000).toISOString(), ...(found.bump ? { fee_bump_transaction: { hash: hashOf(found.bump) } } : {}) }) : json({}, 404);
      }
      const records = chain.operations.get(hash);
      // Like Horizon: the transaction, and so its memo, comes only when it is asked for.
      const shown = url.searchParams.get("join") === "transactions" ? records : records?.map(record => ({ ...record, transaction: undefined }));
      return shown ? json({ _embedded: { records: shown } }) : json({}, 404);
    }
    const step = `${post ? "POST" : "GET"} ${url.pathname}`;
    const answer = (value: unknown, status = 200) => { if (partner.lose.has(step)) throw new Error("the line dropped"); return json(value, status); };
    if (partner.down) return json({ error: "down" }, 503);
    if (partner.hangs) return new Promise(() => {});
    if (partner.refuse.has(step)) return json({ msg: "Internal error" });
    if (url.origin === "https://anchor-reference-server-testanchor.stellar.org") {
      const order = [...partner.orders.values()].find(item => token.includes(item.id.slice(0, 8)));
      assert.ok(order, "the form is opened with this order's own token");
      if (step === "POST /start") return answer({ sessionId: jwt({}).replace("e30.", `${order.id.slice(0, 8)}.`) });
      assert.equal(step, "POST /submit");
      partner.forms.push(body);
      const row = rows.find(item => item.partner_order_id === order.id);
      assert.ok(row && row.status === "started", "the partner's id is saved before its form is sent");
      const amount = unitsOf(String(body.amount)), fee = amount / 10n;
      Object.assign(order, { status: "pending_user_transfer_start", amount: String(body.amount), fee, out: amount - fee, ...(order.kind === "withdrawal" ? { memo: "907711454547681329" } : {}) });
      partner.afterForm();
      return answer({ sessionId: token });
    }
    assert.equal(url.origin, `https://${DOMAIN}`);
    if (step === "GET /auth") { partner.signInsAsked++; return answer(challenge(url.searchParams.get("account")!)); }
    if (step === "POST /auth") {
      const signed = TransactionBuilder.fromXDR(String(body.transaction), Networks.TESTNET) as Transaction;
      assert.equal(signed.signatures.length, 2); assert.ok(PERSON.verify(signed.hash(), signed.signatures[1].signature as unknown as Buffer));
      partner.signIns++;
      const made = jwt({ sub: PERSON.publicKey(), exp: Math.floor(FakeDate.now() / 1000) + 86_400 });
      partner.tokens.add(made);
      return answer({ token: made });
    }
    if (!partner.tokens.has(token)) return json({ error: "forbidden" }, 403);
    const kind = /^POST \/sep24\/transactions\/(deposit|withdraw)\/interactive$/.exec(step)?.[1];
    if (kind) {
      partner.made.push(body);
      const id = randomUUID();
      partner.orders.set(id, { id, kind: kind === "deposit" ? "deposit" : "withdrawal", status: "incomplete", amount: String(body.amount), memo: body.memo as string ?? null, hash: null, account: String(body.account), to: PARTNER_IN, memoType: "id", out: null, fee: null });
      await partner.afterOrder();
      return answer({ type: "interactive_customer_info_needed", id, url: `https://anchor-ref-ui-testanchor.stellar.org?transaction_id=${id}&token=${jwt({}).replace("e30.", `${id.slice(0, 8)}.`)}` });
    }
    assert.equal(step, "GET /sep24/transaction");
    partner.reads++;
    const order = partner.orders.get(url.searchParams.get("id")!);
    if (!order) return json({ error: "transaction not found" }, 404);
    const [pay, get] = order.kind === "deposit" ? ["iso4217:USD", `stellar:USDC:${USDC_TESTNET_ISSUER}`] : [`stellar:USDC:${USDC_TESTNET_ISSUER}`, "iso4217:USD"];
    const value: Row = { id: order.id, kind: order.kind, status: order.status, message: "do not show this", ...(order.out === null ? {} : { amount_in: order.amount, amount_in_asset: pay, amount_out: dollars(order.out), amount_out_asset: get, fee_details: { total: dollars(order.fee!), asset: pay } }),
      ...(order.kind === "withdrawal" && order.status !== "incomplete" ? { withdraw_anchor_account: order.to, withdraw_memo: order.memo, withdraw_memo_type: order.memoType } : {}), ...(order.hash ? { stellar_transaction_id: order.hash } : {}) };
    partner.tweak(value);
    const said = answer({ transaction: value });
    work();
    return said;
  }

  // ── The app ──────────────────────────────────────────────────────────────────────────────────────────────────
  const wallet = () => ({ publicKey: viewer.address, secret: PERSON.secret(), demo: false });
  const passkeyOnly = "This needs your passkey, and it isn't available for passkey wallets yet. No transaction was submitted.";
  const load = appRequire({ globals: { fetch, Date: FakeDate, process: { ...process, env }, clearTimeout,
    // The long waits are limits, shorter than the 12 seconds a page waits: one is reached only when the partner hangs.
    setTimeout: (run: () => void, ms: number) => { assert.ok(ms < 12_000); return ms >= 5_000 && !partner.hangs ? setTimeout(run, ms) : setImmediate(run); } }, stubs: {
    "@stellar/stellar-sdk": {
      WebAuth: { readChallengeTx: (xdr: string, server: string, ...rest: [string, string, string]) => { assert.equal(server, PINNED); return WebAuth.readChallengeTx(xdr, PARTNER.publicKey(), ...rest); } },
      rpc: { Server: class { async getNetwork() { return { passphrase: Networks.TESTNET }; } async getAccount(address: string) { chain.account(); return new Account(address, chain.sequence.toString()); } } },
    },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true, supabaseConfigured: () => true },
    "@/lib/server/accountWallet": { readAccountWallet: async () => viewer.signedIn ? { ok: true, ownerId: viewer.ownerId, address: viewer.address } : { ok: false, code: "guest" } },
    "@/lib/server/userWallet": { PASSKEY_WALLET_ONLY: passkeyOnly,
      getAuthenticatedSigner: async (owner: string) => { assert.equal(owner, viewer.ownerId); if (viewer.passkey) throw new Error(passkeyOnly); return wallet(); },
      loadCustodialSigner: async () => viewer.passkey ? { ok: false, reason: "passkey" } : { ok: true, signer: { ...wallet(), publicKey: PERSON.publicKey() }, createdAt: null } },
    "@/lib/server/usdcWallet": { assertStellarTestnet: async () => {}, readTestnetFeeParameters: async () => ({ baseReserveStroops: 5_000_000n, baseFeeStroops: 100n }),
      readTestnetAccount: async (address: string) => chain.noAccount ? null : { account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, memoRequired: false,
        balances: [{ asset_type: "native", balance: chain.xlm }, ...(chain.trustline ? [{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, balance: dollars(chain.balance), limit: chain.limit, is_authorized: chain.authorized }] : [])] } },
    "@/lib/server/stellar": { HORIZON: "https://horizon-testnet.stellar.org", signedPaymentHash: networkHash, submitSignedPayment, readAccountSequence: async () => chain.sequence, networkFeeSponsored: () => chain.sponsored, readTransactionForReceipt: async (hash: string) => answerOf(hash) },
    "@/lib/server/walletActivityWithdrawal": { recordWalletWithdrawalLabel: async ({ hash }: { hash: string }) => { labels.push(hash); return true; } },
    "@/lib/server/actionErrors": { noteActionFailure: (action: string, error: Error) => { failures.push(`${action}: ${error.message}`); } },
  } });
  const actions = load<typeof import("../app/ramp-actions.ts")>("@/app/ramp-actions");
  const orders = load<typeof import("../lib/server/rampOrders.ts")>("@/lib/server/rampOrders");
  const one = load<typeof import("../app/api/ramp/orders/[id]/route.ts")>("@/app/api/ramp/orders/[id]/route");
  const list = load<typeof import("../app/api/ramp/orders/route.ts")>("@/app/api/ramp/orders/route");
  const deposit = (cents = "250", requestId: string = randomUUID()) => actions.startRampDeposit({ currency: "IDR", method: "qris", cents, requestId });
  const prepare = (cents = "250", requestId: string = randomUUID()) => actions.prepareRampWithdraw({ currency: "IDR", method: "bank", cents, requestId });
  const confirm = (order: RampOrder) => actions.confirmRampWithdraw({ orderId: order.id, payUnits: order.payUnits, getUnits: order.getUnits! });
  /** Looks at an order the way the status screen does, after the last look is no longer shared. */
  const watch = async (id: string) => { clock.ahead += 1_100; const answer = await one.GET(new Request(`https://salapi.app/api/ramp/orders/${id}`), { params: Promise.resolve({ id }) }); return { status: answer.status, headers: answer.headers, body: await answer.json() as { ok: boolean; order: RampOrder } }; };
  const wait = (ms: number) => { clock.ahead += ms; chain.now += BigInt(Math.floor(ms / 1000)); };
  return { env, load, work, clock, viewer, rows, db, chain, partner, labels, failures, actions, orders, list, deposit, prepare, confirm, watch, wait };
}
const ok = (result: RampResult) => { assert.ok(result.ok, JSON.stringify(result)); return result.order; };
const problem = (result: RampResult) => result.ok ? `ok ${result.order.stage}` : result.problem;

test("add money: made-up details and the exact amount go to the partner, and it is done only when Stellar shows the USDC", async () => {
  const w = world(), order = ok(await w.deposit());
  assert.deepEqual([order.kind, order.payUnits, order.currency, order.method], ["deposit", "25000000", "IDR", "qris"]);
  const { body: { order: done } } = await w.watch(order.id);
  assert.deepEqual([done.stage, done.feeUnits, done.getUnits], ["done", "2500000", "22500000"]);
  assert.match(done.transactionHash!, /^[a-f0-9]{64}$/); assert.ok(done.completedAt);
  assert.deepEqual(w.partner.forms, [{ amount: "2.50", name: "Sample", surname: "Person", email: "sample@example.com" }]);
  const [{ memo, memo_type: type, ...made }] = w.partner.made;
  assert.deepEqual(made, { asset_code: "USDC", asset_issuer: USDC_TESTNET_ISSUER, account: PERSON.publicKey(), amount: "2.50", lang: "en" });
  assert.equal(type, "id"); assert.ok(BigInt(String(memo)) > 0n && BigInt(String(memo)) <= 1n << 62n); assert.equal(w.rows[0].memo, memo);
  assert.equal(w.rows[0].partner_account, PARTNER_OUT); assert.equal(w.partner.signIns, 1, "one sign in serves the whole order");
  for (const token of w.partner.tokens) assert.ok(!JSON.stringify([w.rows, done, w.failures]).includes(token), "the token is never stored or shown");
  assert.equal(w.chain.submits, 0);
});

test("add money: the partner's word is not enough", async () => {
  const cases: Array<[string, (operation: Row, change: Row) => void]> = [
    ["another issuer", (_, change) => { change.asset_issuer = OTHER.publicKey(); delete change.contract_id; }], ["someone else's wallet", (_, change) => { change.to = OTHER.publicKey(); }],
    ["another amount", (_, change) => { change.amount = "2.0000000"; }], ["a transaction from before this order", operation => { operation.created_at = "2026-12-01T00:00:00Z"; }],
    ["a failed transaction", operation => { operation.transaction_successful = false; }], ["the person's own transfer", (_, change) => { change.from = PERSON.publicKey(); }],
  ];
  for (const [name, change] of cases) {
    const w = world();
    w.partner.credit = operation => { change(operation, (operation.asset_balance_changes as Row[])[0]); return operation; };
    const { id } = ok(await w.deposit());
    for (let looks = 0; looks < 3; looks++) assert.equal((await w.watch(id)).body.order.stage, "processing", name);
  }
  const slow = world(); let shown: Row | null = null;
  slow.partner.credit = operation => { shown = operation; return null; };
  const { id } = ok(await slow.deposit());
  assert.equal((await slow.watch(id)).body.order.stage, "processing");
  slow.chain.operations.set(String(shown!.transaction_hash), [shown!]);
  assert.equal((await slow.watch(id)).body.order.stage, "done");
  // Without the partner's figures nothing says what should arrive, so no transfer counts; the last answer may still bring them.
  const bare = world(); bare.partner.tweak = answer => { delete answer.fee_details; };
  const { id: unsaid } = ok(await bare.deposit());
  for (let looks = 0; looks < 3; looks++) assert.equal((await bare.watch(unsaid)).body.order.stage, "processing");
  bare.partner.tweak = () => {};
  const { order: told } = (await bare.watch(unsaid)).body; assert.deepEqual([told.stage, told.feeUnits, told.getUnits], ["done", "2500000", "22500000"]);
  const rounded = world();
  rounded.partner.credit = operation => { (operation.asset_balance_changes as Row[])[0].amount = "2.2500001"; return operation; };
  const { body } = await rounded.watch(ok(await rounded.deposit()).id);
  assert.deepEqual([body.order.stage, body.order.getUnits], ["done", "22500001"], "what Stellar credited is what is shown");
});

test("add money: a lost answer never leaves an order nobody can ask about", async () => {
  for (const step of ["GET /auth", "POST /auth", "POST /sep24/transactions/deposit/interactive", "POST /start"]) {
    const w = world(); w.partner.lose.add(step);
    assert.equal(problem(await w.deposit()), "partner", step);
    assert.deepEqual([w.rows[0].status, w.partner.forms.length], ["failed", 0], step);
    w.partner.lose.clear();
    assert.equal((await w.watch(ok(await w.deposit()).id)).body.order.stage, "done", "a new one starts at once");
  }
  const w = world(); w.partner.lose.add("POST /submit"); w.partner.pays = false;
  const order = ok(await w.deposit());
  assert.equal(order.stage, "started", "the form may have arrived");
  assert.equal(problem(await w.deposit()), "open_order", "so a second deposit waits");
  w.partner.pays = true; w.work();
  assert.equal((await w.watch(order.id)).body.order.stage, "done");
  assert.equal(w.partner.forms.length, 1);
  const refused = world(); refused.partner.refuse.add("POST /submit");
  assert.equal(problem(await refused.deposit()), "partner"); assert.equal(refused.rows[0].status, "failed");
});

test("withdraw: exact figures first, then one payment of exactly that, with the partner's memo", async () => {
  const w = world(), order = ok(await w.prepare());
  assert.deepEqual([order.stage, order.payUnits, order.feeUnits, order.getUnits, order.transactionHash], ["review", "25000000", "2500000", "22500000", null]);
  assert.ok(Date.parse(order.payBy!) - Date.now() > 24 * MINUTE && Date.parse(order.payBy!) - Date.now() <= 25 * MINUTE);
  assert.equal(w.chain.submits, 0);
  assert.deepEqual(w.partner.forms, [{ amount: "2.50", name: "Sample", surname: "Person", email: "sample@example.com", bank: "Sample Bank", account: "0000000000" }]);
  assert.equal(problem(await w.actions.confirmRampWithdraw({ orderId: order.id, payUnits: "10000000", getUnits: order.getUnits! })), "changed");
  assert.equal(problem(await w.actions.confirmRampWithdraw({ orderId: order.id, payUnits: order.payUnits, getUnits: "25000000" })), "changed");
  assert.equal(w.chain.submits, 0);
  const paid = ok(await w.confirm(order));
  assert.ok(["sent", "done"].includes(paid.stage)); assert.match(paid.transactionHash!, /^[a-f0-9]{64}$/);
  assert.equal((await w.watch(order.id)).body.order.stage, "done");
  assert.deepEqual(w.chain.payments, [{ to: PARTNER_IN, amount: "2.5000000", memo: "907711454547681329" }]);
  assert.deepEqual(w.labels, [paid.transactionHash], "Activity calls it a withdrawal");
  assert.equal(ok(await w.confirm(order)).stage, "done"); assert.equal(w.chain.submits, 1);
});

test("withdraw: two devices approving at once pay once", async () => {
  const w = world(), order = ok(await w.prepare());
  const answers = await Promise.all([w.confirm(order), w.confirm(order), w.confirm(order)]);
  for (const answer of answers) assert.ok(answer.ok, JSON.stringify(answer));
  assert.equal(w.chain.payments.length, 1); assert.equal(w.chain.submits, 1);
  const cancelled = world(), other = ok(await cancelled.prepare());
  await Promise.all([cancelled.confirm(other), cancelled.actions.cancelRampOrder(other.id)]);
  assert.ok(cancelled.chain.payments.length === (["sent", "done"].includes(String(cancelled.rows[0].status)) ? 1 : 0));
});

test("two devices starting at once: one order each kind, and one form", async () => {
  const w = world(), answers = await Promise.all([w.deposit(), w.deposit()]);
  assert.ok(answers.some(answer => answer.ok) && answers.some(answer => problem(answer) === "open_order"), JSON.stringify(answers));
  assert.equal(w.partner.forms.length, 1);
  assert.equal(w.rows.filter(row => ["started", "processing", "done"].includes(String(row.status))).length, 1);
  const late = world(); let second: RampResult | null = null;
  // The other device starts, and finishes starting, while the partner is still making the first order.
  late.partner.afterOrder = async () => { late.partner.afterOrder = async () => {}; second = await late.deposit(); };
  const first = await late.deposit();
  assert.equal(late.partner.forms.length, 1, "a replaced order never gets its form");
  assert.deepEqual([problem(first), first.order?.stage, late.rows[0].status, second!.ok, late.partner.made.length], ["expired", "cancelled", "cancelled", true, 2]);
});

test("one request makes one order: asked again it answers the same one, and its lost answer can be looked up", async () => {
  for (const start of ["deposit", "prepare"] as const) {
    const w = world(), id = randomUUID();
    assert.deepEqual((await w.watch(id)).body, { ok: false, code: "not_found" }, "nothing is saved for it yet");
    const first = ok(await w[start]("250", id));
    assert.equal(first.id, id); assert.equal((await w.watch(id)).body.order.id, id);
    assert.equal(ok(await w[start]("250", id)).id, id); assert.deepEqual([w.rows.length, w.partner.made.length, w.partner.forms.length], [1, 1, 1], start);
    // Two taps, or the browser sending it again: whichever comes first, there is one order, and nobody's order is given up.
    for (const lead of [0, 1, 2, 3, 4, 6, 8, 12]) {
      const at = world(), twin = randomUUID(), one = at[start]("250", twin);
      for (let turns = 0; turns < lead; turns++) await new Promise(resolve => setImmediate(resolve));
      for (const answer of [await at[start]("250", twin), await one]) assert.equal(ok(answer).id, twin, `${start} after ${lead}`);
      assert.deepEqual([at.rows.length, at.partner.made.length, at.partner.forms.length], [1, 1, 1], `${start} after ${lead}`);
      assert.ok(["review", "started", "processing", "done"].includes(String(at.rows[0].status)));
    }
  }
  // The answer never reached the phone, and the order went on: it is recognised after it ended too.
  const done = world(), id = randomUUID(); await done.deposit("1000", id); await done.watch(id);
  const found = await done.watch(id); assert.deepEqual([found.body.order.id, found.body.order.stage], [id, "done"]); assert.equal(ok(await done.deposit("1000", id)).stage, "done");
  const over = world(), gone = ok(await over.prepare()); await over.actions.cancelRampOrder(gone.id);
  assert.equal(ok(await over.prepare("250", gone.id)).stage, "cancelled", "an ended one is never started again"); assert.equal(over.partner.made.length, 1);
});

test("another person's order id says nothing and touches nothing", async () => {
  const w = world(), theirs = ok(await w.prepare()), row = { ...w.rows[0] };
  w.viewer.ownerId = STRANGER;
  for (const start of ["deposit", "prepare"] as const) assert.deepEqual({ ...await w[start]("100", theirs.id) }, { ok: false, problem: "unavailable" });
  const [known, unknown] = [await w.watch(theirs.id), await w.watch(randomUUID())];
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]); assert.deepEqual(w.rows, [row]); assert.equal(w.partner.made.length, 1);
});

test("withdraw: a payment nobody saw is looked up, never made again", async () => {
  const seen = world(), order = ok(await seen.prepare());
  seen.chain.outcome = "landed-unseen";
  assert.ok(ok(await seen.confirm(order))); await seen.confirm(order); await seen.watch(order.id);
  assert.equal(seen.chain.submits, 1); assert.equal(seen.chain.payments.length, 1); assert.equal(seen.rows[0].status, "done");

  const late = world(), slow = ok(await late.prepare());
  late.chain.outcome = "late";
  assert.equal(ok(await late.confirm(slow)).stage, "sending");
  late.wait(60_000);
  assert.equal((await late.watch(slow.id)).body.order.stage, "sending", "it may still land");
  assert.equal(ok(await late.confirm(slow)).stage, "sending"); assert.equal(problem(await late.prepare()), "open_order"); assert.equal(problem(await late.actions.cancelRampOrder(slow.id)), "open_order");
  late.chain.outcome = "ok"; late.chain.late.shift()!();
  assert.equal((await late.watch(slow.id)).body.order.stage, "done"); assert.equal(late.chain.submits, 1);
});

test("withdraw: a payment that provably never landed can be approved again while there is time", async () => {
  const w = world(), order = ok(await w.prepare());
  w.chain.outcome = "lost";
  assert.equal(ok(await w.confirm(order)).stage, "sending");
  const old = (await w.orders.readRampOrder(order.id, OWNER))!;
  w.wait(200_000);
  const { body } = await w.watch(order.id);
  assert.deepEqual([body.order.stage, body.order.transactionHash], ["review", null]);
  assert.equal(w.chain.payments.length, 0);
  // The envelope's own clock is the machine's, so the app's goes back with it. The wallet paid something else meanwhile.
  w.clock.ahead = 1_100; w.chain.now -= 200n; w.chain.sequence++; w.chain.outcome = "late";
  assert.equal(ok(await w.confirm(order)).stage, "sending");
  assert.equal(await w.orders.advanceRampOrder(old, { status: "review" }), null, "a look that still has the first payment in hand says nothing about the second");
  w.chain.late.shift()!(); await w.watch(order.id);
  assert.deepEqual([w.rows[0].status, w.rows[0].payment_attempts, w.chain.payments.length], ["done", 2, 1]);

  const over = world(), last = ok(await over.prepare());
  over.chain.outcome = "lost"; await over.confirm(last);
  over.wait(26 * MINUTE);
  const ended = (await over.watch(last.id)).body.order;
  assert.deepEqual([ended.stage, ended.transactionHash], ["failed", null]);

  const failed = world(), refused = ok(await failed.prepare());
  failed.chain.outcome = "failed";
  assert.equal(problem(await failed.confirm(refused)), "unavailable"); assert.equal(failed.rows[0].status, "review");
});

test("withdraw: with a sponsored fee both hashes must be gone before it can be approved again, and either one is enough to be sent", async () => {
  const innerHash = (w: ReturnType<typeof world>) => String(w.rows[0].payment_inner_hash);
  // The payment itself lands, without the fee-bump. No node says so at first.
  const w = world(), order = ok(await w.prepare());
  w.partner.pays = false; Object.assign(w.chain, { innerOnly: true, outcome: "landed-unseen", beforeSubmit: () => { w.chain.silent.add(innerHash(w)); } });
  const bump = ok(await w.confirm(order)); assert.equal(bump.stage, "sending"); assert.notEqual(bump.transactionHash, innerHash(w));
  w.wait(200_000);
  assert.equal((await w.watch(order.id)).body.order.stage, "sending", "one hash is gone and nobody can say about the other");
  assert.equal(problem(await w.prepare()), "open_order"); assert.equal(ok(await w.confirm(order)).stage, "sending");
  w.chain.silent.clear();
  const sent = (await w.watch(order.id)).body.order;
  assert.deepEqual([sent.stage, sent.transactionHash], ["sent", innerHash(w)], "the hash an explorer opens"); assert.deepEqual(w.labels, [innerHash(w)]);
  assert.equal(ok(await w.confirm(order)).stage, "sent"); assert.deepEqual([w.chain.submits, w.chain.payments.length], [1, 1]);

  // Asked days later, when only Horizon still knows; and when the number was used but neither hash can be found there.
  for (const known of [true, false]) {
    const old = world(), late = ok(await old.prepare());
    old.partner.pays = false; Object.assign(old.chain, { innerOnly: true, outcome: known ? "landed-unseen" : "lost", forgets: true });
    await old.confirm(late); if (!known) old.chain.sequence++;
    old.wait(200_000);
    const { stage, transactionHash } = (await old.watch(late.id)).body.order;
    assert.deepEqual([stage, transactionHash], known ? ["sent", innerHash(old)] : ["sending", old.rows[0].transaction_hash]);
  }

  // The fee-bump landed and the node asked for it lags behind: the other one names it, and the order keeps the fee-bump's hash.
  const lag = world(), mine = ok(await lag.prepare());
  lag.partner.pays = false; Object.assign(lag.chain, { outcome: "landed-unseen", beforeSubmit: () => { lag.chain.silent.add(String(lag.rows[0].transaction_hash)); } });
  const landed = ok(await lag.confirm(mine)); assert.deepEqual([landed.stage, landed.transactionHash === innerHash(lag)], ["sent", false]);
  assert.ok(lag.chain.transactions.get(landed.transactionHash!)?.bump); assert.deepEqual(lag.labels, [landed.transactionHash]);
});

test("withdraw: a fee Salapi can't pay leaves the order waiting, and a database that drops out never hides a payment", async () => {
  const w = world(), order = ok(await w.prepare());
  w.chain.account = () => { throw new Error("The node is down."); };
  assert.equal(problem(await w.confirm(order)), "unavailable", "nothing was signed, so nothing is unknown"); w.chain.account = () => {};
  w.chain.outcome = "refused";
  assert.equal(problem(await w.confirm(order)), "fee"); assert.deepEqual([w.rows[0].status, w.chain.submits], ["review", 0]);
  // The wallet paid something else meanwhile: within one second the envelope would otherwise be the very same one.
  w.chain.outcome = "ok"; w.chain.sequence++; w.chain.beforeSubmit = () => { w.db.down = true; };
  assert.equal(ok(await w.confirm(order)).stage, "sending");
  w.db.down = false;
  assert.equal((await w.watch(order.id)).body.order.stage, "done"); assert.equal(w.chain.payments.length, 1);
});

test("withdraw: what the partner answers is paid only when it is about this order", async () => {
  const cases: Array<[string, (answer: Row) => void]> = [
    ["a text memo", answer => { answer.withdraw_memo_type = "text"; }], ["a hash memo", answer => { answer.withdraw_memo_type = "hash"; answer.withdraw_memo = Buffer.alloc(32, 1).toString("base64"); }],
    ["a memo above 64 bits", answer => { answer.withdraw_memo = "18446744073709551616"; }], ["the person's own wallet", answer => { answer.withdraw_anchor_account = PERSON.publicKey(); }],
    ["a muxed account", answer => { answer.withdraw_anchor_account = new MuxedAccount(new Account(PARTNER_IN, "1"), "7").accountId(); }], ["no account", answer => { answer.withdraw_anchor_account = "GABC"; }],
    ["another amount", answer => { answer.amount_in = "3.50"; answer.amount_out = "3.25"; }], ["figures that don't add up", answer => { answer.amount_out = "1.00"; }],
    ["another asset", answer => { answer.amount_in_asset = "stellar:SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B"; }], ["another order", answer => { answer.id = randomUUID(); }],
    ["a float", answer => { answer.amount_in = 2.5; }],
  ];
  for (const [name, tweak] of cases) {
    const before = world(); before.partner.tweak = tweak;
    assert.equal(problem(await before.prepare()), "partner", name); assert.ok(["failed", "cancelled"].includes(String(before.rows[0].status)), name);
    const between = world(), order = ok(await between.prepare()); between.partner.tweak = tweak;
    assert.equal(problem(await between.confirm(order)), "partner", `${name}, after the review`); assert.equal(between.chain.submits, 0, name);
  }
  // Each could be paid, only not as it was read: another account, or another number for the partner to know the payment by.
  for (const [name, tweak] of [["another account", answer => { answer.withdraw_anchor_account = OTHER.publicKey(); }], ["another memo", answer => { answer.withdraw_memo = "907711454547681330"; }]] satisfies typeof cases) {
    const moved = world(), order = ok(await moved.prepare()); moved.partner.tweak = tweak;
    assert.equal(problem(await moved.confirm(order)), "partner", name); assert.deepEqual([moved.rows[0].status, moved.chain.submits], ["failed", 0], name);
  }
  const down = world(), waiting = ok(await down.prepare()); down.partner.down = true;
  assert.equal(problem(await down.confirm(waiting)), "partner"); assert.deepEqual([down.rows[0].status, down.chain.submits], ["review", 0], "it can be tried again");
});

/** A withdrawal whose USDC is with the partner, and what the partner says and Stellar shows about sending it back. */
async function paidOut() {
  const w = world(); w.partner.pays = false;
  const order = ok(await w.prepare()); ok(await w.confirm(order));
  assert.equal((await w.watch(order.id)).body.order.stage, "sent");
  const back = "d".repeat(64), payment: Row = { id: back, id_type: "stellar", amount: "2.4000000", fee: "0.1000000" }, move: Row = { type: "transfer", asset_type: "credit_alphanum4", asset_code: "USDC",
    asset_issuer: USDC_TESTNET_ISSUER, contract_id: USDC_TESTNET_SAC, from: PARTNER_OUT, to: PERSON.publicKey(), amount: "2.4000000" };
  const operation: Row = { id: "27000000000000001", type: "invoke_host_function", transaction_hash: back, transaction_successful: true, created_at: new Date(Date.now() + MINUTE).toISOString(), asset_balance_changes: [move],
    transaction: { memo_type: "id", memo: String(w.rows[0].memo) } };
  const says = (status: string, refunds?: Row) => { w.partner.tweak = answer => { Object.assign(answer, { status }, refunds && { refunds }); }; };
  return { ...w, id: order.id, back, payment, move, operation, says, refunds: { amount_refunded: "2.4000000", amount_fee: "0.1000000", payments: [payment] } as Row,
    shows: () => { w.chain.operations.set(back, [operation]); }, look: async () => (await w.watch(order.id)).body.order };
}

test("withdraw: USDC the partner sends back counts once Stellar shows it, with Stellar's own amount", async () => {
  const w = await paidOut(); w.says("refunded", w.refunds);
  for (let looks = 0; looks < 2; looks++) { const now = await w.look(); assert.deepEqual([now.stage, now.returned], ["failed", "unknown"], "it is over at once, and the partner's word is not enough"); }
  w.partner.tweak = () => {}; assert.equal(problem(await w.prepare()), "ok review", "a new withdrawal does not wait for it"); w.says("refunded", w.refunds);
  w.move.amount = "2.4000001"; w.shows();
  const over = await w.look();
  assert.deepEqual([over.stage, over.returned], ["failed", { units: "24000001", transactionHash: w.back }]);
  assert.deepEqual((await w.look()).returned, over.returned, "opened again later it still says so");
  assert.equal(over.transactionHash, w.rows[0].transaction_hash, "what was sent stays the order's own transaction");
  assert.deepEqual([w.chain.submits, w.chain.payments.length], [1, 1], "looking never pays");
  // Nobody can ask: the order still answers, at once, and says that it does not know.
  w.partner.down = true; assert.equal((await w.look()).returned, "unknown"); w.partner.down = false;
  w.partner.hangs = true; const waiting = await w.look(); assert.deepEqual([waiting.stage, waiting.returned], ["failed", "unknown"]); w.partner.hangs = false;
  w.viewer.passkey = true; w.partner.tokens.clear(); assert.equal((await w.look()).returned, "unknown", "a wallet that moved to a passkey cannot ask the partner"); w.viewer.passkey = false;
  const listed = await (await w.list.GET(new Request("https://salapi.app/api/ramp/orders"))).json() as { lost: RampOrder[] };
  assert.deepEqual(listed.lost.map(order => [order.id, order.returned]), [[w.id, "unknown"]], "the list asks nobody");
  assert.deepEqual((await w.look()).returned, over.returned);
});

test("withdraw: another payment is never shown as USDC that came back", async () => {
  type Sent = Awaited<ReturnType<typeof paidOut>>;
  const cases: Array<[string, (w: Sent) => void]> = [
    ["someone else's wallet", w => { w.move.to = OTHER.publicKey(); }], ["another issuer", w => { w.move.asset_issuer = OTHER.publicKey(); delete w.move.contract_id; }],
    ["more than was sent", w => { w.move.amount = w.payment.amount = "2.5000001"; }], ["another amount than the partner says", w => { w.move.amount = "2.0000000"; }],
    ["from before the USDC left", w => { w.operation.created_at = new Date(Date.now() - 2 * MINUTE).toISOString(); }], ["a failed transaction", w => { w.operation.transaction_successful = false; }],
    ["the person's own transfer", w => { w.move.from = PERSON.publicKey(); }], ["Stellar out of reach", w => { w.chain.operations.delete(w.back); }],
    ["a friend's transfer", w => { w.move.from = OTHER.publicKey(); w.operation.transaction = { memo_type: "none" }; }], ["the return of another order", w => { w.operation.transaction = { memo_type: "id", memo: "907711454547681330" }; }],
    ["the partner's payout of a deposit, which has no memo", w => { delete w.operation.transaction; }],
  ];
  for (const [name, change] of cases) {
    const w = await paidOut(); w.shows(); change(w); w.says("refunded", w.refunds);
    const now = await w.look(); assert.deepEqual([now.stage, now.returned], ["failed", "unknown"], name);
  }
  // A return with no single payment to look up can never be shown: nobody can tell, and the person is sent to the team.
  for (const [name, refunds] of [["none", undefined], ["no hash", { payments: [{ id: "REF-1", id_type: "external", amount: "2.4" }] }], ["two", { payments: [{ id: "d".repeat(64), amount: "1.2" }, { id: "e".repeat(64), amount: "1.2" }] }],
    ["a float", { payments: [{ id: "d".repeat(64), amount: 2.4 }] }]] as Array<[string, Row | undefined]>) {
    const w = await paidOut(); w.shows(); w.says("refunded", refunds);
    const now = await w.look(); assert.deepEqual([now.stage, now.returned], ["failed", "unknown"], name);
  }
});

test("withdraw: a part that came back is that part, and a payout with a part sent back is never a plain success", async () => {
  const w = await paidOut(); w.move.amount = w.payment.amount = "0.1000000"; w.shows(); w.says("refunded", w.refunds);
  assert.deepEqual((await w.look()).returned, { units: "1000000", transactionHash: w.back });
  const split = await paidOut(); split.move.amount = split.payment.amount = "0.1000000"; split.says("completed", split.refunds);
  const unseen = await split.look(), said = rampView(unseen);
  assert.deepEqual([unseen.stage, unseen.returned], ["failed", "unknown"]); assert.match(said.line, /payout is not confirmed/, "nobody says that nothing was paid out");
  assert.deepEqual([split.rows[0].status, split.rows[0].sent_at !== null, split.rows[0].partner_order_id], ["failed", true, unseen.partnerOrderId], "the team finds it by its number");
  split.shows();
  const part = await split.look(); assert.deepEqual([part.stage, part.returned], ["failed", { units: "1000000", transactionHash: split.back }]); assert.equal(rampView(part).title, "Only part of your USDC is back");
  // It names an amount and no payment for it: still not a plain success.
  for (const payments of [[], undefined]) { const vague = await paidOut(); vague.says("completed", { amount_refunded: "0.1000000", amount_fee: "0", payments } as Row); const now = await vague.look(); assert.deepEqual([now.stage, now.returned], ["failed", "unknown"]); }
  for (const refunds of [undefined, { amount_refunded: "0", amount_fee: "0", payments: [] }]) { const whole = await paidOut(); whole.says("completed", refunds); assert.equal((await whole.look()).stage, "done"); }
});

test("withdraw: one the partner pays out after the app gave up reads as done, never as not paid out", async () => {
  const w = await paidOut(); w.wait(DAY + MINUTE);
  const over = await w.look(); assert.deepEqual([over.stage, over.returned], ["failed", null]); assert.match(rampView(over).line, /did not finish the payout/);
  w.says("completed"); const paid = await w.look();
  assert.deepEqual([paid.stage, "returned" in paid, w.rows[0].status], ["done", false, "failed"]);
  // While nobody can be asked, the page does not say what the partner did.
  w.partner.down = true; const silent = await w.look();
  assert.equal(silent.returned, "unknown"); assert.doesNotMatch(rampView(silent).title + rampView(silent).line, /did not finish/);
});

test("withdraw: a wallet's key stays while its USDC may be coming back, for a day at most", async () => {
  const w = await paidOut(), underWay = (owner = OWNER) => w.orders.rampOrderUnderWay(owner);
  w.says("refunded", w.refunds); await w.look(); assert.equal(w.rows[0].status, "failed");
  assert.equal(await underWay(), true, "sent back, and Stellar does not show it yet"); assert.equal(await underWay(STRANGER), false);
  w.partner.down = true; assert.equal(await underWay(), true, "nobody can say"); w.partner.down = false;
  w.shows(); assert.equal(await underWay(), false, "it is back"); w.chain.operations.clear(); assert.equal(await underWay(), true);
  w.db.down = true; await assert.rejects(underWay()); w.db.down = false;
  w.wait(Date.parse(String(w.rows[0].sent_at)) + DAY - Date.now() - w.clock.ahead - MINUTE); assert.equal(await underWay(), true);
  w.wait(2 * MINUTE); assert.equal(await underWay(), false, "never for good");
  const refused = await paidOut(); refused.says("error"); await refused.look(); assert.equal(await refused.orders.rampOrderUnderWay(OWNER), false, "the partner speaks of no return");
  // One whose USDC never left has nothing to wait for.
  const unpaid = world(), order = ok(await unpaid.prepare()); unpaid.partner.tweak = answer => { answer.withdraw_anchor_account = OTHER.publicKey(); };
  await unpaid.confirm(order); assert.equal(unpaid.rows[0].status, "failed"); assert.equal(await unpaid.orders.rampOrderUnderWay(OWNER), false);
});

test("withdraw: one that lost its USDC is listed for 14 days, whatever came after it, the newest of several first", async () => {
  const w = await paidOut(), list = async () => (await (await w.list.GET(new Request("https://salapi.app/api/ramp/orders"))).json() as { lost: RampOrder[] }).lost.map(order => order.id);
  assert.deepEqual(await list(), []); w.says("refunded", w.refunds); await w.look(); w.partner.tweak = () => {};
  for (let made = 0; made < 15; made++) { w.wait(1_000); ok(await w.actions.cancelRampOrder(ok(await w.prepare()).id)); }
  assert.deepEqual(await list(), [w.id]);
  w.viewer.ownerId = STRANGER; assert.deepEqual(await list(), []); w.viewer.ownerId = OWNER;
  const at = Date.parse(String(w.rows[0].sent_at)), later = Array.from({ length: 6 }, () => randomUUID());
  w.rows.push(...later.map((id, i) => ({ ...w.rows[0], id, sent_at: new Date(at + (i + 1) * 1_000).toISOString() })));
  assert.deepEqual(await list(), later.slice(1).reverse(), "five are enough to lead back to"); w.rows.splice(-6);
  w.wait(13 * DAY); assert.deepEqual(await list(), [w.id]); w.wait(DAY); assert.deepEqual(await list(), []);
});

test("withdraw: once the USDC left, only a clear end from the partner ends the order", async () => {
  for (const status of ["error", "expired"]) { const w = await paidOut(); w.says(status); const now = await w.look(); assert.deepEqual([now.stage, now.returned], ["failed", null], `${status}: the partner speaks of no return`); }
  const w = await paidOut();
  w.partner.tweak = answer => { answer.withdraw_memo_type = "text"; };
  assert.equal((await w.look()).stage, "sent", "it still asks for the payment, in a way nobody can read");
  w.partner.tweak = () => {}; for (const order of w.partner.orders.values()) order.status = "completed";
  assert.equal((await w.look()).stage, "done"); assert.equal(w.chain.submits, 1);
});

test("sign in: only the partner's own challenge for this wallet is signed", async () => {
  for (const challenge of ["payment", "other account", "other network", "other key", "other domain", "expired"] as const) {
    const w = world(); w.partner.challenge = challenge;
    assert.equal(problem(await w.deposit()), "partner", challenge);
    assert.deepEqual([w.partner.signInsAsked, w.partner.signIns, w.partner.made.length], [1, 0, 0], `${challenge}: nothing signed leaves`);
  }
  const w = world(); await w.watch(ok(await w.deposit()).id);
  w.partner.tokens.clear();
  ok(await w.prepare()); assert.equal(w.partner.signIns, 2, "a token the partner forgot is replaced once");
});

test("who may use it, and what a wallet needs, is checked before the partner hears anything", async () => {
  const cases: Array<[string, Parameters<typeof world>[0], (w: ReturnType<typeof world>) => void, string]> = [
    ["off", { phase: "off" }, () => {}, "off"], ["an unknown value", { phase: "on" }, () => {}, "off"], ["preview without owners", { phase: "preview" }, () => {}, "off"],
    ["preview for someone else", { phase: "preview", owners: STRANGER }, () => {}, "off"], ["missing table", { missing: true }, () => {}, "off"],
    ["a guest", {}, w => { w.viewer.signedIn = false; }, "signin"], ["a passkey wallet", {}, w => { w.viewer.passkey = true; }, "passkey"],
    ["no account", {}, w => { w.chain.noAccount = true; }, "trustline"], ["no trustline", {}, w => { w.chain.trustline = false; }, "trustline"], ["not authorized", {}, w => { w.chain.authorized = false; }, "trustline"],
    ["a broken database", {}, w => { w.db.down = true; }, "unavailable"],
  ];
  for (const [name, setup, change, expected] of cases) for (const start of ["deposit", "prepare"] as const) {
    const w = world(setup); change(w);
    assert.equal(problem(await w[start]()), expected, `${name}, ${start}`); assert.deepEqual([w.rows.length, w.partner.signInsAsked], [0, 0], name);
  }
  const owner = world({ phase: "preview", owners: ` ${OWNER} ,${STRANGER}` }); ok(await owner.deposit());
  const full = world(); full.chain.limit = dollars(full.chain.balance + 1n); assert.equal(problem(await full.deposit()), "trustline", "no room for the USDC");
  const poor = world(); poor.chain.balance = 24_999_999n; assert.equal(problem(await poor.prepare()), "balance"); ok(await poor.deposit());
  const dry = world(); dry.chain.sponsored = false; dry.chain.xlm = "1.5000000"; assert.equal(problem(await dry.prepare()), "fee");
  const spent = world(), order = ok(await spent.prepare()); spent.chain.balance = 1n; assert.equal(problem(await spent.confirm(order)), "balance"); assert.equal(spent.rows[0].status, "review");
  const w = world();
  for (const cents of ["99", "1001", "0", "-100", "1.5", "0100", "1e3", "", " 250", "99999999", 250 as never, null as never]) assert.equal(problem(await w.deposit(cents)), "amount", String(cents));
  for (const [currency, method] of [["IDR", "gcash"], ["XXX", "bank"], ["__proto__", "bank"], ["IDR", "ewallet"]]) assert.equal(problem(await w.actions.startRampDeposit({ currency, method, cents: "250", requestId: randomUUID() })), "method");
  for (const requestId of ["", "1", undefined, null, 7, `${randomUUID()} `, "ABCDEFAB-CDEF-4BCD-8BCD-ABCDEFABCDEF"]) assert.equal(problem(await w.actions.startRampDeposit({ currency: "IDR", method: "qris", cents: "250", requestId } as never)), "unavailable", String(requestId));
  assert.equal(problem(await w.actions.startRampDeposit(null as never)), "method"); assert.equal(problem(await w.actions.confirmRampWithdraw(null as never)), "expired");
  assert.equal(w.rows.length, 0); ok(await w.deposit("100")); ok(await w.prepare("1000"));
});

test("someone else's order can be neither read, approved nor cancelled", async () => {
  const w = world(), order = ok(await w.prepare());
  w.viewer.ownerId = STRANGER;
  assert.equal(problem(await w.confirm(order)), "expired"); assert.equal(problem(await w.actions.cancelRampOrder(order.id)), "expired");
  const read = await w.watch(order.id);
  assert.deepEqual([read.status, read.body], [404, { ok: false, code: "not_found" }]);
  assert.deepEqual([w.rows[0].status, w.chain.submits], ["review", 0]);
  const list = await (await w.list.GET(new Request("https://salapi.app/api/ramp/orders"))).json() as { open: RampOrder[]; lost: RampOrder[] };
  assert.deepEqual([list.open, list.lost], [[], []]);
});

test("limits: five deposits and twenty withdrawal orders in 24 hours", async () => {
  const w = world();
  for (let made = 0; made < 5; made++) assert.equal((await w.watch(ok(await w.deposit("100")).id)).body.order.stage, "done");
  assert.equal(problem(await w.deposit("100")), "daily_limit");
  for (let made = 0; made < 20; made++) ok(await w.prepare("100"));
  assert.equal(problem(await w.prepare("100")), "daily_limit");
  assert.equal(w.rows.filter(row => row.status === "review").length, 1, "the order that waits for approval stays");
  w.wait(DAY + MINUTE); ok(await w.deposit("100"));
  // The last one of the day asked for twice, at any distance: the partner still hears of five.
  for (let lead = 0; lead < 40; lead++) {
    const race = world();
    for (let made = 0; made < 4; made++) await race.watch(ok(await race.deposit("100")).id);
    const first = race.deposit("100").then(async result => { await race.watch(ok(result).id); });
    for (let turns = 0; turns < lead; turns++) await new Promise(resolve => setImmediate(resolve));
    await Promise.all([first, race.deposit("100")]);
    assert.equal(race.partner.made.length, 5, `after ${lead}`);
  }
  const spam = world(); spam.partner.down = true;
  for (let tries = 0; tries < 50; tries++) assert.equal(problem(await spam.deposit()), "partner");
  assert.equal(problem(await spam.deposit()), "daily_limit"); assert.equal(spam.rows.length, 50);
});

test("time limits: an order never blocks the next one for good", async () => {
  const form = world(); form.partner.lose.add("POST /submit"); form.partner.afterForm = () => { for (const order of form.partner.orders.values()) order.status = "incomplete"; };
  const { id } = ok(await form.deposit());
  form.wait(9 * MINUTE); assert.equal((await form.watch(id)).body.order.stage, "started");
  form.wait(2 * MINUTE); assert.equal((await form.watch(id)).body.order.stage, "expired");
  const review = world(), order = ok(await review.prepare());
  review.wait(25 * MINUTE);
  assert.equal(problem(await review.confirm(order)), "expired"); assert.deepEqual([review.rows[0].status, review.chain.submits], ["expired", 0]);
  const close = world(), soon = ok(await close.prepare()); close.wait(24 * MINUTE + 45_000);
  assert.equal(problem(await close.confirm(soon)), "expired", "too late to start a payment");
  const silent = world(); silent.partner.pays = false;
  const waiting = ok(await silent.deposit());
  silent.wait(23 * 60 * MINUTE); assert.equal((await silent.watch(waiting.id)).body.order.stage, "processing");
  silent.wait(2 * 60 * MINUTE); assert.equal((await silent.watch(waiting.id)).body.order.stage, "failed");
  const refused = world(); refused.partner.pays = false; const doomed = ok(await refused.deposit());
  for (const item of refused.partner.orders.values()) item.status = "error";
  assert.equal((await refused.watch(doomed.id)).body.order.stage, "failed");
});

test("a new order replaces one that waits for approval, and cancelling stops where money starts", async () => {
  const w = world(), first = ok(await w.prepare("100")), second = ok(await w.prepare("200"));
  assert.deepEqual(w.rows.map(row => row.status), ["cancelled", "review"]);
  assert.equal(problem(await w.confirm(first)), "expired");
  assert.equal(ok(await w.actions.cancelRampOrder(second.id)).stage, "cancelled"); assert.equal(ok(await w.actions.cancelRampOrder(second.id)).stage, "cancelled");
  const paying = world(); paying.partner.pays = false; const deposit = ok(await paying.deposit());
  assert.equal(problem(await paying.actions.cancelRampOrder(deposit.id)), "open_order");
  const again = await paying.deposit(); assert.equal(problem(again), "open_order"); assert.equal(!again.ok && again.order?.id, deposit.id, "the open one is shown");
  // What really happened comes with the answer: replaced elsewhere, already on its way, already over.
  const told = (result: RampResult) => [problem(result), result.order?.id, result.order?.stage];
  const two = world(), old = ok(await two.prepare()), now = ok(await two.prepare());
  assert.deepEqual(told(await two.confirm(old)), ["expired", old.id, "cancelled"]); assert.deepEqual(told(await two.actions.cancelRampOrder(old.id)), ["ok cancelled", old.id, "cancelled"]);
  two.partner.pays = false; two.chain.outcome = "late"; ok(await two.confirm(now));
  assert.deepEqual(told(await two.actions.cancelRampOrder(now.id)), ["open_order", now.id, "sending"]);
  two.chain.outcome = "ok"; two.chain.late.shift()!(); await two.watch(now.id);
  assert.deepEqual(told(await two.actions.cancelRampOrder(now.id)), ["open_order", now.id, "sent"]);
  // It is given up in the very moment it is approved: one of the two happens, and the other one says which.
  const race = world(), torn = ok(await race.prepare());
  const [paid, given] = await Promise.all([race.confirm(torn), race.actions.cancelRampOrder(torn.id)]);
  assert.equal(paid.order?.id, torn.id); assert.equal(given.order?.id, torn.id); assert.equal(race.chain.payments.length, paid.ok ? 1 : 0); assert.equal(given.ok && given.order.stage === "cancelled", !paid.ok);
  // Given up while the partner is still making it.
  const early = world(), id = randomUUID(); early.partner.afterOrder = async () => { ok(await early.actions.cancelRampOrder(id)); };
  assert.deepEqual(told(await early.prepare("250", id)), ["expired", id, "cancelled"]); assert.equal(early.partner.forms.length, 0);
  // And at any moment of a deposit: cancelled for good, or with the partner already, and then it goes on.
  for (let lead = 0; lead < 24; lead++) {
    const at = world(), order = randomUUID(), started = at.deposit("250", order);
    for (let turns = 0; turns < lead; turns++) await new Promise(resolve => setImmediate(resolve));
    const stopped = await at.actions.cancelRampOrder(order), result = await started;
    if (!at.rows.length || !stopped.order) { assert.equal(problem(stopped), "expired"); assert.ok(result.ok); continue; }
    assert.equal(stopped.order.id, order); assert.equal(result.order?.id, order);
    assert.equal(at.partner.forms.length, stopped.ok && stopped.order.stage === "cancelled" ? 0 : 1, `after ${lead}: ${problem(stopped)}`);
  }
});

test("the reads: private, own orders only, and the partner is asked at most once a second", async () => {
  const w = world(); w.partner.pays = false;
  const { id } = ok(await w.deposit());
  const read = await w.watch(id);
  assert.deepEqual([read.status, read.headers.get("cache-control"), read.headers.get("vary")], [200, "private, no-store", "Cookie"]);
  const before = w.partner.reads; w.clock.ahead -= 1_100;
  const route = (await Promise.all([1, 2, 3].map(() => w.watch(id)))); assert.ok(route.every(answer => answer.body.order.stage === "processing")); assert.ok(w.partner.reads - before <= 3);
  const asked = w.partner.reads, list = await w.list.GET(new Request("https://salapi.app/api/ramp/orders"));
  assert.deepEqual((await list.json() as { open: RampOrder[] }).open.map(order => order.id), [id]); assert.equal(w.partner.reads, asked, "the list asks nobody else");
  assert.equal((await w.list.GET(new Request("https://salapi.app/api/ramp/orders?owner=1"))).status, 400);
  assert.equal((await w.watch("not-an-order")).status, 404);
  w.viewer.signedIn = false; assert.equal((await w.watch(id)).status, 401); w.viewer.signedIn = true;
  w.env.SALAPI_RAMP = "off"; assert.equal((await w.watch(id)).status, 404); w.env.SALAPI_RAMP = "default";
  w.db.down = true; assert.equal((await w.watch(id)).status, 503);
  const fresh = world({ missing: true }); assert.equal((await fresh.watch(randomUUID())).status, 404);
});

test("the scheduled look settles what nobody has open, sends nothing, and says when it could not", async () => {
  const w = world(), order = ok(await w.prepare());
  w.chain.outcome = "landed-unseen"; await w.confirm(order); w.rows[0].status = "sending"; w.rows[0].sent_at = null; w.rows[0].completed_at = null;
  w.partner.pays = false; ok(await w.deposit()); w.partner.pays = true; w.work(); w.env.SALAPI_RAMP = "off";
  assert.equal(await w.orders.rampOrderUnderWay(OWNER), true, "account deletion waits");
  const report = await w.orders.settleOpenRampOrders(25);
  assert.deepEqual([report.ok, report.checked, report.changed], [true, 2, 2]); assert.deepEqual(w.rows.map(row => row.status), ["done", "done"]);
  assert.equal(w.chain.submits, 1); assert.equal(await w.orders.rampOrderUnderWay(OWNER), false);
  // The partner may have a deposit already while its number is still being saved.
  const deposit = w.rows[1], was = { ...deposit }; Object.assign(deposit, { status: "started", partner_order_id: null });
  assert.equal(await w.orders.rampOrderUnderWay(OWNER), true); Object.assign(deposit, was);
  // Orders that stay as they are take turns with the rest, also the ones nobody can be asked about.
  const line = world(); line.partner.pays = false;
  for (let made = 0; made < 25; made++) { line.viewer.ownerId = `33333333-3333-4333-8333-3333333333${String(made).padStart(2, "0")}`; ok(await line.deposit()); line.wait(1_000); }
  line.viewer.ownerId = OWNER; const last = ok(await line.prepare()); line.chain.outcome = "late"; await line.confirm(last); line.chain.outcome = "ok"; line.chain.late.shift()!();
  const stages: unknown[] = [];
  for (let run = 0; run < 2; run++) { line.wait(10 * MINUTE); assert.equal((await line.orders.settleOpenRampOrders(25)).checked, 25); stages.push(line.rows.find(row => row.id === last.id)!.status); }
  assert.deepEqual(stages, ["sending", "sent"]);
  w.db.down = true; assert.equal((await w.orders.settleOpenRampOrders(25)).ok, false); await assert.rejects(w.orders.rampOrderUnderWay(OWNER));
  const missing = world({ missing: true }); assert.deepEqual({ ...await missing.orders.settleOpenRampOrders(25) }, { ok: true, checked: 0, changed: 0 }); assert.equal(await missing.orders.rampOrderUnderWay(OWNER), false);
});

test("Activity: only this owner's finished deposit, from the partner's own account, reads as a top up", async () => {
  const w = world(), order = ok(await w.deposit()), topups = w.load<typeof import("../lib/server/walletActivityTopup.ts")>("@/lib/server/walletActivityTopup");
  const hash = String(w.rows[0].transaction_hash), ACCOUNT = PERSON.publicKey();
  assert.equal((await w.watch(order.id)).body.order.stage, "done");
  const item = (change: Partial<WalletActivityItem> = {}): WalletActivityItem => ({ id: "1:sac:0", hash, createdAt: "2026-12-24T08:00:00Z", direction: "received", amountStroops: "22500000",
    asset: USDC_ACTIVITY_ASSET, fee: { status: "unavailable" }, counterparty: PARTNER_OUT, kind: "soroban-transfer", ...change });
  const others = [item({ hash: "b".repeat(64) }), item({ counterparty: OTHER.publicKey() }), item({ direction: "sent" }), item({ tip: { anonymous: false } })];
  const deposits = (await topups.readRampOrders(OWNER, ACCOUNT, [item(), ...others]))!;
  assert.deepEqual([...deposits], [[`received ${hash}`, PARTNER_OUT]]);
  const marked = topups.markRampOrders([item(), ...others], deposits);
  assert.deepEqual(marked.map(row => row.topup), [true, undefined, undefined, undefined, undefined]);
  assert.equal((await topups.readRampOrders(STRANGER, ACCOUNT, [item()]))?.size, 0);
  // Orders that can't be read are not "none"; a page with nothing to ask about needs no answer.
  w.db.down = true; assert.equal(await topups.readRampOrders(OWNER, ACCOUNT, [item()]), null); assert.equal((await topups.readRampOrders(OWNER, ACCOUNT, []))?.size, 0);
  assert.deepEqual([filterWalletActivity(marked, "topup"), filterWalletActivity(marked, "received")], [[marked[0]], [marked[1], marked[2], marked[4]]]);
  const { receiptKind, purposeName } = w.load<typeof import("../lib/activity-receipt.ts")>("@/lib/activity-receipt"), { walletNotice } = w.load<typeof import("../lib/inbox.ts")>("@/lib/inbox");
  assert.deepEqual([receiptKind(marked[0]), purposeName(marked[0], "id"), receiptKind(item())], ["topup", "Stellar test anchor", "transfer"]);
  assert.deepEqual([walletNotice(marked[0], "$2.25", "en", null, null).kind, walletNotice(item(), "$2.25", "en", null, null).kind], ["topup", "received"]);
});

test("Activity: a withdrawal to a bank names the partner it was paid to, never a wallet of the user's", async () => {
  const w = world(), order = ok(await w.prepare()), paid = ok(await w.confirm(order)), topups = w.load<typeof import("../lib/server/walletActivityTopup.ts")>("@/lib/server/walletActivityTopup");
  const context = { type: "wallet-withdrawal", referenceId: null, title: null } as const;
  const item = (change: Partial<WalletActivityItem> = {}): WalletActivityItem => ({ id: "2:payment", hash: paid.transactionHash!, createdAt: "2026-12-24T08:00:00Z", direction: "sent", amountStroops: "25000000",
    asset: USDC_ACTIVITY_ASSET, fee: { status: "unavailable" }, counterparty: PARTNER_IN, kind: "payment", context, ...change });
  // The second lost its own "withdrawal" record; the rest are other payments.
  const rows = [item(), item({ context: undefined }), item({ hash: "b".repeat(64) }), item({ counterparty: OTHER.publicKey() }), item({ direction: "received", context: undefined })];
  const marked = topups.markRampOrders(rows, (await topups.readRampOrders(OWNER, PERSON.publicKey(), rows))!);
  assert.deepEqual(marked.map(row => [row.cashout, row.topup]), [[true, undefined], [true, undefined], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
  const { purposeName, receiptKind } = w.load<typeof import("../lib/activity-receipt.ts")>("@/lib/activity-receipt");
  assert.deepEqual(marked.slice(0, 3).map(row => [receiptKind(row), purposeName(row, "id")]), [["withdrawal", "Stellar test anchor"], ["withdrawal", "Stellar test anchor"], ["withdrawal", null]]);
  assert.equal(filterWalletActivity(marked, "withdraw").length, 4);
  const { walletNotice } = w.load<typeof import("../lib/inbox.ts")>("@/lib/inbox");
  assert.deepEqual([marked[0], marked[2]].map(row => walletNotice(row, "$2.50", "en", null, null)), [{ title: "$2.50 was sent to the payment partner", kind: "withdraw" }, { title: "Your withdrawal of $2.50 was confirmed", kind: "withdraw" }]);
});
