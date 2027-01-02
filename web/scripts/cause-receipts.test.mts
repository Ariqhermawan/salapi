// D4 receipts for cause money (lib/cause-receipt.ts, lib/server/causeReceipts.ts, 20261225180000_cause_receipt_checks.sql):
// a payment is `matched` only when Stellar shows exactly the saved one. Real Testnet payments (cause-receipts-testnet.
// golden.json) for what has happened, envelopes built here for what has not yet (a refund, a release that pays the organizer).
// An in-memory database and Horizon: no network is touched, and only cause_receipt_checks can be written.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Account, Address, Asset, Contract, Keypair, Memo, Networks, Operation, TransactionBuilder, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import type { CauseContract } from "../lib/cause-receipt.ts";
import { receiptSummary, receiptsCsv, type ReceiptExportRow } from "../lib/receipt-export.ts";
import { appRequire } from "./app-require.ts";

type Row = Record<string, unknown> & { payload?: Record<string, unknown>; receipt?: Record<string, unknown> | null };
const golden = JSON.parse(readFileSync(new URL("./cause-receipts-testnet.golden.json", import.meta.url), "utf8")) as
  { operations: Row[]; withdrawal: Row; causeWallet: string; horizon: Record<string, unknown[]> };
const [xlmGift, tippedGift, release, feeClaim, incomeClaim] = golden.operations, { withdrawal, causeWallet, horizon } = golden;
const app = appRequire();
const { checkCausePayment, forwardPayment, operationPayment, savedEnvelope, withdrawalPayment } = app<typeof import("../lib/cause-receipt.ts")>("@/lib/cause-receipt");
const { CAUSE_CONTRACTS } = app<typeof import("../lib/server/causeReceipts.ts")>("@/lib/server/causeReceipts");
const { STELLAR_TESTNET_USDC } = app<typeof import("../lib/usdc.ts")>("@/lib/usdc");
const causeOf = (row: Row) => CAUSE_CONTRACTS[row.contract_id as string];
const stranger = Keypair.random().publicKey(), owner = "00000000-0000-4000-8000-000000000001", neighbour = "00000000-0000-4000-8000-000000000002";

const seen = (hash: unknown) => ({ operations: structuredClone(horizon[hash as string]) });
const checkOperation = (row: Row, answer: Parameters<typeof checkCausePayment>[2] = seen(row.transaction_hash)) =>
  checkCausePayment(operationPayment(row, causeOf(row)), savedEnvelope(row.transaction_xdr), answer);
const checkWithdrawal = (row: Row, wallet = causeWallet) => checkCausePayment(withdrawalPayment(row, causeOf(row), wallet),
  { innerHash: String(row.withdraw_inner_hash), maxTime: BigInt(String(row.withdraw_max_time)) }, seen(row.withdraw_hash));
const checkForward = (row: Row, wallet = causeWallet) => checkCausePayment(forwardPayment(row, causeOf(row), wallet)!,
  { innerHash: String(row.forward_inner_hash), maxTime: BigInt(String(row.forward_max_time)) }, seen(row.forward_hash));
const more = (value: unknown) => String(BigInt(String(value)) + 1n);

test("real payments are matched, with the ledger, the network fee and who paid it from the chain", () => {
  for (const row of golden.operations) assert.equal(checkOperation(row)?.result, "matched", `${row.action} on ${row.contract_id}`);
  const { result, reason, ledger, feeChargedStroops, feePayer } = checkWithdrawal(withdrawal)!;
  const record = (horizon[String(withdrawal.withdraw_hash)][0] as { transaction: Record<string, unknown> }).transaction;
  assert.deepEqual([result, reason, ledger, feeChargedStroops, feePayer], ["matched", null, record.ledger, record.fee_charged, record.fee_account]);
  assert.notEqual(feePayer, withdrawal.wallet_address, "a sponsor paid the network fee, and is named");
  assert.equal(checkForward(withdrawal)?.result, "matched");
});

test("a saved row that differs from Stellar in anything is a mismatch, and says in what", () => {
  const gift = (change: Row) => checkOperation({ ...xlmGift, ...change }), split = xlmGift.payload!.split as Record<string, string>;
  const tipped = (change: Row) => checkOperation({ ...tippedGift, ...change });
  const cases: [string, ReturnType<typeof checkOperation>, string][] = [
    ["amount", gift({ amount_stroops: more(xlmGift.amount_stroops) }), "amount"],
    ["donor", gift({ wallet_address: stranger }), "actor"],
    ["contract", gift({ contract_id: release.contract_id }), "contract"],
    ["cause", gift({ campaign_id: more(xlmGift.campaign_id) }), "campaign"],
    ["action", checkOperation({ ...feeClaim, contract_id: incomeClaim.contract_id }), "contract"],
    ["stage", checkOperation({ ...feeClaim, payload: { ...feeClaim.payload, stageIndex: 1 } }), "stage"],
    ["the payout method", checkOperation({ ...release, payload: { ...release.payload, kycMode: "identity" } }), "method"],
    ...["vault", "salapi", "organizer"].map((part): [string, ReturnType<typeof checkOperation>, string] => [`${part} fee`, gift({ payload: { ...xlmGift.payload, split: { ...split, [part]: more(split[part]) } } }), "fees"]),
    ["another payment's envelope", gift({ transaction_xdr: tippedGift.transaction_xdr }), "envelope"],
    ["another payment's hash", gift({ transaction_hash: tippedGift.transaction_hash }), "envelope"],
    ["a hash its envelope did not land under", checkOperation({ ...xlmGift, transaction_hash: tippedGift.transaction_hash }, seen(xlmGift.transaction_hash)), "hash"],
    ["an unreadable envelope", gift({ transaction_xdr: "AAAA" }), "saved_envelope"],
    ["an amount never saved", gift({ amount_stroops: null }), "row_incomplete"],
    ["tip", tipped({ payload: { ...tippedGift.payload, tipUnits: more(tippedGift.payload!.tipUnits) } }), "tip"],
    ["Salapi's part of the tip", tipped({ receipt: { ...tippedGift.receipt, tipSalapiStroops: more(tippedGift.receipt!.tipSalapiStroops) } }), "movements"],
    ["a fee a Cause v5 gift never pays", tipped({ receipt: { ...tippedGift.receipt, vaultFeeStroops: "1" } }), "fees"],
    ["released amount", checkOperation({ ...release, amount_stroops: more(release.amount_stroops) }), "movements"],
    ["beneficiary", checkOperation({ ...release, receipt: { ...release.receipt, beneficiary: stranger } }), "movements"],
    ["claimed amount", checkOperation({ ...incomeClaim, amount_stroops: more(incomeClaim.amount_stroops) }), "movements"],
    ["withdrawn amount", checkWithdrawal({ ...withdrawal, gross_units: more(withdrawal.gross_units) }), "amount"],
    ["note", checkWithdrawal({ ...withdrawal, note: "Something else" }), "note"],
    ["organizer fee", checkWithdrawal({ ...withdrawal, organizer_units: more(withdrawal.organizer_units) }), "fees"],
    ["arrived and organizer fee", checkWithdrawal({ ...withdrawal, arrive_units: more(withdrawal.arrive_units), organizer_units: String(BigInt(String(withdrawal.organizer_units)) - 1n) }), "movements"],
    ["cause wallet", checkWithdrawal(withdrawal, stranger), "movements"],
    ["sent amount", checkForward({ ...withdrawal, arrive_units: more(withdrawal.arrive_units) }), "amount"],
    ["exchange address", checkForward({ ...withdrawal, destination: stranger }), "recipient"],
    ["exchange memo", checkForward({ ...withdrawal, memo: "7" }), "memo"],
    ["sender", checkForward(withdrawal, stranger), "actor"],
  ];
  for (const [what, check, reason] of cases) assert.deepEqual([check?.result, check?.reason], ["mismatch", reason], what);

  // The same payment on another network has another hash.
  const [operation] = structuredClone(horizon[String(xlmGift.transaction_hash)]) as { transaction: { successful: boolean; envelope_xdr: string }; asset_balance_changes: Record<string, string>[] }[];
  const change = (over: Record<string, string>) => ({ operations: [{ ...operation, asset_balance_changes: operation.asset_balance_changes.map(item => ({ ...item, ...over })) }] });
  assert.equal(checkOperation(xlmGift, change({ amount: "8.7289844" }))?.reason, "movements", "Stellar moved one unit less");
  assert.equal(checkOperation(xlmGift, change({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: stranger }))?.reason, "asset");
  assert.equal(checkOperation(xlmGift, { operations: [operation, operation] })?.reason, "operation");
  assert.throws(() => checkOperation(xlmGift, { operations: [{ ...operation, transaction: { ...operation.transaction, envelope_xdr: undefined } }] }), /did not return/, "an answer that cannot be read records nothing");
});

test("an open payment is never judged, and a hash is absent only where Horizon holds every ledger it could be in", () => {
  const { maxTime } = savedEnvelope(xlmGift.transaction_xdr)!, gone = { newest: maxTime + 3_600n, oldest: maxTime - 1000n };
  for (const status of ["submitting", "pending"]) assert.equal(checkOperation({ ...xlmGift, status }), null, "Stellar shows its success, and still nothing is said");
  assert.deepEqual([checkOperation({ ...xlmGift, status: "failed" })?.result, checkOperation({ ...xlmGift, status: "failed" })?.reason], ["mismatch", "landed"]);
  const absent = (status: string, answer = gone) => { const check = checkOperation({ ...xlmGift, status }, answer); return check && [check.result, check.reason, check.ledger, check.feeChargedStroops]; };
  assert.deepEqual(absent("failed"), ["matched", "never_landed", null, null]);
  assert.deepEqual(absent("confirmed"), ["not_successful", "not_on_stellar", null, null]);
  for (const status of ["failed", "confirmed"]) {
    for (const late of [30n, 301n, 3_599n])
      assert.equal(absent(status, { ...gone, newest: maxTime + late }), null, "it might still land, or the node that answered is behind");
    assert.equal(absent(status, { ...gone, oldest: maxTime }), null, "Testnet was reset since: its history says nothing");
  }
  const landed = seen(xlmGift.transaction_hash) as { operations: { transaction: { successful: boolean } }[] };
  landed.operations[0].transaction.successful = false;
  assert.equal(checkOperation({ ...xlmGift, status: "failed" }, landed)?.result, "matched");
  assert.equal(checkOperation(xlmGift, landed)?.result, "not_successful");
});

/** A payment as the app saves it and as Horizon would show it, for calls no real row has yet. */
function landed(contract: string, method: string, signer: string, args: xdr.ScVal[], moves: [from: string, to: string, amount: string][], over: Row): [Row, { operations: unknown[] }] {
  const tx = new TransactionBuilder(new Account(signer, "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(new Contract(contract).call(method, ...args)).setTimeout(120).build();
  const asset = CAUSE_CONTRACTS[contract].asset === "XLM" ? { asset_type: "native" } : { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: STELLAR_TESTNET_USDC.issuer };
  return [{ operation_id: "op", wallet_address: signer, contract_id: contract, campaign_id: "9", status: "confirmed", transaction_hash: Buffer.from(tx.hash()).toString("hex"), transaction_xdr: tx.toXDR(), fee_stroops: "100", payload: {}, receipt: {}, ...over },
    { operations: [{ asset_balance_changes: moves.map(([from, to, amount]) => ({ type: "transfer", from, to, amount, ...asset })), transaction: { envelope_xdr: tx.toXDR(), successful: true, ledger: 5, fee_charged: "90" } }] }];
}
const id = nativeToScVal(9n, { type: "u64" }), contractOf = (family: CauseContract["family"], asset = "USDC") => Object.entries(CAUSE_CONTRACTS).find(([, cause]) => cause.family === family && cause.asset === asset)![0];

test("refunds, and a release that pays the organizer in it, are held to every transfer they make", () => {
  const donor = Keypair.random().publicKey(), beneficiary = Keypair.random().publicKey();
  const [v2, v5] = [contractOf("v2", "XLM"), contractOf("v5")], who = new Address(donor).toScVal();
  const back = landed(v2, "refund", donor, [id, who], [[v2, donor, "3.0000001"]], { action: "refund", amount_stroops: "30000001" });
  assert.equal(checkOperation(...back)?.result, "matched");
  assert.equal(checkOperation({ ...back[0], amount_stroops: "30000002" }, back[1])?.reason, "movements");

  // A Cause v5 refund: what is recorded once it is confirmed, not what was reviewed, is held to the chain.
  const { vault, salapi } = CAUSE_CONTRACTS[v5], figures = { payoutUnits: "98000000", vaultUnits: "1000000", salapiUnits: "1000000" };
  const paid = landed(v5, "refund", donor, [id, who], [[v5, donor, "9.8000000"], [v5, vault, "0.1000000"], [v5, salapi, "0.1000000"]], { action: "refund", amount_stroops: "97000000", receipt: figures });
  assert.equal(checkOperation(...paid)?.result, "matched");
  const shown = operationPayment(paid[0], CAUSE_CONTRACTS[v5]);
  assert.deepEqual([shown.amountUnits, shown.platformFeeUnits, shown.organizerFeeUnits], ["98000000", "2000000", ""]);
  for (const key of ["payoutUnits", "vaultUnits", "salapiUnits"] as const) assert.equal(checkOperation({ ...paid[0], receipt: { ...figures, [key]: more(figures[key]) } }, paid[1])?.reason, "movements", key);

  const cause = CAUSE_CONTRACTS[v2], row = { action: "release", amount_stroops: "100000000", payload: { kycMode: "testnet_waiver", snapshot: { beneficiary } } };
  const pays = (...parts: [string, string][]) => landed(v2, "release_testnet", donor, [id], parts.map(([to, amount]) => [v2, to, amount]), row);
  const released = checkOperation(...pays([cause.vault, "0.1000000"], [cause.salapi, "0.1000000"], [donor, "0.5000000"], [beneficiary, "9.3000000"]))!;
  // The saved row does not say what a release paid in fees, so they are read from the chain, also when the organizer is the beneficiary.
  assert.deepEqual([released.result, released.platformFeeUnits, released.organizerFeeUnits], ["matched", "2000000", "5000000"]);
  const own = checkOperation(...landed(v2, "release_testnet", donor, [id], [[v2, cause.vault, "0.1000000"], [v2, cause.salapi, "0.1000000"], [v2, donor, "0.5000000"], [v2, donor, "9.3000000"]], { ...row, payload: { kycMode: "testnet_waiver", snapshot: { beneficiary: donor } } }))!;
  assert.deepEqual([own.result, own.platformFeeUnits, own.organizerFeeUnits], ["matched", "2000000", "5000000"]);
  assert.deepEqual([checkOperation(...back)?.platformFeeUnits, checkOperation(...paid)?.platformFeeUnits], [null, null], "every other payment states its own");
  for (const [what, parts] of Object.entries<[string, string][]>({
    "unequal parts": [[cause.vault, "0.1000001"], [cause.salapi, "0.0999999"], [donor, "0.5000000"], [beneficiary, "9.3000000"]],
    "another fee wallet": [[cause.vault, "0.1000000"], [stranger, "0.1000000"], [donor, "0.5000000"], [beneficiary, "9.3000000"]],
    "no beneficiary": [[cause.vault, "0.1000000"], [cause.salapi, "0.1000000"], [donor, "9.8000000"]],
  })) assert.equal(checkOperation(...pays(...parts))?.reason, "movements", what);
});

test("a withdrawal is confirmed or failed only by a status known to mean it", () => {
  const status = (value: string) => withdrawalPayment({ ...withdrawal, status: value }, causeOf(withdrawal), causeWallet).status;
  assert.deepEqual(["not_withdrawn", "held", "forwarding", "forwarded", "returning"].map(status), ["failed", "confirmed", "confirmed", "confirmed", "confirmed"]);
  for (const value of ["withdrawing", "some_new_status", ""]) assert.equal(status(value), "pending", value);
});

test("a payment sent on is compared with a text memo and none as well", () => {
  const from = Keypair.random().publicKey(), to = Keypair.random().publicKey(), usdc = new Asset("USDC", STELLAR_TESTNET_USDC.issuer);
  const sent = (memo: Memo, asset = usdc) => new TransactionBuilder(new Account(from, "1"), { fee: "100", networkPassphrase: Networks.TESTNET, memo })
    .addOperation(Operation.payment({ destination: to, asset, amount: "1.8817204" })).setTimeout(120).build();
  const run = (memo: string, tx: ReturnType<typeof sent>) => {
    const hash = Buffer.from(tx.hash()).toString("hex");
    return checkCausePayment(forwardPayment({ status: "sent", contract_id: contractOf("v5"), amount_units: "18817204", destination: to, memo, forward_hash: hash }, CAUSE_CONTRACTS[contractOf("v5")], from)!,
      { innerHash: hash, maxTime: 1n }, { operations: [{ transaction: { envelope_xdr: tx.toXDR(), successful: true, ledger: 5, fee_charged: "100" } }] });
  };
  assert.equal(run("salapi-7", sent(Memo.text("salapi-7")))?.result, "matched"); assert.equal(run("", sent(Memo.none()))?.result, "matched");
  assert.equal(run("7", sent(Memo.text("7")))?.reason, "memo", "an exchange reads a number memo and a text memo as two people");
  assert.equal(run("", sent(Memo.none(), Asset.native()))?.reason, "asset");
  assert.equal(forwardPayment({ status: "held", forward_hash: "a".repeat(64) }, CAUSE_CONTRACTS[contractOf("v5")], from), null, "an earlier try that never landed is no payment");
});

/** The PostgREST calls the reads use, over arrays. Only the checks can be written, and only by adding. */
function database(tables: Record<string, Row[]>, missing: string[] = [], down: string[] = []) {
  const from = (table: string) => {
    const filters: ((row: Row) => boolean)[] = []; let window = [0, 999], names: string[] = [], added: Row[] | null = null;
    const run = () => {
      if (missing.includes(table)) return { data: null, error: { code: "PGRST205" } };
      if (down.includes(table)) return { data: null, error: { code: "57014" } };
      const rows = tables[table] ??= [];
      if (added) { for (const row of added) if (!rows.some(other => other.transaction_hash === row.transaction_hash)) rows.push(row); return { data: null, error: null }; }
      return { data: rows.filter(row => filters.every(filter => filter(row))).slice(window[0], window[1] + 1).map(row => Object.fromEntries(names.map(name => [name, row[name] ?? null]))), error: null };
    };
    const query = {
      select: (columns: string) => { names = columns.split(",").map(name => name.trim().replace(/::text$/, "")); return query; },
      eq: (name: string, value: unknown) => { filters.push(row => row[name] === value); return query; },
      in: (name: string, values: unknown[]) => { assert.ok(values.length <= 100, "the address of the request stays short"); filters.push(row => values.includes(row[name])); return query; },
      not: (name: string) => { filters.push(row => row[name] != null); return query; },
      order: () => query, abortSignal: () => query, limit: (most: number) => { window = [0, most - 1]; return query; }, range: (first: number, last: number) => { window = [first, last]; return query; },
      upsert: (rows: Row[], options: unknown) => { assert.equal(table, "cause_receipt_checks", "nothing else is ever written"); assert.deepEqual({ ...options as object }, { onConflict: "transaction_hash", ignoreDuplicates: true }); added = rows.map(row => ({ ...row })); return query; },
      then: (done: (answer: unknown) => unknown, no: (reason: unknown) => unknown) => Promise.resolve().then(run).then(done, no),
    };
    return query;
  };
  return { createSupabaseAdmin: () => ({ from }) };
}

const mine = (row: Row, over: Row = {}): Row => ({ ...row, owner_id: owner, ...over });
const saved = () => ({ cause_campaign_v2_operations: golden.operations.map(row => mine(row)), cause_v5_withdrawals: [mine(withdrawal)], cause_v5_income_sends: [] as Row[],
  cause_wallets: [{ id: "w", owner_id: owner, contract_id: withdrawal.contract_id, campaign_id: withdrawal.campaign_id, public_key: causeWallet }] as Row[], cause_receipt_checks: [] as Row[] });
function server(tables: Record<string, Row[]> = saved(), setup: { missing?: string[]; down?: string[]; horizon?: (path: string) => unknown; tick?: number } = {}) {
  const calls = { asked: [] as string[], now: 0, peak: 0, clock: 1_900_000_000_000, errors: [] as string[] };
  class Clock extends Date { static now() { return calls.clock; } }
  const answer = async (path: string) => {
    calls.asked.push(path); calls.peak = Math.max(calls.peak, ++calls.now);
    await new Promise(resolve => setImmediate(resolve));
    calls.now -= 1; calls.clock += setup.tick ?? 0;
    if (setup.horizon) return setup.horizon(path);
    if (path.startsWith("ledgers?")) return { _embedded: { records: [{ closed_at: path.includes("desc") ? "2030-01-01T00:00:00Z" : "2025-12-17T00:00:00Z" }] } };
    const records = horizon[path.split("/")[1]];
    return records ? { _embedded: { records } } : null;
  };
  const load = appRequire({ stubs: { "@/lib/supabase/admin": database(tables, setup.missing, setup.down), "@/lib/server/adminGasFee": { horizon: answer } },
    globals: { Date: Clock, console: { ...console, error: (...parts: unknown[]) => calls.errors.push(parts.join(" ")) } } });
  return { tables, calls, load, api: load<typeof import("../lib/server/causeReceipts.ts")>("@/lib/server/causeReceipts") };
}

test("the scheduled check records each settled payment once, and nothing about an open one", async () => {
  const open = mine(xlmGift, { operation_id: "open", status: "pending", transaction_hash: "b".repeat(64) });
  const rate = mine(xlmGift, { operation_id: "rate", action: "rate", transaction_hash: "c".repeat(64) });
  const tables = saved(); tables.cause_campaign_v2_operations.push(open, rate);
  const before = structuredClone(tables.cause_campaign_v2_operations), { api, calls } = server(tables);
  assert.deepEqual({ ...await api.checkCauseReceipts() }, { ok: true, checked: 7, differ: 0 });
  assert.deepEqual(tables.cause_receipt_checks.map(row => row.transaction_hash).sort(), Object.keys(horizon).sort());
  for (const row of tables.cause_receipt_checks) assert.deepEqual(Object.keys(row).sort(), ["fee_charged_stroops", "fee_payer", "ledger", "organizer_fee_units", "platform_fee_units", "reason", "result", "transaction_hash"], "no owner, donor or gift");
  assert.deepEqual(tables.cause_receipt_checks.filter(row => row.platform_fee_units !== null).map(row => [row.transaction_hash, row.platform_fee_units, row.organizer_fee_units]), [[release.transaction_hash, "10800000", "0"]], "only a release");
  assert.deepEqual(tables.cause_campaign_v2_operations, before, "a check changes no payment");
  const asked = calls.asked.length;
  assert.deepEqual({ ...await api.checkCauseReceipts() }, { ok: true, checked: 0, differ: 0 });
  assert.equal(calls.asked.length, asked, "with nothing new, Horizon is not asked");
});

test("a saved payment Stellar contradicts is recorded and logged, and its row stays as it was", async () => {
  const tables = saved(); tables.cause_campaign_v2_operations = [mine(xlmGift, { amount_stroops: more(xlmGift.amount_stroops) })]; tables.cause_v5_withdrawals = [];
  const { api, calls } = server(tables);
  assert.deepEqual({ ...await api.checkCauseReceipts() }, { ok: true, checked: 1, differ: 1 });
  assert.deepEqual([tables.cause_receipt_checks[0].result, tables.cause_receipt_checks[0].reason], ["mismatch", "amount"]);
  assert.match(calls.errors[0], new RegExp(`donate ${xlmGift.transaction_hash} mismatch: amount`));
});

test("without Horizon, without the table or on an unknown contract nothing is recorded; only a database failure is not ok", async () => {
  let up = false;
  const { api, tables } = server(undefined, { horizon: path => { if (!up) throw new Error("Horizon read failed"); return path.startsWith("ledgers?") ? { _embedded: { records: [{ closed_at: path.includes("desc") ? "2030-01-01T00:00:00Z" : "2025-12-17T00:00:00Z" }] } } : { _embedded: { records: horizon[path.split("/")[1]] } }; } });
  assert.deepEqual({ ...await api.checkCauseReceipts() }, { ok: true, checked: 0, differ: 0 });
  assert.equal(tables.cause_receipt_checks.length, 0);
  up = true;
  assert.equal((await api.checkCauseReceipts()).checked, 7, "the next run tries again");

  const early = server(undefined, { missing: ["cause_receipt_checks"] });
  assert.deepEqual({ ...await early.api.checkCauseReceipts() }, { ok: true, checked: 0, differ: 0 }); assert.equal(early.calls.asked.length, 0);
  assert.equal((await server(undefined, { down: ["cause_receipt_checks"] }).api.checkCauseReceipts()).ok, false);
  assert.equal((await server(undefined, { down: ["cause_v5_withdrawals"] }).api.checkCauseReceipts()).ok, false);

  const unknown = saved(); unknown.cause_campaign_v2_operations = [mine(xlmGift, { contract_id: `C${"A".repeat(55)}` })]; unknown.cause_v5_withdrawals = [];
  const later = server(unknown);
  assert.deepEqual({ ...await later.api.checkCauseReceipts() }, { ok: true, checked: 0, differ: 0 });
  assert.match(later.calls.errors[0], /not checked, add to CAUSE_CONTRACTS/);
});

test("a payment that expired before the oldest ledger Horizon keeps is not asked for again and again", async () => {
  const reset = (path: string) => path.startsWith("ledgers?") ? { _embedded: { records: [{ closed_at: path.includes("desc") ? "2030-02-01T00:00:00Z" : "2030-01-01T00:00:00Z" }] } } : null;
  const { api, calls, tables } = server(undefined, { horizon: reset });
  assert.deepEqual({ ...await api.checkCauseReceipts() }, { ok: true, checked: 0, differ: 0 });
  assert.deepEqual([calls.asked.filter(path => !path.startsWith("ledgers?")), tables.cause_receipt_checks], [[], []]);
});

test("a backlog is worked off over a few runs: bounded in number, in time and in requests at once", async () => {
  // Saved as failed and never on the chain: two lookups each at most.
  const failed = Array.from({ length: 200 }, (_, n) => mine(xlmGift, { operation_id: `op-${n}`, status: "failed", transaction_hash: n.toString(16).padStart(64, "0") }));
  const tables = { ...saved(), cause_campaign_v2_operations: failed, cause_v5_withdrawals: [] as Row[] }, none = (path: string) => path.startsWith("ledgers?")
    ? { _embedded: { records: [{ closed_at: path.includes("desc") ? "2030-01-01T00:00:00Z" : "2025-12-17T00:00:00Z" }] } } : null;
  const { api, calls } = server(tables, { horizon: none });
  assert.equal((await api.checkCauseReceipts()).checked, 160); assert.ok(calls.peak <= 8, `${calls.peak} at once`);
  assert.ok(tables.cause_receipt_checks.some(row => row.transaction_hash === failed.at(-1)!.transaction_hash), "the newest first");
  assert.equal((await api.checkCauseReceipts()).checked, 40);
  // A slow Horizon: 1 second of clock per answer. The run stops after its 20 seconds and keeps what it has.
  const slow = server({ ...tables, cause_receipt_checks: [] }, { horizon: none, tick: 1000 }), start = slow.calls.clock, { ok, checked } = await slow.api.checkCauseReceipts();
  assert.ok(ok && checked > 0 && checked < 40, `${checked} checked`); assert.equal(slow.tables.cause_receipt_checks.length, checked);
  assert.ok(slow.calls.clock - start < 40_000, "no page of eight starts after the budget");
});

test("every cause contract the app can pay is pinned here, with its asset", () => {
  // Cause v1 saved its payments in a table of its own, which is empty.
  const later = app<typeof import("../lib/server/causeDeployments.ts")>("@/lib/server/causeDeployments").pinnedCauseDeployments().filter(({ key }) => key !== "v1");
  assert.ok(later.length >= 4);
  for (const { contractId, asset } of later) assert.equal(CAUSE_CONTRACTS[contractId!]?.asset, asset, `add ${contractId} to CAUSE_CONTRACTS in lib/server/causeReceipts.ts`);
});

test("the report has each payment once, with the fees its row states and what Stellar said", async () => {
  const tables = saved();
  tables.cause_campaign_v2_operations.push(mine(xlmGift, { operation_id: "open", status: "pending", transaction_hash: "b".repeat(64) }), { ...tippedGift, operation_id: "theirs", owner_id: neighbour, transaction_hash: "d".repeat(64) });
  tables.cause_v5_withdrawals.push(mine(withdrawal, { id: "failed", status: "not_withdrawn", withdraw_hash: "e".repeat(64), forward_hash: null }));
  // An income send's claim is one of the operations already: only its payment to the exchange is added.
  tables.cause_v5_income_sends.push(mine({ id: "income", wallet_address: incomeClaim.wallet_address, contract_id: incomeClaim.contract_id, status: "sending", amount_units: incomeClaim.amount_stroops,
    claim_hash: incomeClaim.transaction_hash, forward_hash: "f".repeat(64), destination: stranger, memo: "", created_at: "2026-12-24T03:00:00Z", updated_at: "2026-12-24T03:00:00Z" }));
  const { load, api } = server(tables, {}); await api.checkCauseReceipts();
  const { readReceiptRows } = load<typeof import("../lib/server/receiptExport.ts")>("@/lib/server/receiptExport");
  const rows = (await readReceiptRows({ ownerId: owner, wallet: String(withdrawal.wallet_address) }))!;
  const own = rows.map(row => [row.action, row.status, row.asset, row.amountUnits, row.platformFeeUnits, row.organizerFeeUnits, row.stellarCheck]);
  const { gross_units, vault_units, salapi_units, organizer_units, arrive_units } = withdrawal as Record<string, string>;
  for (const row of [
    ["release", "confirmed", "USDC", release.amount_stroops, "10800000", "0", "matched"], ["claim", "confirmed", "USDC", feeClaim.amount_stroops, "", feeClaim.amount_stroops, "matched"],
    ["claim", "confirmed", "USDC", incomeClaim.amount_stroops, "", "", "matched"], ["forward", "pending", "USDC", incomeClaim.amount_stroops, "", "", "not_checked"],
    ["withdraw", "confirmed", "USDC", gross_units, String(BigInt(vault_units) + BigInt(salapi_units)), organizer_units, "matched"], ["forward", "confirmed", "USDC", arrive_units, "", "", "matched"],
    ["withdraw", "failed", "USDC", gross_units, String(BigInt(vault_units) + BigInt(salapi_units)), organizer_units, "matched"],
  ]) assert.equal(own.filter(other => JSON.stringify(other) === JSON.stringify(row)).length, 1, JSON.stringify(row));
  assert.equal(new Set(rows.map(row => row.transactionHash)).size, rows.length, "no transaction twice");
  assert.ok(rows.every(row => row.ownerId === owner && row.source === "cause"), "an owner reads only their own rows");

  // The other wallets: a tipped gift counts what left the wallet, an open one stays open whatever Stellar shows.
  const gift = (await readReceiptRows({ ownerId: owner, wallet: String(tippedGift.wallet_address) }))!.find(row => row.transactionHash === tippedGift.transaction_hash)!;
  assert.deepEqual([gift.amountUnits, gift.platformFeeUnits, gift.organizerFeeUnits, gift.recipient, gift.stellarCheck], ["520000000", "400000", "0", tippedGift.contract_id, "matched"]);
  assert.match(gift.ledger, /^\d+$/); assert.match(gift.feeChargedStroops, /^\d+$/); assert.match(gift.feePayer, /^G/);
  const xlm = (await readReceiptRows({ ownerId: owner, wallet: String(xlmGift.wallet_address) }))!.filter(row => row.asset === "XLM");
  assert.deepEqual(xlm.map(row => [row.status, row.stellarCheck, row.platformFeeUnits, row.organizerFeeUnits]).sort(), [["confirmed", "matched", "1745796", "1309348"], ["pending", "not_checked", "1745796", "1309348"]]);
  // What was only agreed at an earlier cause's gift stays apart from what was charged.
  const totals = (list: ReceiptExportRow[]) => receiptSummary(list, { environment: "production", team: new Set() }).campaignFees;
  assert.deepEqual(totals(xlm), { charged: {}, agreed: { XLM: { platformUnits: "1745796", organizerUnits: "1309348" } } });
  assert.deepEqual(totals(rows), { charged: { USDC: { platformUnits: String(10_800_000n + BigInt(vault_units) + BigInt(salapi_units)), organizerUnits: String(BigInt(String(feeClaim.amount_stroops)) + BigInt(organizer_units)) } }, agreed: {} });
  assert.doesNotMatch(receiptsCsv(rows, { environment: "production", team: new Set(), admin: false }), new RegExp(`${owner}|${neighbour}`));
  assert.deepEqual(await readReceiptRows({ ownerId: neighbour, wallet: String(withdrawal.wallet_address) }), []);

  // Before the migration the report works and claims nothing; a payment table that cannot be read gives no report at all.
  const early = server(tables, { missing: ["cause_receipt_checks"] }).load<typeof import("../lib/server/receiptExport.ts")>("@/lib/server/receiptExport");
  const unchecked = (await early.readReceiptRows({ ownerId: owner, wallet: String(withdrawal.wallet_address) }))!;
  assert.equal(unchecked.length, rows.length); assert.ok(unchecked.every(row => row.stellarCheck === "not_checked" && row.ledger === "" && row.feeChargedStroops === ""));
  for (const table of ["cause_campaign_v2_operations", "cause_wallets", "cause_receipt_checks"]) assert.equal(await server(tables, { down: [table] }).load<typeof import("../lib/server/receiptExport.ts")>("@/lib/server/receiptExport")
    .readReceiptRows({ ownerId: owner, wallet: String(withdrawal.wallet_address) }), null, table);
});

test("a refunded gift to an earlier cause never counts as a fee that was charged", async () => {
  const donor = Keypair.random().publicKey(), v3 = contractOf("v2"), gift = { gross: "30000000", vault: "300000", salapi: "300000", organizer: "750000", net: "28650000" };
  const given = { operation_id: "gift", wallet_address: donor, contract_id: v3, campaign_id: "9", action: "donate", status: "confirmed", transaction_hash: "1".repeat(64), amount_stroops: "30000000", payload: { split: gift, organizerFeeBps: 250 }, receipt: {} };
  const [refund] = landed(v3, "refund", donor, [id, new Address(donor).toScVal()], [[v3, donor, "3.0000000"]], { action: "refund", amount_stroops: "30000000" });
  const { load } = server({ ...saved(), cause_campaign_v2_operations: [mine(given, { created_at: "2026-12-24T03:00:00Z" }), mine(refund, { created_at: "2026-12-25T03:00:00Z" })], cause_v5_withdrawals: [] });
  const rows = (await load<typeof import("../lib/server/receiptExport.ts")>("@/lib/server/receiptExport").readReceiptRows({ ownerId: owner, wallet: donor }))!;
  assert.deepEqual(rows.map(row => [row.action, row.status]), [["refund", "confirmed"], ["donate", "confirmed"]]);
  assert.deepEqual(receiptSummary(rows, { environment: "production", team: new Set() }).campaignFees, { charged: {}, agreed: { USDC: { platformUnits: "600000", organizerUnits: "750000" } } });
});

test("the cron runs the check beside its other jobs, reports a failure of any, and runs none without the secret", async () => {
  let runs = 0;
  const lines: string[] = [];
  const secret = "s".repeat(40), run = async (causes: { ok: boolean; checked: number; differ: number }, edits = { ok: true, checked: 1, served: 1 }, authorization = `Bearer ${secret}`) => {
    const { GET } = appRequire({ globals: { process: { ...process, env: { CRON_SECRET: secret } }, console: { ...console, log: (...text: unknown[]) => { lines.push(text.join(" ")); } } }, stubs: {
      "@/lib/server/rampOrders": { settleOpenRampOrders: async () => ({ ok: true, checked: 1, changed: 0 }) }, "@/lib/server/transactionReceipts": { reconcileUnresolvedSendReceipts: async () => ({ ok: true, checked: 2, changed: 1 }) },
      "@/lib/server/causeV5Operations": { serveLandedEdits: async () => { runs++; return edits; } },
      "@/lib/server/causeReceipts": { checkCauseReceipts: async () => causes } } })<{ GET(request: Request): Promise<Response> }>("@/app/api/cron/transaction-receipts/route");
    const response = await GET(new Request("https://salapi.app/api/cron/transaction-receipts", { headers: { authorization } }));
    return [response.status, await response.json()];
  };
  assert.deepEqual(await run({ ok: true, checked: 160, differ: 1 }), [200, { ok: true, sends: { checked: 2, changed: 1 }, orders: { checked: 1, changed: 0 }, causes: { checked: 160, differ: 1 }, edits: { checked: 1, served: 1 } }]);
  assert.equal((await run({ ok: false, checked: 0, differ: 0 }))[0], 503);
  assert.equal((await run({ ok: true, checked: 0, differ: 0 }, { ok: false, checked: 1, served: 0 }))[0], 503);
  // One line in the log, of counts only, when an edit was open or a job failed; a quiet run says nothing.
  const counts = (causes: number, checked: number, served: number) => `"sends":{"checked":2,"changed":1},"orders":{"checked":1,"changed":0},"causes":{"checked":${causes},"differ":${causes && 1}},"edits":{"checked":${checked},"served":${served}}}`;
  assert.deepEqual(lines.splice(0), [`[transaction-receipts] {"failed":[],${counts(160, 1, 1)}`, `[transaction-receipts] {"failed":["causes"],${counts(0, 1, 1)}`, `[transaction-receipts] {"failed":["edits"],${counts(0, 1, 0)}`]);
  assert.equal((await run({ ok: true, checked: 0, differ: 0 }, { ok: true, checked: 0, served: 0 }))[0], 200);
  assert.deepEqual(lines, []);
  runs = 0;
  for (const authorization of ["", "Bearer ", `Bearer ${"t".repeat(40)}`]) assert.equal((await run({ ok: true, checked: 0, differ: 0 }, undefined, authorization))[0], 401);
  assert.equal(runs, 0);
});

test("the migration adds one table that only our server reads and adds to, and carries its rollback as a comment", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261225180000_cause_receipt_checks.sql", import.meta.url), "utf8");
  const run = sql.replace(/--.*$/gm, "").replace(/\s+/g, " ").split(";").map(statement => statement.trim()).filter(Boolean), table = "public.cause_receipt_checks";
  assert.match(run[1], /^create table if not exists public\.cause_receipt_checks \(.+\)$/);
  // Every other statement, word for word: nothing existing is touched, no client has access, and nobody may change a check.
  assert.deepEqual(run.toSpliced(1, 1), ["begin", `alter table ${table} enable row level security`, `revoke all on ${table} from public, anon, authenticated, service_role`,
    `grant select, insert on ${table} to service_role`, `drop policy if exists "cause_receipt_checks_no_client_access" on ${table}`,
    `create policy "cause_receipt_checks_no_client_access" on ${table} as restrictive for all to anon, authenticated using (false) with check (false)`, "commit"]);
  assert.match(run[1], /transaction_hash text primary key/); assert.match(run[1], /result in \('matched', 'mismatch', 'not_successful'\)/);
  assert.doesNotMatch(run[1], /owner|wallet|amount|references|numeric|real|double|float/);
  assert.match(sql.slice(0, sql.indexOf("\nbegin;")), /-- Rollback \(down\)[^]*drop table if exists public\.cause_receipt_checks;/);
});
