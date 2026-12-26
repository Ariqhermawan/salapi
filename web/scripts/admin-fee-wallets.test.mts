// Moving the USDC of Salapi's fee wallets (admin.salapi.app/?section=fee-wallets): the real route, fee rule, move rules, sponsor
// wrapping and settling, over a fake Stellar that keeps balances, sequence numbers and expiry, and a fake table that enforces
// the migration's grants, steps and one-under-way index. A double payment would show up as money. Nothing leaves the process
// and every key is made here.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import * as sdk from "@stellar/stellar-sdk";
import { Account, Address, FeeBumpTransaction, Keypair, MuxedAccount, Networks, type Operation, Transaction } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";

type Row = Record<string, unknown>;
const key = (byte: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte));
const MAIN = key(11), SECOND = key(12), FORMER = key(13), SPONSOR = key(14), TO = key(15), OTHER = key(16);
const ADMIN = "11111111-1111-4111-8111-111111111111", ADMIN2 = "22222222-2222-4222-8222-222222222222";
const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const HOST = "admin.salapi.app", SITE = `https://${HOST}`;
const usdc = (units: bigint) => `${units / 10_000_000n}.${(units % 10_000_000n).toString().padStart(7, "0")}`;
const unitsOf = (amount: string) => { const [whole, part = ""] = amount.split("."); return BigInt(whole) * 10_000_000n + BigInt(part.padEnd(7, "0")); };
const hashOf = (transaction: Transaction | FeeBumpTransaction) => Buffer.from(transaction.hash()).toString("hex");

const SQL = readFileSync(new URL("../supabase/migrations/20261225100000_fee_wallet_moves.sql", import.meta.url), "utf8");
const UPDATABLE = new Set(/grant select, insert, update \(([^)]+)\)/.exec(SQL)![1].split(",").map(column => column.trim()));

type Line = { units: bigint; authorized?: boolean; limit?: string };
type Holder = { usdc: Line | null; memoRequired?: boolean; sequence: bigint };
type Outcome = "ok" | "answer-lost" | "lost" | "failed";

function world(setup: { env?: Record<string, string | undefined>; access?: string; missing?: boolean; policy?: { ok: boolean; reason?: string }; ledgerDown?: boolean } = {}) {
  const env: Record<string, string | undefined> = { SALAPI_FEE_WALLET_SECRET: MAIN.secret(), SALAPI_FEE_WALLET_SECOND_SECRET: SECOND.secret(), VERCEL_ENV: "production",
    NETWORK_FEE_SPONSOR_MODE: "on", NETWORK_FEE_SPONSOR_SECRET: SPONSOR.secret(), TELEGRAM_BOT_TOKEN: `12345:${"t".repeat(35)}`, TELEGRAM_CHAT_ID: "42", STELLAR_RPC_URL: "https://isolated.invalid", ...setup.env };
  const clock = { ahead: 0 };
  class FakeDate extends Date {
    constructor(...args: unknown[]) { if (args.length) super(...args as [string]); else super(Date.now() + clock.ahead); }
    static now() { return Date.now() + clock.ahead; }
  }
  const seconds = () => Math.floor(FakeDate.now() / 1000);
  const viewer = { status: setup.access ?? "admin", userId: ADMIN };

  // ── The table ──
  const rows: Row[] = [], db = { down: false, beforeUpdate: async () => {}, refused: [] as string[] }, registry = { before: async () => {} };
  const from = (name: string) => {
    if (name !== "fee_wallet_moves") throw new Error(`This feature must not read "${name}"`);
    const filters: Array<(row: Row) => boolean> = [];
    let change: Row | null = null, added: Row | null = null, limit = Infinity;
    const run = async (): Promise<{ data: Row[] | null; error: { code: string } | null }> => {
      await new Promise(resolve => setImmediate(resolve));
      if (change) await db.beforeUpdate();
      if (setup.missing) return { data: null, error: { code: "PGRST205" } };
      if (db.down) return { data: null, error: { code: "57014" } };
      if (added) {
        const row = { id: randomUUID(), status: "review", failure: null, transaction_hash: null, sent_at: null, completed_at: null, created_at: new FakeDate().toISOString(), ...added };
        rows.push(row);
        return { data: [{ ...row }], error: null };
      }
      const found = rows.filter(row => filters.every(filter => filter(row)));
      if (change) for (const row of found) {
        for (const column of Object.keys(change)) assert.ok(UPDATABLE.has(column), `${column} is not granted`);
        const next: Row = { ...row, ...change };
        // The trigger's own answer. The app must not lean on it: a test that ends with one here fails.
        if (!(row.status === "review" && next.status === "sending" || row.status === "sending" && (next.status === "done" || next.status === "failed"))) {
          db.refused.push(`${row.status} cannot become ${next.status}`);
          return { data: null, error: { code: "P0001" } };
        }
        assert.ok(next.transaction_hash && next.sent_at); assert.equal(next.status === "failed", next.failure !== null); assert.equal(next.status !== "sending", next.completed_at !== null);
        if (next.status === "sending" && rows.some(other => other !== row && other.status === "sending" && other.wallet_address === row.wallet_address)) return { data: null, error: { code: "23505" } };
        Object.assign(row, change);
      }
      return { data: [...found].reverse().slice(0, limit).map(row => ({ ...row })), error: null };
    };
    const one = async () => { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; };
    const query = { select: () => query, insert: (row: Row) => { added = row; return query; }, update: (row: Row) => { change = row; return query; },
      eq: (column: string, value: unknown) => { filters.push(row => row[column] === value); return query; }, neq: (column: string, value: unknown) => { filters.push(row => row[column] !== value); return query; },
      order: () => query, limit: (count: number) => { limit = count; return query; }, abortSignal: () => query, maybeSingle: one, single: one,
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject) };
    return query;
  };

  // ── Stellar ──
  const chain = {
    accounts: new Map<string, Holder>([[MAIN.publicKey(), { usdc: { units: 50_000_000n }, sequence: 7n }], [SECOND.publicKey(), { usdc: { units: 4_999_999n }, sequence: 7n }],
      [FORMER.publicKey(), { usdc: { units: 1_156_099_998n }, sequence: 7n }], [TO.publicKey(), { usdc: { units: 0n }, sequence: 7n }]]),
    outcome: "ok" as Outcome, sent: [] as FeeBumpTransaction[], landed: new Map<string, { status: "SUCCESS" | "FAILED"; at: number; bump: FeeBumpTransaction }>(), horizonDown: false, silent: false,
  };
  class Server {
    async getNetwork() { return { passphrase: Networks.TESTNET }; }
    async getAccount(address: string) { return new Account(address, chain.accounts.get(address)!.sequence.toString()); }
    async sendTransaction(bump: FeeBumpTransaction) {
      assert.ok(bump instanceof FeeBumpTransaction, "Salapi pays the network fee"); assert.equal(bump.feeSource, SPONSOR.publicKey());
      const inner = bump.innerTransaction, source = chain.accounts.get(inner.source)!, hash = hashOf(bump);
      assert.ok(rows.some(row => row.transaction_hash === hash && row.status === "sending"), "the hash is saved before the payment leaves");
      chain.sent.push(bump);
      if (chain.outcome === "lost") throw new Error("the line dropped");
      if (BigInt(inner.sequence) === source.sequence + 1n && Number(inner.timeBounds!.maxTime) >= seconds()) {
        source.sequence++;
        const landed = { status: chain.outcome === "failed" ? "FAILED" as const : "SUCCESS" as const, at: seconds(), bump };
        for (const known of [hash, hashOf(inner)]) chain.landed.set(known, landed);
        if (landed.status === "SUCCESS") {
          const payment = inner.operations[0] as Operation.Payment, to = StrKeyBase(payment.destination);
          source.usdc!.units -= unitsOf(payment.amount); chain.accounts.get(to)!.usdc!.units += unitsOf(payment.amount);
        }
      }
      if (chain.outcome === "answer-lost") throw new Error("the line dropped");
      return { status: "PENDING" };
    }
    async getTransaction(hash: string) {
      if (chain.silent) throw new Error("the node is down");
      const found = chain.landed.get(hash);
      return found ? { status: found.status, createdAt: found.at, feeBump: true, envelopeXdr: found.bump.toEnvelope(), resultXdr: undefined }
        : { status: "NOT_FOUND", latestLedgerCloseTime: seconds(), oldestLedgerCloseTime: seconds() - 86_400 };
    }
  }
  const messages: string[] = [], telegram = { down: false };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  async function fetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(String(input));
    if (url.hostname === "api.telegram.org") { if (telegram.down) throw new Error("Telegram is down"); messages.push(String((JSON.parse(String(init.body)) as Row).text)); return json({ ok: true }); }
    assert.equal(url.origin, "https://horizon-testnet.stellar.org");
    if (chain.horizonDown) return json({}, 503);
    const [, kind, id] = url.pathname.split("/");
    if (kind === "transactions") {
      const found = chain.landed.get(id);
      return found ? json({ hash: id, successful: found.status === "SUCCESS", created_at: new Date(found.at * 1000).toISOString(), fee_bump_transaction: { hash: hashOf(found.bump) } }) : json({}, 404);
    }
    assert.equal(kind, "accounts");
    const holder = chain.accounts.get(id);
    return holder ? json({ account_id: id, sequence: holder.sequence.toString(), subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, data: holder.memoRequired ? { "config.memo_required": "MQ==" } : {},
      balances: [{ asset_type: "native", balance: "0.0000000" }, ...(holder.usdc ? [{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, balance: usdc(holder.usdc.units),
        limit: holder.usdc.limit ?? "922337203685.4775807", is_authorized: holder.usdc.authorized ?? true }] : [])] }) : json({}, 404);
  }

  const names = new Map<string, string>([["farrel", TO.publicKey()], ["pemilik", FORMER.publicKey()]]);
  const load = appRequire({ globals: { fetch, Date: FakeDate, process: { ...process, env }, /* The waits between two looks at Stellar are skipped, the page's own 0.3 s for its reads is not. */ setTimeout: (run: () => void, ms: number) => ms > 300 ? setImmediate(run) : setTimeout(run, ms) }, stubs: {
    "@stellar/stellar-sdk": { rpc: { ...sdk.rpc, Server } },
    "@/lib/usdc": { USDC_WITHDRAWAL_FEE_WALLET: MAIN.publicKey(), SALAPI_SECOND_FEE_WALLET: SECOND.publicKey(), SALAPI_FORMER_FEE_WALLET: FORMER.publicKey() },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
    "@/lib/server/adminAccess": { readAdminAccess: async () => ({ status: viewer.status, userId: viewer.userId, email: null, adminIds: new Set([ADMIN, ADMIN2]) }) },
    "@/lib/server/networkFeeSponsor": { authorizeSponsoredEnvelope: async () => setup.policy ?? { ok: true }, feeBumpHashForInner: async () => null, warmSponsorBalance() {}, warmBaseReserve() {} },
    "@/lib/server/walletUsername": { resolveUsernameWallet: async (name: string) => { await registry.before(); const address = names.get(name); if (!address) throw new Error("Error(Contract, #3)"); return address; } },
    "next/server": { after: () => { throw new Error("outside a request"); } },
    // What the wallets hold comes with the ledger (lib/server/feeLedger.ts, scripts/fee-ledger.test.mts).
    "@/lib/server/feeLedger": { FeeLedgerMissing: class extends Error {}, async loadFeeLedger() {
      if (setup.ledgerDown) throw new Error("the ledger cannot be read");
      return { rows: [], accounts: [MAIN, SECOND, FORMER].map(pair => ({ address: pair.publicKey(), held: chain.accounts.get(pair.publicKey())!.usdc!.units, gap: 0n })), caughtUp: true, readAt: new FakeDate().toISOString() };
    } },
    "@/lib/server/accountSegments": { teamIds: () => new Set(), readAccounts: async () => ({ users: [], person: (wallet: string) => ({ wallet, userId: null, username: null, segment: "unknown" }) }) },
    "@/lib/server/adminUserDetail": { loadCauseTitles: async () => new Map() },
  } });
  const route = load<typeof import("../app/admin/route.ts")>("@/app/admin/route");
  const get = async (path = "/?section=fee-wallets") => {
    const response = await route.GET(new Request(`${SITE}${path}`, { headers: { host: HOST } })), page = await response.text();
    for (const pair of [MAIN, SECOND, FORMER, SPONSOR]) assert.ok(!page.includes(pair.secret()), "no page carries a key");
    return { status: response.status, page };
  };
  const post = async (fields: Row, over: { origin?: string | null; host?: string; type?: string; body?: string } = {}) => {
    const host = over.host ?? HOST, origin = over.origin === undefined ? SITE : over.origin;
    const response = await route.POST(new Request(`https://${host}/?section=fee-wallets`, { method: "POST", headers: { host, ...(origin ? { origin } : {}), "content-type": over.type ?? "application/x-www-form-urlencoded" },
      body: over.body ?? new URLSearchParams(fields as Record<string, string>).toString() }));
    const to = response.headers.get("location"), url = to ? new URL(to) : null;
    return { status: response.status, move: url?.searchParams.get("move") ?? "", notice: url?.searchParams.get("notice") ?? null, page: await response.text() };
  };
  const prepare = (over: Row = {}) => post({ step: "prepare", wallet: MAIN.publicKey(), destination: TO.publicKey(), memo: "", amount: "2.5", ...over });
  const confirm = (move: string) => post({ step: "confirm", move });
  const review = async (over: Row = {}) => { const answer = await prepare(over); assert.equal(answer.status, 303, /role="alert">([^<]+)/.exec(answer.page)?.[1]); assert.equal(answer.notice, null); return answer.move; };
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  /** The block as Fee masuk draws it, with what each wallet holds now. */
  const block = async () => load<typeof import("../lib/admin-fee-wallets.ts")>("@/lib/admin-fee-wallets").renderFeeMoves(
    await load<typeof import("../lib/server/adminFeeWallets.ts")>("@/lib/server/adminFeeWallets").loadFeeWallets(), address => chain.accounts.get(address)!.usdc!.units).value;
  return { block, env, clock, viewer, rows, db, registry, chain, names, messages, telegram, load, get, post, prepare, confirm, review, flush, held: (pair: Keypair) => chain.accounts.get(pair.publicKey())!.usdc!.units };
}
const StrKeyBase = (address: string) => address.startsWith("M") ? MuxedAccount.fromAddress(address, "0").baseAccount().accountId() : address;
const alertOf = (page: string) => [...page.matchAll(/role="alert">([^<]+)/g)].map(match => match[1]).join(" | ");
const card = (page: string, name: string) => new RegExp(`aria-label="${name}">([\\s\\S]*?)</section>`).exec(page)![1];
/** Nothing was signed, sent or recorded. */
const untouched = (w: ReturnType<typeof world>) => { assert.deepEqual([w.chain.sent.length, w.rows.length, w.held(MAIN)], [0, 0, 50_000_000n]); };

test("access: only an admin on the admin host, from its own page, with exactly the form's fields", async () => {
  for (const [status, code] of [["signin", 401], ["denied", 403], ["unavailable", 503]] as const) {
    const w = world({ access: status });
    assert.equal((await w.prepare()).status, code); assert.equal((await w.confirm(randomUUID())).status, code); assert.equal((await w.get()).status, code);
    untouched(w);
  }
  const w = world(), move = await w.review(), asked = { step: "confirm", move };
  for (const origin of ["https://salapi.app", "https://evil.example", null]) assert.equal((await w.post(asked, { origin })).status, 400, String(origin));
  assert.equal((await w.post(asked, { host: "salapi.app", origin: "https://salapi.app" })).status, 404);
  assert.equal((await w.post(asked, { type: "text/plain" })).status, 400);
  for (const body of [`step=confirm&move=${move}&move=${move}`, `step=confirm&move=${move}&amount=9`, `step=send&move=${move}`, `move=${move}`, "step=prepare&step=confirm"]) assert.equal((await w.post({}, { body })).status, 400, body);
  assert.equal(w.chain.sent.length, 0); assert.equal(w.rows[0].status, "review");
});

test("while the ledger cannot be read, Fee masuk shows no figure, and a wallet's contents can still be moved", async () => {
  const w = world({ ledgerDown: true }), { status, page } = await w.get();
  assert.equal(status, 503); assert.match(page, /bukan nol/); assert.doesNotMatch(page, /USDC<\/small>/);
  assert.match(card(page, "Wallet fee utama"), /<form/); assert.doesNotMatch(card(page, "Wallet fee utama"), /\d USDC/, "what it holds is not known, so it is not said");
  const refused = await w.prepare({ amount: "9999" });
  assert.equal(refused.status, 422); assert.match(alertOf(refused.page), /tidak cukup/); assert.ok(refused.page.includes('value="9999"'), "what was typed stays");
  const move = await w.review(); assert.equal((await w.get(`/?section=fee-wallets&move=${move}`)).status, 200);
  assert.equal((await w.confirm(move)).notice, null); assert.deepEqual([w.chain.sent.length, w.held(TO)], [1, 25_000_000n]);
});

test("a wallet moves only with its own key: missing, another key, Preview and the former wallet are view only", async () => {
  const cases: Array<[Record<string, string | undefined>, RegExp]> = [
    [{ SALAPI_FEE_WALLET_SECRET: undefined }, /setelan <code>SALAPI_FEE_WALLET_SECRET<\/code> belum diisi/],
    [{ SALAPI_FEE_WALLET_SECRET: SECOND.secret() }, /isi setelan <code>SALAPI_FEE_WALLET_SECRET<\/code> bukan kunci untuk alamat ini/],
    [{ SALAPI_FEE_WALLET_SECRET: FORMER.secret() }, /bukan kunci untuk alamat ini/], [{ SALAPI_FEE_WALLET_SECRET: "S-not-a-key" }, /bukan kunci untuk alamat ini/],
    [{ VERCEL_ENV: "preview" }, /deployment Preview tidak pernah memakai/],
  ];
  for (const [env, says] of cases) {
    const w = world({ env }), { status, page } = await w.get(), main = card(page, "Wallet fee utama");
    assert.equal(status, 200); assert.match(main, says); assert.doesNotMatch(main, /<form/);
    const answer = await w.prepare();
    assert.equal(answer.status, 422); assert.match(alertOf(answer.page), /tidak bisa dipindahkan dari panel/); untouched(w);
  }
  // The former wallet is a team member's own: no form, no setting for it, and a hand-made request is refused whatever is set.
  const w = world({ env: { SALAPI_FEE_WALLET_SECRET: FORMER.secret(), SALAPI_FEE_WALLET_FORMER_SECRET: FORMER.secret() } }), former = card((await w.get()).page, "Wallet fee lama");
  assert.doesNotMatch(former, /<form|SALAPI_/); assert.match(former, /milik anggota tim dan juga dipakai pribadi/);
  assert.match(alertOf((await w.prepare({ wallet: FORMER.publicKey() })).page), /tidak bisa dipindahkan/); assert.match(alertOf((await w.prepare({ wallet: OTHER.publicKey() })).page), /tidak bisa dipindahkan/);
  untouched(w);
  // The key goes away between review and Confirm.
  const gone = world(), move = await gone.review(); gone.env.SALAPI_FEE_WALLET_SECRET = undefined;
  assert.equal((await gone.confirm(move)).notice, "locked"); assert.equal(gone.chain.sent.length, 0);
  for (const file of ["feeWalletMoves", "adminFeeWallets"]) assert.doesNotMatch(readFileSync(new URL(`../lib/server/${file}.ts`, import.meta.url), "utf8"), /secret_cipher|from\("wallets"\)|userWallet|loadCustodialSigner|causeWallet/);
});

test("a move: reviewed first, paid once with the fee on Salapi, and done only when Stellar shows it", async () => {
  const w = world(), move = await w.review({ destination: "@Farrel", memo: "120045" });
  assert.equal(w.chain.sent.length, 0, "a review sends nothing");
  const { page } = await w.get(`/?section=fee-wallets&move=${move}`);
  for (const part of [MAIN.publicKey(), TO.publicKey(), "@farrel", "120045", "Dibayar sponsor Salapi", "Berlaku sampai", "Konfirmasi, pindahkan"]) assert.ok(page.includes(part), part);
  assert.match(page, /Konfirmasi, pindahkan 2[.,]50 USDC/);
  const { move: back, notice } = await w.confirm(move); assert.deepEqual([back, notice], [move, null]);
  assert.deepEqual([w.held(MAIN), w.held(TO), w.chain.sent.length], [25_000_000n, 25_000_000n, 1]);
  const [bump] = w.chain.sent, inner = bump.innerTransaction;
  assert.deepEqual([inner.source, inner.operations.length, String(inner.memo.value), inner.signatures.length], [MAIN.publicKey(), 1, "120045", 1]);
  assert.ok(MAIN.verify(inner.hash(), inner.signatures[0].signature as unknown as Buffer));
  assert.deepEqual([w.rows[0].status, w.rows[0].transaction_hash, w.rows[0].actor_id], ["done", hashOf(bump), ADMIN]);
  const list = (await w.get()).page;
  assert.match(list, /pill ok">Berhasil/); assert.ok(list.includes(`/tx/${hashOf(bump)}`)); assert.ok(list.includes(ADMIN.slice(0, 8)));
  await w.flush();
  assert.equal(w.messages.length, 1);
  for (const part of ["2.5 USDC", "@farrel", TO.publicKey(), ADMIN, `/tx/${hashOf(bump)}`, `move=${move}`]) assert.ok(w.messages[0].includes(part), part);
});

test("everything: the whole balance, fixed in the review, and only one of the two ways to say how much", async () => {
  const w = world(), move = await w.review({ wallet: SECOND.publicKey(), amount: "", all: "1" });
  assert.equal(w.rows[0].amount_units, "4999999"); await w.confirm(move);
  assert.deepEqual([w.held(SECOND), w.held(TO)], [0n, 4_999_999n]); const block = await w.block();
  assert.match(card(block, "Wallet fee kedua"), /Belum ada USDC untuk dipindahkan/); assert.doesNotMatch(card(block, "Wallet fee kedua"), /<form/); assert.match(card(block, "Wallet fee utama"), /isi 5[.,]00 USDC[\s\S]*<form/);
  for (const [over, says] of [[{ all: "1" }, /salah satu saja/], [{ amount: "" }, /salah satu saja/], [{ amount: "1,5" }, /pakai titik/], [{ amount: "0" }, /lebih dari 0/], [{ amount: "-1" }, /lebih dari 0/],
    [{ amount: "0.00000001" }, /7 angka/], [{ amount: "1e3" }, /pakai titik/], [{ amount: "5.0000001" }, /tidak cukup/]] as const) {
    const fresh = world(), answer = await fresh.prepare(over);
    assert.equal(answer.status, 422); assert.match(alertOf(answer.page), says, JSON.stringify(over)); assert.ok(answer.page.includes(`value="${TO.publicKey()}"`), "what was typed stays"); untouched(fresh);
  }
});

test("two clicks, two admins and two reviews never pay twice or reuse a sequence number", async () => {
  const twice = world(), move = await twice.review();
  const answers = await Promise.all([twice.confirm(move), twice.confirm(move), twice.confirm(move)]);
  assert.deepEqual(answers.map(answer => [answer.status, answer.notice]), [[303, null], [303, null], [303, null]], "each click shows the one move, none says it was not sent");
  assert.equal((await twice.confirm(move)).notice, null, "a late click only shows what became of it");
  assert.deepEqual([twice.chain.sent.length, twice.held(TO), twice.db.refused], [1, 25_000_000n, []]);

  // The second click pays while the first is still checking, then while the first is about to save.
  for (const hook of ["registry", "db"] as const) {
    const w = world(), id = await w.review({ destination: "farrel" }), once = async () => { if (hook === "db") w.db.beforeUpdate = async () => {}; else w.registry.before = async () => {}; assert.equal((await w.confirm(id)).notice, null); };
    if (hook === "db") w.db.beforeUpdate = once; else w.registry.before = once;
    assert.equal((await w.confirm(id)).notice, null, hook); assert.deepEqual([w.chain.sent.length, w.held(TO), w.rows[0].status, w.db.refused], [1, 25_000_000n, "done", []], hook);
  }
  // Nobody can say whether another click sent it: never "nothing was sent".
  const blind = world(), unseen = await blind.review({ destination: "farrel" }); blind.registry.before = async () => { blind.db.down = true; blind.chain.horizonDown = true; };
  assert.equal((await blind.confirm(unseen)).notice, "unread"); assert.equal(blind.chain.sent.length, 0);

  const other = world(), theirs = await other.review(); other.viewer.userId = ADMIN2;
  assert.equal((await other.confirm(theirs)).notice, "gone"); assert.doesNotMatch((await other.get(`/?section=fee-wallets&move=${theirs}`)).page, /<form/); assert.equal(other.chain.sent.length, 0);

  // Two reviews on the same sequence number: the second is refused whether the first is under way or done.
  const pair = world(), [a, b] = [await pair.review(), await pair.review({ amount: "1" })];
  assert.equal(pair.rows[0].payment_sequence, pair.rows[1].payment_sequence);
  const both = await Promise.all([pair.confirm(a), pair.confirm(b)]);
  assert.equal(pair.chain.sent.length, 1); assert.equal(both.filter(answer => answer.notice === "busy" || answer.notice === "changed").length, 1);
  const late = world(), [first, second] = [await late.review(), await late.review({ amount: "1" })];
  await late.confirm(first); assert.equal((await late.confirm(second)).notice, "changed"); assert.equal(late.chain.sent.length, 1);
});

test("an expired or changed review sends nothing", async () => {
  const old = world(), stale = await old.review(); old.clock.ahead = 121_000;
  assert.equal((await old.confirm(stale)).notice, "expired"); assert.match((await old.get(`/?section=fee-wallets&move=${stale}`)).page, /Kedaluwarsa/); assert.equal(old.chain.sent.length, 0);
  // Whatever changes in the saved row, the payment in it no longer is the reviewed one.
  const swap = (over: Row) => async (w: ReturnType<typeof world>) => { Object.assign(w.rows[0], over); };
  const cases: Array<[string, (w: ReturnType<typeof world>) => Promise<unknown>, string]> = [
    ["amount", swap({ amount_units: "1" }), "invalid"], ["destination", async w => { w.chain.accounts.set(OTHER.publicKey(), { usdc: { units: 0n }, sequence: 1n }); w.rows[0].destination = OTHER.publicKey(); }, "invalid"],
    ["memo", swap({ memo: "77" }), "invalid"], ["hash", swap({ payment_inner_hash: "a".repeat(64) }), "invalid"], ["expiry pushed out", async w => { w.clock.ahead = 121_000; w.rows[0].payment_max_time = String(Math.floor(Date.now() / 1000) + 9_999); }, "invalid"],
    ["wallet", swap({ wallet_address: SECOND.publicKey(), amount_units: "1" }), "invalid"],
    ["the wallet paid something else", async w => { w.chain.accounts.get(MAIN.publicKey())!.sequence++; }, "changed"], ["the money is gone", async w => { w.chain.accounts.get(MAIN.publicKey())!.usdc!.units = 1n; }, "balance"],
    ["the destination closed its USDC", async w => { w.chain.accounts.get(TO.publicKey())!.usdc = null; }, "no_trustline"],
  ];
  for (const [name, change, notice] of cases) {
    const w = world(), move = await w.review(); await change(w);
    assert.equal((await w.confirm(move)).notice, notice, name); assert.equal(w.chain.sent.length, 0, name); assert.equal(w.rows[0].status, "review", name);
  }
  const renamed = world(), named = await renamed.review({ destination: "farrel" }); renamed.names.set("farrel", OTHER.publicKey());
  assert.equal((await renamed.confirm(named)).notice, "changed"); assert.equal(renamed.chain.sent.length, 0);
  assert.equal((await renamed.confirm("not-an-id")).notice, "gone");
});

test("a lost answer is unknown until Stellar says, and is never sent again", async () => {
  const w = world(), move = await w.review(); w.chain.outcome = "answer-lost"; w.chain.silent = true;
  assert.equal((await w.confirm(move)).notice, null); assert.equal(w.rows[0].status, "sending"); await w.flush();
  assert.match(w.messages[0], /BELUM JELAS/);
  const unclear = (await w.get(`/?section=fee-wallets&move=${move}`)).page;
  assert.match(unclear, /Statusnya belum jelas/); assert.doesNotMatch(unclear, /<form|sudah sampai/);
  // Nothing else leaves this wallet meanwhile, and another click sends nothing.
  assert.match(alertOf((await w.prepare({ amount: "1" })).page), /belum jelas hasilnya/); assert.doesNotMatch(card((await w.get()).page, "Wallet fee utama"), /<form/); await w.confirm(move);
  w.chain.silent = false; await w.get();
  assert.deepEqual([w.rows[0].status, w.chain.sent.length, w.held(TO)], ["done", 1, 25_000_000n]); await w.flush(); assert.equal(w.messages.length, 2); assert.match(w.messages[1], /DIPINDAHKAN/);

  // It never arrived: still unknown while it could land, failed once it no longer can.
  const lost = world(), gone = await lost.review(); lost.chain.outcome = "lost";
  await lost.confirm(gone); await lost.get(); assert.equal(lost.rows[0].status, "sending");
  lost.clock.ahead = 200_000; await lost.get();
  assert.deepEqual([lost.rows[0].status, lost.rows[0].failure, lost.chain.sent.length, lost.held(MAIN)], ["failed", "not_landed", 1, 50_000_000n]);
  assert.match((await lost.get(`/?section=fee-wallets&move=${gone}`)).page, /uang tidak berpindah/);

  const refused = world(), failed = await refused.review(); refused.chain.outcome = "failed"; await refused.confirm(failed);
  assert.deepEqual([refused.rows[0].status, refused.held(TO)], ["failed", 0n]);
});

test("the sponsor pays or nothing is sent, and Telegram being down changes nothing", async () => {
  const limit = world({ policy: { ok: false, reason: "daily_limit" } }), move = await limit.review(); await limit.confirm(move);
  assert.deepEqual([limit.rows[0].status, limit.rows[0].failure, limit.chain.sent.length], ["failed", "fee", 0]);
  assert.match((await limit.get(`/?section=fee-wallets&move=${move}`)).page, /Sponsor fee menolak/); await limit.flush(); assert.deepEqual(limit.messages, []);
  for (const env of [{ NETWORK_FEE_SPONSOR_MODE: "off" }, { NETWORK_FEE_SPONSOR_SECRET: "" }]) {
    const w = world({ env }), answer = await w.prepare();
    assert.match(alertOf(answer.page), /XLM wallet ini tidak pernah dipakai/); assert.doesNotMatch(card(answer.page, "Wallet fee utama"), /<form/); untouched(w);
  }
  const off = world(), late = await off.review(); off.env.NETWORK_FEE_SPONSOR_MODE = "off"; assert.equal((await off.confirm(late)).notice, "sponsor"); assert.equal(off.chain.sent.length, 0);
  const quiet = world(); quiet.telegram.down = true; await quiet.confirm(await quiet.review()); assert.equal(quiet.rows[0].status, "done");
});

test("a destination that could not take it is refused before anything is saved", async () => {
  const contract = Address.contract(Buffer.alloc(32, 9)).toString(), muxed = new MuxedAccount(new Account(TO.publicKey(), "0"), "5").accountId();
  const cases: Array<[Row, RegExp, ((w: ReturnType<typeof world>) => void)?]> = [
    [{ destination: contract }, /Alamat kontrak/], [{ destination: `${TO.publicKey().slice(0, -1)}A` }, /alamat wallet Stellar/], [{ destination: "@tidakada" }, /Tidak ada wallet Salapi/], [{ destination: OTHER.publicKey() }, /belum ada di Stellar/],
    [{ destination: SECOND.publicKey() }, /wallet fee Salapi sendiri/], [{ destination: MAIN.publicKey() }, /wallet fee Salapi sendiri/], [{ destination: "@pemilik" }, /wallet fee Salapi sendiri/],
    [{}, /belum mengaktifkan USDC/, w => { w.chain.accounts.get(TO.publicKey())!.usdc = null; }], [{}, /tidak bisa menerima USDC/, w => { w.chain.accounts.get(TO.publicKey())!.usdc!.authorized = false; }],
    [{}, /tidak bisa menerima USDC/, w => { w.chain.accounts.get(TO.publicKey())!.usdc!.limit = "2.4999999"; }], [{}, /mewajibkan memo/, w => { w.chain.accounts.get(TO.publicKey())!.memoRequired = true; }],
    [{ memo: "007" }, /diawali 0/], [{ memo: "x".repeat(29) }, /28 karakter/], [{ memo: "5", destination: muxed }, /memo harus kosong/], [{}, /sedang tidak bisa dibaca/, w => { w.chain.horizonDown = true; }],
  ];
  for (const [over, says, change] of cases) { const w = world(); change?.(w); const answer = await w.prepare(over); assert.equal(answer.status, 422); assert.match(alertOf(answer.page), says, JSON.stringify(over)); untouched(w); }
  const w = world(); await w.confirm(await w.review({ destination: muxed })); assert.equal(w.held(TO), 25_000_000n);
});

test("fees: Salapi's part of causes and tips and the withdrawal fee, never a personal transfer", () => {
  const w = world(), { CONTRACTS } = w.load<{ CONTRACTS: Record<string, string> }>("@/lib/server/stellar"), me = FORMER.publicKey(), person = OTHER.publicKey();
  let count = 0;
  const base = (id = "26000000000000001") => ({ id, transaction_successful: true, transaction_hash: (++count).toString(16).padStart(64, "0"), created_at: "2026-12-24T20:30:00Z" });
  const change = (from: string, to: string, amount: string, over: Row = {}) => ({ type: "transfer", asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER, from, to, amount, ...over });
  const call = (contract: string, ...changes: Row[]) => ({ ...base(), type: "invoke_host_function", parameters: [{ type: "Address", value: new Address(contract).toScVal().toXDR("base64") }, { type: "Sym", value: "" }], asset_balance_changes: changes });
  const pay = (id: string, amount: string, over: Row = {}) => ({ ...base(id), type: "payment", asset_code: "USDC", asset_issuer: ISSUER, from: person, to: me, amount, ...over });
  const v5 = CONTRACTS.causeCampaignV5Usdc, twin = SECOND.publicKey();
  const fees = [
    call(v5, change(v5, twin, "0.1236559"), change(v5, me, "0.1236559"), change(v5, person, "11.5000003")),
    call(CONTRACTS.causeCampaignV4Usdc, change(CONTRACTS.causeCampaignV4Usdc, CONTRACTS.disasterV4Usdc, "0.5400000"), change(CONTRACTS.causeCampaignV4Usdc, me, "0.5400000")),
    call("CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2", change(person, CONTRACTS.disasterV4Usdc, "0.0200000"), change(person, me, "0.0200000")),
    // The wallet's owner withdraws from their own cause: only the 1% is a fee.
    call(v5, change(v5, me, "49.0000000"), change(v5, twin, "0.5000000"), change(v5, me, "0.5000000")),
    call(CONTRACTS.tipRouterUsdc, change(person, twin, "0.0300000"), change(person, me, "0.0300000"), change(person, TO.publicKey(), "2.9400000")),
    call(CONTRACTS.tipRouterUsdcV1, change(person, CONTRACTS.disasterV4Usdc, "0.0100000"), change(person, me, "0.0100000")),
    pay("26000000000000002", "0.2500000"),
  ];
  const personal = [
    pay("26000000000000001", "100.0000000"), pay("26000000000000001", "0.2500000"), pay("26000000000000002", "0.2500001"), pay("26000000000000002", "0.2500000", { asset_issuer: person }), pay("26000000000000002", "0.2500000", { from: me, to: person }),
    call(CONTRACTS.tokenUsdcSac, change(person, me, "2.0000000")), call(v5, change(v5, me, "20.0000000")), call(v5, change(me, v5, "1.0000000")), call(CONTRACTS.tipRouterUsdc, change(person, me, "1.9600000"), change(person, twin, "0.0200000"), change(person, TO.publicKey(), "0.0200000")),
    call(Address.contract(Buffer.alloc(32, 9)).toString(), change(person, me, "1.0000000"), change(person, twin, "1.0000000")), call(v5, change(v5, me, "3.0000000", { asset_issuer: person }), change(v5, twin, "3.0000000", { asset_issuer: person })),
    { ...fees[0], transaction_successful: false }, { type: "create_account" }, null,
  ] as Row[];
  const { feeArrival } = w.load<typeof import("../lib/server/adminFeeWallets.ts")>("@/lib/server/adminFeeWallets");
  assert.deepEqual(fees.map(item => feeArrival(item, me)?.source), ["cause", "cause", "cause", "cause", "tip", "tip", "withdrawal"]);
  assert.equal(fees.reduce((sum, item) => sum + feeArrival(item, me)!.units, 0n), 14_736_559n);
  personal.forEach((item, at) => assert.equal(feeArrival(item, me), null, `personal ${at}`));
});

test("without its table the block offers no move and says why", async () => {
  const w = world({ missing: true }), { status, page } = await w.get();
  assert.equal(status, 200); assert.match(alertOf(page), /fee_wallet_moves\) belum ada/); assert.doesNotMatch(page, /<form/);
  assert.match(alertOf((await w.prepare()).page), /Tabel pemindahan belum ada/); assert.equal((await w.get(`/?section=fee-wallets&move=${randomUUID()}`)).status, 404); assert.equal(w.chain.sent.length, 0);
  const down = world(); down.db.down = true; const unread = await down.get(); assert.equal(unread.status, 200); assert.match(alertOf(unread.page), /tidak bisa dibaca/); assert.doesNotMatch(unread.page, /<form/);
});

test("the table: a reviewed move never changes, one payment per wallet under way, server only", () => {
  assert.deepEqual([...UPDATABLE].sort(), ["completed_at", "failure", "sent_at", "status", "transaction_hash"]);
  assert.match(SQL, /create unique index if not exists fee_wallet_moves_one_sending on public\.fee_wallet_moves \(wallet_address\) where status = 'sending'/);
  assert.match(SQL, /old\.status = 'review' and new\.status = 'sending' or old\.status = 'sending' and new\.status in \('done', 'failed'\)/);
  assert.match(SQL, /enable row level security;\nrevoke all on public\.fee_wallet_moves from public, anon, authenticated, service_role;/);
});
