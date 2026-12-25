// Sprint 2 D4 server receipts (lib/server/transactionReceipts.ts) against an in-memory table and two real Protocol 30
// Testnet results (transaction-receipts-testnet.golden.json). Covers A1 (one receipt, repeated and concurrent checks
// change nothing twice), A2 (only the reviewed action and amounts confirm), and A3 (timeouts, RPC failures and restarts
// keep the hash and the audit trail; expiry only when the envelope can no longer land). No network is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { xdr } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";

type Raw = { source: string; to: string; amountUnits: string; preparedXdr: string; raw: Record<string, unknown> & {
  txHash: string; ledger: number; latestLedger: number; latestLedgerCloseTime: string | number; envelopeXdr: string; resultXdr: string;
  events: { contractEventsXdr: string[][] } } };
const golden = JSON.parse(readFileSync(new URL("./transaction-receipts-testnet.golden.json", import.meta.url), "utf8")) as
  { usdcSac: string; plain: Raw; feeBump: Raw };
const USDC = golden.usdcSac;
const owner = "00000000-0000-4000-8000-000000000001";
const intentId = "11111111-1111-4111-8111-111111111111";

const parsed = (c: Raw) => ({
  ...c.raw, createdAt: Number(c.raw.createdAt),
  envelopeXdr: xdr.TransactionEnvelope.fromXdr(c.raw.envelopeXdr, "base64"),
  resultXdr: xdr.TransactionResult.fromXdr(c.raw.resultXdr, "base64"),
  events: { contractEventsXdr: c.raw.events.contractEventsXdr.map(group => group.map(event => xdr.ContractEvent.fromXdr(event, "base64"))) },
});
const notFound = (closeTime: number, oldest = closeTime - 7 * 86_400) => ({ status: "NOT_FOUND", latestLedger: 900, latestLedgerCloseTime: String(closeTime),
  oldestLedger: 1, oldestLedgerCloseTime: String(oldest) });

type Row = Record<string, unknown>;
/** A tiny stand-in for the PostgREST builder: equality/in/not-null filters, conditional update, insert, maybeSingle. */
function database(failInsert: string[] = [], missing: string[] = []) {
  const tables: Record<string, Row[]> = { wallet_send_receipts: [], transaction_receipt_events: [], wallet_confirmation_intents: [] };
  function from(table: string) {
    const filters: ((row: Row) => boolean)[] = []; let patch: Row | null = null; let limit = Infinity; let returning = false;
    const rows = () => (tables[table] ??= []).filter(row => filters.every(f => f(row)));
    const run = () => {
      if (patch) { const hit = rows().slice(0, 1); for (const row of hit) Object.assign(row, patch); return { data: returning ? hit : null, error: null }; }
      return { data: rows().slice(0, limit).map(row => ({ ...row })), error: null };
    };
    const builder = {
      insert(row: Row) {
        if (missing.includes(table)) return Promise.resolve({ error: { code: "PGRST205", message: "Could not find the table" } });
        if (failInsert.includes(table)) return Promise.resolve({ error: { message: "missing table" } });
        const list = (tables[table] ??= []);
        if (table === "wallet_send_receipts" && list.some(other => other.intent_id === row.intent_id || other.transaction_hash === row.transaction_hash))
          return Promise.resolve({ error: { code: "23505" } });
        list.push({ ...row }); return Promise.resolve({ error: null });
      },
      update(value: Row) { patch = value; return builder; },
      select() { returning = true; return builder; },
      eq(column: string, value: unknown) { filters.push(row => row[column] === value); return builder; },
      in(column: string, values: unknown[]) { filters.push(row => values.includes(row[column])); return builder; },
      not(column: string) { filters.push(row => row[column] !== null && row[column] !== undefined); return builder; },
      order() { return builder; },
      limit(n: number) { limit = n; return builder; },
      async maybeSingle() { if (missing.includes(table)) return { data: null, error: { code: "42P01" } }; const { data } = run(); return { data: (data as Row[] | null)?.[0] ?? null, error: null }; },
      then(resolve: (value: unknown) => void) { resolve(missing.includes(table) ? { data: null, error: { code: "42P01" } } : run()); },
    };
    return builder;
  }
  return { tables, client: { from } };
}

function server(options: { reads?: unknown[]; failInsert?: string[]; missing?: string[] } = {}) {
  const db = database(options.failInsert, options.missing);
  const calls = { reads: 0, after: 0, hashes: 0 };
  const reads = [...(options.reads ?? [])];
  const api = appRequire({ stubs: {
    "next/server": { after() { calls.after++; } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => db.client },
    "@/lib/server/stellar": {
      preparedContractCallHashAs() { calls.hashes++; return golden.plain.raw.txHash; },
      async readTransactionForReceipt() { calls.reads++; const next = reads.length > 1 ? reads.shift() : reads[0]; return next ?? null; },
    },
  } })<typeof import("../lib/server/transactionReceipts.ts")>("@/lib/server/transactionReceipts");
  return { api, db, calls };
}

/** A Send receipt for golden.plain as Salapi would have written it, the reviewed envelope kept on the consumed intent. */
function seed(db: ReturnType<typeof database>, change: Row = {}) {
  const row = { intent_id: intentId, owner_id: owner, wallet_address: golden.plain.source, asset: "USDC", contract_id: USDC,
    method: "transfer", recipient: golden.plain.to, amount_units: golden.plain.amountUnits, fee_stroops: "100",
    transaction_hash: golden.plain.raw.txHash, inner_hash: null, max_time: new Date(4_000_000_000 * 1000).toISOString(),
    status: "pending", receipt: null, created_at: "2026-12-17T08:00:00.000Z", updated_at: "2026-12-17T08:00:00.000Z", ...change };
  db.tables.wallet_send_receipts.push(row);
  db.tables.wallet_confirmation_intents.push({ id: intentId, owner_id: owner, transaction_xdr: golden.plain.preparedXdr, consumed_at: "2026-12-17T08:00:00.000Z" });
  return row;
}
const events = (db: ReturnType<typeof database>) => db.tables.transaction_receipt_events.map(e => `${e.from_status}->${e.to_status}:${e.rpc_status}`);
const copy = (row: Row) => ({ ...row }) as never;

test("A1/A2: the real confirmed result of the reviewed transfer confirms the receipt once, keeping the same hash", async () => {
  const { api, db, calls } = server({ reads: [parsed(golden.plain)] });
  const row = seed(db);
  assert.equal(await api.reconcileSendReceipt(copy(row)), "confirmed");
  const saved = db.tables.wallet_send_receipts[0];
  assert.equal(saved.status, "confirmed"); assert.equal(saved.transaction_hash, golden.plain.raw.txHash);
  const snapshot = saved.receipt as { hash: string; ledger: number; transfers: { id: string; amountUnits: string }[] };
  assert.equal(snapshot.hash, golden.plain.raw.txHash); assert.equal(snapshot.ledger, golden.plain.raw.ledger);
  assert.equal(snapshot.transfers.reduce((sum, t) => sum + BigInt(t.amountUnits), 0n), BigInt(golden.plain.amountUnits));
  assert.deepEqual(events(db), ["pending->confirmed:SUCCESS"]);
  // Checking again (another tab, a retry, the cron) reads nothing and writes nothing.
  assert.equal(await api.reconcileSendReceipt(copy(saved)), "confirmed");
  assert.equal(calls.reads, 1); assert.equal(events(db).length, 1);
});

test("A1: concurrent reconciles of one receipt move it once and write one audit event", async () => {
  const { api, db } = server({ reads: [parsed(golden.plain)] });
  const row = seed(db);
  const results = await Promise.all([api.reconcileSendReceipt(copy(row)), api.reconcileSendReceipt(copy(row)), api.reconcileSendReceipt(copy(row))]);
  assert.ok(results.every(status => status === "confirmed" || status === "pending"));
  assert.deepEqual(events(db), ["pending->confirmed:SUCCESS"]);
  assert.equal(db.tables.wallet_send_receipts.length, 1);
});

test("A1: the same reviewed Send cannot be recorded twice, so it cannot be submitted twice", async () => {
  const { api, db, calls } = server();
  const review = { intentId, ownerId: owner, asset: "USDC" as const, recipient: golden.plain.to, amountUnits: golden.plain.amountUnits };
  const call = { source: golden.plain.source, contractId: USDC, method: "transfer", args: [], feeStroops: "100" };
  const started = await api.beginSendReceipt("isolated", golden.plain.preparedXdr, call, review);
  assert.equal(started.hash, golden.plain.raw.txHash); assert.equal(calls.hashes, 1);
  await assert.rejects(api.beginSendReceipt("isolated", golden.plain.preparedXdr, call, review), /No transaction was submitted/);
  assert.equal(db.tables.wallet_send_receipts.length, 1); assert.equal(db.tables.wallet_send_receipts[0].status, "submitting");
  assert.deepEqual(events(db), ["null->submitting:null"]);
  // A method other than the two Send calls is refused before anything is recorded.
  await assert.rejects(api.beginSendReceipt("isolated", golden.plain.preparedXdr, { ...call, method: "release" }, { ...review, intentId: "33333333-3333-4333-8333-333333333333" }), /invalid/);
});

test("A2: a confirmed hash whose transfer differs from the review never confirms the receipt", async () => {
  for (const change of [{ amount_units: "40000001" }, { recipient: golden.feeBump.to }, { wallet_address: golden.feeBump.source }, { contract_id: "C" + "A".repeat(55) }]) {
    const { api, db } = server({ reads: [parsed(golden.plain)] });
    const row = seed(db, change);
    assert.equal(await api.reconcileSendReceipt(copy(row)), "pending", JSON.stringify(change));
    assert.equal(db.tables.wallet_send_receipts[0].status, "pending"); assert.equal(db.tables.wallet_send_receipts[0].receipt, null);
    const [event] = db.tables.transaction_receipt_events;
    assert.equal(event.rpc_status, "SUCCESS"); assert.ok((event.detail as { reason: string }).reason, "the reason is kept in the audit trail");
  }
  // An unrelated real transaction under this receipt's hash is rejected the same way.
  const { api, db } = server({ reads: [parsed(golden.feeBump)] });
  assert.equal(await api.reconcileSendReceipt(copy(seed(db))), "pending");
  assert.equal((db.tables.transaction_receipt_events[0].detail as { reason: string }).reason, "hash_mismatch");
});

test("A3: unreachable RPC and an unseen envelope inside its time bounds stay unresolved with the original hash", async () => {
  const { api, db, calls } = server({ reads: [null, notFound(1_797_497_324), null] });
  const row = seed(db, { status: "submitting" });
  assert.equal(await api.reconcileSendReceipt(copy(row)), "pending");
  assert.equal(await api.reconcileSendReceipt(copy(db.tables.wallet_send_receipts[0])), "pending");
  assert.equal(await api.reconcileSendReceipt(copy(db.tables.wallet_send_receipts[0])), "pending");
  assert.equal(calls.reads, 3);
  assert.equal(db.tables.wallet_send_receipts[0].transaction_hash, golden.plain.raw.txHash);
  assert.deepEqual(events(db), ["submitting->pending:UNREACHABLE", "pending->pending:NOT_FOUND", "pending->pending:UNREACHABLE"]);
});

test("A3: expired only once the latest ledger closed after the envelope's max time, and then final", async () => {
  const maxTime = 1_797_497_000;
  const { api, db } = server({ reads: [notFound(maxTime), notFound(maxTime + 1)] });
  const row = seed(db, { max_time: new Date(maxTime * 1000).toISOString() });
  assert.equal(await api.reconcileSendReceipt(copy(row)), "pending", "at the boundary it may still land");
  assert.equal(await api.reconcileSendReceipt(copy(db.tables.wallet_send_receipts[0])), "expired");
  const saved = db.tables.wallet_send_receipts[0];
  assert.deepEqual({ ...(saved.receipt as Row) }, { network: "testnet", hash: golden.plain.raw.txHash, maxTime, checkedLedger: 900, checkedLedgerCloseTime: maxTime + 1 });
  // An expired receipt is final: a later read (even a forged success) cannot move it.
  assert.equal(await api.reconcileSendReceipt(copy(saved)), "expired");
  assert.deepEqual(events(db), ["pending->pending:NOT_FOUND", "pending->expired:NOT_FOUND"]);
});

test("A3: a receipt left unresolved past RPC's history stays pending, never expired: the payment may have succeeded", async () => {
  const maxTime = 1_797_497_000, later = maxTime + 8 * 86_400;
  const { api, db } = server({ reads: [notFound(later)] });
  const row = seed(db, { max_time: new Date(maxTime * 1000).toISOString() });
  assert.equal(await api.reconcileSendReceipt(copy(row)), "pending");
  assert.deepEqual(events(db), ["pending->pending:NOT_FOUND"]);
  assert.match(JSON.stringify(db.tables), /rpc_history_gone/);
});

test("A3: a failed result is final and keeps the ledger and fee charged", async () => {
  const failed = { ...parsed(golden.plain), status: "FAILED" };
  const { api, db } = server({ reads: [failed] });
  assert.equal(await api.reconcileSendReceipt(copy(seed(db))), "failed");
  const saved = db.tables.wallet_send_receipts[0].receipt as Row;
  assert.equal(saved.ledger, golden.plain.raw.ledger); assert.match(String(saved.feeChargedStroops), /^[1-9]\d*$/);
});

test("A3: the submission's own answer is kept: sent becomes pending, a rejection is failed and never submitted again", async () => {
  const hash = golden.plain.raw.txHash;
  for (const [result, status, scheduled] of [[{ ok: false, pending: true }, "pending", 1], [{ ok: true }, "pending", 1], [{ ok: false }, "failed", 0],
    [{ ok: false, hash, error: `Transaction rejected by Testnet (txBadSeq). hash=${hash}` }, "failed", 0],
    // Seen failing on a ledger: the receipt has to read that ledger and its fee, never say it was not submitted.
    [{ ok: false, hash, error: `Transaction failed on Testnet (txFailed). hash=${hash}` }, "pending", 1]] as const) {
    const { api, db, calls } = server();
    seed(db, { status: "submitting" });
    await api.finishSendReceipt({ intentId, ownerId: owner, wallet: golden.plain.source, hash: golden.plain.raw.txHash, recorded: true }, result);
    assert.equal(db.tables.wallet_send_receipts[0].status, status); assert.equal(calls.after, scheduled);
    if (status === "failed") assert.equal((db.tables.wallet_send_receipts[0].receipt as Row).submitted, false);
  }
});

test("A4: a receipt is checked only by its owner and wallet", async () => {
  const { api, db, calls } = server({ reads: [parsed(golden.plain)] });
  seed(db);
  assert.equal(await api.checkOwnSendReceipt(intentId, "00000000-0000-4000-8000-000000000002", golden.plain.source), null);
  assert.equal(await api.checkOwnSendReceipt(intentId, owner, golden.feeBump.source), null);
  assert.equal(await api.checkOwnSendReceipt("not-a-receipt", owner, golden.plain.source), null);
  assert.equal(calls.reads, 0);
  assert.deepEqual({ ...(await api.checkOwnSendReceipt(intentId, owner, golden.plain.source)) }, { status: "confirmed", hash: golden.plain.raw.txHash });
  // The newest unresolved receipt is offered back only to the same owner and wallet.
  const other = server(); seed(other.db, { status: "submitting" });
  assert.equal(await other.api.latestUnresolvedSendReceipt("00000000-0000-4000-8000-000000000002", golden.plain.source), null);
  assert.equal((await other.api.latestUnresolvedSendReceipt(owner, golden.plain.source))?.intent_id, intentId);
});

test("the scheduled reconcile settles every unresolved receipt and reports what changed", async () => {
  const { api, db } = server({ reads: [parsed(golden.plain)] });
  seed(db);
  assert.deepEqual({ ...(await api.reconcileUnresolvedSendReceipts(25)) }, { checked: 1, changed: 1, ok: true });
  assert.deepEqual({ ...(await api.reconcileUnresolvedSendReceipts(25)) }, { checked: 0, changed: 0, ok: true });
});

test("deploy order: before the migration, Send keeps working without a receipt; any other database error blocks it", async () => {
  const review = { intentId, ownerId: owner, asset: "USDC" as const, recipient: golden.plain.to, amountUnits: golden.plain.amountUnits };
  const call = { source: golden.plain.source, contractId: USDC, method: "transfer", args: [], feeStroops: "100" };
  const early = server({ missing: ["wallet_send_receipts", "transaction_receipt_events"] });
  const started = await early.api.beginSendReceipt("isolated", golden.plain.preparedXdr, call, review);
  assert.equal(started.recorded, false); assert.equal(started.hash, golden.plain.raw.txHash);
  await early.api.finishSendReceipt(started, { ok: false, pending: true });
  assert.equal(early.calls.after, 0, "nothing to reconcile");
  assert.deepEqual({ ...(await early.api.reconcileUnresolvedSendReceipts(25)) }, { checked: 0, changed: 0, ok: true });
  // A receipt that cannot be read is never "no receipt", which Send takes for "nothing was sent".
  await assert.rejects(early.api.checkOwnSendReceipt(intentId, owner, golden.plain.source), /could not be read/);
  await assert.rejects(early.api.latestUnresolvedSendReceipt(owner, golden.plain.source), /could not be read/);
  // A table that exists but cannot be written is not a deploy-order gap: nothing is submitted.
  const broken = server({ failInsert: ["wallet_send_receipts"] });
  await assert.rejects(broken.api.beginSendReceipt("isolated", golden.plain.preparedXdr, call, review), /No transaction was submitted/);
});
