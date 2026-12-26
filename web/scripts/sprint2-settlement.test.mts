import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { StrKey } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import type { SettlementContent, SettlementViewer } from "../app/sprint-2/settlement/SettlementScreen.tsx";
import * as settlement from "../lib/sprint2-settlement.ts";
import { RECEIPT_STATUSES } from "../lib/transaction-receipt.ts";
import { USDC_TESTNET_SAC } from "../lib/wallet-activity.ts";

const wallet = (byte: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte));
const contractId = StrKey.encodeContract(Buffer.alloc(32, 20));
const [organizer, beneficiary, treasury, approver1, approver2, approver3, donor] =
  [1, 2, 3, 4, 5, 6, 7].map(wallet);
const deployment = { contractId, token: USDC_TESTNET_SAC, treasury, platformBps: 200, capBps: 1200 };

type Options = { clock?: bigint; approvals?: string[]; platformBps?: number; capBps?: number; env?: string; owners?: string;
  state?: string; escrow?: bigint; noLine?: string; available?: string; contribution?: { amount: bigint; refunded: boolean } };
function settlementEnv({ env = "preview", owners, capBps = 1200 }: Options): Record<string, string | undefined> {
  return { VERCEL_ENV: env, SPRINT2_SETTLEMENT_CONTRACT: contractId, SPRINT2_SETTLEMENT_TREASURY: treasury,
    SPRINT2_SETTLEMENT_PLATFORM_BPS: "200", SPRINT2_SETTLEMENT_CAP_BPS: String(capBps), SPRINT2_SETTLEMENT_OWNERS: owners };
}
/** The chain as the pilot reads it: one campaign, the contract's settings and clock, and every wallet's USDC line. */
function chain(options: Options) {
  const { clock = 1200n, approvals = [approver1, approver2], platformBps = 200, capBps = 1200, state = "PendingProof", escrow = 100000064n } = options;
  const campaign = { id: 1n, title: "Fixture", state: [state], total: 100000064n, escrow,
    config: { creator: organizer, beneficiary, token: USDC_TESTNET_SAC, creator_cut_bps: 300,
      funding_deadline: 1100n, review_deadline: 1200n, approvers: [approver1, approver2, approver3] },
    approvals, proof_hash: state === "Funding" ? null : Buffer.alloc(32, 10) };
  return {
    "@/lib/server/stellar": { async readContract(id: string, method: string) {
      assert.equal(id, contractId);
      const values = { version: 1, clock, campaign, contribution: options.contribution ?? { amount: 100000064n, refunded: false },
        settings: { token: USDC_TESTNET_SAC, treasury, platform_fee_bps: platformBps, combined_cap_bps: capBps } };
      return values[method as keyof typeof values];
    } },
    "@/lib/server/usdcWallet": {
      readTestnetAccount: async (address: string) => ({ address }),
      testnetUsdcBalance: ({ address }: { address: string }) => ({ trustline: address !== options.noLine, authorized: address !== options.noLine,
        balanceUnits: options.available ?? "1000000000" }),
    },
  };
}
function settlementServer(options: Options = {}) {
  return appRequire({ stubs: chain(options), globals: { process: { env: settlementEnv(options) } } })<
    typeof import("../lib/server/sprint2Campaign.ts")>("@/lib/server/sprint2Campaign");
}

test("both USDC fee floors leave the exact remainder, with dust and zero organizer share", () => {
  assert.deepEqual(settlement.settlementSplit(100n, 300, 200, 1200), { organizer: 3n, platform: 2n, beneficiary: 95n });
  assert.deepEqual(settlement.settlementSplit(1n, 0, 200, 1200), { organizer: 0n, platform: 0n, beneficiary: 1n });
  assert.throws(() => settlement.settlementSplit(100n, 1000, 201, 1200));
  const rust = readFileSync(new URL("../../contracts/sprint2-campaign/src/lib.rs", import.meta.url), "utf8");
  assert.ok(rust.includes(USDC_TESTNET_SAC), "the web pin and compiled token agree");
});

test("the preview validates its configured treasury and fee settings before any campaign actions", async () => {
  assert.equal(settlementServer({ env: "production" }).settlementConfig(), null);
  await assert.rejects(settlementServer({ env: "production" }).settlementDeployment(), /unavailable/);
  await assert.rejects(settlementServer({ platformBps: 300 }).settlementDeployment(), /does not match/);
  assert.equal((await settlementServer().settlementDeployment()).token, USDC_TESTNET_SAC);
});

test("a timely quorum can release after the deadline and discloses all recipients in USDC", async () => {
  const api = settlementServer({ clock: 1201n });
  const release = await api.settlementOperation({ kind: "release", campaignId: "1" }, organizer, deployment);
  assert.equal(release.method, "release");
  assert.ok(release.lines.includes(`Beneficiary 9.5000062 USDC · ${beneficiary}`));
  assert.ok(release.lines.includes(`Organizer 0.3000001 USDC · ${organizer}`));
  assert.ok(release.lines.includes(`Salapi 0.2000001 USDC · ${treasury}`));
  // D4: the receipt must show exactly these three credits, summing to the released escrow, and nothing from the caller.
  assert.deepEqual(JSON.parse(JSON.stringify(release.expect)), { debits: [], credits: [
    { token: USDC_TESTNET_SAC, to: beneficiary, amountUnits: "95000062" },
    { token: USDC_TESTNET_SAC, to: organizer, amountUnits: "3000001" },
    { token: USDC_TESTNET_SAC, to: treasury, amountUnits: "2000001" },
  ] });
  assert.equal(release.expect.credits.reduce((sum: bigint, c: { amountUnits: string }) => sum + BigInt(c.amountUnits), 0n), 100000064n);
  await assert.rejects(api.settlementOperation({ kind: "refund", campaignId: "1" }, donor, deployment), /Two approvals are in/);
});

test("one approval blocks release and full refund opens at the ledger deadline", async () => {
  const request = { kind: "refund", campaignId: "1" };
  const early = settlementServer({ clock: 1199n, approvals: [approver1] });
  await assert.rejects(early.settlementOperation(request, donor, deployment),
    { message: "Not possible now. Two of the three approvers must approve the proof before 1970-01-01 00:20:00 UTC. Otherwise refunds open then. The Testnet clock reads 1970-01-01 00:19:59 UTC." });
  const deadline = settlementServer({ clock: 1200n, approvals: [approver1] });
  await assert.rejects(deadline.settlementOperation({ kind: "release", campaignId: "1" }, organizer, deployment), /ended without two approvals/);
  const refund = await deadline.settlementOperation(request, donor, deployment);
  assert.equal(refund.method, "refund");
  assert.ok(refund.lines.includes(`You get back 10.0000064 USDC · ${donor}`)); assert.ok(refund.lines.includes("Fees taken None"));
  // D4: a refund credits the donor the whole recorded contribution and takes nothing from the caller.
  assert.deepEqual(JSON.parse(JSON.stringify(refund.expect)), { credits: [{ token: USDC_TESTNET_SAC, to: donor, amountUnits: "100000064" }], debits: [] });
});

test("a new campaign takes only G wallets: an M, W or C address is refused as approver or beneficiary, never cut to its base", async () => {
  const api = settlementServer({ clock: 1000n }), id = Buffer.alloc(8, 9);
  const input = { kind: "create", title: "Fixture", beneficiary, approvers: [approver1, approver2, approver3], creatorCut: "3",
    fundingDeadline: "1100", reviewDeadline: "1200" };
  const saved = (await api.settlementOperation(input, organizer, deployment)).request as { beneficiary: string; approvers: string[] };
  assert.equal(saved.beneficiary, beneficiary);
  assert.deepEqual([...saved.approvers], input.approvers);
  const muxed = (address: string) => StrKey.encodeMed25519PublicKey(Buffer.concat([StrKey.decodeEd25519PublicKey(address), id]));
  const routed = StrKey.encodeMuxedContract(Buffer.concat([StrKey.decodeContract(contractId), id]));
  assert.deepEqual([muxed(approver1)[0], routed[0], contractId[0]], ["M", "W", "C"]);
  for (const change of [{ approvers: [muxed(approver1), approver2, approver3] }, { beneficiary: muxed(beneficiary) },
    ...[routed, contractId].flatMap(address => [{ approvers: [approver1, approver2, address] }, { beneficiary: address }])])
    await assert.rejects(api.settlementOperation({ ...input, ...change }, organizer, deployment),
      { message: "Enter a Stellar public wallet address starting with G" }, JSON.stringify(change));
});

const OWNER = "00000000-0000-4000-8000-000000000001";
const LISTED = ` x, ${OWNER} ,`;

test("Production opens only for listed owners; Preview and local development stay open, everywhere else is closed", () => {
  const production = { VERCEL_ENV: "production", NODE_ENV: "production" };
  assert.deepEqual(settlement.settlementOwners(production), []);
  assert.deepEqual(settlement.settlementOwners({ ...production, SPRINT2_SETTLEMENT_OWNERS: " , " }), []);
  assert.deepEqual(settlement.settlementOwners({ ...production, SPRINT2_SETTLEMENT_OWNERS: LISTED }), ["x", OWNER]);
  assert.equal(settlement.settlementOwners({ VERCEL_ENV: "preview", NODE_ENV: "production" }), "everyone");
  assert.equal(settlement.settlementOwners({ NODE_ENV: "development" }), "everyone");
  // A production build started by hand, and Vercel's own development environment.
  for (const env of [{ NODE_ENV: "production" }, { VERCEL_ENV: "development", NODE_ENV: "development" }])
    assert.deepEqual(settlement.settlementOwners({ ...env, SPRINT2_SETTLEMENT_OWNERS: LISTED }), []);
  const open = (options: Options) => { const api = settlementServer(options); return [api.settlementConfig() !== null, api.settlementOpenTo(OWNER)]; };
  assert.deepEqual(open({ env: "production" }), [false, false]);
  assert.deepEqual(open({ env: "production", owners: "someone-else" }), [true, false]);
  assert.deepEqual(open({ env: "production", owners: LISTED }), [true, true]);
  assert.deepEqual(open({}), [true, true]);
});

const intent = "11111111-1111-4111-8111-111111111111";
const golden = JSON.parse(readFileSync(new URL("./transaction-receipts-testnet.golden.json", import.meta.url), "utf8")) as { plain: { preparedXdr: string } };
type Row = Record<string, unknown>;
/** The real actions of a signed-in donor, over one in-memory receipts table and a submission that answers `result`. */
function actions(options: Options, result: Row = {}, seen: unknown = null) {
  const rows: Row[] = [], events: Row[] = [], sent: string[] = [];
  let reads = 0;
  function from(table: string) {
    reads++;
    const filters: ((row: Row) => boolean)[] = []; let patch: Row | null = null;
    const hits = () => (table === "sprint2_settlement_receipts" ? rows : events).filter(row => filters.every(filter => filter(row)));
    const run = () => {
      const found = hits();
      // The table's one-unresolved-receipt-per-wallet index.
      if (patch?.status === "submitting" && rows.some(row => row.status === "submitting" || row.status === "pending")) return { data: null, error: { code: "23505" } };
      if (patch) for (const row of found) Object.assign(row, patch);
      return { data: found, error: null };
    };
    const one = async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; };
    const query: Record<string, unknown> = { select: () => query, order: () => query, limit: () => query, maybeSingle: one, single: one,
      insert(row: Row) { const saved = { intent_id: intent, status: "review", transaction_hash: null, ...row }; (table === "sprint2_settlement_receipts" ? rows : events).push(saved);
        filters.push(other => other === saved); return query; },
      update(value: Row) { patch = value; return query; },
      eq(column: string, value: unknown) { filters.push(row => row[column] === value); return query; },
      gt(column: string, value: string) { filters.push(row => String(row[column]) > value); return query; },
      in(column: string, values: unknown[]) { filters.push(row => values.includes(row[column])); return query; },
      not(column: string) { filters.push(row => row[column] != null); return query; },
      then(resolve: (value: unknown) => void) { resolve(run()); } };
    return query;
  }
  const stubs = chain(options);
  const load = appRequire({ stubs: { ...stubs,
    "@/lib/server/stellar": { ...stubs["@/lib/server/stellar"], networkFeeSponsored: () => true, txLink: (hash: string) => `tx/${hash}`,
      prepareContractCallAs: async () => ({ transactionXdr: golden.plain.preparedXdr, feeStroops: "100", maxTime: String(Math.floor(Date.now() / 1000) + 120) }),
      preparedContractCallHashAs: () => "ab".repeat(32), readTransactionForReceipt: async () => seen,
      async submitPreparedContractCallAs(_: unknown, __: unknown, call: { method: string }) { sent.push(call.method); return result; } },
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId: OWNER, address: donor }) },
    "@/lib/server/userWallet": { getAuthenticatedSigner: async () => ({ demo: false, publicKey: donor, secret: "isolated" }) },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
    "next/server": { after() {} },
  }, globals: { process: { env: settlementEnv(options) } } });
  return { api: load<typeof import("../app/sprint-2/settlement/actions.ts")>("@/app/sprint-2/settlement/actions"), rows, events, sent, reads: () => reads };
}

test("every settlement action refuses an account that is not listed on Production, before it reads or writes anything", async () => {
  for (const owners of [undefined, "", "someone-else"]) {
    const { api, reads, sent } = actions({ env: "production", owners });
    const names = Object.keys(api);
    assert.deepEqual(names.sort(), ["cancelSettlement", "checkSettlementReceipt", "confirmSettlement", "listSettlementReceipts", "prepareSettlement"]);
    for (const [name, action] of Object.entries(api))
      assert.deepEqual(await (action as (input: unknown) => Promise<unknown>)(name === "prepareSettlement" ? { kind: "release", campaignId: "1" } : intent),
        { ok: false, error: "The Sprint 2 Testnet pilot is unavailable." }, `${name}, owners ${owners}`);
    assert.equal(reads(), 0); assert.deepEqual(sent, []);
  }
  for (const options of [{ env: "production", owners: LISTED }, {}])
    assert.deepEqual(await actions(options).api.listSettlementReceipts(), { ok: true, receipts: [] });
});

const donation = { kind: "donate", campaignId: "1", amount: "5" };
const funding = { state: "Funding", clock: 1000n, approvals: [] };
async function confirmDonation(result: Row, seen: unknown = null) {
  const pilot = actions({ env: "production", owners: LISTED, ...funding }, result, seen);
  const review = await pilot.api.prepareSettlement(donation);
  assert.ok(review.ok, JSON.stringify(review)); assert.equal(review.fee, "Paid by Salapi");
  // What the screen shows and what Confirm compares are the same rows: nothing is signed that was not on the review.
  assert.deepEqual(JSON.parse(JSON.stringify(pilot.rows[0].review)), review.rows.map(row => `${row.label} ${row.value}${row.full ? ` · ${row.full}` : ""}`));
  return { ...pilot, outcome: await pilot.api.confirmSettlement(review.id) };
}

test("Confirm says why nothing was sent, and links no transaction that never existed", async () => {
  const { outcome, rows, api, sent } = await confirmDonation({ ok: false, error: "Salapi can't cover the network fee right now. Nothing was sent. Try again later." });
  assert.deepEqual(outcome, { ok: true, link: null, status: "failed", campaignId: null, reason: "Salapi can't cover the network fee right now. Nothing was sent. Try again later." });
  assert.equal((rows[0].receipt as Row).submitted, false); assert.deepEqual(sent, ["donate"]);
  const list = await api.listSettlementReceipts();
  assert.ok(list.ok); assert.equal(list.receipts[0].link, null);
});

test("a donation that failed on a ledger keeps that ledger in its receipt; it is never said to have stayed unsent", async () => {
  const failed = { status: "FAILED", ledger: 77, createdAt: 1, resultXdr: { feeCharged: 100n } };
  const { outcome, rows } = await confirmDonation({ ok: false, hash: "ab".repeat(32), error: "Transaction failed on Testnet (txFailed)." }, failed);
  assert.ok(outcome.ok); assert.equal(outcome.status, "failed"); assert.equal(outcome.link, `tx/${"ab".repeat(32)}`);
  assert.equal((rows[0].receipt as Row).ledger, 77); assert.equal((rows[0].receipt as Row).submitted, undefined);
});

test("a donation that failed on a ledger stays pending while the second read can't find it, then Check status fills the ledger in", async () => {
  const seen: Row = { status: "NOT_FOUND", latestLedgerCloseTime: "1", oldestLedgerCloseTime: "1" };
  const { outcome, rows, api } = await confirmDonation({ ok: false, hash: "ab".repeat(32), error: "Transaction failed on Testnet (txFailed)." }, seen);
  assert.deepEqual(outcome, { ok: true, link: `tx/${"ab".repeat(32)}`, status: "pending", campaignId: null, reason: "Transaction failed on Testnet (txFailed)." });
  assert.deepEqual(rows.map(row => row.receipt), [undefined]);
  Object.assign(seen, { status: "FAILED", ledger: 77, createdAt: 1, resultXdr: { feeCharged: 100n } });
  const checked = await api.checkSettlementReceipt(intent);
  assert.ok(checked.ok); assert.equal(checked.status, "failed");
  assert.equal((rows[0].receipt as Row).ledger, 77); assert.equal((rows[0].receipt as Row).feeChargedStroops, "100");
});

test("a donation Testnet rejected never reached a ledger: its receipt is final and says so, whatever a second read answers", async () => {
  // The words the action tells a rejection by are the ones the submission writes.
  assert.ok(readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8").includes("error: `Transaction rejected by Testnet ("));
  for (const seen of [null, { status: "NOT_FOUND", latestLedgerCloseTime: "1", oldestLedgerCloseTime: "1" }]) {
    const { outcome, rows } = await confirmDonation({ ok: false, hash: "ab".repeat(32), error: "Transaction rejected by Testnet (txBadSeq)." }, seen);
    assert.deepEqual(outcome, { ok: true, link: null, status: "failed", campaignId: null, reason: "Transaction rejected by Testnet (txBadSeq)." });
    assert.equal((rows[0].receipt as Row).submitted, false);
  }
});

test("while one action has no result, the wallet's next Confirm says so and sends nothing", async () => {
  const { outcome, api, sent, rows } = await confirmDonation({ ok: false, pending: true, hash: "ab".repeat(32), error: "unknown" });
  assert.ok(outcome.ok); assert.equal(outcome.status, "pending");
  const second = "22222222-2222-4222-8222-222222222222";
  rows.push({ ...rows[0], intent_id: second, status: "review", transaction_hash: null });
  const next = await api.confirmSettlement(second);
  assert.ok(!next.ok); assert.match(next.error, /earlier action of this wallet has no result yet/); assert.deepEqual(sent, ["donate"]);
});

const capped = { ...deployment, capBps: 700 };
const create = (creatorCut: string) => ({ kind: "create", title: "Pilot", beneficiary, approvers: [approver1, approver2, approver3],
  fundingDeadline: "1500", reviewDeadline: "1600", creatorCut });

test("with a combined cap of 700 an organizer can take 0% to 5%, and 5.01% is refused by name before anything is prepared", async () => {
  assert.equal(settlement.maxOrganizerBps(200, 700), 500); assert.equal(settlement.maxOrganizerBps(200, 1200), 1000); assert.equal(settlement.maxOrganizerBps(100, 1200), 1000);
  const api = settlementServer({ capBps: 700 });
  for (const share of ["0", "5"]) {
    const operation = await api.settlementOperation(create(share), organizer, capped);
    assert.ok(operation.lines.includes(`Organizer ${share}% · ${organizer}`)); assert.ok(operation.lines.includes("Donations close 1970-01-01 00:25:00 UTC"));
    // Confirm reads the saved request back through the same path and must arrive at the same review.
    assert.deepEqual([...(await api.settlementOperation(operation.request, organizer, capped)).lines], [...operation.lines]);
  }
  for (const share of ["5.01", "10", "10.01", "99", "-1", "5.001", ""])
    await assert.rejects(api.settlementOperation(create(share), organizer, capped), { message: "The organizer share must be 0% to 5%, with at most two decimals." }, share);
  assert.throws(() => settlement.settlementSplit(100n, 501, 200, 700));
  const refused = await actions({ env: "production", owners: LISTED, capBps: 700 }).api.prepareSettlement(create("5.01"));
  assert.deepEqual(refused, { ok: false, error: "The organizer share must be 0% to 5%, with at most two decimals." });
  // The form takes its limit from the deployment, never from a number of its own.
  for (const file of ["SettlementForm.tsx", "SettlementScreen.tsx"]) assert.doesNotMatch(readFileSync(new URL(`../app/sprint-2/settlement/${file}`, import.meta.url), "utf8"), /max="/, file);
});

test("a wallet that cannot hold USDC is named before a campaign is made, funded or released", async () => {
  await assert.rejects(settlementServer({ noLine: beneficiary }).settlementOperation(create("0"), organizer, deployment), /beneficiary wallet can't hold USDC/);
  await assert.rejects(settlementServer({ noLine: organizer }).settlementOperation(create("1"), organizer, deployment), /organizer wallet can't hold USDC/);
  assert.equal((await settlementServer({ noLine: organizer }).settlementOperation(create("0"), organizer, deployment)).method, "create");
  await assert.rejects(settlementServer({ noLine: treasury }).settlementOperation({ kind: "release", campaignId: "1" }, donor, deployment), /treasury can't hold USDC/);
  await assert.rejects(settlementServer({ ...funding, noLine: donor }).settlementOperation(donation, donor, deployment), /Your wallet can't hold USDC/);
  await assert.rejects(settlementServer({ ...funding, available: "49999999" }).settlementOperation(donation, donor, deployment), { message: "Your wallet has 4.9999999 USDC available." });
});

test("each moment of a campaign names its one next step, and an action out of turn answers with it", async () => {
  const at = (clock: bigint, state: string, approvals: string[] = [], escrow = 1n) => settlement.settlementStep(
    { state: [state], approvals, escrow, config: { funding_deadline: 1100n, review_deadline: 1200n } }, clock).action;
  assert.deepEqual([at(1099n, "Funding"), at(1100n, "Funding"), at(1199n, "Funding"), at(1200n, "Funding")], ["donate", "submit_proof", "submit_proof", "refund"]);
  assert.deepEqual([at(1199n, "PendingProof"), at(1200n, "PendingProof", ["a"]), at(1200n, "PendingProof", ["a", "b"]), at(1300n, "Refundable")], ["approve", "refund", "release", "refund"]);
  assert.deepEqual([at(1200n, "Funding", [], 0n), at(1150n, "PendingProof", ["a", "b"], 0n), at(1300n, "Released"), at(1300n, "Closed", [], 0n)], [null, null, null, null]);
  const proof = { kind: "submit_proof", campaignId: "1", hash: "ab".repeat(32), url: "https://salapi.app/proof" };
  await assert.rejects(settlementServer({ ...funding, clock: 1099n }).settlementOperation(proof, organizer, deployment), /Funding is open until 1970-01-01 00:18:20 UTC.*clock reads 1970-01-01 00:18:19 UTC/);
  await assert.rejects(settlementServer({ ...funding, clock: 1100n }).settlementOperation(proof, donor, deployment), /Only the organizer's wallet/);
  assert.equal((await settlementServer({ ...funding, clock: 1100n }).settlementOperation(proof, organizer, deployment)).method, "submit_proof");
  await assert.rejects(settlementServer({ ...funding, clock: 1100n }).settlementOperation(donation, donor, deployment), /Funding has ended/);
  const approve = { kind: "approve", campaignId: "1" }, reviewing = { clock: 1150n, approvals: [approver1] };
  await assert.rejects(settlementServer(reviewing).settlementOperation(approve, donor, deployment), /not one of this campaign's three approvers/);
  await assert.rejects(settlementServer(reviewing).settlementOperation(approve, approver1, deployment), /already approved/);
  // The contract still takes the third approval after two, so the pilot does too.
  const happens = async (approvals: string[]) => (await settlementServer({ clock: 1150n, approvals }).settlementOperation(approve, approver3, deployment)).rows.at(-1)!.value;
  assert.deepEqual([await happens([]), await happens([approver1]), await happens([approver1, approver2])], ["One more approval is needed", "The release opens", "The release is already open"]);
  const refund = { kind: "refund", campaignId: "1" }, ended = { clock: 1200n, approvals: [approver1] };
  await assert.rejects(settlementServer({ ...ended, contribution: { amount: 0n, refunded: false } }).settlementOperation(refund, donor, deployment), /did not donate/);
  await assert.rejects(settlementServer({ ...ended, contribution: { amount: 5n, refunded: true } }).settlementOperation(refund, donor, deployment), /already claimed/);
});

test("the receipts table ends up holding every status a receipt can reach, in the order Production applies the files", () => {
  const read = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8").replace(/--.*$/gm, "");
  const statuses = (sql: string) => [...sql.matchAll(/check \(status in \(([^)]*)\)\)/g)].at(-1)![1].match(/\w+/g)!.sort();
  assert.ok(!statuses(read("20261209123000_sprint2_settlement_receipts.sql")).includes("expired"), "why the second file is needed");
  assert.deepEqual(statuses(read("20261225181000_sprint2_settlement_expired.sql")), [...RECEIPT_STATUSES].sort());
});

// As Production keeps the first receipts: the time is text.
const MADE = { id: "1", action: "create", hash: "cd".repeat(32), at: "1000" };
type PageProps = { viewer: SettlementViewer; content: SettlementContent; timeZone: string };
/** The page as the server draws it for `account`, over the sample chain. `tables`: which tables it read, and with which columns. */
async function page(account: Row, query: { id?: string; new?: string } = { id: "1" }, options: Options = {}, receipts: Row[] | null = [MADE]) {
  const stubs = chain(options), tables: string[] = [];
  const read: (id: string, method: string) => Promise<unknown> = stubs["@/lib/server/stellar"].readContract;
  const load = appRequire({ stubs: { ...stubs,
    "@/lib/server/stellar": { ...stubs["@/lib/server/stellar"], readContract: async (id: string, method: string, _: unknown, timeout?: number) => {
      assert.ok(timeout, `${method} is read with a time limit`); assert.notEqual(method, "campaigns", "the contract's own listing holds what strangers made"); return read(id, method); } },
    "@/lib/server/accountWallet": { readAccountWallet: async () => account },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) {
      const query: Record<string, unknown> = { select(columns: string) { tables.push(`${table}: ${columns}`); return query; }, abortSignal: () => query, eq: () => query, or: () => query, order: () => query,
        limit: async () => receipts ? { data: receipts, error: null } : { data: null, error: { code: "offline" } } };
      return query;
    } }) },
    "next/headers": { cookies: async () => ({ get: () => undefined }) },
    "next/navigation": { notFound() { throw new Error("404"); }, useRouter: () => ({}) },
    "@/app/sprint-2/settlement/actions": {},
  }, globals: { process: { env: settlementEnv({ env: "production", owners: LISTED, ...options }) } } });
  const Page = load<typeof import("../app/sprint-2/settlement/page.tsx")>("@/app/sprint-2/settlement/page").default;
  const { props } = await Page({ searchParams: Promise.resolve(query) }) as unknown as { props: PageProps };
  return { ...props, tables };
}

test("anyone may read a campaign on Production, and only a listed account with its own signing wallet is offered an action", async () => {
  const guest = { ok: false, code: "guest", ownerId: null }, stranger = "00000000-0000-4000-8000-000000000002";
  const kinds: [Row, SettlementViewer][] = [[guest, { kind: "guest" }], [{ ok: false, code: "unavailable", ownerId: null }, { kind: "unavailable" }],
    [{ ok: true, ownerId: stranger, address: approver1 }, { kind: "reader" }], [{ ok: false, code: "no_wallet", ownerId: stranger }, { kind: "reader" }],
    [{ ok: false, code: "no_wallet", ownerId: OWNER }, { kind: "no_wallet" }], [{ ok: true, ownerId: OWNER, address: donor, passkey: true }, { kind: "passkey" }],
    [{ ok: true, ownerId: OWNER, address: donor }, { kind: "member", address: donor }]];
  for (const [account, expected] of kinds) {
    const { viewer, content } = await page(account);
    assert.deepEqual({ ...viewer }, expected); assert.equal(content.kind, "campaign", JSON.stringify(expected));
  }
  // The form for a new campaign is a member's; anyone else who types that address gets the list.
  assert.equal((await page(guest, { new: "1" })).content.kind, "list");
  assert.equal((await page({ ok: true, ownerId: OWNER, address: donor }, { new: "1" })).content.kind, "new");
  // Without the pilot's settings there is no page at all.
  await assert.rejects(page(guest, { id: "1" }, { env: "production", owners: "" }), /404/);
  assert.equal((await page(guest, { id: "x" })).content.kind, "missing");
});

test("what a guest is given of the receipts is the action, its hash and its time, never whose it is, the review or the envelope", async () => {
  const receipt = { action: "release", hash: "ab".repeat(32), at: 1500 };
  const { content, tables } = await page({ ok: false, code: "guest", ownerId: null }, { id: "1" }, { state: "Released", escrow: 0n },
    [{ ...receipt }, { action: "donate", hash: "not a hash", at: 1400 }, { action: "approve", hash: "cd".repeat(32), at: null }, MADE]);
  assert.deepEqual(tables, ["sprint2_settlement_receipts: action, hash:transaction_hash, at:receipt->closedAt"]);
  assert.ok(content.kind === "campaign"); assert.deepEqual(content.events!.map(event => ({ ...event })), [{ ...MADE, at: 1000 }, receipt]);
  // Receipts that cannot be read take the times and links away from the pilot's own accounts, never the page.
  const without = (await page({ ok: true, ownerId: OWNER, address: donor }, { id: "1" }, {}, null)).content;
  assert.ok(without.kind === "campaign"); assert.equal(without.events, null);
});

test("a campaign a stranger made on the contract itself is never shown to a guest, by its number or in the list", async () => {
  const guest = { ok: false, code: "guest", ownerId: null }, reader = { ok: true, ownerId: "00000000-0000-4000-8000-000000000002", address: donor };
  for (const account of [guest, reader]) assert.deepEqual([(await page(account, { id: "1" }, {}, [])).content.kind, (await page(account, { id: "1" }, {}, null)).content.kind], ["missing", "unreadable"]);
  assert.equal((await page({ ok: true, ownerId: OWNER, address: donor }, { id: "1" }, {}, [])).content.kind, "campaign");
  const listed = async (receipts: Row[] | null) => { const { content } = await page(guest, {}, {}, receipts); return content.kind === "list" ? content.campaigns.map(c => c.title) : content.kind; };
  assert.deepEqual([...await listed([MADE])], ["Fixture"]); assert.deepEqual([...await listed([])], []); assert.equal(await listed(null), "unreadable");
});

test("a campaign's story says only what the contract holds, in five steps, whatever the receipts add", () => {
  const event = (action: string, at: number) => ({ action, at, hash: String(at % 10).repeat(64) });
  const story = (state: string, clock: bigint, change: Row = {}, events: settlement.SettlementEvent[] = []) => settlement.settlementStory({ state: [state], total: 20000000n, escrow: 20000000n, approvals: [], proof_hash: null,
    config: { funding_deadline: 1100n, review_deadline: 1200n, creator_cut_bps: 500 }, ...change } as Parameters<typeof settlement.settlementStory>[0], clock, events);
  const states = (...args: Parameters<typeof story>) => { const { status, lines } = story(...args); assert.equal(lines.length, 5); return [status.text, lines.map(line => line.state).join(" ")]; };
  const proof_hash = new Uint8Array(32), two = { proof_hash, approvals: ["a", "b"] };
  assert.deepEqual(states("Funding", 1000n, { total: 0n, escrow: 0n }), ["Open for donations", "done now todo todo todo"]);
  assert.deepEqual(states("Funding", 1100n), ["Waiting for the proof", "done done now todo todo"]);
  assert.deepEqual(states("PendingProof", 1150n, { proof_hash }), ["Waiting for two approvals", "done done done now todo"]);
  assert.deepEqual(states("PendingProof", 1150n, { proof_hash, approvals: ["a"] }), ["Waiting for one more approval", "done done done now todo"]);
  assert.deepEqual(states("PendingProof", 1150n, two), ["Ready to release", "done done done done now"]);
  assert.deepEqual(states("Released", 1300n, { ...two, escrow: 0n }), ["Released", "done done done done done"]);
  assert.deepEqual(states("PendingProof", 1200n, { proof_hash, approvals: ["a"] }), ["Refunds are open", "done done done missed now"]);
  assert.deepEqual(states("Refundable", 1300n), ["Refunds are open", "done done missed missed now"]);
  assert.deepEqual(states("Closed", 1300n, { escrow: 0n }), ["Refunded in full", "done done missed missed done"]);
  assert.deepEqual(states("Closed", 1300n, { total: 0n, escrow: 0n }), ["Ended", "done missed missed missed missed"]);
  const { lines, status } = story("Released", 1300n, { ...two, escrow: 0n }, [event("create", 901), event("donate", 1002), event("donate", 1003), event("submit_proof", 1104), event("approve", 1105), event("approve", 1106), event("release", 1207)]);
  // Never "held by the contract": by then it may have left.
  assert.deepEqual([lines[1].note, story("PendingProof", 1150n, two).lines[1].note], ["2 donations, into the contract", "into the contract"]);
  assert.deepEqual(lines.map(line => line.at), [901, 1003, 1104, 1106, 1207]); assert.equal(status.at, 1207);
});

test("a ledger time is written in the reader's own zone and names it", () => {
  const at = 1798208424;
  assert.equal(settlement.settlementWhen(at, "Asia/Jakarta"), "25 Dec, 21:20 WIB");
  assert.equal(settlement.settlementWhen(at, "UTC", true), "25 Dec 2026, 14:20 UTC");
  assert.equal(settlement.settlementWhen(at, "Asia/Manila"), "25 Dec, 22:20 GMT+8");
});
