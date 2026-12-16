import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";
import * as causeActivity from "../lib/cause-v2-activity.ts";
import * as ledger from "../lib/vault-ledger.ts";
import {
  bucketVaultMonths, causeDonationEvents, causeFeeRows, causeFeeStatus, ledgerRowsFromActivity, mergeLedgerRows,
  parseStoredLedgerRows, vaultMonthsFrom, vaultMonthsSince, vaultOpening, type CauseFeeCampaign, type VaultLedgerRow,
} from "../lib/vault-ledger.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const eventId = (n: number) => `${String(n).padStart(19, "0")}-0000000001`;
const hash = (char: string) => char.repeat(64);
const row = (n: number, kind: VaultLedgerRow["kind"], units: bigint, occurredAt: string): VaultLedgerRow =>
  ({ eventId: kind === "opening" ? "opening" : eventId(n), kind, amountUnits: units, occurredAt, ledger: kind === "opening" ? null : n, txHash: null });

test("months are WIB calendar months: 16:59:59Z on 31 Dec is December, 17:00:00Z is January", () => {
  const months = bucketVaultMonths([
    row(1, "gift", 10n, "2026-12-31T16:59:59Z"),
    row(2, "gift", 7n, "2026-12-31T17:00:00Z"),
    row(3, "cause_fee", 3n, "2027-01-02T01:00:00Z"),
    row(4, "payout", 4n, "2027-01-03T01:00:00Z"),
  ], new Date("2027-01-05T00:00:00Z"));
  assert.deepEqual(months, [
    { month: "2027-01", collectedUnits: "10", giftUnits: "7", causeFeeUnits: "3", tipFeeUnits: "0", openingUnits: "0", gifts: 1, paidOutUnits: "4" },
    { month: "2026-12", collectedUnits: "10", giftUnits: "10", causeFeeUnits: "0", tipFeeUnits: "0", openingUnits: "0", gifts: 1, paidOutUnits: "0" },
  ]);
  // A new month starts at 00:00 WIB with zeros, before its first gift; at 23:59:59 WIB it is still the old month.
  assert.equal(bucketVaultMonths([], new Date("2026-12-31T17:00:00Z"))[0].month, "2027-01");
  assert.equal(bucketVaultMonths([], new Date("2026-12-31T16:59:59Z"))[0].month, "2026-12");
  assert.deepEqual(bucketVaultMonths([], new Date("2026-12-13T00:00:00Z")),
    [{ month: "2026-12", collectedUnits: "0", giftUnits: "0", causeFeeUnits: "0", tipFeeUnits: "0", openingUnits: "0", gifts: 0, paidOutUnits: "0" }]);
});

test("the tip router's 1% (tip_fee) counts as collected, apart from gifts and Cause fees, and survives the store", () => {
  const months = bucketVaultMonths([row(1, "gift", 10n, "2026-12-14T01:00:00Z"), row(2, "tip_fee", 500_000n, "2026-12-14T02:00:00Z")],
    new Date("2026-12-15T00:00:00Z"));
  assert.deepEqual(months[0], { month: "2026-12", collectedUnits: "500010", giftUnits: "10", causeFeeUnits: "0", tipFeeUnits: "500000",
    openingUnits: "0", gifts: 1, paidOutUnits: "0" });
  // Stored with no transaction hash (the tipper is never traceable from the vault) and read back as tip_fee.
  assert.deepEqual(parseStoredLedgerRows([{ event_id: eventId(2), kind: "tip_fee", amount_units: "500000", occurred_at: "2026-12-14T02:00:00Z",
    ledger: 2, tx_hash: null }]).map(item => [item.kind, item.amountUnits, item.txHash]), [["tip_fee", 500_000n, null]]);
  // The migration only widens the kind check; every existing kind still passes.
  const sql = read("../supabase/migrations/20261213150100_disaster_vault_ledger_tip_fee.sql");
  const run = sql.split("\n").filter(line => !line.startsWith("--")).join("\n").replace(/\s+/g, " ").trim();
  assert.equal(run, "begin; alter table public.disaster_vault_ledger drop constraint if exists disaster_vault_ledger_kind_check; "
    + "alter table public.disaster_vault_ledger add constraint disaster_vault_ledger_kind_check check (kind in ('gift', 'cause_fee', 'tip_fee', 'payout', 'opening')); commit;");
  // The constraint it replaces is the table's own inline check, which Postgres names <table>_<column>_check.
  assert.match(read("../supabase/migrations/20261213090000_disaster_vault_ledger.sql"), /^  kind text not null check \(kind in \('gift', 'cause_fee', 'payout', 'opening'\)\),$/m);
});

test("history keeps the newest 24 months and starts reading at 00:00 WIB on the 1st, 23 months back", () => {
  assert.equal(vaultMonthsSince(new Date("2026-12-13T00:00:00Z")), "2024-12-31T17:00:00.000Z", "1 Jan 2025 00:00 WIB");
  assert.equal(vaultMonthsSince(new Date("2026-12-31T17:00:00Z")), "2025-01-31T17:00:00.000Z", "1 Jan 2027 WIB: from 1 Feb 2025");
  const rows = Array.from({ length: 30 }, (_, index) => row(index + 1, "gift", 1n, new Date(Date.UTC(2024, 7 + index, 15)).toISOString()));
  const months = bucketVaultMonths(rows, new Date("2027-01-20T00:00:00Z"));
  assert.equal(months.length, ledger.VAULT_MONTHS_MAX);
  assert.equal(months[0].month, "2027-01");
  assert.equal(months.at(-1)!.month, "2025-02");
  // Opening money counts as collected in the vault's deployment month, apart from gifts and Cause fees.
  const opened = bucketVaultMonths([row(0, "opening", 9n, "2026-11-30T14:39:35Z"), row(1, "gift", 1n, "2026-12-01T00:00:00Z")], new Date("2026-12-13T00:00:00Z"));
  assert.deepEqual(opened.map(month => [month.month, month.collectedUnits, month.openingUnits, month.gifts]), [["2026-12", "1", "0", 1], ["2026-11", "9", "9", 0]]);
});

test("stored and live rows merge by event id, so a gift the cron already wrote counts once", () => {
  const gift = row(5, "gift", 50_000_000n, "2026-12-12T03:00:00Z");
  const fresh = row(6, "gift", 1_0000000n, "2026-12-13T03:00:00Z");
  const merged = mergeLedgerRows([gift], [{ ...gift }, fresh]);
  assert.deepEqual(merged.map(item => item.eventId), [gift.eventId, fresh.eventId]);
  const { months, partial } = vaultMonthsFrom([gift], [gift, fresh], new Date("2026-12-13T04:00:00Z"));
  assert.equal(partial, false);
  assert.equal(months[0].collectedUnits, "60000000");
  assert.equal(months[0].gifts, 2);
});

test("Supabase down: the live window still answers, marked partial; the live window down is partial too", () => {
  const live = [row(7, "gift", 25n, "2026-12-13T01:00:00Z")];
  const now = new Date("2026-12-13T02:00:00Z");
  assert.deepEqual(vaultMonthsFrom(null, live, now), { partial: true, months: [
    { month: "2026-12", collectedUnits: "25", giftUnits: "25", causeFeeUnits: "0", tipFeeUnits: "0", openingUnits: "0", gifts: 1, paidOutUnits: "0" }] });
  assert.equal(vaultMonthsFrom(live, null, now).partial, true);
  assert.equal(vaultMonthsFrom(live, null, now).months[0].collectedUnits, "25");
});

test("the vault feed's events become ledger rows; a release fee is a Cause fee, other events and bad amounts are not rows", () => {
  const base = { ledger: 10, hash: hash("a"), time: "2026-12-13T01:00:00Z" };
  const rows = ledgerRowsFromActivity([
    { ...base, id: eventId(1), kind: "contribution", amount: "50000000" },
    { ...base, id: eventId(2), kind: "contribution", amount: "30000", causeId: "7" },
    { ...base, id: eventId(3), kind: "payout", amount: "20000001" },
    { ...base, id: eventId(4), kind: "other", amount: "5" },
    { ...base, id: eventId(5), kind: "contribution", amount: "0" },
    { ...base, id: eventId(6), kind: "contribution", amount: "1.5" },
    { ...base, id: "not-an-event", kind: "contribution", amount: "5" },
  ]);
  assert.deepEqual(rows.map(item => [item.kind, item.amountUnits]), [["gift", 50_000_000n], ["cause_fee", 30_000n], ["payout", 20_000_001n]]);
  assert.equal(rows[0].occurredAt, "2026-12-13T01:00:00.000Z");
});

test("stored rows are read as exact text amounts; a row that does not check out is dropped", () => {
  const rows = parseStoredLedgerRows([
    { event_id: eventId(1), kind: "gift", amount_units: "123456789012345678901234567890", occurred_at: "2026-12-13T01:00:00+00:00", ledger: 9, tx_hash: hash("b") },
    { event_id: "opening", kind: "opening", amount_units: "8", occurred_at: "2026-12-04T08:27:37+00:00", ledger: null, tx_hash: null },
    { event_id: eventId(2), kind: "opening", amount_units: "8", occurred_at: "2026-12-04T08:27:37Z" },
    { event_id: eventId(3), kind: "gift", amount_units: 1e21, occurred_at: "2026-12-13T01:00:00Z" },
    { event_id: eventId(4), kind: "tip", amount_units: "1", occurred_at: "2026-12-13T01:00:00Z" },
    { event_id: eventId(5), kind: "gift", amount_units: "1", occurred_at: "not a time" },
  ]);
  assert.deepEqual(rows.map(item => [item.eventId, item.kind, item.amountUnits]),
    [[eventId(1), "gift", 123456789012345678901234567890n], ["opening", "opening", 8n]]);
});

test("the opening row is the balance the ledger cannot explain, written once, only on a settled read", () => {
  const rows = [row(1, "gift", 10n, "2026-12-08T00:00:00Z"), row(2, "cause_fee", 5n, "2026-12-09T00:00:00Z"), row(3, "payout", 3n, "2026-12-10T00:00:00Z")];
  assert.deepEqual(vaultOpening(rows, 20n, true), { action: "insert", units: 8n });
  assert.deepEqual(vaultOpening(rows, 12n, true), { action: "none" });
  assert.deepEqual(vaultOpening(rows, 20n, false), { action: "skip" }, "a gift landing mid-scan never becomes history");
  assert.deepEqual(vaultOpening([...rows, row(0, "opening", 8n, "2026-12-04T08:27:37Z")], 99n, true), { action: "exists" }, "never a second one");
  assert.deepEqual(vaultOpening(rows, 10n, true), { action: "negative", units: -2n }, "reported, never written");
});

const campaign = (stages: CauseFeeCampaign["stages"], over: Partial<CauseFeeCampaign> = {}): CauseFeeCampaign =>
  ({ title: "Flood kitchen for Bekasi", state: "Funding", refundStarted: false, stages, ...over });

test("a gift's 1% is on the way until every fee-holding stage is released, returned on refund", () => {
  const twoStages = [{ vaultFee: "300", released: true }, { vaultFee: "200", released: false }];
  assert.equal(causeFeeStatus(campaign(twoStages), false), "on_the_way");
  assert.equal(causeFeeStatus(campaign([{ vaultFee: "300", released: true }, { vaultFee: "0", released: false }]), false), "arrived",
    "a stage that holds no fee does not hold it back");
  assert.equal(causeFeeStatus(campaign(twoStages.map(stage => ({ ...stage, released: true })), { state: "Released" }), false), "arrived");
  assert.equal(causeFeeStatus(campaign(twoStages), true), "returned", "the donor was refunded");
  assert.equal(causeFeeStatus(campaign(twoStages, { state: "Refundable" }), false), "returned", "refunds are open");
  assert.equal(causeFeeStatus(campaign(twoStages, { state: "Closed", refundStarted: true }), false), "returned");
  assert.equal(causeFeeStatus(campaign([]), false), "on_the_way");
});

const causeId = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
const donorA = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const donorB = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const sym = (value: string) => sdk.nativeToScVal(value, { type: "symbol" });
const u64 = (value: bigint) => sdk.nativeToScVal(value, { type: "u64" });
const i128 = (value: bigint) => sdk.nativeToScVal(value, { type: "i128" });
function causeEvent(ledgerNumber: number, topic: sdk.xdr.ScVal[], value: sdk.xdr.ScVal, tx: string, ok = true): sdk.rpc.Api.EventResponse {
  return { id: eventId(ledgerNumber), type: "contract", ledger: ledgerNumber, ledgerClosedAt: new Date(1_796_400_000_000 + ledgerNumber * 5000).toISOString(),
    contractId: new sdk.Contract(causeId), topic, value, transactionIndex: 1, operationIndex: 0, inSuccessfulContractCall: ok, txHash: tx };
}
const donated = (ledgerNumber: number, id: bigint, donor: string, fee: bigint, tx: string, ok = true) =>
  causeEvent(ledgerNumber, [sym("donated"), u64(id), new sdk.Address(donor).toScVal()],
    sdk.xdr.ScVal.scvVec([i128(fee * 100n), i128(fee * 95n), i128(fee), i128(fee), i128(0n)]), tx, ok);
const refunded = (ledgerNumber: number, id: bigint, donor: string) =>
  causeEvent(ledgerNumber, [sym("refunded"), u64(id), new sdk.Address(donor).toScVal()], i128(500n), hash("f"));

test("Cause donations are read from the cause contract's donated and refunded events, newest first", () => {
  const { donations, refunds } = causeDonationEvents([
    donated(100, 5n, donorA, 1_000_000n, hash("1")),
    donated(200, 6n, donorB, 2_000_000n, hash("2")),
    donated(300, 5n, donorB, 0n, hash("3")),
    donated(400, 5n, donorA, 9n, hash("4"), false),
    refunded(500, 5n, donorA),
    causeEvent(600, [sym("released"), u64(5n), sdk.nativeToScVal(0, { type: "u32" })], sdk.xdr.ScVal.scvVoid(), hash("5")),
  ]);
  assert.deepEqual(donations.map(gift => [gift.campaignId, gift.donor, gift.vaultFeeUnits, gift.hash]),
    [["6", donorB, 2_000_000n, hash("2")], ["5", donorA, 1_000_000n, hash("1")]]);
  assert.deepEqual(refunds, [{ id: eventId(500), campaignId: "5", donor: donorA }]);
});

test("Cause fee rows: refunded after the gift, Anonymous by default, a cause that cannot be read drops only its gifts", () => {
  const { donations, refunds } = causeDonationEvents([
    donated(100, 5n, donorA, 1_000_000n, hash("1")), donated(200, 6n, donorB, 2_000_000n, hash("2")),
    donated(300, 7n, donorA, 3_000_000n, hash("3")), refunded(150, 5n, donorA), refunded(50, 6n, donorB),
  ]);
  const rows = causeFeeRows({ donations, refunds, link: tx => `https://stellar.expert/explorer/testnet/tx/${tx}`,
    campaigns: new Map([["5", campaign([{ vaultFee: "10", released: false }])], ["6", campaign([{ vaultFee: "10", released: false }], { title: "School roofs" })], ["7", null]]),
    donors: new Map([[hash("2"), "@nek_ijah"]]) });
  assert.deepEqual(rows.map(item => [item.campaignId, item.causeTitle, item.donor, item.vaultFeeUnits, item.status]), [
    ["6", "School roofs", "@nek_ijah", "2000000", "on_the_way"],
    ["5", "Flood kitchen for Bekasi", null, "1000000", "returned"],
  ], "a refund before the gift is not this gift's refund; cause 7 could not be read");
  assert.equal(rows[0].link, `https://stellar.expert/explorer/testnet/tx/${hash("2")}`);
  // The face only for a donor who shows a name (Anonymous never gets one, even with a photo); the cover is the cause's.
  const photos = new Map([[donorA, `/api/public/account-photo/${donorA}?v=AAAAAAAAAAAAAAAA`], [donorB, `/api/public/account-photo/${donorB}?v=BBBBBBBBBBBBBBBB`]]);
  const faces = causeFeeRows({ donations, refunds, link: String, photos, donors: new Map([[hash("2"), "@nek_ijah"]]),
    campaigns: new Map([["5", campaign([{ vaultFee: "10", released: false }])], ["6", { ...campaign([{ vaultFee: "10", released: false }]), cover: "/covers/roofs.png" }]]) });
  assert.deepEqual(faces.map(item => [item.donorPhotoUrl, item.causeCover]),
    [[`/api/public/account-photo/${donorB}?v=BBBBBBBBBBBBBBBB`, "/covers/roofs.png"], [null, null]]);
  const many = Array.from({ length: 60 }, (_, index) => ({ id: eventId(1000 - index), ledger: 1, hash: hash("9"), time: "2026-12-13T00:00:00.000Z",
    campaignId: "5", donor: donorA, vaultFeeUnits: 1n }));
  assert.equal(causeFeeRows({ donations: many, refunds: [], campaigns: new Map([["5", campaign([])]]), donors: new Map(), link: String }).length, ledger.CAUSE_FEES_MAX);
});

// The server module, run with stubbed reads so the fallback, the cron's writes and the opening rule are checked whole.
const transpile = (path: string) => ts.transpileModule(read(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const serverSource = transpile("../lib/server/vaultLedger.ts");
const VAULT = "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK";

type Stored = Record<string, unknown>;
function serverModule(options: { supabaseDown?: boolean; liveDown?: boolean; balances?: bigint[]; activity?: unknown; stored?: Stored[] } = {}) {
  const state = { stored: options.stored ?? [] as Stored[], warnings: [] as string[], balances: [...(options.balances ?? [])] };
  const db = { from(table: string) {
    const query: Record<string, unknown> & { upserted?: Stored[] } = {};
    const chain = () => query;
    Object.assign(query, { select: chain, eq: chain, gte: chain, order: chain, range: chain, in: chain,
      upsert(rows: Stored[], settings: { onConflict: string; ignoreDuplicates: boolean }) {
        assert.deepEqual(plain(settings), { onConflict: "vault_key,event_id", ignoreDuplicates: true });
        query.upserted = rows; return query;
      },
      async abortSignal() {
        if (options.supabaseDown) throw new Error("Supabase is down");
        assert.equal(table, "disaster_vault_ledger");
        if (query.upserted) {
          for (const item of query.upserted) if (!state.stored.some(old => old.event_id === item.event_id)) state.stored.push(item);
          return { error: null };
        }
        return { data: state.stored, error: null };
      } });
    return query;
  } };
  const activity = options.activity ?? { events: [], counts: { contributions: 0, payouts: 0 }, complete: false, windowDays: 7 };
  const exports = {} as Record<string, (...args: unknown[]) => Promise<{ opening?: string }>>;
  runInNewContext(serverSource, { exports, AbortSignal, Date, console: { warn: (line: string) => state.warnings.push(line), error() {} }, require(name: string) {
    const modules: Record<string, unknown> = {
      "server-only": {}, "@stellar/stellar-sdk": sdk, "@/lib/cause-v2-activity": causeActivity, "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/vault-ledger": ledger,
      "@/lib/server/causeCampaignV2": { async verifiedCauseDeployment() { throw new Error("Cause RPC is down"); }, async readCauseV2Campaign() { throw new Error("unused"); },
        async verifiedCauseV2Publication() { throw new Error("unused"); } },
      "@/lib/server/publicAccountPhoto": { async readPublicAccountPhotos() { throw new Error("unused"); } },
      "@/lib/server/causeDeployments": { causeDeployment: (key: string) => ({ key, contractId: causeId, wasm: 2 }) },
      "@/lib/server/disasterV4Activity": {
        async readDisasterV4Activity() { if (options.liveDown) throw new Error("RPC is down"); return activity; },
        async scanDisasterV4Activity() { return activity; }, async scanRange() { throw new Error("unused"); },
      },
      "@/lib/server/disasterV4Pool": {
        async disasterV4Deployment(vault: unknown) { return { id: VAULT, vault }; }, async disasterV4DeploymentRead(vault: unknown) { return { id: VAULT, vault }; },
        validDisasterV4Status: (value: { balance?: unknown }) => typeof value?.balance === "bigint",
      },
      "@/lib/server/vaultDeployments": {
        pinnedVaultDeployments: () => [{ key: "legacy-v4" }],
        vaultDeploymentForAction: (key: string) => ({ key, contractId: VAULT, asset: "XLM", tokenSac: "CSAC", causeKey: "v2" }),
      },
      "@/lib/server/stellar": { RPC_URL: "https://rpc.invalid", txLink: String,
        async readContract(id: string, method: string) { assert.equal(`${id}:${method}`, `${VAULT}:status`); return { balance: state.balances.shift() }; } },
      "@/lib/supabase/admin": { createSupabaseAdmin: () => db },
      "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
    };
    if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`);
    return modules[name];
  } });
  return { api: exports, state };
}

const feedActivity = (events: unknown[]) => ({ events, counts: { contributions: events.length - 1, payouts: 1 }, complete: false, windowDays: 7 });
const windowEvents = [
  { id: eventId(1), kind: "contribution", amount: "100", ledger: 1, hash: hash("1"), time: "2026-12-08T00:00:00Z" },
  { id: eventId(2), kind: "contribution", amount: "50", causeId: "4", ledger: 2, hash: hash("2"), time: "2026-12-09T00:00:00Z" },
  { id: eventId(3), kind: "payout", amount: "30", ledger: 3, hash: hash("3"), time: "2026-12-10T00:00:00Z" },
];

test("server: Supabase down, the months fall back to the live window and say partial; both down is unavailable", async () => {
  const down = serverModule({ supabaseDown: true, activity: feedActivity(windowEvents) });
  const months = plain(await down.api.vaultMonths("legacy-v4", new Date("2026-12-13T00:00:00Z")));
  assert.deepEqual(months, { partial: true, available: true, months: [
    { month: "2026-12", collectedUnits: "150", giftUnits: "100", causeFeeUnits: "50", tipFeeUnits: "0", openingUnits: "0", gifts: 1, paidOutUnits: "30" }] });
  const feed = plain(await down.api.readVaultMonthsFeed("legacy-v4"));
  assert.equal(feed.ok, true);
  assert.equal(feed.partial, true);
  assert.equal(feed.causeFees, null, "a Cause read that fails leaves the months standing");
  const dark = serverModule({ supabaseDown: true, liveDown: true });
  assert.deepEqual(plain(await dark.api.readVaultMonthsFeed("legacy-v4")),
    { ok: false, error: "Monthly totals are unavailable. Contract state remains authoritative." }, "never a month of zeros");
});

test("server: the cron writes the window once per event id and the opening row once, dated at the deployment", async () => {
  const run = serverModule({ balances: [200n, 200n, 200n, 200n], activity: feedActivity(windowEvents) });
  assert.deepEqual(plain(await run.api.recordVaultLedger("legacy-v4")), { vault: "legacy-v4", recorded: 3, opening: "inserted" });
  const opening = run.state.stored.find(item => item.event_id === "opening");
  assert.deepEqual(plain(opening), { vault_key: "legacy-v4", event_id: "opening", kind: "opening", amount_units: "80",
    occurred_at: "2026-11-30T14:39:35.000Z", ledger: null, tx_hash: null }, "200 - (100 + 50 - 30)");
  assert.deepEqual(plain(await run.api.recordVaultLedger("legacy-v4")), { vault: "legacy-v4", recorded: 3, opening: "exists" });
  assert.equal(run.state.stored.length, 4, "the second run writes nothing new");
  assert.deepEqual(plain(run.state.stored.find(item => item.event_id === eventId(1))),
    { vault_key: "legacy-v4", event_id: eventId(1), kind: "gift", amount_units: "100", occurred_at: "2026-12-08T00:00:00.000Z", ledger: 1, tx_hash: hash("1") });
});

test("server: a balance that moved during the scan, or a negative difference, writes no opening row", async () => {
  const moving = serverModule({ balances: [200n, 260n], activity: feedActivity(windowEvents) });
  assert.equal((await moving.api.recordVaultLedger("legacy-v4")).opening, "skip");
  assert.equal(moving.state.stored.some(item => item.kind === "opening"), false);
  const short = serverModule({ balances: [100n, 100n], activity: feedActivity(windowEvents) });
  assert.equal((await short.api.recordVaultLedger("legacy-v4")).opening, "negative");
  assert.match(short.state.warnings.join("\n"), /legacy-v4: stored flows exceed the balance by 20 units; no opening row/);
  assert.equal(short.state.stored.some(item => item.kind === "opening"), false);
  const cut = serverModule({ balances: [999n, 999n], activity: { ...feedActivity(windowEvents), counts: { contributions: 150, payouts: 1 } } });
  assert.equal((await cut.api.recordVaultLedger("legacy-v4")).opening, "skip", "a feed list cut at 100 events is not the whole window");
});

const cronSource = transpile("../app/api/cron/vault-ledger/route.ts");
test("the vault ledger cron runs only with the exact bearer secret and no query string", async () => {
  const secret = "s".repeat(40);
  let runs = 0;
  let answer = [{ ok: true, vault: "legacy-v4", recorded: 2, opening: "exists" }];
  const load = (env: Record<string, string | undefined>) => {
    const api = {} as { GET(request: Request): Promise<Response> };
    runInNewContext(cronSource, { exports: api, URL, Buffer, Response, process: { env }, require(name: string) {
      if (name === "node:crypto") return { timingSafeEqual: (a: Buffer, b: Buffer) => a.equals(b) };
      if (name === "@/lib/server/vaultLedger") return { async recordAllVaultLedgers() { runs++; return answer; } };
      throw Error(`Unexpected dependency ${name}`);
    } });
    return api.GET;
  };
  const get = load({ CRON_SECRET: secret });
  const call = (auth?: string, query = "") => get(new Request(`https://salapi.app/api/cron/vault-ledger${query}`, { headers: auth ? { authorization: auth } : {} }));
  assert.equal((await call()).status, 401);
  assert.equal((await call(`Bearer ${"x".repeat(40)}`)).status, 401);
  assert.equal((await call(`Bearer ${secret}`, "?x=1")).status, 401);
  assert.equal(runs, 0);
  const ok = await call(`Bearer ${secret}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, vaults: answer });
  answer = [{ ok: true, vault: "legacy-v4", recorded: 2, opening: "exists" }, { ok: false, vault: "usdc-v4" } as never];
  assert.equal((await call(`Bearer ${secret}`)).status, 503, "one vault failing is reported");
  assert.equal((await load({ CRON_SECRET: "short" })(new Request("https://salapi.app/api/cron/vault-ledger"))).status, 503);
});

test("the migration, the public route and the 6-hour workflow keep the agreed shape", () => {
  const sql = read("../supabase/migrations/20261213090000_disaster_vault_ledger.sql");
  assert.match(sql, /create table if not exists public\.disaster_vault_ledger/);
  assert.match(sql, /kind text not null check \(kind in \('gift', 'cause_fee', 'payout', 'opening'\)\)/);
  assert.match(sql, /amount_units numeric\(39, 0\) not null check \(amount_units > 0\)/);
  assert.match(sql, /primary key \(vault_key, event_id\)/);
  assert.match(sql, /on public\.disaster_vault_ledger \(vault_key, occurred_at\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.disaster_vault_ledger from public, anon, authenticated;/);
  assert.match(sql, /grant select, insert on public\.disaster_vault_ledger to service_role;/);
  assert.doesNotMatch(sql, /create policy|update |delete /i, "no client policy; the table is only ever added to");
  const route = read("../app/api/public/disaster-vault/months/route.ts");
  assert.match(route, /"Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20"/);
  assert.match(route, /key !== "vault" && key !== "at"\) \|\| vault\.length !== 1 \|\| !isVaultKey\(vault\[0\]\)/);
  // A partial answer (figures may be low) is never kept at the edge for the next visitor.
  assert.match(route, /headers: result\.ok && !result\.partial \? edge : headers/);
  // The read after a gift (`at`) is never answered from an RPC scan that started before it (readDisasterV4Activity).
  assert.match(route, /await readVaultMonthsFeed\(vault\[0\], at\.length \? Number\(at\[0\]\) : 0\);/);
  const ledgerSource = read("../lib/server/vaultLedger.ts");
  assert.match(ledgerSource, /readDisasterV4Activity\(server\(\), scanIds\(id, vault\), since\)/);
  assert.match(ledgerSource, /vaultMonths\(vaultKey, new Date\(\), since\)/);
  const workflow = read("../../.github/workflows/vault-ledger.yml");
  assert.equal((JSON.parse(read("../vercel.json")) as { crons: { path: string; schedule: string }[] }).crons.find(cron => cron.path === "/api/cron/vault-ledger")?.schedule, "40 * * * *");
  assert.doesNotMatch(workflow, /schedule:/, "Vercel Cron runs it hourly; the workflow is the manual fallback");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /secrets\.ARISAN_CRON_SECRET/);
  assert.match(workflow, /https:\/\/salapi\.app\/api\/cron\/vault-ledger/);
  assert.match(read("../package.json"), /"test:disaster": "[^"]*scripts\/vault-ledger\.test\.mts/);
  // The public reader names no viewer [C8].
  assert.doesNotMatch(read("../lib/server/vaultLedger.ts"), /userWallet|currentWalletPublicKey|getUser|currentVaultKey|usdcForUser/);
});
