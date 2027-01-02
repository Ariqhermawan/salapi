// A fake Stellar, database and photo store for the Cause v5 tests: app/cause-v5-actions.ts runs over them with the real
// permit, forward payment, cause wallet, records, proofs and views modules. The fake network keeps Stellar's own rules (one
// sequence number, one payment; nothing after its expiry) and can lose any answer, so a double payment would show up as
// money. Nothing leaves the process and every key is made here.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import * as sdk from "@stellar/stellar-sdk";
import { Account, Keypair, Networks, type Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import sharp from "sharp";
import { grossForArrival, MIN_WITHDRAW, tipSplit, withdrawSplit } from "../lib/cause-v5-money.ts";
import type { CauseV5ActionCode, CauseV5AgainReview, CauseV5Exchange, CauseV5Failure, CauseV5OrganizerView, CauseV5ViewResult } from "../lib/cause-v5-view.ts";
import type { LandingChange } from "../lib/server/landingStats.ts";
import * as walletCrypto from "../lib/server/walletCrypto.ts";
import { supabaseOrigin } from "../lib/supabase/env.ts";
import { USDC_TESTNET_ISSUER } from "../lib/wallet-activity.ts";
import { IDS, strict, transpiled } from "./usdc-registry-fixture.mts";

process.env.WALLET_ENC_KEY = Buffer.alloc(32, 29).toString("base64");
export const key = (byte: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte));
export const ORGANIZER = key(1), CAUSE_WALLET = key(2), ATTESTOR = key(3), EXCHANGE = key(4), SALAPI = key(5), PRACTICE = key(6), DONOR = key(7);
/** The two Salapi wallets v5 pays 1% each to (`salapi`, `vault`), written out so a changed pin in lib/server/causeCampaignV5.ts fails here. */
export const FEE_WALLETS = ["GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT", "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA"] as const;
export const OWNER = "22222222-2222-4222-8222-222222222222", STRANGER = "33333333-3333-4333-8333-333333333333", GIVER = "44444444-4444-4444-8444-444444444444";
/** Three donors, for money that goes back to each: the first is DONOR. */
export const DONORS = [DONOR, key(8), key(9)];
const SIGNERS = new Map([ORGANIZER, CAUSE_WALLET, ...DONORS].map(signer => [signer.publicKey(), signer]));
export const DRAFT = "11111111-1111-4111-8111-111111111111";
export const USERNAMES = sdk.StrKey.encodeContract(Buffer.alloc(32, 77));
export const USD = 10_000_000n;
/** When cause 7 was launched, in the ledger's seconds. */
export const LAUNCHED = 1_797_900_000n;
export const FIRST_GROSS = grossForArrival(MIN_WITHDRAW, 300);
export const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest();
export const hashOf = (transaction: Transaction) => Buffer.from(transaction.hash()).toString("hex");

export type Row = Record<string, unknown>;
/** `late`: sent, and not in a ledger yet. The test lands it with `landLate`, if Stellar would still take it. */
export type Outcome = "ok" | "landed-unseen" | "lost" | "failed" | "refused" | "late";
export type Setup = { phase?: string; donated?: bigint; fresh?: boolean; tableMissing?: boolean; custody?: string; owner?: string; address?: string;
  /** Before 20261224100000: nobody may change where a withdrawal goes. */
  addressFixed?: boolean;
  /** Before 20261224130000: money of a stopped cause can't go back to anyone yet. */
  returnsMissing?: boolean;
  /** Before 20261224110000: fee and tips can only move to Personal. */
  incomeTableMissing?: boolean;
  practice?: boolean; exchange?: { memoRequired?: boolean; trustline?: boolean; missing?: boolean; limit?: string }; attestorSecret?: string;
  /** Unset: no identity check is connected, as on Production today. */
  kyc?: "approved" | "none"; waiver?: boolean; creators?: string };

/** The columns the migrations let service_role change, read from their grants, and the steps their trigger allows. */
const granted = (table: string, names: string[]) => new Set(names
  .flatMap(name => [...readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8").replace(/^--.*$/gm, "")
    .matchAll(new RegExp(`^grant [^;]*?update \\(([^)]+)\\)\\s+on public\\.${table} to service_role;`, "gm"))]).flatMap(grant => grant[1].split(/,\s*/)));
const UPDATABLE = granted("cause_v5_withdrawals", ["20261222110000_cause_v5_withdrawals", "20261224100000_cause_v5_change_address", "20261224130000_cause_v5_returns"]);
const INCOME_UPDATABLE = granted("cause_v5_income_sends", ["20261224110000_cause_v5_income_sends"]);
const RETURNS_UPDATABLE = granted("cause_v5_returns", ["20261224130000_cause_v5_returns"]);
const INCOME_STEPS: Record<string, string[]> = { claiming: ["held", "not_claimed", "kept"], held: ["sending", "kept"], sending: ["sent", "held"], sent: [], not_claimed: [], kept: [] };
const FORWARD = ["forward_attempts", "forward_hash", "forward_inner_hash", "forward_sequence", "forward_max_time"];
const RETURN_STEPS: Record<string, string[]> = { waiting: ["paying"], paying: ["waiting", "paid"], paid: [] };
/** What says where a withdrawal goes: the trigger lets it change only while the money waits in the cause wallet. */
const ADDRESS = ["exchange", "destination", "memo", "practice", "first_to_address"];
const STEPS: Record<string, string[]> = { withdrawing: ["withdrawing", "held", "not_withdrawn"], held: ["held", "forwarding", "returning"], returning: [],
  forwarding: ["forwarding", "held", "forwarded"], forwarded: ["forwarded"], not_withdrawn: ["not_withdrawn"] };
const OPEN = ["withdrawing", "held", "forwarding"];

/** Compiled once: a module keeps nothing outside what each world passes in. */
const compiled = new Map<string, ReturnType<typeof compileFunction>>();
function compiledModule(path: string) {
  const known = compiled.get(path);
  if (known) return known;
  const run = compileFunction(transpiled(`../${path}`), ["exports", "require", "process", "fetch", "console", "setTimeout", "Date"], { filename: path });
  compiled.set(path, run);
  return run;
}

/** The very sentence lib/server/confirmationIntent.ts refuses the 61st review of an hour with. */
export const TOO_MANY_REVIEWS = /TOO_MANY_REVIEWS = "([^"]+)"/.exec(readFileSync(new URL("../lib/server/confirmationIntent.ts", import.meta.url), "utf8"))![1];

export function world(setup: Setup = {}) {
  const calls: string[] = [];
  const chain = {
    creator: ORGANIZER.publicKey(), now: 1_800_000_000n, sequence: 41n, donated: setup.donated ?? 100n * USD, withdrawn: 0n, count: 0, state: "Open", frozenAt: null as bigint | null,
    unlisted: false, deadline: 1_900_000_000n,
    /** What the organizer may edit, and when the cause was launched. Its text is one no saved page has, until `publish`. */
    text: { title: "Books for Barangay Malaya", category: "Education", summary: "New school books for sixty children in Barangay Malaya.", metadata_uri: "https://salapi.app/x",
      metadata_hash: new Uint8Array(32).fill(9), photo_count: 1 }, goal: 500n * USD, createdAt: LAUNCHED,
    /** The text from before the last edit, while a node a ledger behind still answers with it (`staleText` more reads). */
    before: null as Row | null, staleText: 0,
    transactions: new Map<string, { status: "SUCCESS" | "FAILED"; at: number; value?: sdk.xdr.ScVal; order?: number }>(), exchangePayments: [] as Array<{ amount: string; memo: string; sequence: string; to: string }>,
    /** The organizer's fee and the tips: held until a proof, then claimable. `proven`: withdrawn when it was posted. */
    income: 0n, claimable: 0n, claimed: 0n, proven: 0n, proofs: [] as Array<{ hash: string; at: bigint }>, incomePayments: [] as bigint[],
    step: "ok" as Outcome, stepSubmits: 0,
    withdraw: "ok" as Outcome, forward: "ok" as Outcome, forwards: [] as Transaction[], withdrawSubmits: 0, rpcDown: false, horizonDown: false,
    /** The USDC in the organizer's Personal wallet, what becomes of its payments to the exchange, and each one that landed. */
    personal: 0n, onward: "ok" as Outcome, onwards: [] as Transaction[], sentOn: [] as Array<{ id: string; amount: string; memo: string; to: string }>,
    /** How many more times a node still answers the Personal wallet's number from before its last payment. */
    stale: 0,
    /** Something that happens between the claim and the payment to the exchange. */
    afterClaim: () => {},
    /** Hashes the RPC does not know, as after its few days of history: every one, or only the exchange payments. */
    forgets: "none" as "none" | "payments" | "all",
    /** The fee sponsor refuses before anything is sent. */
    sponsorRefuses: false,
    /** Each signed-in wallet's own sequence number: two payments reviewed at once share one, so one of them can land. */
    sequences: new Map<string, bigint>(),
    /** Causes launched here, oldest first (cause 7 was there before), what a launch's envelope does, and who holds the organizer's @username. */
    launched: [] as Row[], launch: "ok" as Outcome, launchSubmits: 0, usernameHolder: ORGANIZER.publicKey(),
    /** Another cause launched between the review and this one: the envelope was built for an id that is taken. */
    raced: false,
    /** The signers Horizon lists for any account beside its own key, and the weight of that key. */
    otherSigners: [] as Row[], masterWeight: 1,
    gifts: [] as Array<{ donor: string; amount: bigint; tip: bigint }>, vaultTips: 0n, salapiTips: 0n,
    /** What the contract owes the donor once refunds are open, what it paid them, and every payout. Each part is paid once. */
    owed: { share: 0n, income: 0n }, taken: { share: 0n, income: 0n }, refunds: [] as Array<{ donor: string; payout: bigint }>, salapiFees: 0n, vaultFees: 0n,
    /** Accounts that cannot receive USDC, beside the exchange's own settings. */
    lines: new Map<string, "no_account" | "no_trustline" | "unauthorized">(),
    /** The donor's own money, and what the contract answers when it refuses. */
    usdc: 1_000n * USD, giftRefusal: "",
    /** Database writes that fail, as "table:insert" or "table:update". */
    broken: new Set<string>(),
    exchange: { memoRequired: false, trustline: true, missing: false, limit: "922337203685.4775807", ...setup.exchange },
    /** Ledgers the RPC node that reads the account is behind. */
    behind: 0n,
    /** Something that happens between the withdrawal and the payment to the exchange. */
    afterWithdraw: () => {},
    /** Something that happens while a payment to the exchange is being built: its row was read, and not saved yet. */
    beforePayment: (): unknown => undefined,
    /** Payments sent and not in a ledger yet, and the withdrawal each exchange payment that landed was for. */
    late: [] as Array<{ maxTime: bigint; land: () => void }>, paidFor: [] as string[],
    /** What became of the payments back to donors: the outcome of the next one, and each that landed. */
    giveBack: "ok" as Outcome, returned: [] as Array<{ id: string; to: string; amount: string; memo: string }>,
    /** How far behind the ledger Horizon's own history is, in seconds. */
    horizonBehind: 0n,
  };
  /** The oldest payment still on its way lands now, unless it expired. False when there is none. */
  function landLate(): boolean {
    const next = chain.late.shift();
    if (next && next.maxTime >= chain.now) next.land();
    return !!next;
  }
  const viewer = { ownerId: setup.owner ?? OWNER, address: setup.address ?? ORGANIZER.publicKey(), signedIn: true };
  const env: Record<string, string | undefined> = { SALAPI_CAUSE_V5: setup.phase ?? "preview", WALLET_ENC_KEY: process.env.WALLET_ENC_KEY,
    CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET: setup.attestorSecret ?? ATTESTOR.secret(),
    SALAPI_USDC_ROLLOUT_OWNERS: setup.creators ?? OWNER, NEXT_PUBLIC_SITE_URL: "https://salapi.app", ...(setup.practice ? { CAUSE_V5_PRACTICE_EXCHANGE: PRACTICE.publicKey() } : {}) };

  // ── Database ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const tables: Record<string, Row[]> = {
    cause_v5_withdrawals: [], cause_v5_returns: [], cause_v5_left_gifts: [], cause_v5_income_sends: [], wallet_activity_withdrawals: [], cause_campaign_v2_operations: [], cause_campaign_v2_proofs: [], cause_reports: [], cause_controls: [], cause_v2_donor_display: [],
    cause_wallets: [{ draft_id: DRAFT, owner_id: OWNER, contract_id: IDS.v5, campaign_id: "7", public_key: CAUSE_WALLET.publicKey(), state: "ready",
      secret_cipher: walletCrypto.encryptSecret(CAUSE_WALLET.secret(), `cause-wallet:v5:${CAUSE_WALLET.publicKey()}`) }],
    cause_campaign_v2_drafts: [{ draft_id: DRAFT, owner_id: OWNER, status: "published", contract_id: IDS.v5, campaign_id: "7" }],
    wallets: [{ user_id: OWNER, custody: setup.custody ?? "server" }, { user_id: STRANGER, custody: "server" }, { user_id: GIVER, custody: "server" }],
  };
  function guard(row: Row, change: Row) {
    for (const column of Object.keys(change)) assert.ok(UPDATABLE.has(column), `${column} is not granted`);
    const next = { ...row, ...change };
    assert.ok(STEPS[String(row.status)].includes(String(next.status)), `${row.status} cannot become ${next.status}`);
    if (next.donated_units !== row.donated_units) assert.deepEqual([row.status, next.status, BigInt(String(next.donated_units)) >= BigInt(String(row.gross_units))], ["withdrawing", "held", true], "kept once, as it lands");
    if (ADDRESS.some(column => next[column] !== row[column])) {
      assert.deepEqual([row.status, next.status], ["held", "held"], "an address changes only while the money waits in the cause wallet");
      assert.deepEqual(Object.keys(change).filter(column => !ADDRESS.includes(column) && column !== "updated_at"), [], "and nothing else changes with it");
      next.earlier_addresses = [...row.earlier_addresses as Row[], Object.fromEntries(ADDRESS.map(column => [column, row[column]]))];
    }
    if (row.status === "held" && next.status === "forwarding") {
      assert.equal(next.forward_attempts, Number(row.forward_attempts) + 1);
      assert.notEqual(next.forward_hash, row.forward_hash);
      if (row.forward_sequence !== null) assert.equal(next.forward_sequence, row.forward_sequence, "a repeated payment reuses its number");
    }
    return next;
  }
  /** The triggers, checks and unique indexes of 20261224130000. */
  const refusal = (code: string, message: string) => ({ data: null, error: { code, message } });
  function saveReturns(incoming: Row[]) {
    const rows = tables.cause_v5_returns, key = (row: Row) => `${row.withdrawal_id} ${row.wallet_address ?? ""}`;
    const added = incoming.map((row): Row => ({ id: randomUUID(), wallet_address: null, status: "waiting", attempts: 0, payment_hash: null, payment_inner_hash: null, payment_sequence: null,
      payment_max_time: null, paid_at: null, created_at: new Date(Number(chain.now) * 1000).toISOString(), ...row }));
    if (new Set([...rows, ...added].map(key)).size !== rows.length + added.length) return refusal("23505", "duplicate");
    for (const id of new Set(added.map(row => row.withdrawal_id))) {
      const taken = tables.cause_v5_withdrawals.find(row => row.id === id), parts = [...rows, ...added].filter(row => row.withdrawal_id === id).map(row => BigInt(String(row.units)));
      if (taken?.status !== "returning" || parts.some(units => units <= 0n) || parts.reduce((sum, units) => sum + units, 0n) !== BigInt(String(taken.arrive_units))) return refusal("P0001", "the parts must add up");
    }
    rows.push(...added);
    return { data: added, error: null };
  }
  function moveReturn(row: Row, change: Row) {
    for (const column of Object.keys(change)) assert.ok(RETURNS_UPDATABLE.has(column), `${column} is not granted`);
    const next = { ...row, ...change }, others = tables.cause_v5_returns.filter(other => other.withdrawal_id === row.withdrawal_id);
    assert.ok(RETURN_STEPS[String(row.status)].includes(String(next.status)), `${row.status} cannot become ${next.status}`);
    assert.equal(next.status === "paid", next.paid_at !== null);
    if (next.status === "paying") {
      assert.ok(next.wallet_address !== null && next.payment_hash !== row.payment_hash && next.attempts === Number(row.attempts) + 1);
      if (others.some(other => other !== row && other.status === "paying")) return refusal("23505", "duplicate");
      const number = BigInt(String(next.payment_sequence));
      if (others.some(other => other.payment_sequence !== null && (other.status === "paid" ? BigInt(String(other.payment_sequence)) >= number : BigInt(String(other.payment_sequence)) > number)))
        return refusal("P0001", "another payment already used that number");
    }
    return Object.assign(row, next) && null;
  }
  /** The trigger and the checks of 20261224110000. */
  function incomeGuard(row: Row, change: Row) {
    for (const column of Object.keys(change)) assert.ok(INCOME_UPDATABLE.has(column), `${column} is not granted`);
    const next = { ...row, ...change }, differs = (column: string) => next[column] !== row[column];
    assert.ok(!differs("status") || INCOME_STEPS[String(row.status)].includes(String(next.status)), `${row.status} cannot become ${next.status}`);
    assert.ok(!["amount_units", "claimed_at"].some(differs) || row.status === "claiming", "what the claim paid is recorded once");
    if (row.status === "held" && next.status === "sending") {
      assert.equal(next.forward_attempts, Number(row.forward_attempts) + 1);
      assert.notEqual(next.forward_hash, row.forward_hash);
    } else assert.ok(!FORWARD.some(differs), "a sent payment never changes its hash or number");
    assert.ok(next.status === "kept" || (next.amount_units === null) === ["claiming", "not_claimed"].includes(String(next.status)), "an amount is known once the claim landed");
    assert.ok(!["sending", "sent"].includes(String(next.status)) || FORWARD.every(column => next[column] !== null));
    return next;
  }
  /** The photo store: path to bytes. */
  const files = new Map<string, Uint8Array>(), types = new Map<string, string>();
  const storage = { from: (bucket: string) => {
    assert.ok(["cause-campaign-v2-proof", "cause-campaign-v1-media", "cause-campaign-v1-beneficiary-proof"].includes(bucket), bucket);
    return {
      async upload(path: string, bytes: Uint8Array, options: { upsert?: boolean; contentType?: string }) {
        if (files.has(path) && !options.upsert) return { data: null, error: { message: "already there" } };
        files.set(path, new Uint8Array(bytes)); types.set(path, options.contentType ?? ""); return { data: { path }, error: null };
      },
      async download(path: string) { const bytes = files.get(path); return bytes ? { data: new Blob([bytes as BlobPart], { type: types.get(path) }), error: null } : { data: null, error: { message: "missing" } }; },
      async remove(paths: string[]) { for (const path of paths) files.delete(path); return { data: [], error: null }; },
    };
  } };
  const from = (name: string) => {
    calls.push(`db:${name}`);
    const rows = tables[name];
    assert.ok(rows, `unexpected table ${name}`);
    const missing = setup.tableMissing && name === "cause_v5_withdrawals" || setup.returnsMissing && (name === "cause_v5_returns" || name === "cause_v5_left_gifts") || setup.incomeTableMissing && name === "cause_v5_income_sends";
    const filters: Array<(row: Row) => boolean> = [];
    let change: Row | null = null, inserted: Row | null = null, ignoreOn = "", first = 0, limit = Infinity;
    const sorted: { by: string; ascending: boolean }[] = [];
    const run = async () => {
      await Promise.resolve();
      if (missing) return { data: null, error: { code: "PGRST205", message: "missing" } };
      if (change && "donated_units" in change && setup.returnsMissing) return { data: null, error: { code: "PGRST204", message: "Could not find the 'donated_units' column" } };
      if (change && "destination" in change && setup.addressFixed) return { data: null, error: { code: "42501", message: "permission denied" } };
      if (chain.broken.has(`${name}:${inserted ? "insert" : change ? "update" : "read"}`)) return { data: null, error: { code: "57014", message: "timeout" } };
      if (change?.status === "returning" && setup.returnsMissing) return refusal("23514", "violates check constraint cause_v5_withdrawals_status_check");
      if (inserted && name === "cause_v5_returns") return saveReturns([inserted].flat());
      if (inserted && name === "cause_v5_income_sends") {
        const row: Row = { id: randomUUID(), status: "claiming", claimed_at: null, amount_units: null, forward_attempts: 0, forward_hash: null, forward_inner_hash: null,
          forward_sequence: null, forward_max_time: null, forwarded_at: null, created_at: new Date(Number(chain.now) * 1000 + rows.length).toISOString(), ...inserted };
        if (rows.some(other => other.claim_hash === row.claim_hash || other.contract_id === row.contract_id && other.campaign_id === row.campaign_id && INCOME_STEPS[String(other.status)].length))
          return { data: null, error: { code: "23505", message: "duplicate" } };
        rows.push(row);
        return { data: [{ ...row }], error: null };
      }
      if (inserted && name !== "cause_v5_withdrawals") {
        const incoming: Row = inserted;
        if (ignoreOn && rows.some(other => other[ignoreOn] === incoming[ignoreOn])) return { data: [], error: null };
        const row: Row = { operation_id: randomUUID(), proof_id: randomUUID(), created_at: new Date(Number(chain.now) * 1000 + rows.length).toISOString(), ...inserted };
        if (name === "cause_campaign_v2_operations") {
          if (rows.some(other => other.contract_id === row.contract_id && other.transaction_hash === row.transaction_hash)) return { data: null, error: { code: "23505", message: "duplicate" } };
          assert.match(String(row.campaign_id), /^[1-9]\d{0,19}$/);
        }
        rows.push(row);
        return { data: [{ ...row }], error: null };
      }
      if (inserted) {
        const row: Row = { id: randomUUID(), status: "withdrawing", withdrawn_at: null, forward_attempts: 0, forward_hash: null, forward_inner_hash: null,
          forward_sequence: null, forward_max_time: null, forwarded_at: null, seen_at: null, earlier_addresses: [], donated_units: null, created_at: new Date(1_800_000_000_000 + rows.length).toISOString(), ...inserted };
        const same = (other: Row) => other.contract_id === row.contract_id && other.campaign_id === row.campaign_id;
        if (rows.some(other => same(other) && (OPEN.includes(String(other.status)) || other.status !== "not_withdrawn" && other.withdrawal_index === row.withdrawal_index)))
          return { data: null, error: { code: "23505", message: "duplicate" } };
        rows.push(row);
        return { data: [row], error: null };
      }
      let hits = rows.filter(row => filters.every(filter => filter(row)));
      if (change && name === "cause_v5_returns") {
        for (const row of hits) { const refused = moveReturn(row, change); if (refused) return refused; }
        return { data: hits.map(row => ({ ...row })), error: null };
      }
      if (change) for (const row of hits) Object.assign(row, name === "cause_v5_withdrawals" ? guard(row, change) : name === "cause_v5_income_sends" ? incomeGuard(row, change) : change);
      if (sorted.length) hits = hits.toSorted((a, b) => sorted.map(({ by, ascending }) => String(a[by]).localeCompare(String(b[by]), "en", { numeric: true }) * (ascending ? 1 : -1)).find(Boolean) ?? 0);
      return { data: hits.slice(first, first + limit).map(row => ({ ...row })), error: null };
    };
    const query = {
      select: () => query, abortSignal: () => query,
      eq(column: string, value: unknown) { filters.push(row => row[column] === value); return query; },
      neq(column: string, value: unknown) { filters.push(row => row[column] !== value); return query; },
      in(column: string, values: unknown[]) { filters.push(row => values.includes(row[column])); return query; },
      lt(column: string, value: number) { filters.push(row => Number(row[column]) < value); return query; },
      gte(column: string, value: string) { filters.push(row => String(row[column]) >= value); return query; },
      is(column: string, value: unknown) { filters.push(row => row[column] === value); return query; },
      not(column: string, _is: "is", value: null) { filters.push(row => row[column] !== value); return query; },
      order(column: string, options?: { ascending?: boolean }) { sorted.push({ by: column, ascending: options?.ascending ?? true }); return query; },
      limit(count: number) { limit = count; return query; },
      range(from: number, to: number) { first = from; limit = to - from + 1; return query; },
      insert(row: Row) { inserted = row; return query; },
      upsert(row: Row, options?: { onConflict?: string; ignoreDuplicates?: boolean }) {
        inserted = name === "cause_wallets" ? { contract_id: null, campaign_id: null, state: "pending", ...row } : row;
        ignoreOn = options?.ignoreDuplicates ? options.onConflict ?? "" : "";
        return query;
      },
      update(values: Row) { change = values; return query; },
      async maybeSingle() { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; },
      async single() { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; },
      then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return run().then(resolve, reject); },
    };
    return query;
  };

  // ── Stellar ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const campaign = () => ({
    id: 7n, config: { creator: chain.creator, cause_wallet: CAUSE_WALLET.publicKey(), token: IDS.usdcSac, organizer_fee_bps: 300, goal: chain.goal, deadline: chain.deadline },
    ...(chain.staleText > 0 && chain.staleText-- ? chain.before : chain.text), created_at: chain.createdAt, kyc_waived: true,
    state: [chain.state], donated: chain.donated, donor_count: 4, tips: 0n, withdrawn: chain.withdrawn, withdrawal_count: chain.count, refunded: 0n, forfeited: 0n,
    income_held: chain.income, fee_held: chain.income, fee_base: chain.withdrawn - chain.proven, income_claimable: chain.claimable, income_claimed: chain.claimed,
    proof_count: chain.proofs.length, last_proof_at: chain.proofs.at(-1)?.at ?? null,
    frozen_at: chain.frozenAt, swept_at: null, unlisted: chain.unlisted,
  });
  /** What the network does with an envelope. `apply` moves the money when it lands. */
  function submit(outcome: Outcome, hash: string, apply: () => sdk.xdr.ScVal | void) {
    if (outcome === "ok" || outcome === "landed-unseen") { const value = apply() ?? undefined; chain.transactions.set(hash, { status: "SUCCESS", at: Number(chain.now), value, order: chain.transactions.size + 1 }); }
    if (outcome === "failed") chain.transactions.set(hash, { status: "FAILED", at: Number(chain.now), order: chain.transactions.size + 1 });
    return outcome === "ok" ? { ok: true, hash, value: null } : { ok: false, hash, error: "unknown", ...(outcome === "refused" || outcome === "failed" ? {} : { pending: true }) };
  }
  function pay(transaction: Transaction, outcome: Outcome, withdrawal: string, landed?: (payment: { amount: string; memo: string; to: string }) => void) {
    if (outcome === "late") {
      chain.late.push({ maxTime: BigInt(transaction.timeBounds!.maxTime), land: () => { pay(transaction, "landed-unseen", withdrawal, landed); } });
      return submit("lost", hashOf(transaction), () => {});
    }
    const [payment] = transaction.operations;
    assert.equal(payment.type, "payment");
    if (payment.type !== "payment") throw new Error("unreachable");
    if ((outcome === "ok" || outcome === "landed-unseen") && (BigInt(transaction.sequence) !== chain.sequence + 1n || BigInt(transaction.timeBounds!.maxTime) < wall()))
      return submit("lost", hashOf(transaction), () => {});
    if (outcome === "failed") chain.sequence += 1n;
    return submit(outcome, hashOf(transaction), () => {
      chain.sequence += 1n;
      if (landed) { landed({ amount: payment.amount, memo: String(transaction.memo.value ?? ""), to: payment.destination }); return; }
      chain.paidFor.push(withdrawal);
      chain.exchangePayments.push({ amount: payment.amount, memo: String(transaction.memo.value ?? ""), sequence: transaction.sequence, to: payment.destination });
    });
  }
  /** The Personal wallet pays the exchange: its own next number, before it expires, and never more than it holds. */
  function payOn(transaction: Transaction, outcome: Outcome, id: string): ReturnType<typeof submit> {
    const hash = hashOf(transaction), sequence = sequenceOf(transaction.source), [payment] = transaction.operations;
    if (payment.type !== "payment") throw new Error("only a payment leaves the Personal wallet");
    if (outcome === "late") {
      chain.late.push({ maxTime: BigInt(transaction.timeBounds!.maxTime), land: () => { payOn(transaction, "landed-unseen", id); } });
      return submit("lost", hash, () => {});
    }
    const lands = outcome === "ok" || outcome === "landed-unseen";
    if (lands && (BigInt(transaction.sequence) !== sequence + 1n || BigInt(transaction.timeBounds!.maxTime) < wall())) return submit("refused", hash, () => {});
    if (lands || outcome === "failed") chain.sequences.set(transaction.source, sequence + 1n);
    const units = BigInt(payment.amount.replace(".", ""));
    return submit(lands && units > chain.personal ? "failed" : outcome, hash, () => {
      chain.personal -= units;
      chain.sentOn.push({ id, amount: payment.amount, memo: String(transaction.memo.value ?? ""), to: payment.destination });
    });
  }
  const { u64, i128, u32, str, bytes, addr } = { u64: (v: bigint | number) => sdk.nativeToScVal(BigInt(v), { type: "u64" }), i128: (v: bigint) => sdk.nativeToScVal(v, { type: "i128" }),
    u32: (v: number) => sdk.nativeToScVal(v, { type: "u32" }), str: (v: string) => sdk.nativeToScVal(v, { type: "string" }),
    bytes: (v: Uint8Array) => sdk.xdr.ScVal.scvBytes(Buffer.from(v)), addr: (v: string) => new sdk.Address(v).toScVal() };
  const prepared = new Map<string, { gross: bigint; index: number; note: string }>();
  /** The checks of the contract's `withdraw`, permit signature included. */
  function contractWithdraw(args: sdk.xdr.ScVal[]) {
    const [id, gross, note, attestation, signature] = args;
    const permit = sdk.scValToNative(attestation) as Record<string, unknown>;
    assert.equal(sdk.scValToNative(id), 7n);
    assert.ok(ATTESTOR.verify(attestation.toXDR(), Buffer.from(sdk.scValToNative(signature) as Uint8Array)), "the permit is signed by the pinned key");
    assert.equal(permit.domain, "salapi:cause:v5:withdraw:1");
    assert.equal(Buffer.from(permit.network_id as Uint8Array).toString("hex"), sha256(Networks.TESTNET).toString("hex"));
    assert.deepEqual([permit.contract_id, permit.campaign_id, permit.gross, permit.withdrawal_index], [IDS.v5, 7n, sdk.scValToNative(gross), chain.count]);
    assert.equal(Buffer.from(permit.note_hash as Uint8Array).toString("hex"), sha256(String(sdk.scValToNative(note))).toString("hex"));
    assert.equal(permit.issued_at, chain.now);
    assert.equal(permit.expires_at, chain.now + 300n);
    return { gross: sdk.scValToNative(gross) as bigint, index: chain.count, note: String(sdk.scValToNative(note)) };
  }
  const validGoal = (goal: bigint) => assert.ok(goal > 0n && goal < 1n << 63n, "InvalidGoal");
  /** The contract's `valid_metadata`, in bytes. */
  function validMetadata([title, category, summary, uri, hash, photos]: [string, string, string, string, Uint8Array, number]) {
    for (const [value, min, max] of [[title, 3, 90], [category, 1, 40], [summary, 40, 280], [uri, 1, 512]] as const) {
      const size = Buffer.byteLength(value);
      assert.ok(size >= min && size <= max, "InvalidMetadata");
    }
    assert.ok(photos >= 3 && photos <= 7 && hash.length === 32 && hash.some(Boolean), "InvalidMetadata");
  }
  /** The checks of the contract's `create`, permit signature and byte limits included. The new cause, not saved yet. */
  function contractCreate(args: sdk.xdr.ScVal[]): Row {
    const [config, title, category, summary, uri, hash, photos] = args.slice(0, 7).map(arg => sdk.scValToNative(arg)) as [Row, string, string, string, string, Uint8Array, number];
    const attestation = args[7], permit = sdk.scValToNative(attestation) as Row;
    assert.equal(args.length, 9);
    for (const struct of [args[0], attestation]) {
      const names = (struct as unknown as { map: Array<{ key: sdk.xdr.ScVal }> }).map.map(entry => String(sdk.scValToNative(entry.key)));
      assert.deepEqual(names, names.toSorted((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))), "a contract struct is read with its fields in byte order");
    }
    assert.ok(ATTESTOR.verify(attestation.toXDR(), Buffer.from(sdk.scValToNative(args[8]) as Uint8Array)), "the permit is signed by the pinned key");
    assert.deepEqual([permit.domain, permit.contract_id, permit.creator, permit.cause_wallet], ["salapi:cause:v5:create:1", IDS.v5, config.creator, config.cause_wallet]);
    assert.equal(Buffer.from(permit.network_id as Uint8Array).toString("hex"), sha256(Networks.TESTNET).toString("hex"));
    assert.deepEqual(permit.metadata_hash, hash);
    assert.ok((permit.issued_at as bigint) <= chain.now && chain.now - (permit.issued_at as bigint) <= 300n && permit.expires_at === (permit.issued_at as bigint) + 300n);
    const deadline = config.deadline as bigint, goal = config.goal as bigint;
    assert.ok(deadline >= chain.now + 86_400n && deadline <= chain.now + 365n * 86_400n, "InvalidDeadline");
    assert.ok(config.token === IDS.usdcSac && Number(config.organizer_fee_bps) <= 500 && Number(config.organizer_fee_bps) % 50 === 0 && config.creator !== config.cause_wallet, "InvalidTerms");
    validGoal(goal);
    validMetadata([title, category, summary, uri, hash, photos]);
    return { ...campaign(), id: 8n + BigInt(chain.launched.length), config, title, category, summary, metadata_uri: uri, metadata_hash: hash, photo_count: photos, kyc_waived: permit.testnet_waiver,
      state: ["Open"], donated: 0n, donor_count: 0, withdrawn: 0n, withdrawal_count: 0, income_held: 0n, fee_held: 0n, fee_base: 0n, income_claimable: 0n, income_claimed: 0n,
      proof_count: 0, last_proof_at: null, frozen_at: null, created_at: chain.now };
  }
  function submitCreate(xdr: string, args: sdk.xdr.ScVal[]) {
    chain.launchSubmits++;
    const hash = sha256(xdr).toString("hex");
    assert.ok(tables.cause_campaign_v2_drafts.some(row => row.transaction_hash === hash && row.status === "submitted"), "the hash is saved before the launch is submitted");
    if (chain.sponsorRefuses) return { ok: false, error: "sponsor limit" };
    const cause = contractCreate(args);
    const sent = submit(chain.raced ? "failed" : chain.launch, hash, () => { chain.launched.push(cause); });
    return sent.ok ? { ...sent, value: cause.id } : sent;
  }
  /** The contract's `quote`: each part once, 1% + 1% off the share unless the cause was stopped, and income only then. */
  function refundQuote(donor: string) {
    const frozen = chain.state === "Frozen", mine = donor === DONOR.publicKey() && (frozen || chain.state === "Refunding");
    const share = mine && chain.taken.share === 0n ? chain.owed.share : 0n, income = mine && frozen && chain.taken.income === 0n ? chain.owed.income : 0n;
    const cut = frozen ? 0n : share / 100n;
    return { share, vault_fee: cut, salapi_fee: cut, income, payout: share - 2n * cut + income };
  }
  /** `set_paused`, `set_unlisted`, `end`, `edit_metadata` and `update_goal`: what the contract refuses them for, and what they change. */
  const SETTINGS = ["set_paused", "set_unlisted", "end", "edit_metadata", "update_goal"];
  const settingRefused = (method: string) => method === "set_unlisted" ? chain.frozenAt !== null : !["Open", "Paused"].includes(chain.state);
  function applySetting(method: string, [, ...values]: unknown[]) {
    const value = values[0];
    if (method === "update_goal") { validGoal(value as bigint); chain.goal = value as bigint; }
    else if (method === "edit_metadata") {
      const text = values as [string, string, string, string, Uint8Array, number];
      validMetadata(text);
      chain.before = chain.text;
      chain.text = { title: text[0], category: text[1], summary: text[2], metadata_uri: text[3], metadata_hash: new Uint8Array(text[4]), photo_count: text[5] };
    } else if (method === "set_unlisted") chain.unlisted = value as boolean;
    else if (method === "set_paused") chain.state = value ? "Paused" : "Open";
    else Object.assign(chain, { deadline: chain.now, state: "Ended" });
  }
  /** `post_proof`, `claim_income`, `donate`, `refund` and the settings, as the contract does them. */
  function submitStep(xdr: string, { method, args }: { method: string; args: sdk.xdr.ScVal[] }) {
    chain.stepSubmits++;
    const hash = sha256(xdr).toString("hex");
    // Already failed: its twin from another tab landed in between, so this one no longer can.
    assert.ok(tables.cause_campaign_v2_operations.some(row => row.transaction_hash === hash && row.status !== "confirmed"), "the hash is saved before the step is submitted");
    if (chain.sponsorRefuses) return { ok: false, error: "sponsor limit" };
    const transaction = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction, sequence = sequenceOf(transaction.source);
    if (chain.step === "late") {
      chain.late.push({ maxTime: BigInt(transaction.timeBounds!.maxTime), land: () => {
        const { step, sponsorRefuses } = chain;
        Object.assign(chain, { step: "landed-unseen", sponsorRefuses: false });
        try { submitStep(xdr, { method, args }); } finally { Object.assign(chain, { step, sponsorRefuses }); }
      } });
      return submit("lost", hash, () => {});
    }
    if (chain.step !== "lost" && (BigInt(transaction.sequence) !== sequence + 1n || BigInt(transaction.timeBounds!.maxTime) < wall()))
      return submit("refused", hash, () => {});
    if (chain.step === "ok" || chain.step === "landed-unseen" || chain.step === "failed") chain.sequences.set(transaction.source, sequence + 1n);
    // The contract refuses it, once it is in a ledger. One that was lost never gets there.
    const lands = chain.step === "ok" || chain.step === "landed-unseen";
    if (lands && method === "claim_income" && chain.claimable === 0n) return submit("failed", hash, () => {});
    if (lands && method === "refund" && refundQuote(transaction.source).payout === 0n) return submit("failed", hash, () => {});
    if (lands && SETTINGS.includes(method) && settingRefused(method)) return submit("failed", hash, () => {});
    let value: unknown = null;
    const sent = submit(chain.step, hash, () => {
      if (SETTINGS.includes(method)) return applySetting(method, args.map(arg => sdk.scValToNative(arg)));
      if (method === "claim_income") {
        const paid = chain.claimable;
        value = paid; chain.incomePayments.push(paid); chain.claimed += paid; chain.personal += paid; chain.claimable = 0n;
        chain.afterClaim();
        return i128(paid);
      }
      if (method === "donate") {
        const [, donor, amount, tip] = args.map(arg => sdk.scValToNative(arg)) as [bigint, string, bigint, bigint];
        const { vault, salapi, organizer } = tipSplit(tip);
        chain.gifts.push({ donor, amount, tip }); chain.donated += amount; chain.income += organizer; chain.vaultTips += vault; chain.salapiTips += salapi; chain.usdc -= amount + tip;
        return;
      }
      if (method === "refund") {
        const paid = refundQuote(sdk.scValToNative(args[1]) as string);
        value = paid; chain.taken = { share: chain.taken.share + paid.share, income: chain.taken.income + paid.income };
        chain.refunds.push({ donor: transaction.source, payout: paid.payout }); chain.vaultFees += paid.vault_fee; chain.salapiFees += paid.salapi_fee; chain.usdc += paid.payout;
        return sdk.nativeToScVal(paid, { type: Object.fromEntries(Object.keys(paid).map(name => [name, ["symbol", "i128"]])) });
      }
      chain.proofs.push({ hash: Buffer.from(sdk.scValToNative(args[1]) as Uint8Array).toString("hex"), at: chain.now });
      chain.claimable += chain.income; chain.income = 0n; chain.proven = chain.withdrawn;
    });
    return sent.ok ? { ...sent, value } : sent;
  }
  const sequenceOf = (address: string) => chain.sequences.get(address) ?? 9n;
  const wall = () => chain.now;
  const stellar = strict("stellar", {
    CONTRACTS: { tokenXlmSac: IDS.xlmSac, tokenUsdcSac: IDS.usdcSac, causeCampaignV3Usdc: IDS.v3, causeCampaignV4Usdc: IDS.v4, causeCampaignV5Usdc: IDS.v5, disasterV4Usdc: IDS.usdcVault, usernameRegistry: USERNAMES },
    causeCampaignV1Id: () => IDS.v1, causeCampaignV2Id: () => IDS.v2, disasterV4Id: () => IDS.legacyVault,
    RPC_URL: "https://isolated.invalid", HORIZON: "https://horizon.isolated.invalid",
    NETWORK_FEE_SPONSOR_UNAVAILABLE: "sponsor down", NETWORK_FEE_SPONSOR_DAILY_LIMIT: "sponsor limit", NETWORK_FEE_SPONSOR_FEE_CAP: "sponsor cap",
    sc: { u64, i128, u32, str, bytes, addr, bool: (v: boolean) => sdk.nativeToScVal(v) },
    async readContract(contractId: string, method: string, args: sdk.xdr.ScVal[] = []) {
      calls.push(`read:${method}`);
      if (contractId === USERNAMES) return method === "resolve" ? chain.usernameHolder : chain.usernameHolder === sdk.scValToNative(args[0]) ? "books_for_malaya" : null;
      assert.equal(contractId, IDS.v5);
      if (chain.rpcDown) throw new Error("RPC down");
      if (chain.broken.has("rpc:silent")) return new Promise(() => {});
      if (method === "version") return 5;
      if (method === "config") return [IDS.usdcSac, FEE_WALLETS[1], FEE_WALLETS[0], new Uint8Array(ATTESTOR.rawPublicKey())];
      if (method === "clock") return chain.now;
      if (method === "campaign") {
        const id = sdk.scValToNative(args[0]) as bigint, cause = id === 7n ? campaign() : chain.launched.find(item => item.id === id);
        if (!cause) throw new Error("HostError: Error(Contract, #1)");
        return cause;
      }
      if (method === "campaigns") {
        const [before, limit] = args.map(value => sdk.scValToNative(value)) as [bigint, number];
        assert.ok(limit >= 1 && limit <= 20, "the contract's page limit");
        return [campaign() as Row, ...chain.launched].filter(cause => before === 0n || (cause.id as bigint) < before).toReversed().slice(0, limit);
      }
      if (method === "proofs") {
        const [, start, limit] = args.map(value => sdk.scValToNative(value) as number);
        assert.ok(limit >= 1 && limit <= 20, "the contract's page limit");
        return chain.proofs.slice(start, start + limit).map(proof => ({ hash: new Uint8Array(Buffer.from(proof.hash, "hex")), posted_at: proof.at }));
      }
      if (method === "donor") {
        const donor = sdk.scValToNative(args[1]) as string;
        const mine = chain.gifts.filter(gift => gift.donor === donor);
        const taken = donor === DONOR.publicKey() ? chain.taken : { share: 0n, income: 0n };
        return { total: mine.reduce((sum, gift) => sum + gift.amount, 0n), tips: mine.reduce((sum, gift) => sum + gift.tip, 0n), refunded: taken.share, income_refunded: taken.income };
      }
      if (method === "refund_quote") return refundQuote(sdk.scValToNative(args[1]) as string);
      throw new Error(`unexpected read ${method}`);
    },
    prewarmSubmission: () => {}, txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    async prepareContractCallAs(sourceAddress: string, contractId: string, method: string, args: sdk.xdr.ScVal[]) {
      assert.deepEqual([sourceAddress, contractId], [method === "donate" || method === "refund" ? viewer.address : ORGANIZER.publicKey(), IDS.v5]);
      assert.ok(["withdraw", "post_proof", "claim_income", "donate", "refund", "create", ...SETTINGS].includes(method));
      if (method === "donate" && chain.giftRefusal) throw new Error(chain.giftRefusal);
      const transaction = new TransactionBuilder(new Account(sourceAddress, sequenceOf(sourceAddress).toString()), { fee: "100", networkPassphrase: Networks.TESTNET,
        timebounds: { minTime: 0, maxTime: Number(chain.now) + 120 } }).addOperation(new sdk.Contract(contractId).call(method, ...args)).build();
      if (method === "create") contractCreate(args);
      if (method === "withdraw") prepared.set(transaction.toXDR(), contractWithdraw(args));
      return { transactionXdr: transaction.toXDR(), feeStroops: "100", maxTime: transaction.timeBounds!.maxTime };
    },
    preparedContractCallHashAs(signing: string, xdr: string, expected: { method: string; args: sdk.xdr.ScVal[] }) {
      const signer = SIGNERS.get(viewer.address);
      assert.equal(signing, signer?.secret(), "signed by the signed-in wallet");
      const [operation] = (TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction).operations;
      const rebuilt = new TransactionBuilder(new Account(ORGANIZER.publicKey(), "9"), { fee: "100", networkPassphrase: Networks.TESTNET })
        .addOperation(new sdk.Contract(IDS.v5).call(expected.method, ...expected.args)).setTimeout(60).build().operations[0];
      assert.equal(JSON.stringify(operation), JSON.stringify(rebuilt), "Confirm rebuilds the very call that was reviewed");
      return createHash("sha256").update(xdr).digest("hex");
    },
    async submitPreparedContractCallAs(_signing: string, xdr: string, expected: { method: string; args: sdk.xdr.ScVal[] }) {
      if (expected.method === "create") return submitCreate(xdr, expected.args);
      if (expected.method !== "withdraw") return submitStep(xdr, expected);
      chain.withdrawSubmits++;
      const saved = tables.cause_v5_withdrawals.at(-1);
      const hash = createHash("sha256").update(xdr).digest("hex");
      assert.equal(saved?.withdraw_hash, hash, "the hash is saved before the withdrawal is submitted");
      const call = prepared.get(xdr)!;
      const transaction = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
      const land = (outcome: Outcome) => {
        const landing = outcome === "ok" || outcome === "landed-unseen", sequence = sequenceOf(transaction.source);
        if (landing && (BigInt(transaction.sequence) !== sequence + 1n || BigInt(transaction.timeBounds!.maxTime) < wall())) return submit("refused", hash, () => {});
        if (landing) chain.sequences.set(transaction.source, sequence + 1n);
        if (landing && (call.index !== chain.count || chain.state === "Frozen")) return submit("failed", hash, () => {});
        return submit(outcome, hash, () => {
          chain.withdrawn += call.gross; chain.count += 1; chain.income += withdrawSplit(call.gross, 300).organizer;
          chain.afterWithdraw();
        });
      };
      if (chain.withdraw !== "late") return land(chain.withdraw);
      chain.late.push({ maxTime: BigInt(transaction.timeBounds!.maxTime), land: () => { land("landed-unseen"); } });
      return submit("lost", hash, () => {});
    },
    signedPaymentHash: (transaction: Transaction) => { assert.equal(transaction.signatures.length, 1); return hashOf(transaction); },
    async submitSignedPayment(transaction: Transaction) {
      const part = tables.cause_v5_returns.find(row => row.payment_hash === hashOf(transaction));
      if (part) {
        assert.ok(part.status === "paying" && part.payment_inner_hash === hashOf(transaction), "both hashes are saved before the payment is submitted");
        if (chain.sponsorRefuses) return { ok: false, error: "sponsor limit" };
        return pay(transaction, chain.giveBack, "", payment => { chain.returned.push({ id: String(part.id), ...payment }); });
      }
      chain.forwards.push(transaction);
      const onward = tables.cause_v5_income_sends.find(row => row.forward_hash === hashOf(transaction));
      if (onward) {
        chain.forwards.pop();
        assert.ok(onward.status === "sending" && onward.forward_inner_hash === hashOf(transaction) && transaction.source === onward.wallet_address, "both hashes are saved before the payment is submitted");
        if (chain.sponsorRefuses) return { ok: false, error: "sponsor limit" };
        chain.onwards.push(transaction);
        return payOn(transaction, chain.onward, String(onward.id));
      }
      const saved = tables.cause_v5_withdrawals.find(row => row.forward_hash === hashOf(transaction));
      assert.ok(saved && saved.status === "forwarding" && saved.forward_inner_hash === hashOf(transaction), "both hashes are saved before the payment is submitted");
      if (chain.sponsorRefuses) { chain.forwards.pop(); return { ok: false, error: "sponsor limit" }; }
      return pay(transaction, chain.forward, String(saved.id));
    },
    async readTransactionForReceipt(hash: string) {
      if (chain.rpcDown) return null;
      const forgotten = chain.forgets === "all" || chain.forgets === "payments" && [...chain.forwards, ...chain.onwards].some(transaction => hashOf(transaction) === hash);
      // The RPC keeps a week of ledgers, and never gets an older one back.
      const oldest = forgotten ? Number(chain.now) : Math.max(0, Number(chain.now) - 604_800), saved = chain.transactions.get(hash);
      const found = !forgotten && saved && saved.at >= oldest ? saved : undefined;
      return found ? { status: found.status, createdAt: found.at, returnValue: found.value } : { status: "NOT_FOUND", latestLedgerCloseTime: Number(chain.now), oldestLedgerCloseTime: oldest };
    },
    async readAccountSequence(address: string) {
      if (chain.rpcDown) throw new Error("RPC down");
      if (address === ORGANIZER.publicKey()) return sequenceOf(address) - (chain.stale-- > 0 ? 1n : 0n);
      assert.equal(address, CAUSE_WALLET.publicKey());
      return chain.sequence;
    },
    setupUsdcTrustlineAs: async () => { throw new Error("the wallet is ready"); },
  });
  /** The SDK's own expiry clock is the real one: this one follows the ledger. */
  class Builder extends TransactionBuilder {
    setTimeout(seconds: number) {
      (this as unknown as { timebounds: { minTime: number; maxTime: number } }).timebounds = { minTime: 0, maxTime: Number(chain.now) + seconds };
      return this;
    }
  }
  class Server {
    async getNetwork() { return { passphrase: Networks.TESTNET }; }
    async getAccount(address: string) { await chain.beforePayment(); return new Account(address, ((address === ORGANIZER.publicKey() ? sequenceOf(address) : chain.sequence) - chain.behind).toString()); }
  }
  async function fakeFetch(url: string) {
    calls.push(`fetch:${url.replace(/^https:\/\/[^/]+/, "")}`);
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (chain.horizonDown) return json({}, 503);
    if (url.endsWith(".invalid/")) return json({ history_latest_ledger_closed_at: new Date(Number(chain.now - chain.horizonBehind) * 1000).toISOString() });
    const transaction = /\/transactions\/([a-f0-9]{64})$/.exec(url)?.[1];
    if (transaction) {
      const found = chain.transactions.get(transaction);
      return found ? json({ hash: transaction, successful: found.status === "SUCCESS", created_at: new Date(found.at * 1000).toISOString(), paging_token: String(found.order ?? 0) }) : json({}, 404);
    }
    const address = /\/accounts\/(G[A-Z2-7]{55})$/.exec(url)?.[1];
    assert.ok(address, `unexpected request ${url}`);
    const line = chain.lines.get(address);
    if (chain.exchange.missing || line === "no_account") return json({}, 404);
    return json({ account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0,
      signers: [...chain.otherSigners, { key: address, weight: chain.masterWeight, type: "ed25519_public_key" }], thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 },
      data: chain.exchange.memoRequired ? { "config.memo_required": "MQ==" } : {},
      balances: [{ asset_type: "native", balance: "5.0000000" }, ...(chain.exchange.trustline && line !== "no_trustline" ? [{ asset_type: "credit_alphanum4", asset_code: "USDC",
        asset_issuer: USDC_TESTNET_ISSUER, balance: address === ORGANIZER.publicKey() ? `${chain.personal / USD}.${String(chain.personal % USD).padStart(7, "0")}` : "0.0000000", buying_liabilities: "0.0000000", selling_liabilities: "0.0000000", limit: chain.exchange.limit, is_authorized: line !== "unauthorized" }] : [])] });
  }

  // ── Reviews ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const intents = new Map<string, Record<string, unknown>>();
  const wallet = () => { if (!viewer.signedIn) throw Object.assign(new Error("Sign in"), { code: "guest" }); return { ok: true, ownerId: viewer.ownerId, address: viewer.address }; };
  /** Where a page sends the viewer instead of drawing. */
  class Gone extends Error {}
  /** What each write told the landing and the live screens: `{ add }`, an amount to show at once, or `{}`, count again. */
  const landing: LandingChange[] = [];
  const stubs: Record<string, unknown> = {
    "@/lib/server/landingStats": strict("landingStats", { refreshLandingStatsAfter: (change: LandingChange = {}) => { landing.push(change); } }),
    "next/navigation": { notFound: () => { throw new Gone("not found"); }, redirect: (to: string) => { throw new Gone(to); } },
    "@/components/cause/CauseScreens": { CauseV5DetailScreen: "DonorScreen", CauseV5DonationScreen: "DonateScreen" },
    "@/lib/server/accountWallet": strict("accountWallet", { readAccountWallet: async () => viewer.signedIn ? wallet() : { ok: false, code: "guest" } }),
    "@/app/actions": strict("app/actions", { myHandle: async () => null }),
    "@/components/cause-v5/ManageScreen": { default: "ManageScreen" }, "./CauseV5Unreadable": { default: "Unreadable" },
    "./organizer-server": { requireOrganizerSession: async (next: string) => { if (!viewer.signedIn) throw new Gone(`sign in, then ${next}`); return { ok: true }; } },
    "@/components/CauseMissing": { CauseUnread: "Unread" },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/stellar": stellar,
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from, storage }) },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true, SUPABASE_URL: "https://storage.isolated.invalid", supabaseOrigin },
    "@/lib/server/walletCrypto": walletCrypto,
    "@/lib/server/userWallet": strict("userWallet", { currentWalletPublicKey: async () => {
      if (chain.broken.has("wallets:read")) throw new Error("timeout");
      return viewer.signedIn ? viewer.address : null;
    }, async getConfirmSigning(intent: { walletAddress: string }) {
      const signer = SIGNERS.get(viewer.address);
      assert.ok(signer && intent.walletAddress === viewer.address);
      return { publicKey: signer.publicKey(), signing: signer.secret() };
    }, async getAuthenticatedSigner(expectedOwnerId: string) {
      const signer = SIGNERS.get(viewer.address);
      if (!viewer.signedIn || !signer || expectedOwnerId !== viewer.ownerId
        || tables.wallets.some(row => row.user_id === viewer.ownerId && row.custody === "turnkey")) throw new Error("Signer actions are blocked.");
      return { publicKey: signer.publicKey(), secret: signer.secret(), demo: false };
    } }),
    "@/lib/server/confirmationIntent": strict("confirmationIntent", {
      TOO_MANY_REVIEWS,
      getConfirmationWallet: async () => wallet(),
      async createConfirmationIntent(input: Record<string, unknown>) {
        if (chain.broken.has("reviews:limit")) throw new Error(TOO_MANY_REVIEWS);
        if (chain.broken.has("reviews:insert")) throw new Error("The transaction could not be saved for confirmation. No transaction was submitted.");
        const id = randomUUID();
        const saved = { id, ownerId: viewer.ownerId, walletAddress: viewer.address, ...input, payload: JSON.parse(JSON.stringify(input.payload)) as unknown, expiresAt: new Date(Number(chain.now + 120n) * 1000).toISOString() };
        intents.set(id, saved);
        return saved;
      },
      async consumeConfirmationIntent(id: string, action: string) {
        const saved = intents.get(id);
        if (saved?.ownerId !== wallet().ownerId || saved.action !== action || saved.consumed || Date.parse(String(saved.expiresAt)) <= Number(chain.now) * 1000) throw new Error("This confirmation expired or was already used.");
        saved.consumed = true;
        return saved;
      },
      async readConsumedConfirmationIntent(id: string, action: string) {
        const saved = intents.get(id);
        return saved?.ownerId === wallet().ownerId && saved.action === action && saved.consumed ? saved : null;
      },
      async cancelConfirmationIntent(id: string, action: string) {
        const saved = intents.get(id);
        return saved?.ownerId === wallet().ownerId && saved.action === action && !saved.consumed && (saved.consumed = true);
      },
    }),
    "@/lib/server/accountSpending": strict("accountSpending", { async readAccountBalances(address: string) {
      assert.equal(address, wallet().address);
      if (chain.horizonDown) return { ok: false, code: "unavailable" };
      return { ok: true, ownerId: viewer.ownerId, address, networkFeeSponsored: true, 
        balance: { nativeStroops: "0", reserveStroops: "0", liabilitiesStroops: "0", availableStroops: "0", checkedAt: "2027-01-15T08:00:00.000Z" },
        usdc: { trustline: true, authorized: true, availableUnits: chain.usdc.toString() } };
    } }),
    "@/lib/server/causeKyc": strict("causeKyc", { KYC_BEFORE_LAUNCH: "Finish the identity check (KYC) in step 2 before you launch.", kycReady: () => setup.kyc !== undefined,
      async refuseLaunchWithoutKyc() { if (setup.kyc === "none") throw new Error("Finish the identity check (KYC) in step 2 before you launch."); } }),
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", { causeV2TestnetKycWaiverEnabled: () => setup.waiver ?? true }),
    "@/lib/server/publicAccountPhoto": strict("publicAccountPhoto", { readPublicAccountPhotosByHandle: async (named: ReadonlyMap<string, string>) =>
      new Map([...named.keys()].map(name => [name, `https://salapi.app/photo/${name}`])) }),
    "@/lib/server/e2eHarness": strict("e2eHarness", {}),
    sharp: { default: sharp },
    "next/cache": { unstable_cache: (read: unknown) => read, revalidateTag: (tag: string, profile: unknown) => {
      calls.push(`revalidate:${tag}:${JSON.stringify(profile)}`);
      if (chain.broken.has("next:tags")) throw new Error("Route /manage used \"revalidateTag\" during render");
    } },
    "@stellar/stellar-sdk": { ...sdk, TransactionBuilder: Builder, rpc: { ...sdk.rpc, Server } },
  };
  const nodeRequire = createRequire(import.meta.url);
  const loaded = new Map<string, unknown>();
  /** Every module of the app is the real one unless it is stubbed above. */
  function load<T>(path: string): T {
    if (loaded.has(path)) return loaded.get(path) as T;
    const exports = {};
    loaded.set(path, exports);
    compiledModule(path)(exports, (name: string) => {
      if (name === "server-only") return {};
      if (Object.hasOwn(stubs, name)) return stubs[name];
      if (name.startsWith("@/")) return load(`${name.slice(2)}.ts`);
      if (name.startsWith(".")) return load(new URL(name, `file:///${path}`).pathname.slice(1).replace(/(?:\.ts)?$/, ".ts"));
      return nodeRequire(name);
    }, { env }, fakeFetch, { error: (...text: unknown[]) => calls.push(`log:${text.join(" ")}`) }, (done: () => void) => setImmediate(done), FakeDate);
    return exports as T;
  }
  // The server's clock and the ledger's are the same here.
  class FakeDate extends Date {
    constructor(...args: unknown[]) { if (args.length) super(...args as [number]); else super(FakeDate.now()); }
    static now() { return Number(chain.now) * 1000; }
  }
  const actions = load<typeof import("../app/cause-v5-actions.ts")>("app/cause-v5-actions.ts");
  const settings = load<typeof import("../app/cause-v5-settings-actions.ts")>("app/cause-v5-settings-actions.ts");
  const views = load<typeof import("../lib/server/causeV5Views.ts")>("lib/server/causeV5Views.ts");
  const proofs = load<typeof import("../lib/server/causeV5Proofs.ts")>("lib/server/causeV5Proofs.ts");
  const gifts = load<typeof import("../app/cause-v5-gift-actions.ts")>("app/cause-v5-gift-actions.ts");
  const refunds = load<typeof import("../app/cause-v5-refund-actions.ts")>("app/cause-v5-refund-actions.ts");
  const { openRefunds } = load<typeof import("../lib/server/causeV5Refunds.ts")>("lib/server/causeV5Refunds.ts");
  const launches = load<typeof import("../app/cause-v5-create-actions.ts")>("app/cause-v5-create-actions.ts");
  const pages = load<typeof import("../lib/server/causeV5Pages.ts")>("lib/server/causeV5Pages.ts");
  const { hasLaunchedCauseV5: runsCause, homeListsOwnCauses } = load<typeof import("../lib/server/causeV5Launch.ts")>("lib/server/causeV5Launch.ts");
  const lists = load<typeof import("../app/api/public/cause-campaign-v5/catalog/route.ts")>("app/api/public/cause-campaign-v5/catalog/route.ts");
  /** What a page draws, or where it sends the viewer. */
  const drawn = async (page: Promise<unknown>): Promise<{ screen: string; props: Record<string, unknown> } | string> => {
    try {
      const { type, props } = await page as { type: string; props: Record<string, unknown> };
      return { screen: type, props };
    } catch (error) { if (error instanceof Gone) return error.message; throw error; }
  };
  /** The account behind a wallet is deleted: its rows go with it, and the trigger of 20261224130000 keeps its gifts to a Cause v5. */
  function leave(address: string) {
    const rows = tables.cause_campaign_v2_operations, theirs = rows.filter(row => row.wallet_address === address);
    rows.splice(0, rows.length, ...rows.filter(row => row.wallet_address !== address));
    if (!setup.returnsMissing) tables.cause_v5_left_gifts.push(...theirs.filter(row => row.action === "donate" && row.status !== "failed" && (row.payload as Row).kind === "cause_v5_donate")
      .map(({ contract_id, campaign_id, transaction_hash, wallet_address, amount_stroops, status }) => ({ contract_id, campaign_id, transaction_hash, wallet_address, amount_stroops, status })));
  }
  /** `/manage/<id>`. */
  const manage = (id: string, parts: string[] = [], scan = false) =>
    drawn(load<typeof import("../app/manage/_lib/cause-v5-manage.tsx")>("app/manage/_lib/cause-v5-manage.tsx").default({ id, parts, scan }));
  /** `/cause/<id>`, and what a shared link of it says. */
  const detail = () => load<typeof import("../app/cause/_lib/cause-v5-detail.tsx")>("app/cause/_lib/cause-v5-detail.tsx");
  const donorPage = (id: string, donate = false) => drawn(detail().default({ id, donate }));
  /** `/donate/<id>`. */
  const donatePage = (id: string, query: Record<string, string> = {}) => drawn(load<typeof import("../components/cause-v5/DonateRoute.tsx")>("components/cause-v5/DonateRoute.tsx").default({ id, query }));
  return { load, manage, donorPage, donatePage, card: (id: string) => detail().causeV5Card(id), homeListsOwnCauses, lists, actions, settings, gifts, refunds, openRefunds, launches, pages, runsCause, views, proofs, chain, campaign, landing, landLate, leave, tables, files, calls, viewer, intents, rows: () => tables.cause_v5_withdrawals, sends: () => tables.cause_v5_income_sends };
}
export type World = ReturnType<typeof world>;

export const STORY = "Sixty children in Barangay Malaya share twelve books. We buy new ones in Manila and bring them over by boat.";
/** The title, story and cover of cause 7 were published a minute ago, as `launchMetadata` writes them, so they can be edited. */
export function publish(w: World): { covers: () => string[]; row: Row } {
  const paths = [1, 2, 3].map(at => `public/${DRAFT}/${at}1111111-1111-4111-8111-111111111111.jpg`), row = w.tables.cause_campaign_v2_drafts[0];
  const media = paths.map((path, at) => {
    w.files.set(path, Buffer.from(`photo ${at}`));
    return { url: `https://storage.isolated.invalid/storage/v1/object/public/cause-campaign-v1-media/${path}`, type: "image", mimeType: "image/jpeg", sizeBytes: 7, sha256: sha256(`photo ${at}`).toString("hex"), cover: at === 0 };
  });
  w.chain.text = { ...w.chain.text, summary: STORY, photo_count: 3 };
  const { title, category, summary, metadata_uri } = w.chain.text;
  const json = JSON.stringify({ version: 5, draftId: DRAFT, contractId: IDS.v5, metadataUri: metadata_uri, title, category, summary, story: STORY, organizer: { wallet: ORGANIZER.publicKey(), username: "books_for_malaya" },
    causeWallet: CAUSE_WALLET.publicKey(), beneficiary: { kind: "Children", name: "Malaya school", location: "Quezon", about: "", links: "" }, goal: { asset: "USDC", units: w.chain.goal.toString(), usdCents: 50_000 }, media, beneficiaryProofs: [] });
  Object.assign(row, { creator_wallet: ORGANIZER.publicKey(), metadata_json: json, metadata_hash: sha256(json).toString("hex"), public_media: media.map((item, at) => ({ ...item, path: paths[at] })) });
  w.chain.text = { ...w.chain.text, metadata_hash: new Uint8Array(sha256(json)) };
  w.chain.createdAt = w.chain.now - 60n;
  return { row, covers: () => [...w.files.keys()].filter(path => path !== paths[1] && path !== paths[2]) };
}

/** Somebody reports a cause, now or `at` that second. The team moves it on by changing `status`. */
export function report(w: World, status: "received" | "under_review" = "received", causeId = "v5-7", at = w.chain.now): Row {
  const row: Row = { id: randomUUID(), cause_id: causeId, status, created_at: new Date(Number(at) * 1000).toISOString() };
  w.tables.cause_reports.push(row);
  return row;
}

/** An admin holds the cause, releases it, hides it or shows it again. */
export function control(w: World, action: "hold" | "release" | "hide" | "show", campaignId = "7"): void {
  w.tables.cause_controls.push({ id: w.tables.cause_controls.length + 1, contract_id: IDS.v5, campaign_id: campaignId, action, reason: "a test", actor_id: OWNER,
    created_at: new Date(Number(w.chain.now) * 1000).toISOString() });
}

/** The twin of an earlier review, from another tab in the same instant: saved, sent, and dropped on the way to Stellar. */
export function lostTwin(w: World, intentId: string): void {
  const row = w.tables.cause_campaign_v2_operations.at(-1)!, xdr = String(w.intents.get(intentId)!.transactionXdr);
  w.tables.cause_campaign_v2_operations.push({ ...row, operation_id: randomUUID(), status: "submitting", confirmed_at: null, receipt: null,
    transaction_xdr: xdr, transaction_hash: sha256(xdr).toString("hex"), created_at: new Date(Number(w.chain.now) * 1000 + w.tables.cause_campaign_v2_operations.length).toISOString() });
}
/** Longer than the RPC remembers. */
export const DAYS_LATER = 700_000n;

export const TO = { exchange: "other" as CauseV5Exchange, address: EXCHANGE.publicKey(), memo: "123456" };
export const FIRST = { routeId: "v5-7", ...TO, grossUnits: FIRST_GROSS.toString(), note: "anything" };

export async function review(w: World, input: Partial<typeof FIRST> = {}) {
  const result = await w.actions.causeV5PrepareWithdraw({ ...FIRST, ...input });
  assert.ok(result.ok, JSON.stringify(result.ok ? null : result.code));
  return result;
}
export async function withdraw(w: World, input: Partial<typeof FIRST> = {}): Promise<CauseV5OrganizerView> {
  const result = await w.actions.causeV5ConfirmWithdraw((await review(w, input)).intentId);
  assert.ok(result.ok, JSON.stringify(result.ok ? null : result.code));
  return result.view;
}
/** The review of sending held money somewhere else, and the newest withdrawal it is about. */
export const newAddress = (w: World, to: Partial<typeof TO> = {}, withdrawalId = String(w.rows().at(-1)?.id)) => w.actions.causeV5PrepareAddress({ withdrawalId, ...TO, ...to });
/** "Send again" as the organizer does it: the review, then its Confirm. A review that is refused is the answer. */
async function again(asked: Promise<CauseV5AgainReview | CauseV5Failure>, confirm: (intentId: string) => Promise<CauseV5ViewResult>): Promise<CauseV5ViewResult> {
  const ready = await asked;
  return ready.ok ? confirm(ready.intentId) : ready;
}
export const sendAgain = (w: World, id = String(w.rows().at(-1)?.id)) => again(w.actions.causeV5PrepareSendAgain(id), w.actions.causeV5ConfirmSendAgain);
export const sendIncomeAgain = (w: World, id = String(w.sends().at(-1)?.id)) => again(w.actions.causeV5PrepareIncomeAgain(id), w.actions.causeV5ConfirmIncomeAgain);
export async function code(result: Promise<{ ok: boolean; code?: CauseV5ActionCode }>) { const answer = await result; return answer.ok ? "ok" : answer.code; }
export const state = (view: CauseV5OrganizerView | undefined) => view?.withdrawals[0]?.state;
/** Whether anything read the cause wallet's own row, which is how one is set up for a withdrawal. */
export const causeWalletOpened = (w: World) => w.calls.includes("db:cause_wallets");
export const paid = (w: World) => w.chain.exchangePayments.map(payment => payment.amount);
