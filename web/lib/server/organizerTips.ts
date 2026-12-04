import "server-only";
import { Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readRegistryHandles } from "@/lib/server/walletActivityIdentity";
import {
  ORGANIZER_TIPS_PAGE_SIZE, ORGANIZER_TIPS_TOTAL_ROWS, organizerTipTotals, publicTipRow, splitTipCursor, tipHash, tipWallet,
  type OrganizerTipsPage, type TipAsset,
} from "@/lib/organizer-tip";
import type { WalletActivityItem } from "@/lib/wallet-activity";

/*
 * Organizer tips (20261205120000_organizer_tips.sql, lib/organizer-tip.ts). The service role writes a row only after the
 * reviewed tip transfer is confirmed on chain, once per transaction hash, and reads rows for the public history and for
 * the tipper's and the organizer's own Activity. Until the migration is applied every read answers "unavailable" (the
 * profile hides the history; Activity shows a plain transfer) and every write answers false: a tip still moves.
 */

const TABLE = "organizer_tips";
const OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNITS = /^[1-9]\d{0,38}$/;
const timeout = () => AbortSignal.timeout(4_000);
const HANDLE_DEADLINE_MS = 4_000;

export type OrganizerTipRecord = {
  ownerId: string; tipperWallet: string; organizerWallet: string; asset: TipAsset; amountUnits: string; showUsername: boolean;
  transactionHash: string; confirmedAt?: Date;
};

/** The hash a prepared (unsigned) transaction will have once signed: signatures are not part of a Stellar hash. */
export function preparedTransactionHash(transactionXdr: string): string | null {
  try {
    const transaction = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
    return transaction instanceof Transaction ? Buffer.from(transaction.hash()).toString("hex") : null;
  } catch { return null; }
}

/**
 * Record one confirmed tip. Idempotent by transaction hash (on conflict do nothing), so a repeated confirm or reconcile
 * never writes a second row. Answers the row id (the existing one on a repeat), or null when nothing could be recorded.
 */
export async function recordOrganizerTip(input: OrganizerTipRecord): Promise<{ id: string } | null> {
  if (isLocalPreview || !supabaseAdminConfigured() || !input || typeof input.ownerId !== "string" || !OWNER.test(input.ownerId)
    || !tipWallet(input.tipperWallet) || !tipWallet(input.organizerWallet) || input.tipperWallet === input.organizerWallet
    || (input.asset !== "XLM" && input.asset !== "USDC") || typeof input.amountUnits !== "string" || !UNITS.test(input.amountUnits)
    || typeof input.showUsername !== "boolean" || !tipHash(input.transactionHash)) return null;
  try {
    const admin = createSupabaseAdmin();
    const { error } = await admin.from(TABLE).upsert({
      organizer_wallet: input.organizerWallet, tipper_owner_id: input.ownerId, tipper_wallet: input.tipperWallet,
      asset: input.asset, amount_units: input.amountUnits, show_username: input.showUsername,
      transaction_hash: input.transactionHash, confirmed_at: (input.confirmedAt ?? new Date()).toISOString(),
    }, { onConflict: "transaction_hash", ignoreDuplicates: true }).abortSignal(timeout());
    if (error) return null;
    const { data, error: readError } = await admin.from(TABLE).select("id, organizer_wallet, tipper_wallet")
      .eq("transaction_hash", input.transactionHash).abortSignal(timeout()).maybeSingle();
    if (readError || !data || typeof data.id !== "string" || data.organizer_wallet !== input.organizerWallet
      || data.tipper_wallet !== input.tipperWallet) return null;
    return { id: data.id };
  } catch { return null; }
}

/** One page of an organizer's public tip history, newest first, with the totals. No wallet or hash for Anonymous tips. */
export async function readOrganizerTipsPage(walletValue: unknown, before: string | null = null): Promise<OrganizerTipsPage> {
  if (!tipWallet(walletValue)) return { ok: false, code: "invalid" };
  const cursor = before === null || before === "" ? null : splitTipCursor(before);
  if (before && !cursor) return { ok: false, code: "invalid" };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false, code: "unavailable" };
  try {
    const admin = createSupabaseAdmin();
    let query = admin.from(TABLE)
      .select("id, tipper_owner_id, tipper_wallet, asset, amount_units, show_username, transaction_hash, confirmed_at")
      .eq("organizer_wallet", walletValue);
    // Values are checked (timestamp and uuid patterns) and double-quoted for PostgREST, so "+" and ":" stay literal.
    if (cursor) query = query.or(`confirmed_at.lt."${cursor.confirmedAt}",and(confirmed_at.eq."${cursor.confirmedAt}",id.lt.${cursor.id})`);
    const [page, all] = await Promise.all([
      query.order("confirmed_at", { ascending: false }).order("id", { ascending: false })
        .limit(ORGANIZER_TIPS_PAGE_SIZE + 1).abortSignal(timeout()),
      admin.from(TABLE).select("asset, amount_units").eq("organizer_wallet", walletValue)
        .limit(ORGANIZER_TIPS_TOTAL_ROWS + 1).abortSignal(timeout()),
    ]);
    if (page.error || all.error || !Array.isArray(page.data) || !Array.isArray(all.data)) return { ok: false, code: "unavailable" };
    const rows = page.data.slice(0, ORGANIZER_TIPS_PAGE_SIZE) as Record<string, unknown>[];
    // A name is looked up only for a tipper who chose to be shown; the registry is asked for nobody else.
    const named = [...new Set(rows.filter(row => row.show_username === true && row.tipper_owner_id !== null && tipWallet(row.tipper_wallet))
      .map(row => row.tipper_wallet as string))];
    const handles = named.length ? await readRegistryHandles(named, Date.now() + HANDLE_DEADLINE_MS).catch(() => new Map<string, string>())
      : new Map<string, string>();
    const tips = rows.flatMap(row => publicTipRow(row, handles) ?? []);
    const last = rows.at(-1);
    const nextCursor = page.data.length > ORGANIZER_TIPS_PAGE_SIZE && last && typeof last.confirmed_at === "string" && typeof last.id === "string"
      ? `${last.confirmed_at}_${last.id}` : null;
    const totalRows = all.data.slice(0, ORGANIZER_TIPS_TOTAL_ROWS);
    return { ok: true, tips, totals: organizerTipTotals(totalRows, all.data.length > ORGANIZER_TIPS_TOTAL_ROWS), nextCursor };
  } catch { return { ok: false, code: "unavailable" }; }
}

/**
 * Mark this wallet's confirmed tips in its own Activity: a tip it sent ("Tip to @organizer") or received ("Tip from @x",
 * or Anonymous). Only a row whose tipper and organizer are this movement's two ends counts. The addresses of tippers who
 * chose Anonymous are returned, so the organizer's view never names them or shows their photo.
 */
export async function attachOrganizerTips(walletAddress: string, items: WalletActivityItem[]): Promise<{ items: WalletActivityItem[]; anonymous: Set<string> }> {
  const anonymous = new Set<string>();
  if (isLocalPreview || !supabaseAdminConfigured() || !tipWallet(walletAddress) || !items.length) return { items, anonymous };
  const candidates = items.filter(item => !item.context && tipWallet(item.counterparty) && tipHash(item.hash));
  const hashes = [...new Set(candidates.map(item => item.hash))].slice(0, 30);
  if (!hashes.length) return { items, anonymous };
  try {
    const { data, error } = await createSupabaseAdmin().from(TABLE)
      .select("transaction_hash, organizer_wallet, tipper_wallet, asset, amount_units, show_username")
      .in("transaction_hash", hashes).abortSignal(timeout());
    if (error || !Array.isArray(data)) return { items, anonymous };
    const rows = new Map(data.flatMap(row => row && typeof row === "object" && tipHash((row as { transaction_hash?: unknown }).transaction_hash)
      ? [[(row as { transaction_hash: string }).transaction_hash, row as Record<string, unknown>] as const] : []));
    const marked = items.map(item => {
      const row = rows.get(item.hash);
      if (!row || item.context || row.asset !== item.asset.code || row.amount_units !== item.amountStroops) return item;
      const sent = item.direction === "sent" && row.tipper_wallet === walletAddress && row.organizer_wallet === item.counterparty;
      const received = item.direction === "received" && row.organizer_wallet === walletAddress && row.tipper_wallet === item.counterparty;
      if (!sent && !received) return item;
      const hidden = row.show_username !== true;
      if (received && hidden && item.counterparty) anonymous.add(item.counterparty);
      return { ...item, tip: { anonymous: hidden } };
    });
    // A tipper who also appears in this page by name elsewhere (a plain transfer) keeps that name there.
    for (const item of marked) if (item.counterparty && anonymous.has(item.counterparty) && !(item.tip?.anonymous && item.direction === "received"))
      anonymous.delete(item.counterparty);
    return { items: marked, anonymous };
  } catch { return { items, anonymous }; }
}
