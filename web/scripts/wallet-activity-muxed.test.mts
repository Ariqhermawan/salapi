import assert from "node:assert/strict";
import test from "node:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { normalizeWalletActivity } from "../lib/wallet-activity.ts";
import { decodeMuxedContractAddress, normalizeMuxedContractActivity } from "../lib/server/walletActivityMuxed.ts";

const sender = Keypair.random().publicKey();
const receiver = Keypair.random().publicKey();
const contractId = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";
const maxId = 18_446_744_073_709_551_615n;

function muxedAddress(contract: string, id: bigint): string {
  const bytes = new Uint8Array(40);
  bytes.set(StrKey.decodeContract(contract));
  new DataView(bytes.buffer).setBigUint64(32, id, false);
  return StrKey.encodeMuxedContract(bytes);
}

function activity(from: string, to: string, extras: Record<string, unknown> = {}) {
  return [{
    id: "4294967296", transaction_hash: "a".repeat(64), created_at: "2026-12-02T00:00:00Z",
    transaction_successful: true, type: "invoke_host_function",
    asset_balance_changes: [{ type: "transfer", from, to, amount: "1.25", asset_type: "native", ...extras }],
  }];
}

test("decodes W addresses into their C contract and full uint64 routing ID", () => {
  for (const id of [0n, 42n, maxId]) {
    const decoded = decodeMuxedContractAddress(muxedAddress(contractId, id));
    assert.deepEqual(decoded, { contractId, muxedId: id.toString() });
  }
  assert.equal(decodeMuxedContractAddress("not-a-W-address"), null);
});

test("keeps a W recipient's base contract and routing ID on an outgoing movement", () => {
  const id = maxId;
  const raw = normalizeMuxedContractActivity(activity(sender, muxedAddress(contractId, id)));
  const [item] = normalizeWalletActivity(raw, sender);
  assert.equal(item.counterparty, contractId);
  assert.equal(item.counterpartyMuxedId, id.toString());
  assert.equal(item.direction, "sent");
});

test("keeps a W sender's base contract and routing ID on an incoming movement", () => {
  const id = 42n;
  const raw = normalizeMuxedContractActivity(activity(muxedAddress(contractId, id), receiver));
  const [item] = normalizeWalletActivity(raw, receiver);
  assert.equal(item.counterparty, contractId);
  assert.equal(item.counterpartyMuxedId, id.toString());
  assert.equal(item.direction, "received");
});

test("uses the full W address ID when its numeric copy was rounded", () => {
  const destination = muxedAddress(contractId, maxId);
  const raw = normalizeMuxedContractActivity(activity(sender, destination, { to_muxed_id: Number(maxId) }));
  assert.equal(normalizeWalletActivity(raw, sender)[0].counterpartyMuxedId, maxId.toString());
  assert.throws(() => normalizeMuxedContractActivity(activity(sender, destination, {
    to_muxed_id: Number(maxId / 2n),
  })), /Mismatched muxed contract ID/);
});

test("does not label an account muxed ID as a contract routing ID", () => {
  const raw = normalizeMuxedContractActivity(activity(sender, receiver, { to_muxed_id: "42" }));
  const [item] = normalizeWalletActivity(raw, sender);
  assert.equal(item.counterparty, receiver);
  assert.equal(item.counterpartyMuxedId, undefined);
});

test("retains Horizon contract_muxed fields when Horizon already supplies the C address", () => {
  const raw = normalizeMuxedContractActivity(activity(sender, contractId, {
    contract_muxed: contractId,
    contract_muxed_id: "0007",
  }));
  const [item] = normalizeWalletActivity(raw, sender);
  assert.equal(item.counterparty, contractId);
  assert.equal(item.counterpartyMuxedId, "7");
});

test("rejects malformed W addresses and out-of-range IDs instead of dropping them", () => {
  assert.throws(() => normalizeMuxedContractActivity(activity(sender, `W${"A".repeat(55)}`)), /Invalid muxed contract address/);
  assert.throws(() => normalizeMuxedContractActivity(activity(sender, contractId, {
    contract_muxed: contractId,
    contract_muxed_id: (maxId + 1n).toString(),
  })), /Invalid muxed contract ID/);
});
