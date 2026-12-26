import "server-only";

import { Address, FeeBumpTransaction, Networks, scValToNative, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import { FEE_WALLETS, type FeeArrival } from "@/lib/admin-fee-wallets";
import type { FeeKind, FeeLedger, FeeRow } from "@/lib/admin-money";
import { DISASTER_V4_TESTNET_CONTRACT } from "@/lib/disaster-v4-contract";
import { isLocalPreview } from "@/lib/local-preview";
import { nativeBalanceToStroops } from "@/lib/money";
import { feeArrival } from "@/lib/server/adminFeeWallets";
import { horizon, sponsorConfig } from "@/lib/server/adminGasFee";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { CONTRACTS } from "@/lib/server/stellar";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { isWithdrawalFee, STELLAR_TESTNET_USDC, usdcToUnitsExact } from "@/lib/usdc";

/*
 * The fee ledger (table fee_ledger, 20261225110000_fee_ledger.sql): every USDC move of Salapi's fee wallets and every network
 * fee the sponsor paid, copied from Horizon. The hourly cron (app/api/cron/fee-ledger) and the panel's money screens both copy
 * what is new, then prove the copy: the rows of an account must add up to the balance Horizon reports for it.
 *
 * A row is never changed or removed. So a row is only written once everything in it was read, and anything that could not be
 * read stops that account's run instead: the next run starts again at the newest stored row. What a row says was decided by the
 * rules of its day: when those change (PAYERS in lib/server/adminFeeWallets.ts) the cron finds the rows that disagree, and
 * PAYERS says how the owner has the table filled again.
 */

/** The migration is not applied to this database yet: a page can say that, instead of calling it a failure. */
export class FeeLedgerMissing extends Error {}

const TABLE = "fee_ledger", READS = "fee_ledger_reads";
const COLUMNS = "account,event_id::text,leg,kind,action,units::text,amount_units::text,tip_units::text,payer_wallet,to_wallet,"
  + "contract_id,campaign_id::text,tx_hash,occurred_at";
const PAGE = 200, TOGETHER = 20;
/** After this long a run stores what it has and stops: someone is waiting for a page, and the cron has 60 seconds. */
const VIEW_MS = 4_000, CRON_MS = 40_000;
const timeout = () => AbortSignal.timeout(4_000);

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string" ? value : null;
const positive = (value: unknown) => typeof value === "bigint" && value > 0n ? value.toString() : null;

// ── Rows ──

/** A row as the table takes it and gives it back. Numbers are text: an event id is larger than a JSON number can hold. */
type Stored = {
  account: string; event_id: string; leg: number; kind: FeeKind; action: string | null; units: string;
  amount_units: string | null; tip_units: string | null; payer_wallet: string | null; to_wallet: string | null;
  contract_id: string | null; campaign_id: string | null; tx_hash: string; occurred_at: string;
};
const BLANK = { leg: 0, kind: "other" as FeeKind, action: null, amount_units: null, tip_units: null, payer_wallet: null, to_wallet: null, contract_id: null, campaign_id: null };

function exact(value: unknown): bigint {
  if (typeof value !== "string" || !/^-?\d{1,19}$/.test(value)) throw new Error("a ledger number is not exact");
  return BigInt(value);
}
const feeRow = (row: Stored): FeeRow => ({
  account: row.account, eventId: exact(row.event_id).toString(), leg: row.leg, kind: row.kind, action: row.action, units: exact(row.units),
  amountUnits: row.amount_units === null ? null : exact(row.amount_units), tipUnits: row.tip_units === null ? null : exact(row.tip_units),
  payerWallet: row.payer_wallet, toWallet: row.to_wallet, contractId: row.contract_id, campaignId: row.campaign_id,
  hash: row.tx_hash, at: new Date(row.occurred_at).toISOString(),
});
const keyOf = (row: FeeRow) => `${row.eventId}:${row.leg}`;

/** The records of a Horizon list. An account Horizon does not know (404) has none. */
function recordsOf(body: unknown): Json[] {
  if (body === null) return [];
  const list = object(body) && object(body._embedded) ? body._embedded.records : null;
  if (!Array.isArray(list) || !list.every(object)) throw new Error("Horizon's list could not be read");
  return list;
}

// ── A fee wallet: each operation that moved its USDC ──

const isUsdc = (value: Json) => value.asset_code === STELLAR_TESTNET_USDC.code && value.asset_issuer === STELLAR_TESTNET_USDC.issuer;

/** The USDC this operation moved into or out of the wallet. A path payment gives one asset and pays out another: two sides. */
function usdcMoves(operation: Json, wallet: string) {
  const sides = operation.type === "invoke_host_function" ? operation.asset_balance_changes ?? [] : operation.source_amount === undefined ? [operation]
    : [{ asset_code: operation.source_asset_code, asset_issuer: operation.source_asset_issuer, amount: operation.source_amount, from: operation.from }, { ...operation, from: null }];
  return (sides as Json[]).filter(side => isUsdc(side) && side.from !== side.to && (side.from === wallet || side.to === wallet)).map(side => {
    const units = usdcToUnitsExact(side.amount);
    if (units === null) throw new Error("a USDC amount could not be read");
    return { from: text(side.from), to: text(side.to), units };
  }).filter(move => move.units > 0n);
}

/**
 * What a release of Cause v3 moved. That contract keeps the organizer's own fee back, so its transfers do not add up to it. The
 * app's confirmed gifts do, when their 1% (rounded a gift at a time, as the contract does) is exactly the fee that came in.
 */
async function releasedGross(contract: string, campaign: string, fee: bigint): Promise<bigint | null> {
  const gifts = (await everyRow((from, to) => createSupabaseAdmin().from("cause_campaign_v2_operations").select("amount_stroops").eq("contract_id", contract)
    .eq("campaign_id", campaign).eq("action", "donate").eq("status", "confirmed").order("operation_id").range(from, to).abortSignal(timeout())))
    .map(row => exact((row as Json).amount_stroops));
  return gifts.reduce((sum, gift) => sum + (gift + 50n) / 100n, 0n) === fee ? gifts.reduce((sum, gift) => sum + gift, 0n) : null;
}

/** Who paid this fee, through what, and out of how much: all from the operation that paid it. Null: it is no fee after all. */
async function feeAct(operation: Json, fee: FeeArrival): Promise<Partial<Stored> | null> {
  if (fee.source === "withdrawal") {
    // The withdrawal itself is the operation just before its fee: USDC from the same wallet. Without it, the same 0.25 USDC is
    // somebody's own transfer. What was withdrawn is both together.
    const paid = await horizon(`operations/${BigInt(String(operation.id)) - 1n}`);
    if (!object(paid)) throw new Error("the withdrawal beside a fee could not be read");
    const units = paid.type === "payment" && isUsdc(paid) && paid.from === operation.from ? usdcToUnitsExact(paid.amount) : null;
    return units ? { kind: "withdrawal_fee", payer_wallet: text(operation.from), to_wallet: text(paid.to), amount_units: positive(units + fee.units) } : null;
  }
  const [contract, call, ...args] = (operation.parameters as { value: string }[]).map(parameter => scValToNative(xdr.ScVal.fromXDR(parameter.value, "base64")));
  if (fee.source === "tip") return { kind: "tip", contract_id: contract, payer_wallet: text(args[0]), to_wallet: text(args[1]), amount_units: positive(args[2]) };
  // A gift and a refund name their donor. A withdrawal needs the organizer's own signature: they sent it.
  const cause = { contract_id: contract, campaign_id: String(args[0]), payer_wallet: text(call === "donate" || call === "refund" ? args[1] : operation.source_account) };
  if (call === "donate") return { ...cause, kind: "gift_tip", amount_units: positive(args[2]), tip_units: positive(args[3]) };
  if (call === "withdraw") return { ...cause, kind: "cause_withdrawal", amount_units: positive(args[1]) };
  const gross = contract === CONTRACTS.causeCampaignV4Usdc ? await releasedGross(contract, cause.campaign_id, fee.units)
    : (operation.asset_balance_changes as Json[]).filter(change => isUsdc(change) && change.from === contract).reduce((sum, change) => sum + (usdcToUnitsExact(change.amount) ?? 0n), 0n);
  return { ...cause, kind: call === "refund" ? "cause_refund" : "cause_withdrawal", amount_units: positive(gross) };
}

async function walletRows(operation: Json, wallet: string): Promise<Stored[]> {
  const moves = usdcMoves(operation, wallet), fee = feeArrival(operation, wallet);
  const act = fee && await feeAct(operation, fee), at = fee ? moves.findIndex(move => move.to === wallet && move.units === fee.units) : -1;
  return moves.map((move, leg) => ({
    ...BLANK, account: wallet, event_id: String(operation.paging_token), leg, units: (move.to === wallet ? move.units : -move.units).toString(),
    tx_hash: String(operation.transaction_hash), occurred_at: String(operation.created_at),
    ...(act && leg === at ? act : { payer_wallet: move.from, to_wallet: move.to }),
  }));
}

// ── The fee sponsor: each transaction whose network fee it paid ──

const ACT = new Map(Object.entries({
  create: "create_cause", donate: "donate", contribute: "vault_gift", tip: "tip", transfer: "send", register: "claim_username",
  withdraw: "withdraw", release: "withdraw", release_testnet: "withdraw", claim_fee: "claim", claim_income: "claim", submit_proof: "post_proof", post_proof: "post_proof",
  set_unlisted: "cause_setting", set_paused: "cause_setting", end: "cause_setting", edit_metadata: "cause_setting", update_goal: "cause_setting", close_empty: "cause_setting",
}));
/** Which argument of a call is the amount it moves. */
const AMOUNT_AT = new Map(Object.entries({ donate: 2, tip: 2, transfer: 2, contribute: 1, withdraw: 1 }));
/** These move XLM. `amount_units` is USDC, so what they moved is left out. */
const XLM_CONTRACTS = new Set<string>([...Object.entries(CONTRACTS).filter(([name]) => !name.includes("Usdc")).map(([, id]) => id), DISASTER_V4_TESTNET_CONTRACT]);
/** A plain payment does not say what it was for. These records do, by the hash of the wallet's own transaction. */
const PAYMENTS = [["cause_v5_withdrawals", "forward_inner_hash", "withdraw"], ["cause_v5_income_sends", "forward_inner_hash", "withdraw"],
  ["ramp_orders", "payment_inner_hash", "withdraw"], ["cause_v5_returns", "payment_inner_hash", "refund"]] as const;

/** The rows of `table` that hold one of these hashes in `column`, by that hash. 100 at a time keeps the request's address short. */
async function byHash(table: string, column: string, hashes: string[], columns = column): Promise<Map<string, Json>> {
  const found = new Map<string, Json>();
  for (let at = 0; at < hashes.length; at += 100) {
    const { data, error } = await createSupabaseAdmin().from(table).select(columns).in(column, hashes.slice(at, at + 100)).abortSignal(timeout());
    if (error || !Array.isArray(data)) throw new Error(`${table} could not be read`);
    for (const row of data as unknown as Json[]) found.set(String(row[column]), row);
  }
  return found;
}

/** What a sponsored transaction did, from its own signed envelope. A call without a name here keeps its own. */
function sponsoredAct(tx: Transaction): Partial<Stored> {
  const main = tx.operations.find(operation => !operation.type.endsWith("SponsoringFutureReserves")) ?? tx.operations[0];
  if (main.type === "createAccount") return { action: "open_account", payer_wallet: main.destination };
  if (main.type === "changeTrust") return { action: "trustline" };
  if (main.type === "payment") {
    // A withdrawal pays Salapi's fee in an operation of its own, out of the amount that was withdrawn.
    const parts = tx.operations.flatMap(operation => operation.type === "payment" && isUsdc({ asset_code: operation.asset.code, asset_issuer: operation.asset.issuer }) ? [{ operation, units: usdcToUnitsExact(operation.amount) ?? 0n }] : []);
    const paid = parts.find(({ operation }) => operation === main), fee = parts.find(({ operation, units }) => operation !== main && isWithdrawalFee(operation.destination, String(units)));
    return { action: fee ? "withdraw" : "send", to_wallet: main.destination, amount_units: paid ? positive(paid.units + (fee?.units ?? 0n)) : null };
  }
  if (main.type !== "invokeHostFunction" || main.func.type !== "hostFunctionTypeInvokeContract") return { action: main.type };
  const { contractAddress, functionName, args } = main.func.invokeContract, call = functionName.toString(), contract = Address.fromScAddress(contractAddress).toString();
  const value = (at: number | undefined): unknown => at === undefined || !args[at] ? null : scValToNative(args[at]);
  const usdc = !XLM_CONTRACTS.has(contract);
  return {
    action: ACT.get(call) ?? call, contract_id: contract, campaign_id: args[0]?.type === "scvU64" ? String(value(0)) : null,
    to_wallet: call === "transfer" || call === "tip" ? text(value(1)) : null,
    amount_units: usdc ? positive(value(AMOUNT_AT.get(call))) : null, tip_units: usdc && call === "donate" ? positive(value(3)) : null,
  };
}

/** Could this have moved the sponsor's XLM? A call can when it names the sponsor; a stranger's contract need not even do that.
 *  Whatever this misses, the proof shows as a gap. */
function mayMoveXlm(operation: Transaction["operations"][number], sponsor: string, ours: boolean): boolean {
  if (operation.type === "payment") return operation.asset.isNative();
  if (operation.type === "createAccount") return operation.startingBalance !== "0.0000000";
  if (operation.type === "invokeHostFunction") return !ours || operation.func.type === "hostFunctionTypeInvokeContract"
    && operation.func.invokeContract.args.some(arg => arg.type === "scvAddress" && scValToNative(arg) === sponsor);
  return operation.type === "accountMerge" || operation.type.startsWith("pathPayment");
}
/** Anybody can name the sponsor in a transaction of their own. Its envelope says whether it is worth another read. */
function strangerMayMoveXlm(record: Json, sponsor: string): boolean {
  try { return envelopeOf(record).operations.some(operation => mayMoveXlm(operation, sponsor, false)); } catch { return true; }
}

const EFFECT_SIGN = new Map([["account_created", 1n], ["account_credited", 1n], ["account_debited", -1n]]);
/** The XLM the sponsor itself got or gave in this transaction, beside the network fee: a top-up, or XLM taken out of it. */
async function xlmMoved(hash: string, sponsor: string): Promise<bigint> {
  const effects: Json[] = [];
  for (let page: Json[] = [], from = ""; ; from = `&cursor=${text(page.at(-1)!.paging_token)}`) {
    const body = await horizon(`transactions/${hash}/effects?limit=${PAGE}${from}`);
    if (body === null) throw new Error("a transaction's effects could not be read");
    effects.push(...page = recordsOf(body));
    if (page.length < PAGE) break;
  }
  return effects.reduce((sum, effect) => {
    const sign = EFFECT_SIGN.get(String(effect.type)), created = effect.type === "account_created";
    if (!sign || effect.account !== sponsor || !created && effect.asset_type !== "native") return sum;
    const units = usdcToUnitsExact(created ? effect.starting_balance : effect.amount);
    if (units === null) throw new Error("an XLM amount could not be read");
    return sum + sign * units;
  }, 0n);
}

/** The person's own transaction: what a fee bump carries, or the transaction itself. */
function envelopeOf(record: Json): Transaction {
  const outer = TransactionBuilder.fromXDR(String(record.envelope_xdr), Networks.TESTNET);
  return outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
}

/** The app's own records of a page of transactions, read together. Then one transaction at a time. */
async function sponsorRows(records: Json[], sponsor: string): Promise<(record: Json) => Promise<Stored[]>> {
  const paid = new Map(records.filter(record => record.fee_account === sponsor).map(record => {
    const tx = envelopeOf(record);
    const inner = String(object(record.inner_transaction) ? record.inner_transaction.hash : record.hash);
    return [record, { tx, inner, act: sponsoredAct(tx) }] as const;
  }));
  const plain = [...paid.values()].filter(({ act }) => act.action === "send" && !act.contract_id).map(({ inner }) => inner);
  const [wallets, ...known] = await Promise.all([byHash("network_fee_sponsorships", "outer_hash", [...paid.keys()].map(record => String(record.hash)), "outer_hash,wallet_address"),
    ...PAYMENTS.map(([table, column]) => byHash(table, column, plain))]);
  return async record => {
    const rows: Stored[] = [], sponsored = paid.get(record), landed = record.successful === true;
    const row = { ...BLANK, account: sponsor, event_id: String(record.paging_token), tx_hash: String(record.hash), occurred_at: String(record.created_at) };
    if (sponsored) {
      const { tx, inner, act } = sponsored, fee = exact(record.fee_charged), payment = PAYMENTS.find((_, at) => known[at].has(inner));
      rows.push({ ...row, ...act, kind: "network_fee", units: (-fee).toString(), ...(payment && { action: payment[2] }),
        payer_wallet: text(wallets.get(String(record.hash))?.wallet_address) ?? act.payer_wallet ?? tx.source,
        // The network keeps the fee of a failed transaction, but nothing else moved.
        ...(!landed && { amount_units: null, tip_units: null }) });
    }
    if (landed && (sponsored ? sponsored.tx.operations.some(operation => mayMoveXlm(operation, sponsor, true)) : strangerMayMoveXlm(record, sponsor))) {
      const moved = await xlmMoved(row.tx_hash, sponsor);
      if (moved) rows.push({ ...row, leg: rows.length, units: moved.toString() });
    }
    return rows;
  };
}

// ── Catching up, and the proof ──

type Feed = {
  address: string; path: string;
  /** Read from its first transaction by every cron run, to find rows the rules read differently now. */
  recheck: boolean;
  read(records: Json[]): Promise<(record: Json) => Promise<Stored[]>>;
  /** What the account holds now. Null: Horizon did not say. */
  held(): Promise<bigint | null>;
};
async function heldBy(address: string, units: (account: NonNullable<Awaited<ReturnType<typeof readTestnetAccount>>>) => bigint | null): Promise<bigint | null> {
  try {
    const account = await readTestnetAccount(address);
    return account ? units(account) : 0n;
  } catch { return null; }
}
const walletFeed = (address: string): Feed => ({
  // ponytail: one more read for each withdrawal fee, every hour. Past about 2,000 of them, start the check at a stored row.
  address, recheck: true, path: `accounts/${address}/payments?`, read: async () => operation => walletRows(operation, address),
  held: () => heldBy(address, account => BigInt(testnetUsdcBalance(account).heldUnits)),
});
const sponsorFeed = (address: string): Feed => ({
  address, recheck: false, path: `accounts/${address}/transactions?include_failed=true&`, read: records => sponsorRows(records, address),
  held: () => heldBy(address, account => nativeBalanceToStroops(String(account.balances.find(line => line.asset_type === "native")?.balance))),
});

/**
 * Copies everything after `from` into the table and into `rows`, oldest first, one insert a page. True when it reached the end.
 * It stops at the first thing it cannot read or store, so the table always holds everything up to its newest row and no hole
 * can form. Two runs at the same moment write the same rows, and the table keeps each once. Not true either when a stored row
 * is no longer what the rules make of it: its balance still adds up, so nothing else would tell.
 */
async function catchUp(feed: Feed, from: bigint, rows: Map<string, FeeRow>, until: number): Promise<boolean> {
  try {
    let agreed = true;
    for (let cursor = from; ;) {
      const records = recordsOf(await horizon(`${feed.path}order=asc&limit=${PAGE}&cursor=${cursor}`));
      const rowsOf = await feed.read(records), found: Stored[] = [];
      let late = false;
      // What a transaction needs beside its record is read for a few at a time: a stranger can send any number of them.
      for (let at = 0; at < records.length && !(late = Date.now() > until); at += TOGETHER) {
        const some = records.slice(at, at + TOGETHER);
        for (const record of some) {
          const event = exact(record.paging_token);
          if (event <= cursor) throw new Error("Horizon's list is out of order");
          cursor = event;
        }
        found.push(...(await Promise.all(some.map(rowsOf))).flat());
      }
      const keyed = found.map(row => ({ row, key: keyOf(feeRow(row)) })), fresh = keyed.filter(({ key }) => !rows.has(key));
      const moved = keyed.filter(({ row, key }) => rows.has(key) && rows.get(key)!.kind !== row.kind);
      if (moved.length) {
        agreed = false;
        console.error(`[fee-ledger] ${feed.address.slice(0, 8)} has ${moved.length} stored rows that are something else by today's rules (first: ${moved[0].row.tx_hash}). See PAYERS in lib/server/adminFeeWallets.ts.`);
      }
      if (fresh.length) {
        const { error } = await createSupabaseAdmin().from(TABLE).upsert(fresh.map(({ row }) => row), { onConflict: "account,event_id,leg", ignoreDuplicates: true }).abortSignal(timeout());
        if (error) throw new Error("the new rows could not be stored");
        for (const { row, key } of fresh) rows.set(key, feeRow(row));
      }
      if (late || records.length < PAGE) return !late && agreed;
    }
  } catch (error) {
    console.error(`[fee-ledger] ${feed.address.slice(0, 8)} stopped:`, error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

async function settle(feed: Feed, stored: FeeRow[], cron: boolean, until: number) {
  const rows = new Map(stored.map(row => [keyOf(row), row]));
  const newest = () => [...rows.values()].reduce((max, row) => BigInt(row.eventId) > max ? BigInt(row.eventId) : max, 0n);
  const round = async (from: bigint) => {
    const [whole, held] = await Promise.all([catchUp(feed, from, rows, until), feed.held()]);
    return { whole, held, gap: held === null ? null : held - [...rows.values()].reduce((sum, row) => sum + row.units, 0n) };
  };
  let seen = await round(cron && feed.recheck ? 0n : newest());
  // A transaction can land between the two reads, so a gap counts only when it is still there the second time.
  if (seen.whole && seen.gap) seen = await round(newest());
  // ponytail: reads the whole feed again, about 80 pages (16,000 transactions) in the cron's time. Start from a proven row past that.
  if (cron && seen.whole && seen.gap) seen = await round(0n);
  if (seen.gap) console.error(`[fee-ledger] ${feed.address.slice(0, 8)} differs from Stellar by ${seen.gap} units.`);
  return { ...seen, address: feed.address, rows: [...rows.values()] };
}

/** One order whichever way they were read, so nothing changes places between a stored page and the fresh one behind it. */
const newestFirst = (a: FeeRow, b: FeeRow) => b.at.localeCompare(a.at) || Number(BigInt(b.eventId) - BigInt(a.eventId)) || a.leg - b.leg || a.account.localeCompare(b.account);

/** What a page's read proved last (to the end, and every balance to the last unit), kept by this server for PROVEN_MS, and the
 *  read under way: a filter click after one asks Horizon nothing, and pages opened together ask it once. */
const PROVEN_MS = 45_000;
let proven: FeeLedger | null = null, reading: Promise<FeeLedger> | null = null;
/** Money left a fee wallet: what was read before that is not shown as proven any more. */
export function forgetFeeLedger(): void { proven = reading = null; }
/** Read so short a while ago that it need not be read again for every click. */
export const isRecent = (at: string) => Date.now() - Date.parse(at) < PROVEN_MS;

/**
 * The whole ledger, newest first, after copying what is new. Throws when the table cannot be read (FeeLedgerMissing when there
 * is none). When Horizon cannot be read, or not to the end in time, the stored rows come back with `caughtUp: false`.
 * `cron`: more time, the fee wallets are read from their first transaction, and so is the sponsor when its rows do not add up
 * to its balance. `stored`: for a page that opens at once. It gets what was just proven, else the table alone (`stored: true`),
 * and is read again behind it; an empty table is read from Horizon all the same.
 */
export async function loadFeeLedger({ cron = false, stored: quick = false } = {}): Promise<FeeLedger> {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error("The fee ledger is not configured.");
  if (cron) return readLedger(true, await storedRows());
  if (quick) {
    if (proven && isRecent(proven.readAt)) return proven;
    const [rows, reads] = await Promise.all([storedRows(), storedReads()]);
    if (rows.sort(newestFirst).length) {
      // Nobody was asked what happened since, so it is whole up to where every wallet is: its last whole read, else its newest row.
      // This server's own last proof counts for all of them. A wallet with none of these was never read: not known, never zero.
      const since = proven?.readAt ?? "", feeds = feedsNow().map(({ address }) => ({ address, at: reads.get(address) ?? rows.find(row => row.account === address)?.at ?? since }));
      const oldest = feeds.flatMap(({ at }) => at || []).sort()[0] ?? rows[0].at;
      return { rows, caughtUp: sponsorConfig().sponsor !== null, stored: true, readAt: since > oldest ? since : oldest,
        accounts: feeds.map(({ address, at }) => at ? { address, held: rows.reduce((sum, row) => row.account === address ? sum + row.units : sum, 0n), gap: 0n } : { address, held: null, gap: null }) };
    }
  }
  if (reading) return reading;
  const mine: Promise<FeeLedger> = reading = storedRows().then(rows => readLedger(false, rows)).then(ledger => {
    if (reading === mine && ledger.caughtUp && ledger.accounts.every(account => account.gap === 0n)) proven = ledger;
    return ledger;
  }).finally(() => { if (reading === mine) reading = null; });
  return mine;
}

/** In key order: rows added while this reads come after those of their account, so a page never skips one.
 *  ponytail: every row is read and added up in memory (741 on 25 Dec 2026, 19 to 43 more a day). Add up in SQL past about 5,000. */
const storedRows = async () => ((await everyRow((from, to) => createSupabaseAdmin().from(TABLE).select(COLUMNS).order("account").order("event_id").order("leg")
  .range(from, to).abortSignal(timeout()).then(answer => {
    if (answer.error && NO_TABLE.has(answer.error.code)) throw new FeeLedgerMissing("The fee_ledger table does not exist yet.");
    return answer;
  }))) as Stored[]).map(feeRow);

/** When each wallet was last read to its end (20261226031000_fee_ledger_reads.sql). Empty when that cannot be read. */
async function storedReads(): Promise<ReadonlyMap<string, string>> {
  const { data, error } = await createSupabaseAdmin().from(READS).select("account,read_at").abortSignal(timeout());
  if (error) console.error("[fee-ledger] the last whole reads could not be loaded:", error.code);
  return new Map((data as { account: string; read_at: string }[] | null)?.map(row => [row.account, new Date(row.read_at).toISOString()]));
}

function feedsNow(): Feed[] {
  const { sponsor } = sponsorConfig();
  return [...FEE_WALLETS.map(wallet => walletFeed(wallet.address)), ...(sponsor ? [sponsorFeed(sponsor)] : [])];
}

async function readLedger(cron: boolean, stored: FeeRow[]): Promise<FeeLedger> {
  const started = new Date().toISOString(), until = Date.now() + (cron ? CRON_MS : VIEW_MS), feeds = feedsNow();
  const accounts = await Promise.all(feeds.map(feed => settle(feed, stored.filter(row => row.account === feed.address), cron, until)));
  // Only what adds up to Stellar's balance: a page that opens from the table calls every empty day before this a zero. When it
  // cannot be stored, that page only names an older time.
  const whole = accounts.filter(account => account.whole && account.gap === 0n).map(({ address }) => ({ account: address, read_at: started }));
  const { error } = whole.length ? await createSupabaseAdmin().from(READS).upsert(whole, { onConflict: "account" }).abortSignal(timeout()) : { error: null };
  if (error) console.error("[fee-ledger] the last whole reads could not be stored:", error.code);
  // An account that is no longer listed (a former sponsor) keeps its history.
  const former = stored.filter(row => !feeds.some(feed => feed.address === row.account));
  return {
    rows: [...former, ...accounts.flatMap(account => account.rows)].sort(newestFirst),
    accounts: accounts.map(({ address, held, gap }) => ({ address, held, gap })),
    caughtUp: sponsorConfig().sponsor !== null && accounts.every(account => account.whole), readAt: started,
  };
}
