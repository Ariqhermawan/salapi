import "server-only";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { receiptFee } from "@/lib/receipt-export";
import {
  ADMIN_RECEIPT_STATUSES, ATTENTION_STATUSES, parseReceiptSearch,
  type AdminReceiptEvent, type AdminReceiptFilter, type AdminReceiptRow, type AdminReceiptStatus,
} from "@/lib/admin-receipts-view";

// D4 Send receipts for the admin panel (20261217130000_transaction_receipts.sql): read-only, newest first, 50 a page,
// with each sender's and recipient's username where Salapi knows it. Only the service role reads the tables; the admin
// route checks the admin gate before calling anything here. Nothing here writes.

const RECEIPTS = "wallet_send_receipts";
const EVENTS = "transaction_receipt_events";
const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET = /^G[A-Z2-7]{55}$/;
const FIELDS = "intent_id,owner_id,wallet_address,asset,method,recipient,amount_units,fee_stroops,transaction_hash,inner_hash,max_time,status,receipt,created_at,updated_at";
const timeout = () => AbortSignal.timeout(5_000);
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string" ? value : "";
const missing = (error: unknown) => record(error) && ["42P01", "PGRST205"].includes(String(error.code));

type Failure = { ok: false; code: "missing" | "unavailable" | "invalid_search" | "not_found" };
type Handles = { byUser: Map<string, string>; byWallet: Map<string, string> };

function toRow(row: Record<string, unknown>, handles: Handles): AdminReceiptRow | null {
  const status = row.status as AdminReceiptStatus;
  if (typeof row.intent_id !== "string" || typeof row.owner_id !== "string" || !ADMIN_RECEIPT_STATUSES.includes(status)
    || (row.asset !== "XLM" && row.asset !== "USDC") || (row.method !== "transfer" && row.method !== "tip")) return null;
  const receipt = record(row.receipt) ? row.receipt : null;
  const ledger = receipt && typeof receipt.ledger === "number" && Number.isSafeInteger(receipt.ledger) ? receipt.ledger : null;
  return {
    id: row.intent_id, ownerId: row.owner_id, username: handles.byUser.get(row.owner_id) ?? null,
    wallet: text(row.wallet_address), asset: row.asset, method: row.method, recipient: text(row.recipient),
    recipientUsername: handles.byWallet.get(text(row.recipient)) ?? null, amountUnits: text(row.amount_units),
    maxFeeStroops: text(row.fee_stroops), ...receiptFee(receipt, text(row.wallet_address)),
    hash: text(row.transaction_hash), innerHash: typeof row.inner_hash === "string" ? row.inner_hash : null, ledger, status,
    maxTime: text(row.max_time), createdAt: text(row.created_at), updatedAt: text(row.updated_at),
  };
}

/** Usernames for the senders (by account) and the recipients (by wallet) of these rows. A failed read leaves them out. */
async function readHandles(rows: readonly Record<string, unknown>[]): Promise<Handles> {
  const handles: Handles = { byUser: new Map(), byWallet: new Map() };
  const owners = [...new Set(rows.map(row => text(row.owner_id)).filter(Boolean))];
  const wallets = [...new Set(rows.map(row => text(row.recipient)).filter(Boolean))];
  if (!owners.length && !wallets.length) return handles;
  const db = createSupabaseAdmin();
  const [byUser, byWallet] = await Promise.all([
    owners.length ? db.from("wallets").select("user_id,username").in("user_id", owners).abortSignal(timeout()) : null,
    wallets.length ? db.from("wallets").select("public_key,username").in("public_key", wallets).abortSignal(timeout()) : null,
  ]);
  for (const wallet of byUser && !byUser.error && Array.isArray(byUser.data) ? byUser.data as unknown[] : [])
    if (record(wallet) && typeof wallet.username === "string" && wallet.username) handles.byUser.set(text(wallet.user_id), wallet.username);
  for (const wallet of byWallet && !byWallet.error && Array.isArray(byWallet.data) ? byWallet.data as unknown[] : [])
    if (record(wallet) && typeof wallet.username === "string" && wallet.username) handles.byWallet.set(text(wallet.public_key), wallet.username);
  return handles;
}

/** How many receipts hold each status, all time. Null when it cannot be read. */
async function readCounts(): Promise<Partial<Record<AdminReceiptStatus, number>> | null> {
  const db = createSupabaseAdmin();
  const results = await Promise.all(ADMIN_RECEIPT_STATUSES.map(status =>
    db.from(RECEIPTS).select("intent_id", { count: "exact", head: true }).eq("status", status).abortSignal(timeout())));
  if (results.some(result => result.error || typeof result.count !== "number")) return null;
  return Object.fromEntries(ADMIN_RECEIPT_STATUSES.map((status, index) => [status, results[index].count as number]));
}

export async function listReceiptsForAdmin(filter: AdminReceiptFilter = {}): Promise<
  { ok: true; rows: AdminReceiptRow[]; more: boolean; counts: Partial<Record<AdminReceiptStatus, number>> | null } | Failure> {
  const search = filter.q ? parseReceiptSearch(filter.q) : null;
  if (filter.q && !search) return { ok: false, code: "invalid_search" };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false, code: "unavailable" };
  const offset = Number.isSafeInteger(filter.offset) && (filter.offset ?? 0) >= 0 ? filter.offset ?? 0 : 0;
  try {
    const db = createSupabaseAdmin();
    // @username finds the receipts that account sent and the ones sent to its wallet, like a wallet search does.
    let party: string | null = null;
    if (search?.kind === "username") {
      const found = await db.from("wallets").select("user_id,public_key").eq("username", search.value).abortSignal(timeout());
      if (found.error || !Array.isArray(found.data)) return { ok: false, code: "unavailable" };
      const rows = (found.data as unknown[]).filter(record);
      // Only well-formed ids and keys go into the filter text.
      const owners = rows.map(row => text(row.user_id)).filter(id => UUID.test(id));
      const wallets = rows.map(row => text(row.public_key)).filter(key => WALLET.test(key));
      party = [owners.length ? `owner_id.in.(${owners.join(",")})` : "", wallets.length ? `recipient.in.(${wallets.join(",")})` : ""]
        .filter(Boolean).join(",");
    }
    let query = db.from(RECEIPTS).select(FIELDS);
    if (filter.state === "attention") query = query.in("status", [...ATTENTION_STATUSES]);
    if (filter.state === "confirmed") query = query.eq("status", "confirmed");
    // Every search value was matched against a strict pattern above, so it can sit inside the filter text.
    if (search?.kind === "hash") query = query.or(`transaction_hash.eq.${search.value},inner_hash.eq.${search.value}`);
    if (search?.kind === "wallet") query = query.or(`wallet_address.eq.${search.value},recipient.eq.${search.value}`);
    if (search?.kind === "receipt") query = query.eq("intent_id", search.value);
    if (party !== null) {
      if (!party) return { ok: true, rows: [], more: false, counts: await readCounts().catch(() => null) };
      query = query.or(party);
    }
    const [{ data, error }, counts] = await Promise.all([
      query.order("created_at", { ascending: false }).order("intent_id", { ascending: true }).range(offset, offset + PAGE).abortSignal(timeout()),
      readCounts().catch(() => null),
    ]);
    if (error) return { ok: false, code: missing(error) ? "missing" : "unavailable" };
    if (!Array.isArray(data)) return { ok: false, code: "unavailable" };
    const rows = (data as unknown[]).filter(record).slice(0, PAGE);
    const handles = await readHandles(rows).catch(() => ({ byUser: new Map(), byWallet: new Map() }));
    return { ok: true, more: data.length > PAGE, counts, rows: rows.flatMap(row => toRow(row, handles) ?? []) };
  } catch { return { ok: false, code: "unavailable" }; }
}

export async function getReceiptForAdmin(id: string): Promise<{ ok: true; row: AdminReceiptRow; events: AdminReceiptEvent[] | null } | Failure> {
  const search = parseReceiptSearch(id);
  if (search?.kind !== "receipt") return { ok: false, code: "not_found" };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false, code: "unavailable" };
  try {
    const db = createSupabaseAdmin();
    const [found, history] = await Promise.all([
      db.from(RECEIPTS).select(FIELDS).eq("intent_id", search.value).abortSignal(timeout()).maybeSingle(),
      db.from(EVENTS).select("from_status,to_status,rpc_status,ledger,detail,observed_at").eq("source", "send").eq("intent_id", search.value)
        .order("id", { ascending: true }).limit(200).abortSignal(timeout()),
    ]);
    if (found.error) return { ok: false, code: missing(found.error) ? "missing" : "unavailable" };
    if (!record(found.data)) return { ok: false, code: "not_found" };
    const handles = await readHandles([found.data]).catch(() => ({ byUser: new Map(), byWallet: new Map() }));
    const row = toRow(found.data, handles);
    if (!row) return { ok: false, code: "unavailable" };
    const events = history.error || !Array.isArray(history.data) ? null : (history.data as unknown[]).filter(record).map(event => ({
      from: typeof event.from_status === "string" ? event.from_status : null, to: text(event.to_status),
      rpcStatus: typeof event.rpc_status === "string" ? event.rpc_status : null,
      ledger: typeof event.ledger === "number" && Number.isSafeInteger(event.ledger) ? event.ledger : null,
      reason: record(event.detail) && typeof event.detail.reason === "string" ? event.detail.reason : null,
      at: text(event.observed_at),
    }));
    return { ok: true, row, events };
  } catch { return { ok: false, code: "unavailable" }; }
}
