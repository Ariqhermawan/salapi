import "server-only";
import { Keypair } from "@stellar/stellar-sdk";
import { classifyExchangeAddress, parseExchangeMemo } from "@/lib/cause-v5-money";
import { FEE_WALLETS, type FeeMove, type FeeMoveForm, type FeeMoveProblem, type FeeWallet, type FeeWalletKey } from "@/lib/admin-fee-wallets";
import { isLocalPreview } from "@/lib/local-preview";
import { feeWalletMoveAlert } from "@/lib/ops-messages";
import { RECIPIENT_USERNAME_PATTERN, recipientLookupFailure, recipientUsername } from "@/lib/recipient-review";
import { NO_TABLE } from "@/lib/server/accountDeletion";
import { parsedCauseForwardPayment, prepareCauseForwardPayment, type ForwardMemo } from "@/lib/server/causeForwardPayment";
import { destinationRefusal } from "@/lib/server/causeV5Destination";
import { networkFeeRefused } from "@/lib/server/causeV5Request";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { networkFeeSponsor, readAccountSequence, signedPaymentHash, submitSignedPayment } from "@/lib/server/stellar";
import { alertTeam } from "@/lib/server/telegram";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import { resolveUsernameWallet } from "@/lib/server/walletUsername";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";

/*
 * Moving a fee wallet's Testnet USDC from the admin panel: Prepare, Confirm, Reconcile (table fee_wallet_moves, the steps the
 * database allows in supabase/migrations/20261225100000_fee_wallet_moves.sql). app/admin/route.ts checks the host, the origin
 * and the admin before it calls anything here.
 *
 * Prepare builds the exact payment and saves it. Confirm uses that review once: the update to `sending` saves the hash the
 * network will know it by, names the status it was decided on, and only its winner submits, once. What became of it is only
 * ever asked from that hash, so a lost answer is never paid again. The key comes from the server's own setting for that
 * wallet (keyOf), and the fee from the sponsor: with the sponsor off nothing is sent.
 */

const TABLE = "fee_wallet_moves";
/** bigint columns are read as text: PostgREST would send them as JSON numbers. */
const COLUMNS = "id,actor_id,wallet_address,destination,destination_name,memo,amount_units::text,status,failure,payment_xdr,payment_inner_hash,"
  + "payment_sequence::text,payment_max_time::text,transaction_hash,sent_at,created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** How long a review can be confirmed. At most 150: lib/cause-v5-withdrawal.ts reads an unseen payment's end from that. */
const REVIEW_SECONDS = 120;
/** ponytail: the newest moves on one page; add paging when the panel has made more. */
const LISTED = 50;
const timeout = () => AbortSignal.timeout(4_000);
const table = () => createSupabaseAdmin().from(TABLE);

class TableMissing extends Error {}
function check(error: { code?: string } | null): void {
  if (!error) return;
  throw NO_TABLE.has(error.code ?? "") ? new TableMissing() : new Error("Fee wallet moves are unavailable.");
}

/**
 * The key a fee wallet is moved with: its own server setting, and only when that is the key of exactly this address. Never on
 * a Preview deployment, and never a key from the wallets table. The keypair stays in this module; others get its state.
 */
function keyOf(wallet: FeeWallet): { state: Exclude<FeeWalletKey, "ready"> } | { state: "ready"; keypair: Keypair } {
  if (!wallet.secretEnv) return { state: "view_only" };
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return { state: "preview" };
  const secret = process.env[wallet.secretEnv]?.trim();
  if (!secret) return { state: "missing" };
  try {
    const keypair = Keypair.fromSecret(secret);
    return keypair.publicKey() === wallet.address ? { state: "ready", keypair } : { state: "wrong" };
  } catch { return { state: "wrong" }; }
}
export const feeWalletKeyState = (wallet: FeeWallet): FeeWalletKey => keyOf(wallet).state;

/** What the page may show, and the payment itself, which never leaves this module. */
type Row = FeeMove & { xdr: string; innerHash: string; sequence: bigint; maxTime: bigint };
function rowOf(value: unknown): Row {
  const row = value as Record<string, string> & { destination_name: string | null; failure: FeeMove["failure"]; transaction_hash: string | null; sent_at: string | null };
  return { id: row.id, actorId: row.actor_id, wallet: row.wallet_address, destination: row.destination, destinationName: row.destination_name, memo: row.memo,
    units: BigInt(row.amount_units), status: row.status as FeeMove["status"], failure: row.failure, expiresAt: Number(row.payment_max_time) * 1000,
    hash: row.transaction_hash, createdAt: row.created_at, sentAt: row.sent_at,
    xdr: row.payment_xdr, innerHash: row.payment_inner_hash, sequence: BigInt(row.payment_sequence), maxTime: BigInt(row.payment_max_time) };
}
function shown({ id, actorId, wallet, destination, destinationName, memo, units, status, failure, expiresAt, hash, createdAt, sentAt }: Row): FeeMove {
  return { id, actorId, wallet, destination, destinationName, memo, units, status, failure, expiresAt, hash, createdAt, sentAt };
}

async function read(id: string): Promise<Row | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await table().select(COLUMNS).eq("id", id).abortSignal(timeout()).maybeSingle();
  check(error);
  return data ? rowOf(data) : null;
}

/** Records a step from the status it was decided on. Null: another request took that step first. */
async function advance(row: Row, change: Record<string, unknown>): Promise<Row | null> {
  const { data, error } = await table().update(change).eq("id", row.id).eq("status", row.status).select(COLUMNS).abortSignal(timeout()).maybeSingle();
  if (error?.code === "23505") return null;
  check(error);
  return data ? rowOf(data) : null;
}

/** Best effort and after the response, so Telegram being down never changes a move. */
function tell(row: Row): void {
  alertTeam(async () => feeWalletMoveAlert({
    id: row.id, wallet: FEE_WALLETS.find(wallet => wallet.address === row.wallet)?.name ?? row.wallet, amount: usdcUnitsToAmount(row.units),
    destination: row.destination, username: row.destinationName, actorId: row.actorId, status: row.status, hash: row.status === "done" ? row.hash : null, at: new Date(),
  }));
}

/** Asks Stellar what became of a payment under way, by its saved hashes. It never sends anything. */
async function settle(row: Row): Promise<Row> {
  if (row.status !== "sending" || row.hash === null) return row;
  const outcome = await callOutcome(row.hash, row.maxTime, async () => await readAccountSequence(row.wallet) >= row.sequence, row.innerHash);
  if (!outcome) return row;
  const saved = await advance(row, outcome.landed
    ? { status: "done", transaction_hash: outcome.hash, completed_at: new Date(outcome.at).toISOString() }
    : { status: "failed", failure: "not_landed", completed_at: new Date().toISOString() });
  // Only the request that recorded it tells the team.
  if (saved) tell(saved);
  return saved ?? await read(row.id) ?? row;
}
/** The same where a failure to ask or to save says nothing about the money. */
const settled = (row: Row) => settle(row).catch(() => row);

/** The newest moves, those under way asked about first. */
export async function listFeeWalletMoves(): Promise<readonly FeeMove[] | "missing" | "unavailable"> {
  try {
    // ponytail: a move is settled when somebody opens the panel; add it to a cron if one must settle unseen.
    const open = await table().select(COLUMNS).eq("status", "sending").limit(FEE_WALLETS.length).abortSignal(timeout());
    check(open.error);
    await Promise.all(((open.data ?? []) as unknown[]).map(rowOf).map(settled));
    const { data, error } = await table().select(COLUMNS).neq("status", "review").order("created_at", { ascending: false }).limit(LISTED).abortSignal(timeout());
    check(error);
    return ((data ?? []) as unknown[]).map(rowOf).map(shown);
  } catch (error) { return error instanceof TableMissing ? "missing" : "unavailable"; }
}

/** One move as it stands now. Null: there is none by this id. Throws when it cannot be read. */
export async function readFeeWalletMove(id: string): Promise<FeeMove | null> {
  const row = await read(id).catch(error => { if (error instanceof TableMissing) return null; throw error; });
  return row && shown(await settled(row));
}

function problemOf(error: unknown): FeeMoveProblem {
  if (error instanceof TableMissing) return "missing";
  // Never the message on the page, and no message here carries a key.
  console.error("[fee-wallets]", error instanceof Error ? error.message : "unknown error");
  return "unavailable";
}

/** The wallet a @username names, or an address as typed. */
async function resolved(typed: string): Promise<{ address: string; username: string | null } | { problem: FeeMoveProblem }> {
  const kind = classifyExchangeAddress(typed);
  if (kind === "stellar" || kind === "stellar_muxed") return { address: typed.trim(), username: null };
  const username = recipientUsername(typed);
  if (!RECIPIENT_USERNAME_PATTERN.test(username)) return { problem: "not_stellar" };
  try {
    const address = await resolveUsernameWallet(username);
    return typeof address === "string" && classifyExchangeAddress(address) === "stellar" ? { address, username } : { problem: "unavailable" };
  } catch (error) { return { problem: recipientLookupFailure(error) === "not_found" ? "no_username" : "unavailable" }; }
}

/** Whether this payment can be made now: enough USDC, and a destination that can take it. Asked at Prepare and at Confirm. */
async function refusal(source: string, destination: string, memo: string, units: bigint): Promise<FeeMoveProblem | null> {
  const account = await readTestnetAccount(source);
  if (!account) return "unavailable";
  if (BigInt(testnetUsdcBalance(account).balanceUnits) < units) return "balance";
  return destinationRefusal({ exchange: "other", address: destination, memo }, FEE_WALLETS.map(wallet => wallet.address), units);
}

const memoOf = (text: string): ForwardMemo | null => { const memo = parseExchangeMemo(text); return memo.type === "invalid" ? null : memo; };

/** Checks a move and saves the exact payment for review. Nothing is signed or sent. */
export async function prepareFeeWalletMove(actorId: string, form: FeeMoveForm): Promise<{ ok: true; id: string } | { ok: false; problem: FeeMoveProblem }> {
  const no = (problem: FeeMoveProblem) => ({ ok: false as const, problem });
  const wallet = FEE_WALLETS.find(item => item.address === form.wallet);
  if (!wallet || isLocalPreview || keyOf(wallet).state !== "ready") return no("locked");
  if (networkFeeSponsor().state !== "on") return no("sponsor");
  if (form.all === (form.amount.trim() !== "")) return no("amount_or_all");
  try {
    const { data: open, error } = await table().select(COLUMNS).eq("wallet_address", wallet.address).eq("status", "sending").abortSignal(timeout()).maybeSingle();
    check(error);
    if (open && (await settled(rowOf(open))).status === "sending") return no("busy");
    const to = await resolved(form.destination);
    if ("problem" in to) return no(to.problem);
    const account = form.all ? await readTestnetAccount(wallet.address) : null;
    if (form.all && !account) return no("unavailable");
    // Everything is what it can spend right now, fixed here so the review says exactly what will move.
    const units = account ? BigInt(testnetUsdcBalance(account).balanceUnits) : usdcToUnitsExact(form.amount);
    if (!units) return no(form.all ? "balance" : "amount");
    const refused = await refusal(wallet.address, to.address, form.memo, units);
    if (refused) return no(refused);
    const memo = memoOf(form.memo);
    if (!memo) return no("memo_invalid");
    const prepared = await prepareCauseForwardPayment({ source: wallet.address, destination: to.address, amountStroops: units, memo, maxTimeSeconds: REVIEW_SECONDS });
    const { data, error: unsaved } = await table().insert({ actor_id: actorId, wallet_address: wallet.address, destination: to.address, destination_name: to.username,
      memo: form.memo.trim(), amount_units: units.toString(), payment_xdr: prepared.xdr, payment_inner_hash: prepared.hash, payment_sequence: prepared.sequence,
      payment_max_time: prepared.maxTime }).select("id").abortSignal(timeout()).single();
    check(unsaved);
    return { ok: true, id: String(data!.id) };
  } catch (error) { return no(problemOf(error)); }
}

/**
 * Sends a reviewed move, once. Null: it was used, now or by another click, and its page says what became of it.
 * Any problem but "unread" means that this move was not sent.
 */
export async function confirmFeeWalletMove(actorId: string, id: string): Promise<FeeMoveProblem | null> {
  const problem = await sendOnce(actorId, id);
  if (problem === null || problem === "gone") return problem;
  // Another click may have sent it in the meantime, which is why this one found less money or a used sequence number.
  try { return (await read(id))?.status === "review" ? problem : null; }
  catch (error) { return error instanceof TableMissing ? "missing" : "unread"; }
}

async function sendOnce(actorId: string, id: string): Promise<FeeMoveProblem | null> {
  try {
    const row = await read(id);
    if (!row || row.actorId !== actorId) return "gone";
    if (row.status !== "review") return null;
    if (row.expiresAt <= Date.now()) return "expired";
    const wallet = FEE_WALLETS.find(item => item.address === row.wallet), key = wallet && keyOf(wallet);
    if (isLocalPreview || key?.state !== "ready") return "locked";
    if (networkFeeSponsor().state !== "on") return "sponsor";
    if (row.destinationName !== null) {
      const now = await resolved(row.destinationName);
      if ("problem" in now) return now.problem === "no_username" ? "changed" : now.problem;
      if (now.address !== row.destination) return "changed";
    }
    const refused = await refusal(row.wallet, row.destination, row.memo, row.units);
    if (refused) return refused;
    if (await readAccountSequence(row.wallet) + 1n !== row.sequence) return "changed";

    const memo = memoOf(row.memo);
    let transaction: ReturnType<typeof parsedCauseForwardPayment>;
    // The saved payment must be exactly the reviewed one: source, destination, amount, memo, hash and expiry.
    try { transaction = parsedCauseForwardPayment(row.xdr, { source: row.wallet, destination: row.destination, amountStroops: row.units, memo: memo!, hash: row.innerHash }); }
    catch { return row.expiresAt <= Date.now() ? "expired" : "invalid"; }
    transaction.sign(key.keypair);
    let hash: string;
    try { hash = signedPaymentHash(transaction); }
    catch (error) { if (error instanceof Error && networkFeeRefused(error.message)) return "sponsor"; throw error; }

    // The review is used up here, with the hash saved before anything is sent. Another click, or another move from this wallet
    // under way (the unique index), gets no row back and never reaches the network.
    const saved = await advance(row, { status: "sending", transaction_hash: hash, sent_at: new Date().toISOString() });
    if (!saved) return "busy";
    // From here nothing says "not sent" unless it is certain: whatever fails, the saved hash is asked again later.
    const sent = await submitSignedPayment(transaction).catch(() => null);
    if (sent && !sent.ok && !sent.hash) {
      await advance(saved, { status: "failed", failure: networkFeeRefused(sent.error) ? "fee" : "not_sent", completed_at: new Date().toISOString() }).catch(() => null);
      return null;
    }
    const after = await settled(saved);
    if (after.status === "sending") tell(after);
    return null;
  } catch (error) { return problemOf(error); }
}
