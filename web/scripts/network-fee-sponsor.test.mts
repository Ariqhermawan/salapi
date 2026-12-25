import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as sdk from "@stellar/stellar-sdk";
import { Address, Asset, FeeBumpTransaction, Keypair, Networks, Transaction, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import * as money from "../lib/money.ts";
import { moneyMessage } from "../lib/i18n/revamp-money.ts";
import { walletMessage } from "../lib/i18n/wallet-parity.ts";
import { causeOrganizerText } from "../lib/i18n/cause-organizer.ts";
import { balanceMessage } from "../lib/i18n/insufficient-balance.ts";
import { actionErrorRow } from "../lib/action-errors.ts";
import { appRequire } from "./app-require.ts";

// Network fee sponsorship (docs/usdc-migration/FEE-SPONSORSHIP.md). Isolated fixtures only: no request leaves the
// process, no key below is real, and nothing is ever submitted to a network.

const user = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 71));
const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 72));
const sponsor = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 73));
const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 74));
const tokenId = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const USDC = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
const ON = { NETWORK_FEE_SPONSOR_MODE: "on", NETWORK_FEE_SPONSOR_SECRET: sponsor.secret() };

const hex = (transaction: Transaction | FeeBumpTransaction) => Buffer.from(transaction.hash()).toString("hex");

type Envelope = { walletAddress: string; sponsorPublic: string; outerHash: string; innerHash: string; feeStroops: bigint; newReserves: number; kind: string };
type Policy = { ok: true } | { ok: false; reason: "daily_limit" | "sponsor_low" | "unavailable" };
type Result = { ok: boolean; pending?: boolean; hash?: string; innerHash?: string; error?: string };
type Passkey = { account: string; signer: string; signature: string };
type Expected = { source: string; contractId: string; method: string; args: xdr.ScVal[]; feeStroops: string };
type Api = {
  networkFeeSponsor(env?: Record<string, string | undefined>): { state: string; publicKey?: string; maxFeeStroops?: bigint };
  networkFeeSponsored(env?: Record<string, string | undefined>): boolean;
  prepareContractCallAs(source: string, contractId: string, method: string, args: xdr.ScVal[]): Promise<{ transactionXdr: string; feeStroops: string }>;
  preparedContractCallHashAs(secret: string | Passkey, transactionXdr: string, expected: Expected): string;
  submitPreparedContractCallAs(secret: string | Passkey, transactionXdr: string, expected: Expected): Promise<Result>;
  verifiesPreparedTransaction(transactionXdr: string, signer: string, signature: string): boolean;
  addPasskeySignerAs(secret: string, signer: string): Promise<Result>;
  prepareMasterKeyOff(wallet: string): Promise<{ ok: true; transactionXdr: string } | { ok: false; error: string }>;
  submitMasterKeyOff(transactionXdr: string, signing: Passkey): Promise<Result>;
  setupUsdcTrustlineAs(secret: string, source: string): Promise<Result>;
  submitSignedPayment(signed: Transaction): Promise<Result>;
  signedPaymentHash(signed: Transaction): string;
  createSponsoredAccountAs(secret: string): Promise<string>;
  submittedTransactionStatus(hash: string, maxTime?: number): Promise<Result>;
  invokeAs(secret: string, contractId: string, method: string, args: xdr.ScVal[], options?: unknown, fee?: { sourcePays: true }): Promise<Result>;
  prewarmSubmission(): void;
  NETWORK_FEE_SPONSOR_UNAVAILABLE: string; NETWORK_FEE_SPONSOR_DAILY_LIMIT: string; NETWORK_FEE_SPONSOR_FEE_CAP: string;
};

/** The real stellar.ts: a fake RPC that records what would have been sent, and a fake policy module. */
function setup(env: Record<string, string> = {}, options: { policy?: Policy; authorize?: (envelope: Envelope) => Promise<Policy>; status?: Record<string, string>; outerFor?: Record<string, string>; resourceFee?: bigint; /** Testnet's RPC: it finds a fee-bump by the hash inside it too, and repeats the hash it was asked for. */ knowsInner?: "SUCCESS" | "FAILED" } = {}) {
  const sent: Array<Transaction | FeeBumpTransaction> = [];
  const envelopes: Envelope[] = [];
  const policyLoads: string[] = [];
  const statusReads: string[] = [];
  const warms: string[] = [];
  let networkReads = 0;
  class Server {
    async getNetwork() { networkReads++; return { passphrase: Networks.TESTNET }; }
    async getAccount(address: string) { return new sdk.Account(address, "100"); }
    async prepareTransaction(transaction: Transaction) {
      if (options.resourceFee === undefined) return transaction;
      return TransactionBuilder.cloneFrom(transaction, { sorobanData: new sdk.SorobanDataBuilder().setResourceFee(options.resourceFee).build() }).build();
    }
    async sendTransaction(transaction: Transaction | FeeBumpTransaction) { sent.push(transaction); return { status: "PENDING" }; }
    async getTransaction(hash: string) {
      statusReads.push(hash);
      const bump = options.knowsInner && sent.find(tx => tx instanceof FeeBumpTransaction && hex(tx.innerTransaction) === hash);
      if (bump) return { status: options.knowsInner, returnValue: null, txHash: hash, feeBump: true, envelopeXdr: bump.toXDR() };
      const status = options.status?.[hash] ?? (sent.some(tx => hex(tx) === hash) ? "SUCCESS" : "NOT_FOUND");
      return { status, returnValue: null, latestLedgerCloseTime: 1_800_000_000 };
    }
  }
  const policyModule = {
    authorizeSponsoredEnvelope: async (envelope: Envelope) => { envelopes.push(envelope); return options.authorize?.(envelope) ?? options.policy ?? { ok: true }; },
    feeBumpHashForInner: async (hash: string) => options.outerFor?.[hash] ?? null,
    warmSponsorBalance: (sponsorPublic: string) => { warms.push(sponsorPublic); },
    warmBaseReserve: () => { warms.push("base reserve"); },
  };
  const api = appRequire({ stubs: {
    "@stellar/stellar-sdk": { rpc: { ...sdk.rpc, Server } },
    get "@/lib/server/networkFeeSponsor"() { policyLoads.push("loaded"); return policyModule; },
  }, globals: { process: { env: { STELLAR_RPC_URL: "https://isolated.invalid", ...env } }, setTimeout: (fn: () => void) => { fn(); return 1; },
    fetch: () => { throw new Error("No network in network fee sponsorship tests"); } } })<Api>("@/lib/server/stellar");
  return { api, sent, envelopes, policyLoads, statusReads, warms, networkReads: () => networkReads };
}

const transferArgs = () => [new Address(user.publicKey()).toScVal(), new Address(recipient.publicKey()).toScVal(),
  nativeToScVal(2_000_000n, { type: "i128" })];

async function prepared(api: Api) {
  const args = transferArgs();
  const intent = await api.prepareContractCallAs(user.publicKey(), tokenId, "transfer", args);
  const expected = { source: user.publicKey(), contractId: tokenId, method: "transfer", args, feeStroops: intent.feeStroops };
  const inner = TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET) as Transaction;
  inner.sign(user);
  return { intent, expected, innerHash: hex(inner) };
}

test("the switch: unset or anything but `on` is off; on needs a valid sponsor key, Production only, and a sane fee cap", () => {
  const { api } = setup();
  for (const mode of [undefined, "", "off", "ON-ish", "true", "1"]) assert.equal(api.networkFeeSponsor({ NETWORK_FEE_SPONSOR_MODE: mode }).state, "off");
  assert.equal(api.networkFeeSponsored({}), false);
  const on = api.networkFeeSponsor({ ...ON, NETWORK_FEE_SPONSOR_MODE: " On " });
  assert.equal(on.state, "on"); assert.equal(on.publicKey, sponsor.publicKey()); assert.equal(on.maxFeeStroops, 2_500_000n, "0.25 XLM, owner decision 8 Dec 2026");
  assert.equal(api.networkFeeSponsor({ ...ON, VERCEL_ENV: "production" }).state, "on");
  assert.equal(api.networkFeeSponsor({ ...ON, NETWORK_FEE_SPONSOR_PUBLIC: sponsor.publicKey() }).state, "on");
  // Every misconfiguration is "unavailable": writes refuse, they are never charged to the user instead.
  for (const env of [{ ...ON, VERCEL_ENV: "preview" }, { ...ON, VERCEL_ENV: "development" }, { NETWORK_FEE_SPONSOR_MODE: "on" },
    { ...ON, NETWORK_FEE_SPONSOR_SECRET: "S-not-a-secret" }, { ...ON, NETWORK_FEE_SPONSOR_PUBLIC: other.publicKey() }])
    assert.equal(api.networkFeeSponsor(env).state, "unavailable");
  assert.equal(api.networkFeeSponsored({ ...ON, VERCEL_ENV: "preview" }), true, "the fee is never the user's while the switch is on");
  assert.equal(api.networkFeeSponsor({ ...ON, NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS: "250000" }).maxFeeStroops, 250_000n);
  assert.equal(api.networkFeeSponsor({ ...ON, NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS: "1000000000" }).maxFeeStroops, 1_000_000_000n, "100 XLM, the most the sponsorship record holds");
  for (const cap of ["0", "-5", "1.5", "1000000001", "abc"])
    assert.equal(api.networkFeeSponsor({ ...ON, NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS: cap }).maxFeeStroops, 2_500_000n);
});

test("off: the user's own transaction is submitted exactly as before, and the policy module is never loaded", async () => {
  const { api, sent, envelopes, policyLoads } = setup();
  const { intent, expected, innerHash } = await prepared(api);
  assert.equal(api.preparedContractCallHashAs(user.secret(), intent.transactionXdr, expected), innerHash);
  const result = await api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
  assert.equal(result.ok, true); assert.equal(result.hash, innerHash); assert.equal(result.innerHash, undefined);
  assert.equal(sent.length, 1); assert.ok(sent[0] instanceof Transaction, "a plain transaction, no fee-bump");
  assert.equal(sent[0].fee, intent.feeStroops);
  assert.equal(envelopes.length, 0); assert.deepEqual(policyLoads, []);
  assert.equal((await api.createSponsoredAccountAs(user.secret())), "refused", "no sponsored account without the switch");
  assert.equal(sent.length, 1);
});

test("on: the user signs the inner transaction, the sponsor's fee-bump pays, and the saved hash is the submitted one", async () => {
  const { api, sent, envelopes } = setup(ON);
  const { intent, expected, innerHash } = await prepared(api);
  const savedHash = api.preparedContractCallHashAs(user.secret(), intent.transactionXdr, expected);
  assert.notEqual(savedHash, innerHash, "the network knows a sponsored write by its fee-bump's hash");
  assert.equal(envelopes.length, 0, "computing the hash records nothing and signs nothing for the sponsor");
  const result = await api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
  assert.equal(result.ok, true); assert.equal(result.hash, savedHash); assert.equal(result.innerHash, innerHash);
  assert.equal(sent.length, 1);
  const bump = sent[0] as FeeBumpTransaction;
  assert.ok(bump instanceof FeeBumpTransaction);
  assert.equal(bump.feeSource, sponsor.publicKey());
  assert.equal(BigInt(bump.fee), BigInt(intent.feeStroops) + 100n, "inner fee plus one base fee for the bump, nothing more");
  assert.equal(hex(bump.innerTransaction), innerHash);
  assert.equal(bump.innerTransaction.source, user.publicKey(), "the user stays the source: sequence, auth and attribution");
  assert.ok(user.verify(bump.innerTransaction.hash(), bump.innerTransaction.signatures[0].signature as unknown as Buffer));
  assert.equal(bump.signatures.length, 1);
  assert.ok(sponsor.verify(bump.hash(), bump.signatures[0].signature as unknown as Buffer));
  // Recorded before submission, with both hashes, against the user's wallet.
  assert.deepEqual(envelopes, [{ walletAddress: user.publicKey(), sponsorPublic: sponsor.publicKey(), outerHash: savedHash,
    innerHash, feeStroops: BigInt(bump.fee), newReserves: 0, kind: "fee_bump" }]);
});

test("a payment to an exchange reaches the network as one classic payment with its memo, inside the sponsor's fee-bump too", async () => {
  // Binance credits only a classic payment with a memo in that same transaction, never a contract transfer.
  for (const env of [{}, ON]) {
    const { api, sent } = setup(env);
    const payment = new TransactionBuilder(new sdk.Account(user.publicKey(), "41"), { fee: sdk.BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(sdk.Operation.payment({ destination: recipient.publicKey(), asset: new Asset(USDC.code, USDC.issuer), amount: "15.0000000" }))
      .addMemo(sdk.Memo.id("123456789")).setTimeout(60).build();
    payment.sign(user);
    const savedHash = api.signedPaymentHash(payment);
    const result = await api.submitSignedPayment(payment);
    assert.deepEqual([result.ok, result.hash], [true, savedHash]);
    // Read back from the bytes the network gets, not from the object that was built.
    const received = TransactionBuilder.fromXDR(sent[0].toXDR(), Networks.TESTNET);
    const inner = received instanceof FeeBumpTransaction ? received.innerTransaction : received;
    assert.equal(received instanceof FeeBumpTransaction, env === ON);
    assert.deepEqual([inner.memo.type, inner.memo.value], ["id", "123456789"]);
    assert.deepEqual(inner.operations.map(operation => operation.type), ["payment"]);
  }
});

test("passkey wallet: the owner's Turnkey key (a signer of the same G account) signs the hash; the server only checks it", async () => {
  // Turnkey signs the inner transaction's hash with the owner's key K (docs/noncustodial-wallet/DESIGN.md §3); a
  // Keypair stands in for it here. The account stays G: K is its signer with weight, the server key's weight is 0.
  const turnkey = Keypair.random();
  const { api, sent, envelopes } = setup(ON);
  const { intent, expected, innerHash } = await prepared(api);
  const inner = TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET) as Transaction;
  const signature = Buffer.from(turnkey.sign(inner.hash())).toString("base64");
  assert.equal(api.verifiesPreparedTransaction(intent.transactionXdr, turnkey.publicKey(), signature), true);
  assert.equal(api.verifiesPreparedTransaction(intent.transactionXdr, other.publicKey(), signature), false, "another key's claim");
  assert.equal(api.verifiesPreparedTransaction(intent.transactionXdr, turnkey.publicKey(), Buffer.from(user.sign(inner.hash())).toString("base64")), false);
  assert.equal(api.verifiesPreparedTransaction("not xdr", turnkey.publicKey(), signature), false);
  const passkey = { account: user.publicKey(), signer: turnkey.publicKey(), signature };
  const savedHash = api.preparedContractCallHashAs(passkey, intent.transactionXdr, expected);
  const result = await api.submitPreparedContractCallAs(passkey, intent.transactionXdr, expected);
  assert.equal(result.ok, true); assert.equal(result.hash, savedHash); assert.equal(result.innerHash, innerHash);
  const bump = sent[0] as FeeBumpTransaction;
  assert.equal(bump.innerTransaction.source, user.publicKey(), "the address does not change");
  assert.equal(bump.innerTransaction.signatures.length, 1);
  const only = bump.innerTransaction.signatures[0];
  assert.ok(turnkey.verify(bump.innerTransaction.hash(), only.signature as unknown as Buffer), "signed by K, not by any server key");
  assert.ok(!user.verify(bump.innerTransaction.hash(), only.signature as unknown as Buffer));
  assert.equal(envelopes.length, 1, "sponsored like any other write");
});

test("passkey wallet: a signature that is not K's over this transaction, or for another account, sends nothing", async () => {
  const turnkey = Keypair.random();
  const { api, sent, envelopes } = setup(ON);
  const { intent, expected } = await prepared(api);
  const inner = TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET) as Transaction;
  const good = Buffer.from(turnkey.sign(inner.hash())).toString("base64");
  const cases: Passkey[] = [
    { account: user.publicKey(), signer: turnkey.publicKey(), signature: Buffer.from(turnkey.sign(Buffer.alloc(32, 7))).toString("base64") },
    { account: user.publicKey(), signer: other.publicKey(), signature: good },
    { account: user.publicKey(), signer: user.publicKey(), signature: Buffer.from(user.sign(inner.hash())).toString("base64") },
    { account: other.publicKey(), signer: turnkey.publicKey(), signature: good },
  ];
  for (const passkey of cases) {
    const result = await api.submitPreparedContractCallAs(passkey, intent.transactionXdr, expected);
    assert.equal(result.ok, false);
    assert.throws(() => api.preparedContractCallHashAs(passkey, intent.transactionXdr, expected));
  }
  assert.equal(sent.length, 0); assert.equal(envelopes.length, 0);
});

test("on: a refusal (daily limit, sponsor floor, policy outage) sends nothing and never falls back to the user's fee", async () => {
  for (const [reason, message] of [["daily_limit", "NETWORK_FEE_SPONSOR_DAILY_LIMIT"], ["sponsor_low", "NETWORK_FEE_SPONSOR_UNAVAILABLE"],
    ["unavailable", "NETWORK_FEE_SPONSOR_UNAVAILABLE"]] as const) {
    const { api, sent, envelopes } = setup(ON, { policy: { ok: false, reason } });
    const { intent, expected } = await prepared(api);
    const result = await api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
    assert.equal(result.ok, false); assert.notEqual(result.pending, true); assert.equal(result.error, api[message]);
    assert.equal(envelopes.length, 1); assert.equal(sent.length, 0);
  }
});

test("on: a fee above the cap is refused before anything is recorded; an unusable sponsor refuses hash and submit", async () => {
  const capped = setup({ ...ON, NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS: "150" });
  const one = await prepared(capped.api);
  assert.throws(() => capped.api.preparedContractCallHashAs(user.secret(), one.intent.transactionXdr, one.expected), /higher than Salapi covers/);
  const refused = await capped.api.submitPreparedContractCallAs(user.secret(), one.intent.transactionXdr, one.expected);
  assert.equal(refused.ok, false); assert.equal(refused.error, capped.api.NETWORK_FEE_SPONSOR_FEE_CAP);
  // The same write always costs the same fee: the copy says nothing was sent and never suggests retrying.
  assert.match(refused.error!, /Nothing was sent\.$/); assert.doesNotMatch(refused.error!, /try again|right now/i);
  assert.equal(capped.envelopes.length, 0); assert.equal(capped.sent.length, 0);

  const preview = setup({ ...ON, VERCEL_ENV: "preview" });
  const two = await prepared(preview.api);
  assert.throws(() => preview.api.preparedContractCallHashAs(user.secret(), two.intent.transactionXdr, two.expected), /can't cover the network fee/);
  const blocked = await preview.api.submitPreparedContractCallAs(user.secret(), two.intent.transactionXdr, two.expected);
  assert.equal(blocked.ok, false); assert.equal(blocked.error, preview.api.NETWORK_FEE_SPONSOR_UNAVAILABLE);
  assert.equal(preview.sent.length, 0); assert.deepEqual(preview.policyLoads, []);
  const trust = await preview.api.setupUsdcTrustlineAs(user.secret(), user.publicKey());
  assert.equal(trust.ok, false); assert.equal(preview.sent.length, 0);
});

test("on: the default cap is 0.25 XLM of outer fee: a write at exactly the cap is sponsored, one stroop more is refused", async () => {
  // Outer fee = 2 × BASE_FEE + the Soroban resource fee. Testnet, 7 days to 8 Dec 2026: Cause v3 USDC create peaked at
  // 0.082 XLM, 82% of the old 0.1 XLM default; only archived XLM v2 writes cost more.
  for (const [resourceFee, sponsored] of [[2_499_800n, true], [2_499_801n, false]] as const) {
    const run = setup(ON, { resourceFee });
    const { intent, expected } = await prepared(run.api);
    const result = await run.api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
    assert.equal(result.ok, sponsored, `resource fee ${resourceFee}`); assert.equal(run.sent.length, sponsored ? 1 : 0);
    if (sponsored) assert.equal((run.sent[0] as FeeBumpTransaction).fee, "2500000");
    else assert.equal(result.error, run.api.NETWORK_FEE_SPONSOR_FEE_CAP);
  }
});

test("on: Enable USDC is a sponsored-reserve sandwich inside the fee-bump, co-signed only in its exact shape", async () => {
  const { api, sent, envelopes } = setup(ON);
  const result = await api.setupUsdcTrustlineAs(user.secret(), user.publicKey());
  assert.equal(result.ok, true);
  const bump = sent[0] as FeeBumpTransaction;
  assert.ok(bump instanceof FeeBumpTransaction); assert.equal(bump.feeSource, sponsor.publicKey());
  const inner = bump.innerTransaction;
  assert.equal(inner.source, user.publicKey());
  assert.deepEqual(inner.operations.map(operation => operation.type), ["beginSponsoringFutureReserves", "changeTrust", "endSponsoringFutureReserves"]);
  const [begin, trust, end] = inner.operations as [sdk.Operation.BeginSponsoringFutureReserves, sdk.Operation.ChangeTrust, sdk.Operation.EndSponsoringFutureReserves];
  assert.equal(begin.source, sponsor.publicKey()); assert.equal(begin.sponsoredId, user.publicKey());
  assert.ok(trust.line instanceof Asset); assert.equal((trust.line as Asset).code, "USDC"); assert.equal((trust.line as Asset).issuer, USDC.issuer);
  assert.equal(trust.source, undefined); assert.equal(end.source, undefined);
  assert.equal(inner.signatures.length, 2, "the user (sequence, changeTrust) and the sponsor (begin)");
  assert.deepEqual(envelopes.map(envelope => [envelope.kind, envelope.newReserves, envelope.walletAddress]), [["trustline", 1, user.publicKey()]]);
  assert.equal(result.hash, hex(bump)); assert.equal(result.innerHash, hex(inner));
});

test("on: a new wallet is created by the sponsor with sponsored reserves and no XLM (no Friendbot on Mainnet)", async () => {
  const { api, sent, envelopes } = setup(ON);
  assert.equal(await api.createSponsoredAccountAs(user.secret()), "accepted");
  const transaction = sent[0] as Transaction;
  assert.ok(transaction instanceof Transaction);
  assert.equal(transaction.source, sponsor.publicKey(), "the sponsor is the source and pays the fee");
  assert.deepEqual(transaction.operations.map(operation => operation.type), ["beginSponsoringFutureReserves", "createAccount", "endSponsoringFutureReserves"]);
  const [begin, create, end] = transaction.operations as [sdk.Operation.BeginSponsoringFutureReserves, sdk.Operation.CreateAccount, sdk.Operation.EndSponsoringFutureReserves];
  assert.equal(begin.sponsoredId, user.publicKey()); assert.equal(create.destination, user.publicKey());
  assert.equal(create.startingBalance, "0.0000000"); assert.equal(end.source, user.publicKey());
  assert.equal(transaction.signatures.length, 2);
  assert.deepEqual(envelopes.map(envelope => [envelope.kind, envelope.newReserves, envelope.outerHash === envelope.innerHash]), [["account", 2, true]]);
  // A refusal creates nothing.
  const refused = setup(ON, { policy: { ok: false, reason: "sponsor_low" } });
  assert.equal(await refused.api.createSponsoredAccountAs(user.secret()), "refused"); assert.equal(refused.sent.length, 0);
  // The sponsor never sponsors itself.
  const self = setup(ON);
  assert.equal(await self.api.createSponsoredAccountAs(sponsor.secret()), "refused"); assert.equal(self.sent.length, 0);
});

test("reconcile: an inner hash is found through its fee-bump; nothing is ever resubmitted; off reads RPC only", async () => {
  const outer = "b".repeat(64), inner = "a".repeat(64);
  const on = setup(ON, { status: { [outer]: "SUCCESS", [inner]: "NOT_FOUND" }, outerFor: { [inner]: outer } });
  const found = await on.api.submittedTransactionStatus(inner);
  assert.equal(found.ok, true); assert.equal(found.hash, outer); assert.equal(found.innerHash, inner);
  assert.deepEqual(on.statusReads, [inner, outer]); assert.equal(on.sent.length, 0);
  // Past its last valid second while Horizon cannot settle it (its requests fail here): still found through its fee-bump.
  const late = await on.api.submittedTransactionStatus(inner, 1_799_999_999);
  assert.deepEqual([late.ok, late.hash, late.innerHash], [true, outer, inner]);
  const unknown = setup(ON, { status: { [inner]: "NOT_FOUND" } });
  const pending = await unknown.api.submittedTransactionStatus(inner);
  assert.equal(pending.ok, false); assert.equal(pending.pending, true); assert.equal(pending.hash, inner, "still unknown: never a second submission");
  assert.equal(unknown.sent.length, 0);
  const off = setup({}, { status: { [inner]: "NOT_FOUND" }, outerFor: { [inner]: outer } });
  assert.equal((await off.api.submittedTransactionStatus(inner)).pending, true);
  assert.deepEqual(off.statusReads, [inner]); assert.deepEqual(off.policyLoads, []);
});

test("reconcile: an RPC that knows the hash inside a fee-bump still gives the payment's own hash, which Activity lists it by", async () => {
  for (const knowsInner of ["SUCCESS", "FAILED"] as const) {
    const { api, sent } = setup(ON, { knowsInner }), { intent, expected, innerHash } = await prepared(api);
    assert.equal((await api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected)).ok, true);
    const found = await api.submittedTransactionStatus(innerHash);
    assert.deepEqual([found.ok, found.hash, found.innerHash, sent.length], [knowsInner === "SUCCESS", hex(sent[0]), innerHash, 1]);
  }
});

test("invokeAs is sponsored while on, except for a server-held account that pays its own fee (the Cause attestor)", async () => {
  const sponsored = setup(ON);
  const result = await sponsored.api.invokeAs(user.secret(), tokenId, "transfer", transferArgs());
  assert.equal(result.ok, true); assert.ok(sponsored.sent[0] instanceof FeeBumpTransaction);
  const own = setup(ON);
  const attestor = await own.api.invokeAs(user.secret(), tokenId, "transfer", transferArgs(), undefined, { sourcePays: true });
  assert.equal(attestor.ok, true); assert.ok(own.sent[0] instanceof Transaction); assert.equal(own.envelopes.length, 0);
});

// ── The policy module (lib/server/networkFeeSponsor.ts) ──────────────────────

type PolicyApi = {
  sponsorPolicy(env?: Record<string, string | undefined>): { dailyLimit: number; minXlmStroops: bigint };
  authorizeSponsoredEnvelope(envelope: Envelope, policy?: { dailyLimit: number; minXlmStroops: bigint }, now?: () => number): Promise<Policy>;
  feeBumpHashForInner(hash: string): Promise<string | null>;
  warmSponsorBalance(sponsorPublic: string, now?: () => number): void;
};
/** The sponsor's account entry as getLedgerEntries answers it. */
const accountEntryXdr = (account: Keypair, native: string, numSponsoring: number, sellingStroops = 0n) => xdr.LedgerEntryData.fromXdrObject({
  type: 0, account: { accountId: { type: 0, ed25519: account.rawPublicKey() }, balance: money.nativeBalanceToStroops(native)!, seqNum: 1n,
    numSubEntries: 0, inflationDest: null, flags: 0, homeDomain: "", thresholds: new Uint8Array([1, 0, 0, 0]), signers: [],
    ext: { v: 1, v1: { liabilities: { buying: 0n, selling: sellingStroops },
      ext: { v: 2, v2: { numSponsored: 0, numSponsoring, signerSponsoringIDs: [], ext: { v: 0 } } } } } },
} as never).toXDR("base64");
function policySetup(options: { native?: string; numSponsoring?: number; sellingStroops?: bigint; entryOf?: Keypair; baseReserve?: number; rpc?: { data?: unknown; error?: unknown }; offered?: { data?: unknown; error?: unknown }; readsDown?: boolean; record?: unknown;
  /** How many of the first asks get no answer; the reservation's first one is recorded all the same. */ silent?: Partial<Record<"getLedgerEntries" | "ledgers" | "offered" | "reserve", number>> } = {}) {
  const silent = { ...options.silent }, recorded = new Set<unknown>(), logs: string[] = [], notes: string[] = [];
  const noAnswer = (what: keyof typeof silent) => { const left = silent[what] ?? 0; silent[what] = left - 1; return left > 0; };
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const offeredReads: unknown[][] = [];
  const requests: string[] = [];
  const api = appRequire({ globals: { process: { env: {} }, console: { ...console, error: (...parts: unknown[]) => { logs.push(parts.join(" ")); } },
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      // An RPC read is named by its method (its URL is the RPC's own), a Horizon read by its URL.
      const method = init?.method === "POST" ? JSON.parse(init.body ?? "{}").method as string : null;
      requests.push(method ? `rpc:${method}` : url);
      if (options.readsDown) return { ok: false, status: 503, json: async () => ({}) };
      if (noAnswer(method === "getLedgerEntries" ? method : "ledgers")) throw new Error("The operation was aborted due to timeout");
      // The balance as it is when the read starts (a warmed read is started before the check uses it).
      const native = options.native ?? "1000.0000000";
      if (method === "getLedgerEntries") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: { latestLedger: 100,
        entries: [{ key: "", xdr: accountEntryXdr(options.entryOf ?? sponsor, native, options.numSponsoring ?? 0, options.sellingStroops), lastModifiedLedgerSeq: 99 }] } }) };
      if (url.includes("/transactions/")) return { ok: true, json: async () => options.record ?? {} };
      if (url.endsWith("/ledgers?order=desc&limit=1"))
        return { ok: true, json: async () => ({ _embedded: { records: [{ base_reserve_in_stroops: options.baseReserve ?? 5_000_000 }] } }) };
      throw new Error(`Unexpected read: ${url}`);
    },
  }, stubs: {
      "@/lib/server/actionErrors": { noteActionFailure: (action: string, why: string) => { notes.push(`${action}: ${why}`); } },
      // Every ask has a deadline: without abortSignal there is no answer here.
      "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ rpc: (fn: string, args: Record<string, unknown>) => ({ abortSignal: async (signal: unknown) => {
        assert.ok(signal instanceof AbortSignal);
        rpcCalls.push({ name: fn, args });
        const known = recorded.has(args.p_outer_hash) ? "existing" : "reserved";
        if (!options.rpc) recorded.add(args.p_outer_hash);
        if (noAnswer("reserve")) return { data: null, error: { message: "upstream request timeout" } };
        return { data: options.rpc?.data ?? known, error: options.rpc?.error ?? null };
      } }), from(table: string) {
        const step = (call: string) => (...args: unknown[]) => {
          offeredReads.push([call, ...args]);
          return call === "limit" ? { abortSignal: async (signal: unknown) => {
            assert.ok(signal instanceof AbortSignal);
            return noAnswer("offered") ? { data: null, error: { message: "Bad Gateway" } } : { data: options.offered?.data ?? [], error: options.offered?.error ?? null };
          } } : query;
        };
        const query = { select: step("select"), eq: step("eq"), neq: step("neq"), gt: step("gt"), limit: step("limit") };
        offeredReads.push(["from", table]);
        return query;
      } }) },
  } })<PolicyApi>("@/lib/server/networkFeeSponsor");
  return { api, rpcCalls, requests, offeredReads, recorded, logs, notes,
    asked: () => ({ getLedgerEntries: requests.filter(read => read === "rpc:getLedgerEntries").length, ledgers: requests.filter(read => read.includes("/ledgers")).length,
      offered: offeredReads.filter(([call]) => call === "from").length, reserve: rpcCalls.length }) };
}
const envelope = (extra: Partial<Envelope> = {}): Envelope => ({ walletAddress: user.publicKey(), sponsorPublic: sponsor.publicKey(),
  outerHash: "c".repeat(64), innerHash: "d".repeat(64), feeStroops: 200n, newReserves: 0, kind: "fee_bump", ...extra });

test("policy: defaults and bounds for the daily limit and the sponsor floor", () => {
  const { api } = policySetup();
  assert.deepEqual(api.sponsorPolicy({}), { dailyLimit: 50, minXlmStroops: 1_000_000_000n });
  assert.deepEqual(api.sponsorPolicy({ NETWORK_FEE_SPONSOR_DAILY_LIMIT: "5", NETWORK_FEE_SPONSOR_MIN_XLM: "20" }), { dailyLimit: 5, minXlmStroops: 200_000_000n });
  for (const limit of ["0", "-1", "10001", "2.5", "x"]) assert.equal(api.sponsorPolicy({ NETWORK_FEE_SPONSOR_DAILY_LIMIT: limit }).dailyLimit, 50);
  for (const floor of ["-1", "1.5", "x"]) assert.equal(api.sponsorPolicy({ NETWORK_FEE_SPONSOR_MIN_XLM: floor }).minXlmStroops, 1_000_000_000n);
});

test("policy: the envelope is recorded under the daily limit only when the sponsor is above its floor", async () => {
  const policy = { dailyLimit: 3, minXlmStroops: 100_000_000n };
  const ok = policySetup();
  assert.deepEqual(await ok.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: true });
  assert.deepEqual(ok.rpcCalls, [{ name: "reserve_network_fee_sponsorship", args: { p_wallet_address: user.publicKey(),
    p_outer_hash: "c".repeat(64), p_inner_hash: "d".repeat(64), p_fee_stroops: "200", p_kind: "fee_bump", p_daily_limit: 3 } }]);
  assert.deepEqual(await policySetup({ rpc: { data: "existing" } }).api.authorizeSponsoredEnvelope(envelope(), policy), { ok: true });
  assert.deepEqual(await policySetup({ rpc: { data: "limited" } }).api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "daily_limit" });
  assert.deepEqual(await policySetup({ rpc: { error: { message: "down" } } }).api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "unavailable" });
  assert.deepEqual(await policySetup({ rpc: { data: "something else" } }).api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "unavailable" });
  // 11 XLM available (12 less a 1 XLM reserve): 10 XLM floor + fee fits; 2 new reserves (1 XLM) do not.
  const low = policySetup({ native: "12.0000000" });
  assert.deepEqual(await low.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: true });
  assert.deepEqual(await low.api.authorizeSponsoredEnvelope(envelope({ newReserves: 2, kind: "account" }), policy), { ok: false, reason: "sponsor_low" });
  // New accounts stop at 1,000 XLM available, far above that floor: people who already have a wallet keep their fees.
  const shared = policySetup({ native: "1001.5000000" });
  assert.deepEqual(await shared.api.authorizeSponsoredEnvelope(envelope({ newReserves: 2, kind: "account" }), policy), { ok: false, reason: "sponsor_low" });
  assert.deepEqual(await shared.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: true });
  assert.deepEqual(await policySetup({ native: "1003.0000000" }).api.authorizeSponsoredEnvelope(envelope({ newReserves: 2, kind: "account" }), policy), { ok: true });
  // Reserves the sponsor already carries (num_sponsoring) lower what it has available.
  const carrying = policySetup({ native: "12.0000000", numSponsoring: 4 });
  assert.deepEqual(await carrying.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "sponsor_low" });
  assert.equal(carrying.rpcCalls.length, 0, "a sponsor below its floor records nothing");
  // So do its selling liabilities: 11 XLM less 1 XLM selling leaves 10, under the 10 XLM floor plus the fee.
  assert.deepEqual(await policySetup({ native: "12.0000000", sellingStroops: 10_000_000n }).api.authorizeSponsoredEnvelope(envelope(), policy),
    { ok: false, reason: "sponsor_low" });
  // The sponsor's account is read live from the ledger through the RPC; the network's base reserve comes from Horizon.
  assert.deepEqual(ok.requests.sort(), ["https://horizon-testnet.stellar.org/ledgers?order=desc&limit=1", "rpc:getLedgerEntries"]);
  // An entry that is not the sponsor's is never counted as its balance.
  const wrong = policySetup({ entryOf: other });
  assert.deepEqual(await wrong.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "unavailable" });
  assert.equal(wrong.rpcCalls.length, 0);
  const down = policySetup({ readsDown: true });
  assert.deepEqual(await down.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "unavailable" });
  assert.equal(down.rpcCalls.length, 0);
  for (const bad of [envelope({ walletAddress: sponsor.publicKey() }), envelope({ outerHash: "zz" }), envelope({ feeStroops: 0n }),
    envelope({ newReserves: 3 }), envelope({ kind: "other" })]) {
    const run = policySetup();
    assert.deepEqual(await run.api.authorizeSponsoredEnvelope(bad, policy), { ok: false, reason: "unavailable" });
    assert.equal(run.requests.length, 0); assert.equal(run.rpcCalls.length, 0);
  }
});

test("policy: one wallet's envelopes offer at most 200 XLM in 24 hours, however high the cap for one of them is", async () => {
  const policy = { dailyLimit: 50, minXlmStroops: 1_000_000_000n }, native = "9000.0000000", at = Date.parse("2026-12-22T06:00:00Z");
  const rows = (count: number, fee_stroops: number) => ({ data: Array.from({ length: count }, () => ({ fee_stroops })) });
  // The busiest wallet of 22 Dec 2026: 33 envelopes, 1.726 XLM in 24 hours.
  assert.deepEqual(await policySetup({ native, offered: rows(32, 523_030) }).api.authorizeSponsoredEnvelope(envelope({ feeStroops: 523_030n }), policy), { ok: true });
  // Two at the 100 XLM cap fit; the next one does not, however small.
  const day = policySetup({ native, offered: rows(1, 1_000_000_000) });
  assert.deepEqual(await day.api.authorizeSponsoredEnvelope(envelope({ feeStroops: 1_000_000_000n }), policy, () => at), { ok: true }, "100 + 100 XLM");
  assert.deepEqual(day.offeredReads, [["from", "network_fee_sponsorships"], ["select", "fee_stroops"], ["eq", "wallet_address", user.publicKey()],
    ["neq", "outer_hash", "c".repeat(64)], ["gt", "created_at", "2026-12-21T06:00:00.000Z"], ["limit", 50]], "a retry of this envelope is not counted twice");
  const over = policySetup({ native, offered: rows(2, 1_000_000_000) });
  assert.deepEqual(await over.api.authorizeSponsoredEnvelope(envelope({ feeStroops: 1n }), policy), { ok: false, reason: "daily_limit" });
  assert.equal(over.rpcCalls.length, 0, "nothing is recorded");
  // Through the real submit: the user's write is signed, then refused before anything is sent, and the user's own XLM never pays.
  const write = setup(ON, { authorize: value => over.api.authorizeSponsoredEnvelope(value as Envelope, policy) });
  const { intent, expected } = await prepared(write.api);
  const refused = await write.api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
  assert.deepEqual(refused, { ok: false, error: write.api.NETWORK_FEE_SPONSOR_DAILY_LIMIT });
  assert.equal(write.envelopes.length, 1); assert.equal(write.sent.length, 0);
  for (const offered of [{ error: { message: "down" } }, { data: "not rows" }]) {
    const unread = policySetup({ native, offered });
    assert.deepEqual(await unread.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "unavailable" });
    assert.equal(unread.rpcCalls.length, 0);
  }
});

test("Cause v5 has one sentence for every refusal of the sponsor, so its log says which one it was", () => {
  const logs: string[] = [];
  const load = appRequire({ globals: { process: { env: {} }, console: { ...console, error: (...parts: unknown[]) => { logs.push(parts.join(" ")); } } } });
  const { causeV5Failure } = load<{ causeV5Failure(error: unknown): unknown }>("@/lib/server/causeV5Request");
  const { NETWORK_FEE_SPONSOR_UNAVAILABLE: unusable, NETWORK_FEE_SPONSOR_FEE_CAP: cap } = load<Api>("@/lib/server/stellar");
  for (const refusal of [unusable, cap]) assert.deepEqual(causeV5Failure(new Error(refusal)), { ok: false, code: "network_fee" });
  assert.deepEqual(logs, [`[cause-v5] ${unusable}`, `[cause-v5] ${cap}`]);
});

test("the sponsor's refusals read in four languages wherever a write can be refused", () => {
  const { api } = setup(ON);
  for (const refusal of [api.NETWORK_FEE_SPONSOR_DAILY_LIMIT, api.NETWORK_FEE_SPONSOR_UNAVAILABLE, api.NETWORK_FEE_SPONSOR_FEE_CAP])
    for (const text of [moneyMessage, walletMessage, causeOrganizerText, balanceMessage]) {
      assert.equal(text("en", refusal), refusal);
      assert.equal(new Set((["en", "tl", "id", "vi"] as const).map(locale => text(locale, refusal))).size, 4, refusal);
    }
});

test("the TTL keeper and the treasury pay for themselves: neither goes through the sponsor or its limits", () => {
  // From stellar.ts, which holds the sponsored submit, they may take addresses and settings only.
  const settings = ["CONTRACTS", "disasterV4Id", "FRIENDBOT", "RPC_URL"];
  for (const file of ["contractTtl.ts", "usdcTreasury.ts", "usdcGrants.ts", "referralPayouts.ts"]) {
    const source = readFileSync(new URL(`../lib/server/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /networkFeeSponsor"|network_fee_sponsorships|import\(/, file);
    for (const [, names] of source.matchAll(/import \{([^}]*)\} from "[^"]*\/stellar";/g))
      for (const name of names.split(",").map(part => part.trim()).filter(Boolean)) assert.ok(settings.includes(name), `${file} takes ${name}`);
    assert.doesNotMatch(source.replace(/import \{[^}]*\} from "[^"]*\/stellar";/g, ""), /\/stellar"/, file);
  }
});

test("policy: a warmed sponsor read stands in once, for that sponsor, at most 5 s old; otherwise the check reads live", async () => {
  const policy = { dailyLimit: 3, minXlmStroops: 100_000_000n };
  const options: { native?: string; readsDown?: boolean } = { native: "1000.0000000" };
  const run = policySetup(options);
  let clock = 1_000_000; const now = () => clock;
  const accountReads = () => run.requests.filter(read => read === "rpc:getLedgerEntries").length;
  // Warmed at 1,000 XLM, then the sponsor drops below its floor: within 5 s the warmed read decides, and only once.
  run.api.warmSponsorBalance(sponsor.publicKey(), now);
  options.native = "5.0000000"; clock += 5_000;
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: true });
  assert.equal(accountReads(), 1);
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "sponsor_low" });
  assert.equal(accountReads(), 2);
  // Older than 5 s: ignored, the live read decides.
  options.native = "1000.0000000"; run.api.warmSponsorBalance(sponsor.publicKey(), now);
  options.native = "5.0000000"; clock += 5_001;
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "sponsor_low" });
  assert.equal(accountReads(), 4);
  // Another sponsor's read is never used for this one.
  options.native = "1000.0000000"; run.api.warmSponsorBalance(other.publicKey(), now);
  options.native = "5.0000000";
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "sponsor_low" });
  // A warmed read that failed is made again, live.
  options.readsDown = true; run.api.warmSponsorBalance(sponsor.publicKey(), now);
  options.readsDown = false; options.native = "1000.0000000";
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: true });
});

test("policy: the base reserve is read once an hour (a failed read is not kept); the sponsor's account on every check", async () => {
  const policy = { dailyLimit: 3, minXlmStroops: 100_000_000n };
  const options: { native?: string; baseReserve?: number; readsDown?: boolean } = { native: "1000.0000000" };
  const run = policySetup(options);
  let clock = 1_000_000; const now = () => clock;
  const reads = (kind: string) => run.requests.filter(read => read.includes(kind)).length;
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: true });
  options.native = "5.0000000"; clock += 60 * 60_000;
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "sponsor_low" });
  assert.deepEqual([reads("getLedgerEntries"), reads("/ledgers")], [2, 1], "the balance is live; the base reserve is kept for an hour");
  // Past the hour the base reserve is read again, and decides: 13 XLM less two 0.5 XLM reserves (12 XLM) would clear the
  // 10 XLM floor; at the new 2.5 XLM reserve only 8 XLM is left.
  options.native = "13.0000000"; options.baseReserve = 25_000_000; clock += 1;
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "sponsor_low" });
  assert.equal(reads("/ledgers"), 2);
  // A failed base reserve read refuses the check and is made again on the next one.
  const failing = policySetup({ readsDown: true });
  assert.deepEqual(await failing.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "unavailable" });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await failing.api.authorizeSponsoredEnvelope(envelope(), policy, now), { ok: false, reason: "unavailable" });
  assert.equal(failing.requests.filter(read => read.includes("/ledgers")).length, 4, "twice in each check");
});

const once = { getLedgerEntries: 1, ledgers: 1, offered: 1, reserve: 1 };
const checks = ["getLedgerEntries", "ledgers", "offered", "reserve"] as const;
/** The real submit of one reviewed write, and how often the sponsor's key signed. */
async function submitUnder(t: import("node:test").TestContext, run: ReturnType<typeof policySetup>) {
  const write = setup(ON, { authorize: value => run.api.authorizeSponsoredEnvelope(value as Envelope) });
  const { intent, expected } = await prepared(write.api);
  const signs = t.mock.method(Keypair.prototype, "sign");
  const result = await write.api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
  const bySponsor = signs.mock.calls.filter(call => (call.this as Keypair).publicKey() === sponsor.publicKey()).length;
  signs.mock.restore();
  return { result, bySponsor, sent: write.sent.length, refusal: write.api.NETWORK_FEE_SPONSOR_UNAVAILABLE };
}

test("a check that gives no answer is asked once more, and the write goes on: signed and sent once", async t => {
  const calm = policySetup();
  assert.deepEqual(await submitUnder(t, calm).then(({ result, bySponsor, sent }) => [result.ok, bySponsor, sent]), [true, 1, 1]);
  assert.deepEqual(calm.asked(), once, "a check that answers is asked once");
  for (const check of checks) {
    const run = policySetup({ silent: { [check]: 1 } });
    const { result, bySponsor, sent } = await submitUnder(t, run);
    assert.deepEqual([result.ok, bySponsor, sent], [true, 1, 1], check);
    assert.equal(run.asked()[check], 2, check);
    assert.equal(run.logs.length, 1, check); assert.deepEqual(run.notes, [], "nothing was refused");
  }
  // A read warmed while the caller did its own steps is the first ask.
  const warm = policySetup({ silent: { getLedgerEntries: 1 } });
  warm.api.warmSponsorBalance(sponsor.publicKey());
  assert.deepEqual(await warm.api.authorizeSponsoredEnvelope(envelope()), { ok: true });
  assert.equal(warm.asked().getLedgerEntries, 2);
});

test("a check that breaks refuses the write, and says so in the log", async t => {
  const write = setup(ON, { authorize: async () => { throw new Error("chunk load failed"); } });
  const { intent, expected } = await prepared(write.api);
  const logged = t.mock.method(console, "error", () => {});
  const result = await write.api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected);
  assert.equal(result.error, write.api.NETWORK_FEE_SPONSOR_UNAVAILABLE);
  assert.deepEqual([result.ok, write.sent.length], [false, 0]);
  assert.deepEqual(logged.mock.calls.map(call => call.arguments), [["[fee-sponsor] check failed:", "chunk load failed"]]);
});

test("a check that gives no answer twice refuses the write: not signed, not sent, and the team reads which one it was", async t => {
  for (const [check, why] of [["getLedgerEntries", "sponsor balance"], ["ledgers", "sponsor balance"], ["offered", "wallet's day"], ["reserve", "record"]] as const) {
    const run = policySetup({ silent: { [check]: 2 } });
    const { result, bySponsor, sent, refusal } = await submitUnder(t, run);
    assert.deepEqual([result, bySponsor, sent], [{ ok: false, error: refusal }, 0, 0], check);
    assert.equal(run.asked()[check], 2, "never a third time");
    assert.equal(run.asked().reserve, check === "reserve" ? 2 : 0, "nothing is recorded before every read answered");
    assert.deepEqual(run.notes, [`network_fee: no answer: ${why}`]);
    assert.equal(run.logs.length, 3); assert.equal(run.logs[2], `[fee-sponsor] refused: no answer: ${why}`);
    assert.doesNotMatch(run.logs.join("\n"), /[GS][A-Z2-7]{55}|[a-f0-9]{64}/, "no wallet, key or hash");
    assert.ok(actionErrorRow("network_fee", `no answer: ${why}`, "b"), "kept in app_error_logs");
  }
});

test("an answer that refuses is final: a low sponsor or a used-up day is never asked again", async () => {
  const policy = { dailyLimit: 3, minXlmStroops: 100_000_000n };
  const low = policySetup({ native: "5.0000000" });
  assert.deepEqual(await low.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "sponsor_low" });
  assert.deepEqual(low.asked(), { ...once, reserve: 0 }); assert.deepEqual(low.notes, ["network_fee: sponsor below its floor"]);
  const spent = policySetup({ offered: { data: [{ fee_stroops: 2_000_000_000 }] } });
  assert.deepEqual(await spent.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "daily_limit" });
  assert.deepEqual(spent.asked(), { ...once, reserve: 0 });
  const limited = policySetup({ rpc: { data: "limited" } });
  assert.deepEqual(await limited.api.authorizeSponsoredEnvelope(envelope(), policy), { ok: false, reason: "daily_limit" });
  assert.deepEqual(limited.asked(), once);
  // A wallet's own limit is in the server log, not among the failures the team is told about.
  for (const run of [spent, limited]) {
    assert.match(run.logs.join("\n"), /^\[fee-sponsor\] refused: today's limit/);
    const [action, why] = run.notes[0].split(": "); assert.equal(actionErrorRow(action, why, "b"), null);
  }
});

test("a record whose answer was lost is counted once: the same outer hash again adds no row", async () => {
  const run = policySetup({ silent: { reserve: 1 } });
  assert.deepEqual(await run.api.authorizeSponsoredEnvelope(envelope()), { ok: true });
  assert.equal(run.rpcCalls.length, 2); assert.deepEqual(run.rpcCalls[1], run.rpcCalls[0], "the identical envelope");
  assert.equal(run.recorded.size, 1);
  // What makes that so in the database: one lock per wallet, then a known outer hash answers before any count or insert.
  const sql = readFileSync(new URL("../supabase/migrations/20261219130000_passkey_wallets.sql", import.meta.url), "utf8");
  const body = sql.slice(sql.indexOf("function public.reserve_network_fee_sponsorship("));
  const steps = ["pg_advisory_xact_lock(", "where outer_hash = p_outer_hash", "return 'existing'", "select count(*)", "insert into public.network_fee_sponsorships"].map(step => body.indexOf(step));
  assert.ok(steps[0] > 0); assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
});

test("prewarm: off loads no policy and warms only the network read; on also warms the sponsor; each is used once", async () => {
  const off = setup();
  off.api.prewarmSubmission();
  assert.deepEqual(off.policyLoads, []); assert.equal(off.networkReads(), 1);
  const { intent, expected } = await prepared(off.api);
  const networkBefore = off.networkReads();
  assert.equal((await off.api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected)).ok, true);
  assert.equal(off.networkReads(), networkBefore, "the submit used the warmed network read");
  assert.equal((await off.api.submitPreparedContractCallAs(user.secret(), intent.transactionXdr, expected)).ok, true);
  assert.equal(off.networkReads(), networkBefore + 1, "used once: the next submit reads again");
  assert.deepEqual(off.policyLoads, [], "an import() the warm-up starts has landed by now");
  const on = setup(ON);
  on.api.prewarmSubmission();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(on.warms, [sponsor.publicKey()]);
  // A review (Prepare) starts the base reserve read the Confirm's sponsor check keeps; off, nothing is loaded.
  await prepared(on.api);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(on.warms, [sponsor.publicKey(), "base reserve"]);
});

test("policy: Horizon maps an inner hash to its fee-bump, and only a real fee-bump record counts", async () => {
  const inner = "e".repeat(64), outer = "f".repeat(64);
  const found = policySetup({ record: { hash: outer, fee_bump_transaction: { hash: outer }, inner_transaction: { hash: inner } } });
  assert.equal(await found.api.feeBumpHashForInner(inner), outer);
  assert.equal(await policySetup({ record: { hash: inner } }).api.feeBumpHashForInner(inner), null);
  assert.equal(await policySetup({ record: { fee_bump_transaction: { hash: outer }, inner_transaction: { hash: "0".repeat(64) } } }).api.feeBumpHashForInner(inner), null);
  assert.equal(await policySetup({ readsDown: true }).api.feeBumpHashForInner(inner), null);
  const invalid = policySetup();
  assert.equal(await invalid.api.feeBumpHashForInner("not-a-hash"), null); assert.equal(invalid.requests.length, 0);
});

test("the migration is additive, private to the server and checks every input of the daily-limit function", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261207130000_network_fee_sponsorships.sql", import.meta.url), "utf8");
  const statements = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(statements, /\b(drop table|delete from|update public|truncate|alter table public\.(?!network_fee_sponsorships))/i);
  assert.match(statements, /create table if not exists public\.network_fee_sponsorships/);
  assert.match(statements, /enable row level security/);
  assert.match(statements, /revoke all on public\.network_fee_sponsorships from public, anon, authenticated, service_role;/);
  assert.match(statements, /grant select, insert on public\.network_fee_sponsorships to service_role;/);
  assert.match(statements, /as restrictive\s+for all to anon, authenticated using \(false\) with check \(false\)/);
  assert.match(statements, /pg_advisory_xact_lock/);
  assert.match(statements, /interval '24 hours'/);
  assert.match(statements, /grant execute on function public\.reserve_network_fee_sponsorship\(text, text, text, bigint, text, integer\) to service_role;/);
  assert.match(statements, /from public, anon, authenticated;/);
});

test("the screens and actions read the flag, never the environment", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const path of ["../components/screens/SendScreen.tsx", "../components/screens/CauseV2DonationScreen.tsx", "../components/screens/TransparencyScreen.tsx"]) {
    const screen = read(path);
    assert.doesNotMatch(screen, /process\.env/);
    // Donate (K2, R9 19 Dec 2026) has no fee note under the balance: it only leaves the sponsored fee out of the check.
    assert.match(screen, path.includes("CauseV2Donation") ? /feeStroops: feeSponsored \? 0n : feeAllowance/ : /Paid by Salapi/);
  }
  for (const [path, pattern] of [["../app/actions.ts", /balances\.networkFeeSponsored \? 0n : feeStroops/],
    ["../app/cause-v2-actions.ts", /balances\.networkFeeSponsored \? 0n : fee/],
    ["../app/disaster-v4-actions.ts", /balances\.networkFeeSponsored \? 0n : BigInt\(prepared\.feeStroops\)/],
    ["../app/usdc-wallet-actions.ts", /networkFeeSponsored\(\) && !hasNetworkFeeBalance\(account, feeParameters, 1, 1\)/]] as const)
    assert.match(read(path), pattern);
});

test("ensureWalletAccount (the 100 USDC grant's account step) follows sign-in's rule: sponsor with on, refuse when unusable, faucet only when off", async () => {
  const run = async (env: Record<string, string>, state: "on" | "off" | "unavailable") => {
    const calls = { creators: [] as (unknown)[], sponsored: [] as string[] };
    const { ensureWalletAccount } = appRequire({ globals: { process: { env } }, stubs: {
      "@/lib/server/stellar": { demoPublic: () => other.publicKey(), networkFeeSponsor: () => ({ state }),
          createSponsoredAccountAs: async (secret: string) => { calls.sponsored.push(secret); return "accepted"; } },
      "@/lib/server/walletReadiness": {
          async ensureTestnetAccount(address: string, create?: () => Promise<string>) {
            assert.equal(address, user.publicKey());
            calls.creators.push(create);
            if (create) await create();
            return 0n;
          },
          ensureTestnetAccountRead() { throw new Error("not used"); }, getTestnetNativeBalance() { throw new Error("not used"); } },
    } })<{ ensureWalletAccount(signer: { publicKey: string; secret: string; demo: boolean }): Promise<bigint> }>("@/lib/server/userWallet");
    const signer = { publicKey: user.publicKey(), secret: user.secret(), demo: false };
    return { calls, result: ensureWalletAccount(signer) };
  };
  const on = await run(ON, "on");
  assert.equal(await on.result, 0n);
  assert.equal(on.calls.creators.length, 1);
  assert.equal(typeof on.calls.creators[0], "function", "with on, the sponsor creates the account, never Friendbot");
  assert.deepEqual(on.calls.sponsored, [user.secret()]);
  const unusable = await run(ON, "unavailable");
  await assert.rejects(unusable.result, /Wallet setup is unavailable/);
  assert.equal(unusable.calls.creators.length, 0, "an unusable sponsor never falls back to the faucet");
  const off = await run({}, "off");
  assert.equal(await off.result, 0n);
  assert.deepEqual(off.calls.creators, [undefined], "the switch unset keeps Friendbot");
  assert.equal(off.calls.sponsored.length, 0);
});

test("wallet readiness: a missing account is created by the given creator instead of Friendbot; an existing one by neither", async () => {
  const requests: string[] = [];
  let created = 0;
  let exists = false;
  type Readiness = { ensureTestnetAccountRead(address: string, create?: () => Promise<string>): Promise<{ nativeStroops: bigint }> };
  const { ensureTestnetAccountRead } = appRequire({ globals: {
    setTimeout: (fn: () => void) => { fn(); return 1; }, clearTimeout: () => {},
    fetch: async (url: string) => {
      requests.push(url);
      if (url.startsWith("https://friendbot")) throw new Error("Friendbot must not be asked while the sponsor creates accounts");
      if (!exists) return new Response("{}", { status: 404 });
      return new Response(JSON.stringify({ account_id: user.publicKey(), balances: [{ asset_type: "native", balance: "0.0000000" }] }), { status: 200 });
    },
  } })<Readiness>("@/lib/server/walletReadiness");
  const read = await ensureTestnetAccountRead(user.publicKey(), async () => { created++; exists = true; return "accepted"; });
  assert.equal(read.nativeStroops, 0n, "a sponsored account holds no XLM");
  assert.equal(created, 1);
  assert.ok(requests.every(url => url.startsWith("https://horizon-testnet.stellar.org/accounts/")));
  await ensureTestnetAccountRead(user.publicKey(), async () => { created++; return "accepted"; });
  assert.equal(created, 1, "an existing account is never created again");
});

test("the passkey wallet migration only adds: every wallet stays custody 'server', and the new table is private to the server", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261219130000_passkey_wallets.sql", import.meta.url), "utf8");
  const code = sql.replace(/--.*$/gm, "");
  assert.match(code, /add column if not exists custody text not null default 'server'/);
  assert.match(code, /check \(custody in \('server', 'turnkey'\)\)/);
  assert.match(code, /custody = 'server'\s+or \(signer_public_key ~ '\^G\[A-Z2-7\]\{55\}\$' and signer_public_key <> public_key/);
  assert.doesNotMatch(code, /\bupdate\s+public\.|delete\s+from|drop\s+table|drop\s+column|truncate/i, "no existing row or column changes");
  assert.match(code, /alter table public\.passkey_wallet_setups enable row level security/);
  assert.match(code, /revoke all on public\.passkey_wallet_setups from public, anon, authenticated/);
  assert.match(code, /grant select, insert, update, delete on public\.passkey_wallet_setups to service_role/);
  assert.match(code, /kind in \('fee_bump', 'account', 'trustline', 'signer'\)/);
  assert.match(code, /p_kind not in \('fee_bump', 'account', 'trustline', 'signer'\)/);
});

test("passkey move, step 1: K is added as a signer with weight 1 in the sponsor's exact reserve sandwich, nothing else", async () => {
  const turnkey = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 91));
  const { api, sent, envelopes } = setup(ON);
  const result = await api.addPasskeySignerAs(user.secret(), turnkey.publicKey());
  assert.equal(result.ok, true);
  const bump = sent[0] as FeeBumpTransaction;
  assert.ok(bump instanceof FeeBumpTransaction); assert.equal(bump.feeSource, sponsor.publicKey());
  const inner = bump.innerTransaction;
  assert.equal(inner.source, user.publicKey());
  assert.deepEqual(inner.operations.map(operation => operation.type), ["beginSponsoringFutureReserves", "setOptions", "endSponsoringFutureReserves"]);
  const set = inner.operations[1] as sdk.Operation.SetOptions;
  assert.equal(set.masterWeight, undefined, "step 1 never touches the master key");
  assert.equal((set.signer as { ed25519PublicKey: string }).ed25519PublicKey, turnkey.publicKey());
  assert.equal((set.signer as { weight: number }).weight, 1);
  assert.deepEqual(envelopes.map(envelope => [envelope.kind, envelope.newReserves]), [["signer", 1]]);
  // K may not be the wallet itself or the sponsor; an invalid key sends nothing.
  for (const bad of [user.publicKey(), sponsor.publicKey(), "GBAD"]) {
    const refused = setup(ON);
    assert.equal((await refused.api.addPasskeySignerAs(user.secret(), bad)).ok, false, bad);
    assert.equal(refused.sent.length, 0);
  }
  // Sponsorship off: the wallet pays its own reserve, still only adding K.
  const off = setup();
  assert.equal((await off.api.addPasskeySignerAs(user.secret(), turnkey.publicKey())).ok, true);
  const own = off.sent[0] as Transaction;
  assert.ok(own instanceof Transaction);
  assert.deepEqual(own.operations.map(operation => operation.type), ["setOptions"]);
  assert.equal((own.operations[0] as sdk.Operation.SetOptions).masterWeight, undefined);
});

test("passkey move, step 2: only K's signature over the exact master-off transaction is sent; anything else sends nothing", async () => {
  const turnkey = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 92));
  const { api, sent } = setup(ON);
  const prepared = await api.prepareMasterKeyOff(user.publicKey());
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  const transaction = TransactionBuilder.fromXDR(prepared.transactionXdr, Networks.TESTNET) as Transaction;
  assert.deepEqual(transaction.operations.map(operation => operation.type), ["setOptions"]);
  assert.equal((transaction.operations[0] as sdk.Operation.SetOptions).masterWeight, 0);
  assert.equal(transaction.signatures.length, 0);
  const signature = Buffer.from(turnkey.sign(transaction.hash())).toString("base64");
  const passkey = { account: user.publicKey(), signer: turnkey.publicKey(), signature };
  assert.equal((await api.submitMasterKeyOff(prepared.transactionXdr, passkey)).ok, true);
  const bump = sent[0] as FeeBumpTransaction;
  assert.ok(bump instanceof FeeBumpTransaction);
  assert.equal(bump.innerTransaction.signatures.length, 1);
  assert.ok(turnkey.verify(bump.innerTransaction.hash(), bump.innerTransaction.signatures[0].signature as unknown as Buffer));

  // A different transaction (a payment) with a valid K signature is refused before anything is sent.
  const payment = new TransactionBuilder(new sdk.Account(user.publicKey(), "100"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(sdk.Operation.payment({ destination: recipient.publicKey(), asset: Asset.native(), amount: "1" }))
    .setTimeout(60).build();
  const paymentSignature = Buffer.from(turnkey.sign(payment.hash())).toString("base64");
  const other = setup(ON);
  assert.equal((await other.api.submitMasterKeyOff(payment.toXDR(), { ...passkey, signature: paymentSignature })).ok, false);
  // A signature by another key, or for another account, is refused too.
  const wrongKey = Buffer.from(recipient.sign(transaction.hash())).toString("base64");
  assert.equal((await other.api.submitMasterKeyOff(prepared.transactionXdr, { ...passkey, signature: wrongKey })).ok, false);
  assert.equal((await other.api.submitMasterKeyOff(prepared.transactionXdr, { ...passkey, account: recipient.publicKey() })).ok, false);
  assert.equal(other.sent.length, 0);
});
