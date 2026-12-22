// Test doubles for the shared Testnet treasury (lib/server/usdcTreasury.ts) and the flows on it: the referral payout
// (lib/server/referralPayouts.ts) and the 100 USDC grant (lib/server/usdcGrants.ts). Nothing here reaches a network
// or a database. A memory Supabase holds the rows and enforces the usdc_grants constraints of
// supabase/migrations/20261204120100_usdc_grants.sql, and a fake Testnet answers the Horizon, RPC and Friendbot reads
// and applies submitted transactions (sequence numbers, signatures, sponsorship, trustlines and USDC payments).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as StellarSdk from "@stellar/stellar-sdk";
import ts from "typescript";

const { Asset, Keypair, Networks, Transaction, TransactionBuilder } = StellarSdk;

export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const HORIZON = "https://horizon-testnet.stellar.org";
export const RPC = "https://soroban-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const UNITS = 10_000_000n;
const MAX_LIMIT = 9_223_372_036_854_775_807n;

export const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as unknown;

// ── Module loading ───────────────────────────────────────────────────────────────────────────────────────────────
const sourceCache = new Map<string, string>();
export function compiled(path: string): string {
  if (!sourceCache.has(path)) sourceCache.set(path, ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText);
  return sourceCache.get(path)!;
}

/** Run one app module in its own context. Every import must be named in `dependencies`. */
export function loadModule<T>(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const sandbox = { exports: {} as Record<string, unknown> };
  runInNewContext(compiled(path), {
    module: sandbox, exports: sandbox.exports, Buffer, URL, URLSearchParams, AbortController, AbortSignal, setTimeout, clearTimeout,
    Response, Headers, console, ...globals,
    require(name: string) {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name} in ${path}`);
      return dependencies[name];
    },
  });
  return sandbox.exports as T;
}

const amount7 = (units: bigint) => {
  const sign = units < 0n ? "-" : "";
  const value = units < 0n ? -units : units;
  return `${sign}${value / UNITS}.${(value % UNITS).toString().padStart(7, "0")}`;
};
const unitsOf = (amount: string) => {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * UNITS + BigInt((fraction + "0000000").slice(0, 7));
};

// ── Memory Supabase ──────────────────────────────────────────────────────────────────────────────────────────────
type Row = Record<string, unknown>;
type Filter = { kind: "eq" | "neq" | "in" | "gte" | "lt" | "lte" | "is"; key: string; value: unknown };
type DbError = { message: string; code?: string };

const GRANT_DEFAULTS = () => ({
  network: "testnet", asset_issuer: USDC_ISSUER, amount_units: "1000000000", status: "pending", skip_reason: null,
  with_trustline: null, attempt: 0, treasury_public_key: null, transaction_hash: null, transaction_xdr: null,
  previous_hashes: [], lease_token: null, lease_until: null, submitted_at: null,
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
});
const REFERRAL_DEFAULTS = () => ({
  network: "testnet", amount_stroops: "200000000", qualified_invites: 10, status: "pending", treasury_public_key: null,
  recipient_wallet: null, transaction_hash: null, transaction_xdr: null, lease_token: null, lease_until: null,
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
});

/** The CHECK constraints of 20261204120100_usdc_grants.sql, row by row. */
export function grantRowViolation(row: Row): string | null {
  const status = row.status as string;
  const hashed = row.transaction_hash !== null && row.transaction_xdr !== null && row.treasury_public_key !== null;
  const empty = row.transaction_hash === null && row.transaction_xdr === null && row.treasury_public_key === null;
  if (typeof row.user_id !== "string") return "user_id";
  if (typeof row.network_epoch !== "number" || !Number.isInteger(row.network_epoch) || row.network_epoch < 1 || row.network_epoch > 100) return "network_epoch";
  if (typeof row.wallet_public_key !== "string" || !/^G[A-Z2-7]{55}$/.test(row.wallet_public_key)) return "wallet_public_key";
  if (row.network !== "testnet" || row.asset_issuer !== USDC_ISSUER || row.amount_units !== "1000000000") return "fixed columns";
  if (!["signup", "sweep", "backfill", "manual"].includes(row.origin as string)) return "origin";
  if (!["pending", "preparing", "submitted", "paid", "failed", "skipped"].includes(status)) return "status";
  if (row.skip_reason !== null && !["trustline_unauthorized", "line_full", "ineligible_user", "wallet_invalid"].includes(row.skip_reason as string)) return "skip_reason";
  if (typeof row.attempt !== "number" || row.attempt < 0 || row.attempt > 10) return "attempt";
  if (row.treasury_public_key !== null && !/^G[A-Z2-7]{55}$/.test(String(row.treasury_public_key))) return "treasury_public_key";
  if (row.transaction_hash !== null && !/^[a-f0-9]{64}$/.test(String(row.transaction_hash))) return "transaction_hash";
  if (row.transaction_xdr !== null && (typeof row.transaction_xdr !== "string" || row.transaction_xdr.length < 1 || row.transaction_xdr.length > 8192)) return "transaction_xdr";
  if (!Array.isArray(row.previous_hashes) || row.previous_hashes.length > 10) return "previous_hashes";
  if ((row.lease_token === null) !== (row.lease_until === null)) return "usdc_grants_lease";
  if (!((["pending", "preparing", "skipped"].includes(status) && empty) || (["submitted", "paid", "failed"].includes(status) && hashed))) return "usdc_grants_tx_state";
  if ((status === "skipped") !== (row.skip_reason !== null)) return "usdc_grants_skip";
  if ((row.previous_hashes as unknown[]).length > (row.attempt as number)) return "usdc_grants_hashes_per_attempt";
  if (["submitted", "paid", "failed"].includes(status) && row.submitted_at === null) return "usdc_grants_submitted_at";
  return null;
}

function referralRowViolation(row: Row): string | null {
  const status = row.status as string;
  const filled = ["treasury_public_key", "recipient_wallet", "transaction_hash", "transaction_xdr"];
  if (!["pending", "preparing", "submitted", "paid", "failed"].includes(status)) return "status";
  const ok = ["pending", "preparing"].includes(status) ? filled.every(key => row[key] === null) : filled.every(key => row[key] !== null);
  return ok ? null : "referral_reward_transaction_state";
}

type MemoryUser = { is_anonymous?: boolean; banned_until?: string | null; identities?: { provider: string; id: string; identity_data: { sub: string } }[] };
export type MemorySupabase = ReturnType<typeof createMemorySupabase>;

export function createMemorySupabase(options: { users?: Record<string, MemoryUser> } = {}) {
  const tables = new Map<string, Row[]>([["referral_reward_treasury_lock", [{ lock_id: 1, lease_token: null, lease_until: null, updated_at: new Date().toISOString() }]]]);
  const log: string[] = [];
  const reads: string[] = [];
  /** Test hook: called before each write, may return an error to inject. */
  let beforeWrite: ((table: string, operation: string, payload: Row) => DbError | null) | null = null;
  const table = (name: string) => { if (!tables.has(name)) tables.set(name, []); return tables.get(name)!; };
  const users = new Map(Object.entries(options.users ?? {}));

  function uniqueViolation(name: string, candidate: Row, self: Row | null): boolean {
    const others = table(name).filter(row => row !== self);
    if (name === "usdc_grants") return others.some(row => (row.user_id === candidate.user_id && row.network_epoch === candidate.network_epoch)
      || (row.wallet_public_key === candidate.wallet_public_key && row.network_epoch === candidate.network_epoch)
      || (candidate.transaction_hash !== null && row.transaction_hash === candidate.transaction_hash));
    if (name === "referral_reward_payouts") return others.some(row => row.owner_id === candidate.owner_id);
    if (name === "wallets") return others.some(row => row.user_id === candidate.user_id);
    return false;
  }
  const checkViolation = (name: string, row: Row) => name === "usdc_grants" ? grantRowViolation(row)
    : name === "referral_reward_payouts" ? referralRowViolation(row) : null;

  function query(name: string) {
    let operation: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    let columns: string | null = null;
    let head = false;
    let counted = false;
    const filters: Filter[] = [];
    const orders: { key: string; ascending: boolean }[] = [];
    let limit: number | null = null;
    let range: [number, number] | null = null;
    reads.push(name);
    const project = (row: Row) => !columns || columns.trim() === "*" ? structuredClone(row)
      : Object.fromEntries(columns.split(",").map(column => column.trim()).filter(Boolean).map(column => [column, structuredClone(row[column] ?? null)]));
    const compare = (a: unknown, b: unknown) => String(a ?? "") < String(b ?? "") ? -1 : String(a ?? "") > String(b ?? "") ? 1 : 0;
    const matches = (row: Row) => filters.every(filter => {
      const value = row[filter.key] ?? null;
      switch (filter.kind) {
        case "eq": return value === filter.value;
        case "neq": return value !== filter.value;
        case "is": return value === filter.value;
        case "in": return Array.isArray(filter.value) && filter.value.includes(value);
        case "gte": return value !== null && compare(value, filter.value) >= 0;
        case "lte": return value !== null && compare(value, filter.value) <= 0;
        case "lt": return value !== null && compare(value, filter.value) < 0;
      }
    });
    function run(): { rows: Row[]; error: DbError | null } {
      const rows = table(name);
      if (operation === "insert") {
        const defaults = name === "usdc_grants" ? GRANT_DEFAULTS() : name === "referral_reward_payouts" ? REFERRAL_DEFAULTS() : {};
        const row: Row = { ...defaults, ...structuredClone(payload) };
        const injected = beforeWrite?.(name, "insert", row) ?? null;
        if (injected) return { rows: [], error: injected };
        if (uniqueViolation(name, row, null)) return { rows: [], error: { message: "duplicate key", code: "23505" } };
        const violation = checkViolation(name, row);
        if (violation) return { rows: [], error: { message: `check ${violation}`, code: "23514" } };
        rows.push(row);
        log.push(`insert ${name} ${String(row.status ?? "")}`);
        return { rows: [row], error: null };
      }
      let selected = rows.filter(matches);
      if (operation === "update") {
        const injected = beforeWrite?.(name, "update", payload) ?? null;
        if (injected) return { rows: [], error: injected };
        for (const row of selected) {
          const next = { ...row, ...structuredClone(payload) };
          if (uniqueViolation(name, next, row)) return { rows: [], error: { message: "duplicate key", code: "23505" } };
          const violation = checkViolation(name, next);
          if (violation) return { rows: [], error: { message: `check ${violation}`, code: "23514" } };
        }
        for (const row of selected) { Object.assign(row, structuredClone(payload)); log.push(`update ${name} ${String(row.status ?? "")}`); }
      }
      for (const { key, ascending } of [...orders].reverse()) selected = [...selected].sort((a, b) => compare(a[key], b[key]) * (ascending ? 1 : -1));
      if (range) selected = selected.slice(range[0], range[1] + 1);
      if (limit !== null) selected = selected.slice(0, limit);
      return { rows: selected, error: null };
    }
    const finish = (mode: "many" | "maybe" | "single") => {
      const { rows, error } = run();
      if (error) return { data: null, error, count: null };
      if (mode === "many") {
        if (head) return { data: null, error: null, count: rows.length };
        return { data: operation === "select" || columns ? rows.map(project) : null, error: null, count: counted ? rows.length : null };
      }
      if (rows.length > 1 || (mode === "single" && rows.length !== 1)) return { data: null, error: { message: "Expected one row", code: "PGRST116" } };
      return { data: rows[0] ? project(rows[0]) : null, error: null };
    };
    const builder = {
      select(value = "*", opts?: { count?: string; head?: boolean }) { columns = value; head = opts?.head === true; counted = typeof opts?.count === "string"; return builder; },
      insert(value: Row) { operation = "insert"; payload = value; return builder; },
      update(value: Row) { operation = "update"; payload = value; return builder; },
      eq(key: string, value: unknown) { filters.push({ kind: "eq", key, value }); return builder; },
      neq(key: string, value: unknown) { filters.push({ kind: "neq", key, value }); return builder; },
      in(key: string, value: unknown[]) { filters.push({ kind: "in", key, value }); return builder; },
      gte(key: string, value: unknown) { filters.push({ kind: "gte", key, value }); return builder; },
      lte(key: string, value: unknown) { filters.push({ kind: "lte", key, value }); return builder; },
      lt(key: string, value: unknown) { filters.push({ kind: "lt", key, value }); return builder; },
      is(key: string, value: unknown) { filters.push({ kind: "is", key, value }); return builder; },
      order(key: string, opts?: { ascending?: boolean }) { orders.push({ key, ascending: opts?.ascending !== false }); return builder; },
      limit(value: number) { limit = value; return builder; },
      range(from: number, to: number) { range = [from, to]; return builder; },
      abortSignal() { return builder; },
      async maybeSingle() { return finish("maybe"); },
      async single() { return finish("single"); },
      then<T>(resolve: (value: unknown) => T, reject?: (reason: unknown) => T) {
        try { return Promise.resolve(resolve(finish("many"))); } catch (error) { return reject ? Promise.resolve(reject(error)) : Promise.reject(error); }
      },
    };
    return builder;
  }

  return {
    from: query,
    auth: { admin: { async getUserById(id: string) {
      reads.push("auth.users");
      const user = users.get(id);
      if (!user) return { data: { user: null }, error: { message: "User not found", status: 404 } };
      return { data: { user: { id, is_anonymous: user.is_anonymous ?? false, banned_until: user.banned_until ?? null, identities: user.identities ?? [] } }, error: null };
    } } },
    memory: {
      rows: (name: string) => table(name),
      log: () => [...log],
      /** Every table a query was started on, reads and writes alike. */
      queried: () => [...reads],
      onWrite(hook: typeof beforeWrite) { beforeWrite = hook; },
      addUser(id: string, user: MemoryUser = {}) { users.set(id, user); },
    },
  };
}

// ── Fake Testnet ─────────────────────────────────────────────────────────────────────────────────────────────────
type UsdcLine = { balance: bigint; limit: bigint; authorized: boolean; selling: bigint; buying: bigint; sponsor: string | null };
export type FakeAccount = {
  id: string; sequence: bigint; sequenceLedger: number; native: bigint; nativeSelling: bigint;
  subentries: number; numSponsoring: number; numSponsored: number; usdc: UsdcLine | null;
};
type FakeTransaction = { hash: string; successful: boolean; ledger: number; closeTime: number; onHorizon: boolean; onRpc: boolean; xdr?: string };
/** What the fake Horizon does with a submission. */
export type SubmitMode = "apply" | "apply-lose-response" | "drop" | "reject";

export function createTestnet() {
  const accounts = new Map<string, FakeAccount>();
  const transactions = new Map<string, FakeTransaction>();
  const state = {
    ledger: 5_000, closeTime: Math.floor(Date.now() / 1000), oldestCloseTime: Math.floor(Date.now() / 1000) - 7 * 86_400,
    baseReserve: 5_000_000, baseFee: 100, feeP70: "100" as unknown, passphrase: Networks.TESTNET as string,
    submitMode: "apply" as SubmitMode, horizonLag: false, rpcDown: false, horizonDown: false,
    /** Load-balanced nodes behind the latest ledger by this many ledgers: Horizon's transaction reads and RPC. Horizon's
     *  account reads stay current, as when they reach a node that is ahead. */
    horizonTxLagLedgers: 0, rpcLagLedgers: 0,
  };
  const submissions: { hash: string; xdr: string; at: number }[] = [];
  const calls: string[] = [];
  /** Test hook: runs at the moment a transaction reaches the fake Horizon, before it is applied. */
  let onSubmit: ((tx: InstanceType<typeof Transaction>) => void) | null = null;

  function account(id: string, fields: Partial<Omit<FakeAccount, "id">> = {}) {
    const value: FakeAccount = { id, sequence: 1_000_000n, sequenceLedger: 1, native: 10_000n * UNITS, nativeSelling: 0n, subentries: 0,
      numSponsoring: 0, numSponsored: 0, usdc: null, ...fields };
    accounts.set(id, value);
    return value;
  }
  function usdcLine(fields: Partial<UsdcLine> = {}): UsdcLine {
    return { balance: 0n, limit: MAX_LIMIT, authorized: true, selling: 0n, buying: 0n, sponsor: null, ...fields };
  }
  function horizonAccount(value: FakeAccount) {
    const balances: Record<string, unknown>[] = [];
    if (value.usdc) balances.push({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_ISSUER,
      balance: amount7(value.usdc.balance), limit: amount7(value.usdc.limit), buying_liabilities: amount7(value.usdc.buying),
      selling_liabilities: amount7(value.usdc.selling), is_authorized: value.usdc.authorized,
      ...(value.usdc.sponsor ? { sponsor: value.usdc.sponsor } : {}) });
    balances.push({ asset_type: "native", balance: amount7(value.native), buying_liabilities: "0.0000000", selling_liabilities: amount7(value.nativeSelling) });
    return { id: value.id, account_id: value.id, sequence: value.sequence.toString(), sequence_ledger: value.sequenceLedger, subentry_count: value.subentries,
      num_sponsoring: value.numSponsoring, num_sponsored: value.numSponsored, balances };
  }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  async function fetchImpl(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    if (url.origin === HORIZON) {
      calls.push(`horizon ${url.pathname}${url.search}`);
      if (state.horizonDown) return json(503, { title: "down" });
      if (url.pathname === "/") return json(200, { network_passphrase: state.passphrase });
      if (url.pathname === "/fee_stats") return json(200, { last_ledger: String(state.ledger), fee_charged: { p70: state.feeP70, p50: "100" } });
      if (url.pathname === "/ledgers") return json(200, { _embedded: { records: [{ sequence: state.ledger,
        base_reserve_in_stroops: state.baseReserve, base_fee_in_stroops: state.baseFee, closed_at: new Date(state.closeTime * 1000).toISOString() }] } });
      const accountMatch = url.pathname.match(/^\/accounts\/(G[A-Z2-7]{55})$/);
      if (accountMatch) {
        const value = accounts.get(accountMatch[1]);
        return value ? json(200, horizonAccount(value)) : json(404, { status: 404 });
      }
      const txMatch = url.pathname.match(/^\/transactions\/([a-f0-9]{64})$/);
      if (txMatch) {
        const tx = transactions.get(txMatch[1]);
        const visible = tx && tx.onHorizon && !state.horizonLag && tx.ledger <= state.ledger - state.horizonTxLagLedgers;
        return visible ? json(200, { hash: tx.hash, successful: tx.successful, ledger: tx.ledger, ...(tx.xdr ? { envelope_xdr: tx.xdr } : {}) })
          : json(404, { status: 404 });
      }
      return json(404, { status: 404 });
    }
    if (url.origin === RPC || url.href.startsWith(RPC)) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { id?: unknown; method?: string; params?: { hash?: string } };
      calls.push(`rpc ${body.method}`);
      if (state.rpcDown) return json(503, {});
      if (body.method === "getNetwork") return json(200, { jsonrpc: "2.0", id: body.id, result: { passphrase: state.passphrase, protocolVersion: 23 } });
      if (body.method === "getTransaction") {
        const tx = transactions.get(String(body.params?.hash));
        const latest = state.ledger - state.rpcLagLedgers;
        const common = { latestLedger: latest, latestLedgerCloseTime: String(state.closeTime - 5 * state.rpcLagLedgers),
          oldestLedger: latest - 120_960, oldestLedgerCloseTime: String(state.oldestCloseTime) };
        if (!tx || !tx.onRpc || tx.ledger > latest) return json(200, { jsonrpc: "2.0", id: body.id, result: { status: "NOT_FOUND", ...common } });
        return json(200, { jsonrpc: "2.0", id: body.id, result: { status: tx.successful ? "SUCCESS" : "FAILED", ledger: tx.ledger,
          ...(tx.xdr ? { envelopeXdr: tx.xdr } : {}), ...common } });
      }
      return json(400, {});
    }
    if (url.origin === FRIENDBOT) {
      const address = url.searchParams.get("addr")!;
      calls.push(`friendbot ${address}`);
      if (!accounts.has(address)) account(address, { sequence: BigInt(state.ledger) << 32n });
      return json(200, { successful: true });
    }
    throw new Error(`Unexpected fetch ${url.href}`);
  }

  function signedBy(tx: InstanceType<typeof Transaction>, signer: string) {
    const keypair = Keypair.fromPublicKey(signer);
    return tx.signatures.some(signature => keypair.verify(tx.hash(), signature.signature));
  }

  /** Apply a transaction atomically, as stellar-core would for the operations these flows use. */
  function apply(tx: InstanceType<typeof Transaction>): { applied: boolean; code: string } {
    const source = accounts.get(tx.source);
    if (!source) return { applied: false, code: "tx_no_source_account" };
    if (BigInt(tx.sequence) !== source.sequence + 1n) return { applied: false, code: "tx_bad_seq" };
    const maxTime = Number(tx.timeBounds?.maxTime ?? 0);
    if (maxTime !== 0 && maxTime < state.closeTime) return { applied: false, code: "tx_too_late" };
    const signers = new Set([tx.source, ...tx.operations.map(op => op.source).filter((value): value is string => !!value)]);
    if ([...signers].some(signer => !signedBy(tx, signer))) return { applied: false, code: "tx_bad_auth" };
    // From here the sequence and fee are consumed, whatever the operations do (in the ledger about to close).
    source.sequence += 1n;
    source.sequenceLedger = state.ledger + 1;
    source.native -= BigInt(tx.fee);
    const work = new Map([...accounts].map(([id, value]) => [id, structuredClone(value)]));
    let sponsoring: { sponsor: string; sponsored: string } | null = null;
    const usdc = new Asset("USDC", USDC_ISSUER);
    for (const op of tx.operations) {
      const opSource = work.get(op.source ?? tx.source);
      if (!opSource) return fail("op_no_source_account");
      if (op.type === "beginSponsoringFutureReserves") { sponsoring = { sponsor: opSource.id, sponsored: op.sponsoredId }; continue; }
      if (op.type === "endSponsoringFutureReserves") { if (!sponsoring || sponsoring.sponsored !== opSource.id) return fail("op_not_sponsored"); sponsoring = null; continue; }
      if (op.type === "changeTrust") {
        if (!(op.line instanceof Asset) || !op.line.equals(usdc)) return fail("op_unexpected_asset");
        if (opSource.usdc) return fail("op_already_exists_in_test");
        const sponsor = sponsoring && sponsoring.sponsored === opSource.id ? work.get(sponsoring.sponsor)! : null;
        opSource.usdc = usdcLine({ limit: unitsOf(op.limit), sponsor: sponsor?.id ?? null });
        opSource.subentries += 1;
        if (sponsor) { sponsor.numSponsoring += 1; opSource.numSponsored += 1; }
        continue;
      }
      if (op.type === "payment") {
        const destination = work.get(op.destination);
        if (!destination) return fail("op_no_destination");
        const units = unitsOf(op.amount);
        if (op.asset.isNative()) { if (opSource.native < units) return fail("op_underfunded"); opSource.native -= units; destination.native += units; continue; }
        if (!op.asset.equals(usdc)) return fail("op_unexpected_asset");
        if (!opSource.usdc || opSource.usdc.balance - opSource.usdc.selling < units) return fail("op_underfunded");
        if (!destination.usdc) return fail("op_no_trust");
        if (!destination.usdc.authorized) return fail("op_not_authorized");
        if (destination.usdc.limit - destination.usdc.balance - destination.usdc.buying < units) return fail("op_line_full");
        opSource.usdc.balance -= units; destination.usdc.balance += units;
        continue;
      }
      return fail("op_not_supported_in_test");
    }
    if (sponsoring) return fail("tx_bad_sponsorship");
    // Copy into the live records, so a test's reference to an account sees the result.
    for (const [id, value] of work) Object.assign(accounts.get(id)!, value);
    return { applied: true, code: "tx_success" };

    function fail(code: string) { return { applied: false, code }; }
  }

  function close(hash: string, successful: boolean, xdr?: string) {
    state.ledger += 1;
    state.closeTime += 5;
    transactions.set(hash, { hash, successful, ledger: state.ledger, closeTime: state.closeTime, onHorizon: true, onRpc: true, xdr });
  }

  class FakeHorizonServer {
    constructor(url: string) {
      if (url !== HORIZON) throw new Error(`Unexpected Horizon ${url}`);
    }
    async submitTransaction(tx: InstanceType<typeof Transaction>) {
      const hash = Buffer.from(tx.hash()).toString("hex");
      submissions.push({ hash, xdr: tx.toXDR(), at: Date.now() });
      calls.push(`submit ${hash}`);
      onSubmit?.(tx);
      if (state.submitMode === "drop") throw new Error("Fixture: response lost and the transaction never landed");
      if (state.submitMode === "reject") throw Object.assign(new Error("Fixture: rejected"), { response: { status: 400 } });
      const before = accounts.get(tx.source)?.sequence;
      const result = apply(tx);
      // A transaction that consumed its sequence is in a ledger, successful or not.
      if (result.applied || (before !== undefined && accounts.get(tx.source)?.sequence !== before)) close(hash, result.applied, tx.toXDR());
      if (state.submitMode === "apply-lose-response") throw new Error("Fixture: response lost after the transaction landed");
      if (!result.applied) throw Object.assign(new Error(`Fixture: ${result.code}`), { response: { status: 400, data: { extras: { result_codes: { transaction: result.code } } } } });
      return { hash, successful: true, ledger: state.ledger };
    }
  }

  return {
    fetch: fetchImpl,
    FakeHorizonServer,
    sdk: { ...StellarSdk, Horizon: { ...StellarSdk.Horizon, Server: FakeHorizonServer } },
    account, usdcLine, accounts, transactions, state, submissions, calls,
    onSubmit(hook: typeof onSubmit) { onSubmit = hook; },
    /** A transaction that landed in a ledger directly (outside these flows). */
    land(tx: InstanceType<typeof Transaction>) { const result = apply(tx); close(Buffer.from(tx.hash()).toString("hex"), result.applied, tx.toXDR()); return result; },
    /** Another transaction used the account's next sequence number, in a ledger that just closed. */
    useSequence(id: string) { state.ledger += 1; state.closeTime += 5; const value = accounts.get(id)!; value.sequence += 1n; value.sequenceLedger = state.ledger; },
    advance(seconds: number) { state.closeTime += seconds; state.ledger += Math.max(1, Math.floor(seconds / 5)); },
    parse: (xdr: string) => TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as InstanceType<typeof Transaction>,
  };
}

export type FakeTestnet = ReturnType<typeof createTestnet>;
export const newId = () => randomUUID();
