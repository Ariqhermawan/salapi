import "server-only";

// D4 receipts for cause money: the saved payments of the causes, for the report (lib/server/receiptExport.ts), and the
// scheduled comparison of each settled one with Horizon Testnet (app/api/cron/transaction-receipts). It reads the chain and
// writes only cause_receipt_checks: nothing here is signed, sent or marked successful. The rules are in lib/cause-receipt.ts.
import { WITHDRAWAL_SETTLED, checkCausePayment, forwardPayment, operationPayment, savedEnvelope, withdrawalPayment,
  type CauseCheck, type CauseContract, type CausePayment, type HorizonAnswer, type SavedEnvelope } from "@/lib/cause-receipt";
import { DISASTER_V4_TESTNET_CONTRACT } from "@/lib/disaster-v4-contract";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { horizon } from "@/lib/server/adminGasFee";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { CONTRACTS } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SALAPI_FORMER_FEE_WALLET, SALAPI_SECOND_FEE_WALLET } from "@/lib/usdc";

/** Every cause contract that holds saved payments, with the two fee addresses it was deployed with (docs/operations/
 *  deployments.md). Pinned here and never read from a row: a changed fee address must differ. */
export const CAUSE_CONTRACTS: Record<string, CauseContract> = {
  [CONTRACTS.causeCampaignV2]: { family: "v2", asset: "XLM", vault: DISASTER_V4_TESTNET_CONTRACT, salapi: "GCVWWHS6SF33JMHY7TX34JH52ZXOIWUEXFXGJLA56U6RYPGLNWI5MAA4" },
  [CONTRACTS.causeCampaignV3Usdc]: { family: "v2", asset: "USDC", vault: CONTRACTS.disasterV4Usdc, salapi: SALAPI_FORMER_FEE_WALLET },
  [CONTRACTS.causeCampaignV4Usdc]: { family: "v4", asset: "USDC", vault: CONTRACTS.disasterV4Usdc, salapi: SALAPI_FORMER_FEE_WALLET },
  [CONTRACTS.causeCampaignV5Usdc]: { family: "v5", asset: "USDC", vault: SALAPI_SECOND_FEE_WALLET, salapi: SALAPI_FORMER_FEE_WALLET },
  // The Cause v5 deployment of 23 Dec 2026, retired a day later: its gifts and withdrawals stay on record.
  CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2: { family: "v5", asset: "USDC", vault: CONTRACTS.disasterV4Usdc, salapi: SALAPI_FORMER_FEE_WALLET },
};

const CHECKS = "cause_receipt_checks";
const HASH = /^[a-f0-9]{64}$/;
/** A database that hangs must not take the cron's other jobs down with it. */
const soon = () => AbortSignal.timeout(4_000);
type Row = Record<string, unknown>;
type Wallets = Map<string, string>;
const causeOf = (row: Row) => CAUSE_CONTRACTS[String(row.contract_id)] as CauseContract | undefined;
const walletOf = (row: Row, wallets: Wallets) => wallets.get(`${row.contract_id}-${row.campaign_id}`) ?? "";
const hashed = (innerHash: unknown, maxTime: unknown): SavedEnvelope | null =>
  typeof innerHash === "string" && typeof maxTime === "string" && /^\d+$/.test(maxTime) ? { innerHash, maxTime: BigInt(maxTime) } : null;

const PARTIES = "owner_id,wallet_address,contract_id,created_at,updated_at,status";
const FORWARD = `id,${PARTIES},destination,memo,forward_hash,forward_inner_hash,forward_max_time::text`;

/** Where cause payments are saved. A withdrawal is only in its own table, and the claim of an income send is also one of the
 *  operations, so no transaction is in two of them. Money going back to donors (cause_v5_returns) has no owner and is left out. */
type Source = {
  table: string; id: string; hash: string; settled: string[]; columns: string; envelopeColumns?: string; actions?: string[]; needsWallets?: boolean;
  payment: (row: Row, cause: CauseContract, wallets: Wallets) => CausePayment | null;
  envelope: (row: Row) => SavedEnvelope | null;
};
const SOURCES: Source[] = [
  { table: "cause_campaign_v2_operations", id: "operation_id", hash: "transaction_hash", settled: ["confirmed", "failed"], actions: ["donate", "release", "claim_fee", "refund"],
    columns: `operation_id,${PARTIES},campaign_id,action,transaction_hash,fee_stroops,amount_stroops,payload,receipt`, envelopeColumns: "transaction_xdr",
    payment: operationPayment, envelope: row => savedEnvelope(row.transaction_xdr) },
  { table: "cause_v5_withdrawals", id: "id", hash: "withdraw_hash", settled: Object.keys(WITHDRAWAL_SETTLED), needsWallets: true,
    columns: `id,${PARTIES},campaign_id::text,note,gross_units::text,arrive_units::text,vault_units::text,salapi_units::text,organizer_units::text,withdraw_hash,withdraw_inner_hash,withdraw_max_time::text`,
    payment: (row, cause, wallets) => withdrawalPayment(row, cause, walletOf(row, wallets)), envelope: row => hashed(row.withdraw_inner_hash, row.withdraw_max_time) },
  { table: "cause_v5_withdrawals", id: "id", hash: "forward_hash", settled: ["forwarded"], columns: `${FORWARD},campaign_id::text,arrive_units::text`, needsWallets: true,
    payment: (row, cause, wallets) => forwardPayment(row, cause, walletOf(row, wallets)), envelope: row => hashed(row.forward_inner_hash, row.forward_max_time) },
  { table: "cause_v5_income_sends", id: "id", hash: "forward_hash", settled: ["sent"], columns: `${FORWARD},amount_units::text`,
    payment: (row, cause) => forwardPayment(row, cause, String(row.wallet_address)), envelope: row => hashed(row.forward_inner_hash, row.forward_max_time) },
];

async function causeWallets(ownerId?: string): Promise<Wallets> {
  const rows = await everyRow((from, to) => {
    const query = createSupabaseAdmin().from("cause_wallets").select("id,contract_id,campaign_id::text,public_key").not("contract_id", "is", null);
    return (ownerId ? query.eq("owner_id", ownerId) : query).order("id").range(from, to).abortSignal(soon());
  }) as Row[];
  return new Map(rows.map(row => [`${row.contract_id}-${row.campaign_id}`, String(row.public_key)]));
}

/** What Stellar showed for these payments, by hash. Without the table (a deploy before its migration) none was checked. */
async function savedChecks(hashes: string[]): Promise<Map<string, Row>> {
  const found = new Map<string, Row>();
  for (let at = 0; at < hashes.length; at += 100) {
    const { data, error } = await createSupabaseAdmin().from(CHECKS).select("transaction_hash,result,ledger,fee_charged_stroops,fee_payer,platform_fee_units::text,organizer_fee_units::text").in("transaction_hash", hashes.slice(at, at + 100));
    if (error && NO_TABLE.has(String(error.code))) return new Map();
    if (error || !Array.isArray(data)) throw new Error("The checks of cause payments are unavailable.");
    for (const row of data as Row[]) found.set(String(row.transaction_hash), row);
  }
  return found;
}

export type CheckedCausePayment = CausePayment & { check: { result: CauseCheck["result"]; ledger: string; feeChargedStroops: string; feePayer: string } | null };

/** Every saved cause payment of one owner's wallet, or of everybody, each with its check. A read that fails throws. */
export async function readCausePayments(scope: { ownerId: string; wallet: string } | "all"): Promise<CheckedCausePayment[]> {
  const db = createSupabaseAdmin();
  const [wallets, ...lists] = await Promise.all([causeWallets(scope === "all" ? undefined : scope.ownerId), ...SOURCES.map(source => everyRow((from, to) => {
    let query = db.from(source.table).select(source.columns);
    if (source.actions) query = query.in("action", source.actions);
    if (scope !== "all") query = query.eq("owner_id", scope.ownerId).eq("wallet_address", scope.wallet);
    return query.order("created_at").order(source.id).range(from, to);
  }))]);
  const payments = SOURCES.flatMap((source, at) => (lists[at] as Row[]).flatMap(row => {
    const cause = causeOf(row);
    // A contract that is not pinned here is reported without an asset: its unit is not guessed.
    return source.payment(row, cause ?? { family: "v2", asset: "" as CauseContract["asset"], vault: "", salapi: "" }, wallets) ?? [];
  }));
  const checks = await savedChecks(payments.map(payment => payment.hash).filter(hash => HASH.test(hash)));
  return payments.map(payment => {
    const check = checks.get(payment.hash), shown = (value: unknown) => value === null || value === undefined ? "" : String(value);
    // Only a release has fees on its check: every other payment states them on its row.
    return { ...payment, platformFeeUnits: payment.platformFeeUnits || shown(check?.platform_fee_units), organizerFeeUnits: payment.organizerFeeUnits || shown(check?.organizer_fee_units),
      check: check ? { result: check.result as CauseCheck["result"], ledger: shown(check.ledger),
      feeChargedStroops: shown(check.fee_charged_stroops), feePayer: shown(check.fee_payer) } : null };
  });
}

const second = (body: unknown) => {
  const at = Date.parse(String((body as { _embedded?: { records?: { closed_at?: unknown }[] } } | null)?._embedded?.records?.[0]?.closed_at));
  if (Number.isNaN(at)) throw new Error("Horizon did not return its ledgers.");
  return BigInt(Math.floor(at / 1000));
};

/** What Horizon has under a saved payment: by its hash, else by the hash of the transaction inside it. */
async function seenOn(payment: CausePayment, envelope: SavedEnvelope | null, span: { newest: bigint; oldest: bigint }): Promise<HorizonAnswer> {
  // Expired before the oldest ledger Horizon keeps (Testnet was reset since): it cannot be there, so it is not asked for.
  if (envelope && envelope.maxTime > 0n && envelope.maxTime < span.oldest) return span;
  for (const hash of new Set([payment.hash, envelope?.innerHash])) {
    if (!hash || !HASH.test(hash)) continue;
    const body = await horizon(`transactions/${hash}/operations?join=transactions&limit=3`) as { _embedded?: { records?: unknown } } | null;
    if (body === null) continue;
    const operations = body._embedded?.records;
    if (!Array.isArray(operations) || !operations.length) throw new Error("Horizon did not return the transaction.");
    return { operations };
  }
  return span;
}

const LIMIT = 160, PAGE = 40, AT_ONCE = 8, BUDGET_MS = 20_000;

/**
 * Compares settled cause payments that have no check yet with Stellar, newest first, and keeps each result once. Bounded by
 * count and time, so a backlog takes a few runs; the next run goes on from what is still missing. When Horizon does not
 * answer, nothing is recorded for that payment. `ok` is false only when the database could not be read or written.
 */
export async function checkCauseReceipts(): Promise<{ ok: boolean; checked: number; differ: number }> {
  const until = Date.now() + BUDGET_MS, done = { ok: true, checked: 0, differ: 0 };
  const db = createSupabaseAdmin();
  try {
    const probe = await db.from(CHECKS).select("transaction_hash").limit(1).abortSignal(soon());
    if (probe.error && NO_TABLE.has(String(probe.error.code))) return done;
    // ponytail: both lists of hashes are read whole and compared here, about 80 KB a run at 470 payments. Move the
    // comparison into SQL when there are more than about 10,000.
    const [had, ...lists] = await Promise.all([
      everyRow((from, to) => db.from(CHECKS).select("transaction_hash").order("transaction_hash").range(from, to).abortSignal(soon())),
      ...SOURCES.map(source => everyRow((from, to) => {
        let query = db.from(source.table).select(`${source.id},${source.hash},contract_id`).in("status", source.settled);
        if (source.actions) query = query.in("action", source.actions);
        return query.order("created_at").order(source.id).range(from, to).abortSignal(soon());
      })),
    ]);
    const known = new Set((had as Row[]).map(row => row.transaction_hash));
    const open = SOURCES.map((source, at) => (lists[at] as Row[]).filter(row => !known.has(row[source.hash])).reverse());
    const unpinned = new Set(open.flat().filter(row => !causeOf(row)).map(row => row.contract_id));
    if (unpinned.size) console.error("[cause-receipts] not checked, add to CAUSE_CONTRACTS in lib/server/causeReceipts.ts:", [...unpinned].join(", "));
    // Withdrawals before gifts: there are few of them.
    const batch = SOURCES.flatMap((source, at) => open[at].filter(row => causeOf(row)).map(row => ({ source, id: row[source.id] })))
      .sort((a, b) => Number(!!a.source.actions) - Number(!!b.source.actions)).slice(0, LIMIT);
    if (!batch.length) return done;

    // The ledgers Horizon answers for, read before any payment is looked up: a payment missing afterwards is missing in them.
    let span: { newest: bigint; oldest: bigint };
    try { const [newest, oldest] = await Promise.all(["desc", "asc"].map(order => horizon(`ledgers?order=${order}&limit=1`))); span = { newest: second(newest), oldest: second(oldest) }; }
    catch { return done; }
    const wallets = batch.some(({ source }) => source.needsWallets) ? await causeWallets() : new Map<string, string>();

    let reachable = true;
    for (let at = 0; at < batch.length && reachable && Date.now() < until; at += PAGE) {
      const page = batch.slice(at, at + PAGE);
      const saved = (await Promise.all(SOURCES.map(async source => {
        const ids = page.filter(item => item.source === source).map(item => item.id);
        if (!ids.length) return [];
        const { data, error } = await db.from(source.table).select([source.columns, source.envelopeColumns].filter(Boolean).join()).in(source.id, ids).abortSignal(soon());
        if (error || !Array.isArray(data)) throw new Error("The saved cause payments are unavailable.");
        return (data as unknown as Row[]).flatMap(row => { const payment = source.payment(row, causeOf(row)!, wallets); return payment ? [{ payment, envelope: source.envelope(row) }] : []; });
      }))).flat();
      const found: Row[] = [];
      for (let next = 0; next < saved.length && reachable && Date.now() < until; next += AT_ONCE) {
        await Promise.all(saved.slice(next, next + AT_ONCE).map(async ({ payment, envelope }) => {
          let answer: HorizonAnswer;
          try { answer = await seenOn(payment, envelope, span); } catch { reachable = false; return; }
          try {
            const check = checkCausePayment(payment, envelope, answer);
            if (!check) return;
            if (check.result !== "matched") { done.differ += 1; console.error(`[cause-receipts] ${payment.action} ${payment.hash} ${check.result}: ${check.reason}`); }
            found.push({ transaction_hash: payment.hash, result: check.result, reason: check.reason, ledger: check.ledger, fee_charged_stroops: check.feeChargedStroops, fee_payer: check.feePayer,
              platform_fee_units: check.platformFeeUnits, organizer_fee_units: check.organizerFeeUnits });
          } catch (error) { console.error(`[cause-receipts] ${payment.hash} unreadable:`, error instanceof Error ? error.message : "unknown error"); }
        }));
      }
      if (!found.length) continue;
      const { error } = await db.from(CHECKS).upsert(found, { onConflict: "transaction_hash", ignoreDuplicates: true }).abortSignal(soon());
      if (error) throw new Error("The checks of cause payments could not be saved.");
      done.checked += found.length;
    }
    return done;
  } catch (error) {
    console.error("[cause-receipts] stopped:", error instanceof Error ? error.message : "unknown error");
    return { ...done, ok: false };
  }
}
