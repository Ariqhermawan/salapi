import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@stellar/stellar-sdk";
import { readDisasterV4Activity, scanDisasterV4Activity } from "../lib/server/disasterV4Activity.ts";
import { ledgerRowsFromActivity } from "../lib/vault-ledger.ts";

const vaultId = "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK";
const causeV2Id = "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z";
const sacId = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const wallet = (byte: number) => sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte)).publicKey();
const OLDEST = 1_000;
const LATEST = 121_000;
const cursor = (ledger: number, tx = 0xffff_ffff) => `${((BigInt(ledger) << 32n) | BigInt(tx)).toString().padStart(19, "0")}-${tx === 0xffff_ffff ? "4294967295" : "0000000001"}`;
const sym = (value: string) => sdk.nativeToScVal(value, { type: "symbol" });
const i128 = (value: bigint) => sdk.nativeToScVal(value, { type: "i128" });

type Event = sdk.rpc.Api.EventResponse;
function event(contract: string, ledger: number, topic: sdk.xdr.ScVal[], value: sdk.xdr.ScVal, hash: string, ok = true): Event {
  return { id: cursor(ledger, 4096), type: "contract", ledger, ledgerClosedAt: new Date(1_800_000_000_000 + ledger * 5000).toISOString(),
    contractId: new sdk.Contract(contract), topic, value, transactionIndex: 1, operationIndex: 0, inSuccessfulContractCall: ok, txHash: hash };
}
const hash = (char: string) => char.repeat(64);
const init = event(vaultId, 2_000, [sym("init")], sdk.xdr.ScVal.scvVoid(), hash("1"));
const contribution = event(vaultId, 40_000, [sym("contrib"), new sdk.Address(wallet(1)).toScVal()], i128(50_000_000n), hash("2"));
const failed = event(vaultId, 40_001, [sym("contrib"), new sdk.Address(wallet(2)).toScVal()], i128(9n), hash("3"), false);
const approval = event(vaultId, 70_000, [sym("approve"), sdk.nativeToScVal(1n, { type: "u64" }), new sdk.Address(wallet(3)).toScVal()], sdk.xdr.ScVal.scvVoid(), hash("4"));
const payout = event(vaultId, 110_000, [sym("execute"), sdk.nativeToScVal(3n, { type: "u64" }), new sdk.Address(wallet(3)).toScVal()],
  sdk.xdr.ScVal.scvVec([sym("Release"), sdk.nativeToScVal("ref-1", { type: "string" }), new sdk.Address(wallet(4)).toScVal(), i128(10_000_000n),
    new sdk.Address(wallet(5)).toScVal(), i128(10_000_001n)]), hash("5"));
const released = (ledger: number, tx: string, fee: bigint) => event(causeV2Id, ledger, [sym("released"), sdk.nativeToScVal(7n, { type: "u64" }), sdk.nativeToScVal(0, { type: "u32" })],
  sdk.xdr.ScVal.scvVec([i128(100n), i128(fee), i128(0n), i128(0n)]), tx);
const transfer = (ledger: number, tx: string, amount: bigint) => event(sacId, ledger,
  [sym("transfer"), new sdk.Address(causeV2Id).toScVal(), new sdk.Address(vaultId).toScVal(), sdk.nativeToScVal("native", { type: "string" })], i128(amount), tx);
const paidFee = released(90_000, hash("6"), 30_000n);
const unpaidFee = released(95_000, hash("7"), 40_000n);

/** A provider whose ranges stop every 10,000 ledgers, as the Testnet RPC does, and that refuses a range with a cursor. */
function provider(own: Event[], releases: Event[], transfers: Event[]) {
  const calls: sdk.rpc.Api.GetEventsRequest[] = [];
  const pick = (request: sdk.rpc.Api.GetEventsRequest) => {
    const filter = request.filters[0];
    const id = filter.contractIds?.[0];
    return id === vaultId ? own : id === causeV2Id ? releases : transfers;
  };
  return { calls, provider: {
    async getHealth() { return { status: "healthy" as const, oldestLedger: OLDEST, latestLedger: LATEST, ledgerRetentionWindow: LATEST - OLDEST }; },
    async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
      calls.push(request);
      if (request.cursor && (request.startLedger || request.endLedger)) throw new Error("ledger ranges and cursor cannot both be set");
      const from = request.cursor ? Number(BigInt(request.cursor.split("-")[0]) >> 32n) + 1 : request.startLedger!;
      const to = Math.min(request.endLedger ? request.endLedger - 1 : LATEST, from + 9_999, LATEST);
      return { events: pick(request).filter(item => item.ledger >= from && item.ledger <= to), cursor: cursor(to),
        oldestLedger: OLDEST, latestLedger: LATEST, oldestLedgerCloseTime: "1800000000", latestLedgerCloseTime: String(1_800_000_000 + 7 * 86_400) };
    },
  } };
}

test("K14: the split-claims contract's paid release fees are listed too and link to its own route key", async () => {
  const causeV4Id = sdk.StrKey.encodeContract(Buffer.alloc(32, 33));
  const v4Release = { ...released(96_000, hash("9"), 25_000n), contractId: new sdk.Contract(causeV4Id) };
  const v4Transfer = { ...transfer(96_000, hash("9"), 25_000n),
    topic: [sym("transfer"), new sdk.Address(causeV4Id).toScVal(), new sdk.Address(vaultId).toScVal(), sdk.nativeToScVal("native", { type: "string" })] };
  // Paid by the v4 contract but credited to v2 in this forgery: the transfer's sender must be the contract that released.
  const forged = { ...released(97_000, hash("a"), 5n), contractId: new sdk.Contract(causeV4Id) };
  const forgedTransfer = transfer(97_000, hash("a"), 5n);
  const calls: sdk.rpc.Api.GetEventsRequest[] = [];
  const stub = {
    async getHealth() { return { status: "healthy" as const, oldestLedger: OLDEST, latestLedger: LATEST, ledgerRetentionWindow: LATEST - OLDEST }; },
    async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
      calls.push(request);
      const filter = request.filters[0];
      const id = filter.contractIds?.[0];
      const from = request.cursor ? Number(BigInt(request.cursor.split("-")[0]) >> 32n) + 1 : request.startLedger!;
      const to = Math.min(request.endLedger ? request.endLedger - 1 : LATEST, from + 9_999, LATEST);
      const sender = id === sacId ? sdk.scValToNative(sdk.xdr.ScVal.fromXDR(filter.topics![0][1], "base64")) : null;
      const pool = id === vaultId ? [init] : id === causeV2Id ? [paidFee] : id === causeV4Id ? [v4Release, forged]
        : [transfer(90_000, hash("6"), 30_000n), v4Transfer, forgedTransfer].filter(item => sdk.scValToNative(item.topic[1]) === sender);
      return { events: pool.filter(item => item.ledger >= from && item.ledger <= to), cursor: cursor(to),
        oldestLedger: OLDEST, latestLedger: LATEST, oldestLedgerCloseTime: "1800000000", latestLedgerCloseTime: String(1_800_000_000 + 7 * 86_400) };
    },
  };
  const result = await scanDisasterV4Activity(stub, { vaultId, causeV2Id, causeV4Id, sacId });
  const fees = result.events.filter(item => item.action === "Cause donation fee").map(item => [item.amount, item.causeKey ?? null]);
  assert.deepEqual(fees, [["25000", "v4"], ["30000", null]]);
  // Without the v4 id nothing of it is read.
  const before = calls.length;
  await scanDisasterV4Activity(stub, { vaultId, causeV2Id, sacId });
  assert.equal(calls.slice(before).some(request => request.filters[0].contractIds?.[0] === causeV4Id), false);
});

test("Vault activity scans the whole RPC window by cursor and lists contributions, payouts and paid Cause fees", async () => {
  const h = provider([init, contribution, failed, approval, payout], [paidFee, unpaidFee], [transfer(90_000, hash("6"), 30_000n), transfer(95_000, hash("8"), 40_000n)]);
  const result = await scanDisasterV4Activity(h.provider, { vaultId, causeV2Id, sacId });
  assert.equal(result.complete, true, "the window reaches the vault's init event");
  assert.equal(result.windowDays, 7);
  assert.deepEqual(result.counts, { contributions: 2, payouts: 1 });
  assert.deepEqual(result.events.map(item => [item.kind, item.action, item.amount]), [
    ["payout", "Pair payout", "20000001"],
    ["contribution", "Cause donation fee", "30000"],
    ["contribution", "Contribution", "50000000"],
  ]);
  assert.equal(result.events[2].counterparty, wallet(1));
  assert.equal(result.events[0].link, `https://stellar.expert/explorer/testnet/tx/${hash("5")}`);
  // Events that sit 100,000 ledgers back were read: the scan did not stop at the last hour.
  const own = h.calls.filter(call => call.filters[0].contractIds?.[0] === vaultId);
  assert.ok(own.some(call => call.startLedger === OLDEST + 60), "a segment starts just after the RPC's oldest ledger");
  assert.ok(own.length >= 12, "short pages are followed by cursor to the latest ledger");
  // The fee check is one ledger wide, never a scan of the busy native token.
  const transferCalls = h.calls.filter(call => call.filters[0].contractIds?.[0] === sacId);
  assert.deepEqual(transferCalls.map(call => [call.startLedger, call.endLedger]), [[95_000, 95_001], [90_000, 90_001]]);
});

test("the USDC vault's activity: its own events and the USDC cause's paid fees, matched on the USDC SAC transfer (PR-10)", async () => {
  // The registry's (usdc-v4, v3, USDC SAC) triple; the SAC transfer's fourth topic names the asset "USDC:GBBD47…".
  const usdcVault = "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75";
  const usdcCause = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
  const usdcSac = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
  const asset = sdk.nativeToScVal("USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", { type: "string" });
  const own = [event(usdcVault, 2_000, [sym("init")], sdk.xdr.ScVal.scvVoid(), hash("a")),
    event(usdcVault, 40_000, [sym("contrib"), new sdk.Address(wallet(1)).toScVal()], i128(50_000_000n), hash("b"))];
  const fee = event(usdcCause, 90_000, [sym("released"), sdk.nativeToScVal(3n, { type: "u64" }), sdk.nativeToScVal(0, { type: "u32" })],
    sdk.xdr.ScVal.scvVec([i128(100n), i128(1_000_000n), i128(0n), i128(0n)]), hash("c"));
  const moved = event(usdcSac, 90_000, [sym("transfer"), new sdk.Address(usdcCause).toScVal(), new sdk.Address(usdcVault).toScVal(), asset], i128(1_000_000n), hash("c"));
  const calls: sdk.rpc.Api.GetEventsRequest[] = [];
  const provider = {
    async getHealth() { return { status: "healthy" as const, oldestLedger: OLDEST, latestLedger: LATEST, ledgerRetentionWindow: LATEST - OLDEST }; },
    async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
      calls.push(request);
      const id = request.filters[0].contractIds?.[0];
      const from = request.cursor ? Number(BigInt(request.cursor.split("-")[0]) >> 32n) + 1 : request.startLedger!;
      const to = Math.min(request.endLedger ? request.endLedger - 1 : LATEST, from + 9_999, LATEST);
      const pool = id === usdcVault ? own : id === usdcCause ? [fee] : [moved];
      return { events: pool.filter(item => item.ledger >= from && item.ledger <= to), cursor: cursor(to),
        oldestLedger: OLDEST, latestLedger: LATEST, oldestLedgerCloseTime: "1800000000", latestLedgerCloseTime: String(1_800_000_000 + 7 * 86_400) };
    },
  };
  const result = await scanDisasterV4Activity(provider, { vaultId: usdcVault, causeV2Id: usdcCause, sacId: usdcSac });
  assert.deepEqual(result.events.map(item => [item.kind, item.action, item.amount, item.causeId ?? null]), [
    ["contribution", "Cause donation fee", "1000000", "3"],
    ["contribution", "Contribution", "50000000", null],
  ]);
  assert.equal(result.complete, true);
  const transfers = calls.filter(call => call.filters[0].contractIds?.[0] === usdcSac);
  assert.equal(transfers.length, 1, "one fee check, on the USDC SAC");
  assert.deepEqual(transfers[0].filters[0].topics?.[0].slice(1, 3), [new sdk.Address(usdcCause).toScVal().toXDR("base64"), new sdk.Address(usdcVault).toScVal().toXDR("base64")]);
});

test("a scan answered by a node that already dropped the oldest ledgers still finishes (2 Jan 2027: 21 of 24 cron runs failed)", async () => {
  const h = provider([init, contribution], [], []);
  const ahead = { getHealth: h.provider.getHealth, async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
    // The RPC's own answer: a plain object, not an Error. Another node was 4 ledgers ahead of the one getHealth asked.
    if (request.startLedger && request.startLedger < OLDEST + 4) throw { code: -32600, message: `startLedger must be within the ledger range: ${OLDEST + 4} - ${LATEST}` };
    return h.provider.getEvents(request);
  } };
  const result = await scanDisasterV4Activity(ahead, { vaultId, causeV2Id, sacId });
  assert.deepEqual([result.counts, result.complete], [{ contributions: 1, payouts: 0 }, true]);
});

test("Vault activity says when the window no longer reaches the vault's start", async () => {
  const h = provider([contribution, payout], [], []);
  const result = await scanDisasterV4Activity(h.provider, { vaultId, causeV2Id, sacId });
  assert.equal(result.complete, false, "without the init event the list is only the recent part");
  assert.deepEqual(result.counts, { contributions: 1, payouts: 1 });
});

test("Vault activity fails closed when the cursor stops advancing, and caches only a finished read", async () => {
  let reads = 0;
  const stuck = {
    async getHealth() { return { status: "healthy" as const, oldestLedger: OLDEST, latestLedger: LATEST, ledgerRetentionWindow: 1 }; },
    async getEvents() { reads++; return { events: [], cursor: cursor(OLDEST), oldestLedger: OLDEST, latestLedger: LATEST, oldestLedgerCloseTime: "1", latestLedgerCloseTime: "2" }; },
  };
  await assert.rejects(scanDisasterV4Activity(stuck, { vaultId, causeV2Id, sacId }), /did not reach the latest ledger/);
  const ids = { vaultId, causeV2Id: wallet(9), sacId };
  await assert.rejects(readDisasterV4Activity(stuck, ids));
  const before = reads;
  await assert.rejects(readDisasterV4Activity(stuck, ids));
  assert.ok(reads > before, "a failed read is not served from the cache");
  const h = provider([init], [], []);
  const okIds = { vaultId, causeV2Id: wallet(10), sacId };
  const first = await readDisasterV4Activity(h.provider, okIds);
  const calls = h.calls.length;
  assert.equal(await readDisasterV4Activity(h.provider, okIds), first);
  assert.equal(h.calls.length, calls, "a fresh read is reused for a few seconds");
});

test("a read after a gift (since) never reuses a scan from before it, and forced scans are bounded", async () => {
  const realNow = Date.now;
  let clock = 1_000_000;
  Date.now = () => clock;
  try {
    const h = provider([init], [], []);
    const ids = { vaultId, causeV2Id: wallet(11), sacId };
    const scans = () => h.calls.length;
    const first = await readDisasterV4Activity(h.provider, ids);
    let calls = scans();
    clock += 5_000; // a gift confirmed five seconds after that scan started
    assert.equal(await readDisasterV4Activity(h.provider, ids), first, "a plain read still reuses it");
    assert.equal(await readDisasterV4Activity(h.provider, ids, clock - 6_000), first, "so does a read after an older gift");
    assert.equal(scans(), calls);
    const afterGift = await readDisasterV4Activity(h.provider, ids, clock);
    assert.notEqual(afterGift, first, "the read after the gift scans again");
    assert.ok(scans() > calls);
    calls = scans();
    assert.equal(await readDisasterV4Activity(h.provider, ids, clock), afterGift, "the next read after the same gift reuses it");
    clock += 1_000;
    assert.equal(await readDisasterV4Activity(h.provider, ids, clock), afterGift, "a newer at within 3 s reuses the forced scan");
    assert.equal(scans(), calls);
    clock += 3_000;
    assert.notEqual(await readDisasterV4Activity(h.provider, ids, clock), afterGift, "after 3 s a newer at may scan again");
  } finally { Date.now = realNow; }
});

test("row H: a Vault link with no tab opens Vault; category, NGO and partner links open Progress; a named tab wins", async () => {
  const { vaultTabFromParams } = await import("../lib/vault-flow.ts");
  const tab = (query: string) => vaultTabFromParams(new URLSearchParams(query));
  assert.equal(tab(""), "vault");
  assert.equal(tab("tab=activity&filter=in"), "activity", "an old filter link still opens Activity");
  assert.equal(tab("tab=vault"), "vault");
  assert.equal(tab("tab=disasters"), "disasters");
  assert.equal(tab("tab=progress"), "progress");
  assert.equal(tab("cat=relief"), "progress");
  assert.equal(tab("ngo=unassigned"), "progress");
  assert.equal(tab("partner=ref-1"), "progress");
  assert.equal(tab("tab=activity&cat=relief"), "activity", "an explicit tab wins");
  assert.equal(tab("tab=vault&partner=ref-1"), "progress", "a pre-row-H directory or partner link still reaches its panel");
  assert.equal(tab("tab=vault&cat=relief"), "progress");
  assert.equal(tab("tab=bogus"), "vault");
});

test("the tip router's 1% counts only when the tipper's own transfer reached the vault in that transaction, and names no tipper", async () => {
  // Owner decision, 13 Dec 2026: CONTRACTS.tipRouterUsdcV1 paid the USDC vault 1% of every USDC tip until 25 Dec 2026 in the tipper's own transaction.
  const usdcVault = "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75";
  const usdcCause = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
  const usdcSac = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
  const router = "CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW";
  const tipper = wallet(8), organizer = wallet(9);
  const addr = (value: string) => new sdk.Address(value).toScVal();
  const asset = sdk.nativeToScVal("USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", { type: "string" });
  // tipped(from, to) with (organizer, vault_fee, salapi_fee): a $5.00 tip.
  const tipped = (ledger: number, tx: string) => event(router, ledger, [sym("tipped"), addr(tipper), addr(organizer)],
    sdk.xdr.ScVal.scvVec([i128(49_000_000n), i128(500_000n), i128(500_000n)]), tx);
  const sent = (ledger: number, tx: string, amount: bigint, from = tipper) =>
    event(usdcSac, ledger, [sym("transfer"), addr(from), addr(usdcVault), asset], i128(amount), tx);
  const own = [event(usdcVault, 2_000, [sym("init")], sdk.xdr.ScVal.scvVoid(), hash("a"))];
  // Paid at 60,000. Not paid: the transfer came from someone else (61,000), moved another amount (62,000), or is another
  // transaction (63,000).
  const tips = [tipped(60_000, hash("d")), tipped(61_000, hash("e")), tipped(62_000, hash("f")), tipped(63_000, hash("9"))];
  const transfers = [sent(60_000, hash("d"), 500_000n), sent(61_000, hash("e"), 500_000n, wallet(7)), sent(62_000, hash("f"), 499_999n),
    sent(63_000, hash("0"), 500_000n)];
  const calls: sdk.rpc.Api.GetEventsRequest[] = [];
  const provider = {
    async getHealth() { return { status: "healthy" as const, oldestLedger: OLDEST, latestLedger: LATEST, ledgerRetentionWindow: LATEST - OLDEST }; },
    async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
      calls.push(request);
      const filter = request.filters[0];
      const id = filter.contractIds?.[0];
      const from = request.cursor ? Number(BigInt(request.cursor.split("-")[0]) >> 32n) + 1 : request.startLedger!;
      const to = Math.min(request.endLedger ? request.endLedger - 1 : LATEST, from + 9_999, LATEST);
      const pool = id === usdcVault ? own : id === router ? tips : id === usdcCause ? []
        : transfers.filter(item => item.topic[1].toXDR("base64") === filter.topics?.[0][1]);
      return { events: pool.filter(item => item.ledger >= from && item.ledger <= to), cursor: cursor(to),
        oldestLedger: OLDEST, latestLedger: LATEST, oldestLedgerCloseTime: "1800000000", latestLedgerCloseTime: String(1_800_000_000 + 7 * 86_400) };
    },
  };
  const result = await scanDisasterV4Activity(provider, { vaultId: usdcVault, causeV2Id: usdcCause, sacId: usdcSac, tipRouterId: router });
  assert.deepEqual(result.events.map(item => [item.kind, item.action, item.amount, item.hash, item.link, item.counterparty, "tipFee" in item]),
    [["contribution", "Tip fee", "500000", "", "", null, true]]);
  assert.ok(!JSON.stringify(result).includes(tipper), "the tipper's wallet is never in the vault's feed, even for a named tip");
  // Each check is one ledger wide, from the tipper to the vault on the USDC SAC.
  const checks = calls.filter(call => call.filters[0].contractIds?.[0] === usdcSac);
  assert.equal(checks.length, 4);
  assert.ok(checks.every(call => call.endLedger === call.startLedger! + 1 && call.filters[0].topics?.[0][1] === addr(tipper).toXDR("base64")
    && call.filters[0].topics?.[0][2] === addr(usdcVault).toXDR("base64")));
  // The monthly ledger keeps it as tip_fee, with no transaction hash.
  assert.deepEqual(ledgerRowsFromActivity(result.events).map(row => [row.kind, row.amountUnits, row.txHash]), [["tip_fee", 500_000n, null]]);
  // A vault without a tip router (the XLM vault) never reads the router.
  const before = calls.length;
  await scanDisasterV4Activity(provider, { vaultId: usdcVault, causeV2Id: usdcCause, sacId: usdcSac });
  assert.ok(calls.slice(before).every(call => call.filters[0].contractIds?.[0] !== router));
});

test("a burst of dust tips never pushes a Cause fee out of the check: each kind has its own budget", async () => {
  const usdcVault = "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75";
  const usdcCause = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
  const usdcSac = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
  const router = "CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW";
  const tipper = wallet(8), organizer = wallet(9);
  const addr = (value: string) => new sdk.Address(value).toScVal();
  const asset = sdk.nativeToScVal("USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", { type: "string" });
  const txOf = (n: number) => n.toString(16).padStart(64, "0");
  const own = [event(usdcVault, 2_000, [sym("init")], sdk.xdr.ScVal.scvVoid(), hash("a"))];
  // One real Cause fee, then 45 newer one-unit tips (anyone can call the router).
  const release = event(usdcCause, 50_000, [sym("released"), sdk.nativeToScVal(3n, { type: "u64" }), sdk.nativeToScVal(0, { type: "u32" })],
    sdk.xdr.ScVal.scvVec([i128(100n), i128(1_000_000n), i128(0n), i128(0n)]), hash("c"));
  const tips = Array.from({ length: 45 }, (_, n) => event(router, 60_000 + n, [sym("tipped"), addr(tipper), addr(organizer)],
    sdk.xdr.ScVal.scvVec([i128(48n), i128(1n), i128(1n)]), txOf(n + 1)));
  const transfers = [event(usdcSac, 50_000, [sym("transfer"), addr(usdcCause), addr(usdcVault), asset], i128(1_000_000n), hash("c")),
    ...tips.map(tip => event(usdcSac, tip.ledger, [sym("transfer"), addr(tipper), addr(usdcVault), asset], i128(1n), tip.txHash))];
  const provider = {
    async getHealth() { return { status: "healthy" as const, oldestLedger: OLDEST, latestLedger: LATEST, ledgerRetentionWindow: LATEST - OLDEST }; },
    async getEvents(request: sdk.rpc.Api.GetEventsRequest) {
      const filter = request.filters[0];
      const id = filter.contractIds?.[0];
      const from = request.cursor ? Number(BigInt(request.cursor.split("-")[0]) >> 32n) + 1 : request.startLedger!;
      const to = Math.min(request.endLedger ? request.endLedger - 1 : LATEST, from + 9_999, LATEST);
      const pool = id === usdcVault ? own : id === router ? tips : id === usdcCause ? [release]
        : transfers.filter(item => item.topic[1].toXDR("base64") === filter.topics?.[0][1]);
      return { events: pool.filter(item => item.ledger >= from && item.ledger <= to), cursor: cursor(to),
        oldestLedger: OLDEST, latestLedger: LATEST, oldestLedgerCloseTime: "1800000000", latestLedgerCloseTime: String(1_800_000_000 + 7 * 86_400) };
    },
  };
  const result = await scanDisasterV4Activity(provider, { vaultId: usdcVault, causeV2Id: usdcCause, sacId: usdcSac, tipRouterId: router });
  assert.ok(ledgerRowsFromActivity(result.events).some(row => row.kind === "cause_fee" && row.amountUnits === 1_000_000n), "the Cause fee is still counted");
  assert.equal(result.counts.contributions, 41, "the newest 40 tip fees and the Cause fee");
  assert.equal(result.complete, false, "more tips than the budget: the scan says it is not complete");
});
