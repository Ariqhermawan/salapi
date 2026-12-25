// Sprint 2 D4 receipt verification (lib/transaction-receipt.ts), against two real Protocol 30 Testnet results frozen in
// transaction-receipts-testnet.golden.json (public third-party Circle USDC SAC transfers, read-only RPC; one plain, one
// fee-bumped). No network is touched here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Account, Address, FeeBumpTransaction, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  envelopeExpired, envelopeFeePayer, horizonTransaction, preparedInvocation, preparedMaxTime, receiptMoveAllowed, transferEvents, verifyConfirmedReceipt,
  type ConfirmedTransaction, type ReceiptExpectation,
} from "../lib/transaction-receipt.ts";

type RawCase = { source: string; to: string; amountUnits: string; preparedXdr: string; raw: {
  status: string; txHash: string; ledger: number; createdAt: string | number; applicationOrder: number; feeBump: boolean;
  envelopeXdr: string; resultXdr: string; events: { contractEventsXdr: string[][] };
} };
const golden = JSON.parse(readFileSync(new URL("./transaction-receipts-testnet.golden.json", import.meta.url), "utf8")) as
  { protocolVersion: number; usdcSac: string; plain: RawCase; feeBump: RawCase };
const USDC = golden.usdcSac;

function response(c: RawCase): ConfirmedTransaction {
  return {
    status: c.raw.status, txHash: c.raw.txHash, ledger: c.raw.ledger, createdAt: c.raw.createdAt,
    applicationOrder: c.raw.applicationOrder, feeBump: c.raw.feeBump,
    envelopeXdr: xdr.TransactionEnvelope.fromXdr(c.raw.envelopeXdr, "base64"),
    resultXdr: xdr.TransactionResult.fromXdr(c.raw.resultXdr, "base64"),
    events: { contractEventsXdr: c.raw.events.contractEventsXdr.map(group => group.map(event => xdr.ContractEvent.fromXdr(event, "base64"))) },
  } as unknown as ConfirmedTransaction;
}
function expectation(c: RawCase, change: Partial<ReceiptExpectation> = {}): ReceiptExpectation {
  return { hash: c.raw.txHash, source: c.source, preparedXdr: c.preparedXdr,
    credits: [{ token: USDC, to: c.to, amountUnits: c.amountUnits }], debits: [{ token: USDC, amountUnits: c.amountUnits }], ...change };
}

test("the frozen results are real Protocol 30 Testnet transfers, one plain and one fee-bumped", () => {
  assert.equal(golden.protocolVersion, 30);
  assert.equal(golden.plain.raw.feeBump, false);
  assert.equal(golden.feeBump.raw.feeBump, true);
});

test("a confirmed result that is the reviewed envelope and amounts becomes a receipt snapshot", () => {
  for (const c of [golden.plain, golden.feeBump]) {
    const check = verifyConfirmedReceipt(response(c), expectation(c));
    assert.ok(check.ok, JSON.stringify(check));
    const snapshot = check.snapshot;
    assert.equal(snapshot.network, "testnet");
    assert.equal(snapshot.hash, c.raw.txHash);
    assert.equal(snapshot.ledger, c.raw.ledger);
    assert.equal(snapshot.contractId, USDC);
    assert.equal(snapshot.method, "transfer");
    assert.match(snapshot.feeChargedStroops, /^[1-9]\d*$/);
    assert.deepEqual(snapshot.transfers.map(t => [t.token, t.from, t.to, t.amountUnits]), [[USDC, c.source, c.to, c.amountUnits]]);
    assert.equal(snapshot.transfers[0].id, `${c.raw.txHash}:0:0`);
    // The fee-bump's receipt names the participant-signed inner transaction too.
    if (c.raw.feeBump) assert.match(snapshot.innerHash ?? "", /^[a-f0-9]{64}$/);
    else assert.equal(snapshot.innerHash, null);
    assert.notEqual(snapshot.innerHash, snapshot.hash);
    // The fee is charged to the fee-bump's fee source (a sponsor), else to the wallet itself.
    const outer = TransactionBuilder.fromXDR(c.raw.envelopeXdr, Networks.TESTNET);
    if (c.raw.feeBump) {
      assert.ok(outer instanceof FeeBumpTransaction);
      assert.equal(snapshot.feePayer, outer.feeSource);
      assert.notEqual(snapshot.feePayer, c.source);
    } else assert.equal(snapshot.feePayer, c.source);
    assert.equal(envelopeFeePayer(response(c).envelopeXdr), snapshot.feePayer);
  }
  assert.equal(envelopeFeePayer(undefined), null);
  assert.equal(envelopeFeePayer({ toXdr: () => "not xdr" }), null);
});

test("Horizon's answer about the same transaction passes the same checks and gives the same receipt as RPC's", () => {
  const seen = JSON.parse(readFileSync(new URL("./transaction-receipts-horizon.golden.json", import.meta.url), "utf8"));
  for (const name of ["plain", "feeBump"] as const) {
    const c = golden[name], fromHorizon = verifyConfirmedReceipt(horizonTransaction(seen[name]), expectation(c));
    assert.ok(fromHorizon.ok, JSON.stringify(fromHorizon));
    assert.deepEqual(fromHorizon, verifyConfirmedReceipt(response(c), expectation(c)));
  }
  // The hash alone confirms nothing: the movements Horizon lists have to be the reviewed ones, and readable.
  const listed = (changes: unknown) => { const body = structuredClone(seen.plain); body._embedded.records[0].asset_balance_changes = changes; return verifyConfirmedReceipt(horizonTransaction(body), expectation(golden.plain)); };
  const [move] = seen.plain._embedded.records[0].asset_balance_changes;
  for (const [changes, reason] of [[[{ ...move, amount: "4.0000001" }], "amount_mismatch"], [[{ ...move, to: golden.feeBump.to }], "amount_mismatch"], [[move, move], "amount_mismatch"],
    [[{ ...move, asset_issuer: golden.plain.source }], "amount_mismatch"], [[{ ...move, type: "mint" }], "amount_mismatch"], [null, "amount_mismatch"],
    [[move, { ...move, asset_type: "native" }], "unexpected_transfer"], [undefined, "invalid_events"], [[{ ...move, amount: "4,0" }], "invalid_events"]] as const)
    assert.deepEqual(listed(changes), { ok: false, reason }, JSON.stringify(changes));
  for (const body of [null, {}, { _embedded: { records: [] } }, { _embedded: { records: [{ transaction: { successful: true, ledger: 1 } }] } }]) assert.equal(horizonTransaction(body), null);
});

test("unrelated or forged hashes are rejected", () => {
  const c = golden.plain;
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, { hash: golden.feeBump.raw.txHash })), { ok: false, reason: "hash_mismatch" });
  // RPC claiming our hash for another envelope: the envelope's own Testnet hash does not match.
  const swapped = { ...response(golden.feeBump), txHash: c.raw.txHash };
  assert.deepEqual(verifyConfirmedReceipt(swapped, expectation(c)), { ok: false, reason: "network_or_hash_mismatch" });
  assert.deepEqual(verifyConfirmedReceipt(null, expectation(c)), { ok: false, reason: "not_confirmed" });
  assert.deepEqual(verifyConfirmedReceipt({ ...response(c), status: "FAILED" }, expectation(c)), { ok: false, reason: "not_confirmed" });
});

test("a changed actor, action or amount is rejected", () => {
  const c = golden.plain;
  // Another wallet's review.
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, { source: golden.feeBump.source })), { ok: false, reason: "invalid_review" });
  // The same source and contract, but a reviewed amount one unit higher.
  const reviewed = new TransactionBuilder(new Account(c.source, "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract: USDC, function: "transfer", args: [
      new Address(c.source).toScVal(), new Address(c.to).toScVal(), nativeToScVal(BigInt(c.amountUnits) + 1n, { type: "i128" }),
    ] })).setTimeout(120).build();
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, { preparedXdr: reviewed.toXDR() })), { ok: false, reason: "action_mismatch" });
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, {
    credits: [{ token: USDC, to: c.to, amountUnits: (BigInt(c.amountUnits) - 1n).toString() }] })), { ok: false, reason: "amount_mismatch" });
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, {
    credits: [{ token: USDC, to: c.source, amountUnits: c.amountUnits }] })), { ok: false, reason: "amount_mismatch" });
  // Anything leaving the source that the review did not name.
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, { credits: [], debits: [] })), { ok: false, reason: "unexpected_transfer" });
  // The debit must be exact too.
  assert.deepEqual(verifyConfirmedReceipt(response(c), expectation(c, {
    debits: [{ token: USDC, amountUnits: (BigInt(c.amountUnits) * 2n).toString() }] })), { ok: false, reason: "amount_mismatch" });
});

test("identical transfer events keep distinct identities and both count in totals", () => {
  const c = golden.plain;
  const event = xdr.ContractEvent.fromXdr(c.raw.events.contractEventsXdr[0][0], "base64");
  const twice = transferEvents(c.raw.txHash, [[event, event]]);
  assert.ok(twice);
  assert.deepEqual(twice.map(t => t.id), [`${c.raw.txHash}:0:0`, `${c.raw.txHash}:0:1`]);
  assert.equal(new Set(twice.map(t => t.id)).size, 2);
  // A duplicated event doubles what moved, so the reviewed single amount no longer matches.
  const doubled = { ...response(c), events: { contractEventsXdr: [[event, event]] } };
  assert.deepEqual(verifyConfirmedReceipt(doubled, expectation(c)), { ok: false, reason: "amount_mismatch" });
  assert.equal(transferEvents("not-a-hash", [[event]]), null);
});

test("an envelope expires only when RPC cannot find it, a closed ledger is past its upper time bound and RPC still holds that history", () => {
  const gone = { rpcStatus: "NOT_FOUND", maxTime: 1_800_000_000, latestLedgerCloseTime: 1_800_000_001, oldestLedgerCloseTime: 1_800_000_000 - 3_600 };
  assert.equal(envelopeExpired(gone), true);
  for (const doubt of [{ latestLedgerCloseTime: gone.maxTime }, { latestLedgerCloseTime: gone.maxTime - 1 }, { latestLedgerCloseTime: null }, { maxTime: 0 },
    { rpcStatus: "SUCCESS" }, { rpcStatus: "UNREACHABLE" },
    // RPC forgets a payment after about seven days: its "not found" then says nothing, also for one that succeeded.
    { oldestLedgerCloseTime: gone.maxTime + 1 }, { oldestLedgerCloseTime: gone.maxTime - 3_599 }, { oldestLedgerCloseTime: null }, { oldestLedgerCloseTime: NaN }, { oldestLedgerCloseTime: 0 }])
    assert.equal(envelopeExpired({ ...gone, ...doubt }), false, JSON.stringify(doubt));
});

test("the reviewed call and time bound are read from the saved prepared envelope", () => {
  const source = Keypair.random().publicKey();
  const tx = new TransactionBuilder(new Account(source, "7"), { fee: "100", networkPassphrase: Networks.TESTNET, timebounds: { minTime: 0, maxTime: 1_900_000_000 } })
    .addOperation(Operation.invokeContractFunction({ contract: USDC, function: "transfer", args: [] })).build();
  assert.equal(preparedMaxTime(tx.toXDR()), 1_900_000_000);
  assert.deepEqual(preparedInvocation(tx.toXDR(), source), { contractId: USDC, method: "transfer", args: [] });
  assert.equal(preparedInvocation(tx.toXDR(), Keypair.random().publicKey()), null);
  assert.equal(preparedInvocation("not xdr", source), null);
  assert.equal(preparedMaxTime("not xdr"), null);
});

test("confirmed, failed and expired receipts are final; review only moves to cancel or submit", () => {
  for (const final of ["confirmed", "failed", "expired", "cancelled"] as const)
    for (const to of ["pending", "confirmed", "failed", "expired", "submitting"] as const) assert.equal(receiptMoveAllowed(final, to), false, `${final}->${to}`);
  assert.equal(receiptMoveAllowed("submitting", "pending"), true);
  assert.equal(receiptMoveAllowed("pending", "confirmed"), true);
  assert.equal(receiptMoveAllowed("pending", "expired"), true);
  assert.equal(receiptMoveAllowed("review", "confirmed"), false);
  assert.equal(receiptMoveAllowed("review", "submitting"), true);
});
