import "server-only";
import { Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { readRegistryHandles } from "@/lib/server/walletActivityIdentity";
import { CONTRACTS, networkFeeSponsored } from "@/lib/server/stellar";
import { SALAPI_FORMER_FEE_WALLET, SALAPI_SECOND_FEE_WALLET, USDC_WITHDRAWAL_FEE_WALLET } from "@/lib/usdc";
import {
  ORGANIZER_TIPS_PAGE_SIZE, organizerTipTotals, parseSendContext, publicTipRow, splitTipCursor, tipHash,
  tipOrder, tipOrganizerUnits, tipRouterSplit, tipWallet, type OrganizerTipsPage, type TipAsset,
} from "@/lib/organizer-tip";
import type { WalletActivityItem } from "@/lib/wallet-activity";

/*
 * Organizer tips (20261205120000_organizer_tips.sql, lib/organizer-tip.ts). The service role writes a row only after the
 * reviewed tip transfer is confirmed on chain, once per transaction hash, with the reviewed confirmation intent's id as
 * the row id; it reads rows for the public history and for the tipper's and the organizer's own Activity.
 *
 * Anonymity never depends on that row existing. Every tip's consumed confirmation intent (wallet_confirmation_intents)
 * holds its reviewed `context: { kind: "tip", organizerWallet, showUsername }` and its transaction, so Activity reads the
 * intent as well: a confirmed movement whose hash is a saved tip's own transaction (or, when its fee was sponsored, the
 * fee-bump around it) is that tip, with that display choice, whether or not its row was written (and the missing row is
 * written then: the server-side reconcile). When even the intents cannot be read, incoming plain transfers on that page
 * carry no name or photo at all.
 */

const TABLE = "organizer_tips";
const INTENTS = "wallet_confirmation_intents";
const SPONSORSHIPS = "network_fee_sponsorships";
const OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNITS = /^[1-9]\d{0,38}$/;
const timeout = () => AbortSignal.timeout(4_000);
const HANDLE_DEADLINE_MS = 4_000;
/** Missing rows written per Activity page, at most (the rest are written on a later read). */
const MAX_RECONCILES = 5;

export type OrganizerTipRecord = {
  /** The reviewed confirmation intent: also the row id, so the tipper's screen knows the tip's public id. */
  intentId: string;
  ownerId: string; tipperWallet: string; organizerWallet: string; asset: TipAsset; amountUnits: string; showUsername: boolean;
  transactionHash: string; confirmedAt?: Date;
  /** Through the tip router (2% fee): what reached the organizer. Null or absent: sent whole. */
  organizerUnits?: string | null;
};

/** The hash a prepared (unsigned) transaction will have once signed: signatures are not part of a Stellar hash. */
export function preparedTransactionHash(transactionXdr: string): string | null {
  try {
    const transaction = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
    return transaction instanceof Transaction ? Buffer.from(transaction.hash()).toString("hex") : null;
  } catch { return null; }
}

/**
 * Outer (fee-bump) hash → the user-signed inner hash inside it, for the sponsored ones among these network hashes. While
 * Salapi pays network fees (docs/usdc-migration/FEE-SPONSORSHIP.md §5), Confirm, RPC, Horizon and the tips rows know a
 * tip by its fee-bump's hash, but its saved review gives only the inner one (preparedTransactionHash: the outer one also
 * covers the user's signature). The sponsor records both before it signs (network_fee_sponsorships), and the rows are
 * kept when the switch is turned back off (FEE-SPONSORSHIP.md §9), so how a tip was sent decides the match, not today's
 * switch. Null when it cannot be read.
 */
async function sponsoredInnerHashes(networkHashes: string[]): Promise<Map<string, string> | null> {
  if (!networkHashes.length) return new Map();
  try {
    const { data, error } = await createSupabaseAdmin().from(SPONSORSHIPS).select("outer_hash, inner_hash")
      .in("outer_hash", networkHashes).abortSignal(timeout());
    if (error || !Array.isArray(data)) return null;
    return new Map((data as Record<string, unknown>[]).flatMap(row =>
      tipHash(row?.outer_hash) && tipHash(row?.inner_hash) ? [[row.outer_hash, row.inner_hash] as const] : []));
  } catch { return null; }
}

/** Whether the transaction the network confirmed under `networkHash` is exactly this saved review's own, sponsored or not. */
export async function isSavedTransaction(transactionXdr: string, networkHash: string): Promise<boolean> {
  const own = preparedTransactionHash(transactionXdr);
  if (!own || !tipHash(networkHash)) return false;
  return own === networkHash || (await sponsoredInnerHashes([networkHash]))?.get(networkHash) === own;
}

/**
 * Whether tips can be offered with their privacy kept: both the tips table and the saved reviews must be readable. While
 * either is not (the migration is not applied yet, or the database does not answer), the Tip button, the tip flow and
 * the history are hidden.
 */
export async function organizerTipsReady(): Promise<boolean> {
  if (isLocalPreview || !supabaseAdminConfigured()) return false;
  try {
    const admin = createSupabaseAdmin();
    const [tips, intents] = await Promise.all([
      // organizer_units (20261213150000) too: a tip-router tip is never confirmed into a table that cannot hold its split.
      admin.from(TABLE).select("id, organizer_units", { head: true, count: "exact" }).limit(1).abortSignal(timeout()),
      admin.from(INTENTS).select("id", { head: true, count: "exact" }).eq("id", "00000000-0000-4000-8000-000000000000").abortSignal(timeout()),
    ]);
    return !tips.error && !intents.error;
  } catch { return false; }
}

/**
 * Record one confirmed tip. Idempotent by transaction hash (on conflict do nothing), so a repeated confirm or reconcile
 * never writes a second row. Answers the row id (the existing one on a repeat), or null when nothing could be recorded.
 */
export async function recordOrganizerTip(input: OrganizerTipRecord): Promise<{ id: string } | null> {
  if (isLocalPreview || !supabaseAdminConfigured() || !input || typeof input.intentId !== "string" || !OWNER.test(input.intentId)
    || typeof input.ownerId !== "string" || !OWNER.test(input.ownerId)
    || !tipWallet(input.tipperWallet) || !tipWallet(input.organizerWallet) || input.tipperWallet === input.organizerWallet
    || (input.asset !== "XLM" && input.asset !== "USDC") || typeof input.amountUnits !== "string" || !UNITS.test(input.amountUnits)
    || typeof input.showUsername !== "boolean" || !tipHash(input.transactionHash)) return null;
  const organizerUnits = input.organizerUnits ?? null;
  if (organizerUnits !== null && (input.asset !== "USDC" || !UNITS.test(organizerUnits) || BigInt(organizerUnits) >= BigInt(input.amountUnits))) return null;
  try {
    const admin = createSupabaseAdmin();
    const { error } = await admin.from(TABLE).upsert({
      id: input.intentId, organizer_wallet: input.organizerWallet, tipper_owner_id: input.ownerId, tipper_wallet: input.tipperWallet,
      asset: input.asset, amount_units: input.amountUnits, organizer_units: organizerUnits, show_username: input.showUsername,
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

/** One page of an organizer's public tip history, newest first, with the totals. No wallet or hash for Anonymous tips. The
 *  tips given with a donation to a Cause v5 are in it by the same rules, each with its cause; money the organizer later
 *  gets for them is a payout in their own Activity, never a tip again. */
export async function readOrganizerTipsPage(walletValue: unknown, before: string | null = null): Promise<OrganizerTipsPage> {
  if (!tipWallet(walletValue)) return { ok: false, code: "invalid" };
  const cursor = before === null || before === "" ? null : splitTipCursor(before);
  if (before && !cursor) return { ok: false, code: "invalid" };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false, code: "unavailable" };
  try {
    const admin = createSupabaseAdmin();
    let query = admin.from(TABLE)
      .select("id, tipper_owner_id, tipper_wallet, asset, amount_units, organizer_units, show_username, transaction_hash, confirmed_at")
      .eq("organizer_wallet", walletValue);
    // Values are checked (timestamp and uuid patterns) and double-quoted for PostgREST, so "+" and ":" stay literal.
    if (cursor) query = query.or(`confirmed_at.lt."${cursor.confirmedAt}",and(confirmed_at.eq."${cursor.confirmedAt}",id.lt.${cursor.id})`);
    // The saved reviews are read too: while they cannot be, no tip can be told apart, so no history is shown.
    const [page, all, intents, given] = await Promise.all([
      query.order("confirmed_at", { ascending: false }).order("id", { ascending: false })
        .limit(ORGANIZER_TIPS_PAGE_SIZE + 1).abortSignal(timeout()),
      import("@/lib/server/causeV5Withdrawals").then(({ everyRow }) => everyRow((from, to) => admin.from(TABLE).select("asset, amount_units")
        .eq("organizer_wallet", walletValue).order("confirmed_at").order("id").range(from, to).abortSignal(timeout()))),
      admin.from(INTENTS).select("id", { head: true, count: "exact" }).eq("id", "00000000-0000-4000-8000-000000000000").abortSignal(timeout()),
      // Loaded here, as `everyRow` is: this file is part of every Activity read, which has no use for the profile's causes.
      import("@/lib/server/causeV5Tips").then(({ readCauseV5Tips }) => readCauseV5Tips(walletValue)),
    ]);
    if (page.error || intents.error || !Array.isArray(page.data)) return { ok: false, code: "unavailable" };
    const place = (row: Record<string, unknown>) => ({ at: row.confirmed_at, id: row.id }), after = cursor && { at: cursor.confirmedAt, id: cursor.id };
    const straight = page.data as Record<string, unknown>[], withGifts = given.rows.filter(row => !after || tipOrder(place(row), after) > 0);
    const found = withGifts.length ? [...straight, ...withGifts].sort((a, b) => tipOrder(place(a), place(b))) : straight;
    const rows = found.slice(0, ORGANIZER_TIPS_PAGE_SIZE);
    // A name is looked up only for a tipper who chose to be shown; the registry is asked for nobody else.
    const named = [...new Set(rows.filter(row => row.show_username === true && row.tipper_owner_id !== null && tipWallet(row.tipper_wallet))
      .map(row => row.tipper_wallet as string))];
    const handles = named.length ? await readRegistryHandles(named, Date.now() + HANDLE_DEADLINE_MS).catch(() => null)
      : new Map<string, string>();
    const tips = rows.flatMap(row => publicTipRow(row, handles) ?? []);
    const last = rows.at(-1);
    const nextCursor = found.length > ORGANIZER_TIPS_PAGE_SIZE && last && typeof last.confirmed_at === "string" && typeof last.id === "string"
      ? `${last.confirmed_at}_${last.id}` : null;
    return { ok: true, tips, totals: organizerTipTotals([...all, ...given.rows]), nextCursor, ...(given.complete ? {} : { incomplete: true as const }) };
  } catch { return { ok: false, code: "unavailable" }; }
}

type TipFact = { anonymous: boolean; intent: SavedTip | null; recorded: boolean; amountUnits: string; organizerUnits: string | null };
type SavedTip = { id: string; ownerId: string; tipper: string; organizer: string; asset: TipAsset; amountUnits: string; showUsername: boolean; hash: string;
  /** Through the tip router: what reached the organizer (the movement's own amount); null when sent whole. */
  organizerUnits: string | null };

/** A consumed username Send review that was a tip, read strictly, with the hash of its own transaction. */
function savedTip(row: unknown): SavedTip | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  const payload = value.payload as Record<string, unknown> | null;
  if (typeof value.id !== "string" || !OWNER.test(value.id) || typeof value.owner_id !== "string" || !OWNER.test(value.owner_id)
    || !tipWallet(value.wallet_address) || !payload || typeof payload !== "object" || typeof value.transaction_xdr !== "string") return null;
  const context = parseSendContext(payload.context);
  if (!context || payload.sender !== value.wallet_address || payload.recipient !== context.organizerWallet) return null;
  const asset: TipAsset | null = payload.asset === "USDC" ? "USDC" : payload.asset === undefined ? "XLM" : null;
  const amountUnits = asset === "USDC" ? payload.amountUnits : payload.amountStroops;
  const hash = preparedTransactionHash(value.transaction_xdr);
  if (!asset || typeof amountUnits !== "string" || !UNITS.test(amountUnits) || !hash) return null;
  return { id: value.id, ownerId: value.owner_id, tipper: value.wallet_address, organizer: context.organizerWallet, asset, amountUnits,
    showUsername: context.showUsername, hash, organizerUnits: tipOrganizerUnits(asset, amountUnits, payload.tipRouter) };
}

/**
 * Mark this wallet's confirmed tips in its own Activity, decided per row: a tip it sent ("Tip to @organizer") or received
 * ("Tip from @x", or Anonymous). A movement is a tip when a tips row or the saved tip review names exactly its two ends,
 * asset, amount and transaction. A received Anonymous tip leaves the page with no sender wallet and no fee payer, so no
 * surface (Activity, receipt, notifications, inbox, posters) can name or picture its tipper, even one this page knows
 * from another row. A tip found only in its saved review is recorded then (the server-side reconcile).
 *
 * `withheld`: wallets whose name and photo must be left out of this page, because the saved reviews could not be read and
 * an incoming plain transfer from them might be an Anonymous tip.
 */
export async function attachOrganizerTips(walletAddress: string, items: WalletActivityItem[], ownerId?: string | null): Promise<{ items: WalletActivityItem[]; withheld: Set<string>; unread: boolean }> {
  const withheld = new Set<string>();
  if (isLocalPreview || !supabaseAdminConfigured() || !tipWallet(walletAddress) || !items.length) return { items, withheld, unread: false };
  // Every row of the page: it holds at most 30 transactions, but a tip through the router is three rows of one. Counting
  // rows here left the oldest tips of a page unread (28 Dec 2026).
  const candidates = items.filter(item => !item.context && tipWallet(item.counterparty) && tipHash(item.hash));
  if (!candidates.length) return { items, withheld, unread: false };
  const hashes = [...new Set(candidates.map(item => item.hash))];
  const sentTo = [...new Set(candidates.filter(item => item.direction === "sent").map(item => item.counterparty as string))];
  const receivedFrom = [...new Set(candidates.filter(item => item.direction === "received").map(item => item.counterparty as string))];
  const facts = new Map<string, TipFact>();
  let intentsRead = false;
  let tipsRead = false;
  let admin: ReturnType<typeof createSupabaseAdmin>;
  try { admin = createSupabaseAdmin(); }
  catch { for (const wallet of receivedFrom) withheld.add(wallet); return { items, withheld, unread: true }; }
  const consumedTips = () => admin.from(INTENTS).select("id, owner_id, wallet_address, payload, transaction_xdr")
    .eq("action", "username_send").not("consumed_at", "is", null).eq("payload->context->>kind", "tip").order("consumed_at", { ascending: false });
  const [rowsRead, sentRead, receivedRead, innerByOuter] = await Promise.all([
    Promise.resolve(admin.from(TABLE).select("id, transaction_hash, organizer_wallet, tipper_wallet, asset, amount_units, organizer_units, show_username")
      .in("transaction_hash", hashes).abortSignal(timeout())).catch(() => ({ data: null, error: { code: "unavailable" } })),
    sentTo.length && OWNER.test(ownerId ?? "") ? Promise.resolve(consumedTips().eq("owner_id", ownerId as string).eq("wallet_address", walletAddress)
      .in("payload->>recipient", sentTo).limit(100).abortSignal(timeout())).catch(() => ({ data: null, error: { code: "unavailable" } }))
      : Promise.resolve({ data: [], error: null }),
    receivedFrom.length ? Promise.resolve(consumedTips().eq("payload->>recipient", walletAddress).in("wallet_address", receivedFrom)
      .limit(100).abortSignal(timeout())).catch(() => ({ data: null, error: { code: "unavailable" } }))
      : Promise.resolve({ data: [], error: null }),
    // Read while fees are sponsored, and after the switch is turned back off for a page with a movement the network
    // itself shows as a fee-bump. An unsponsored page while off reads nothing more.
    sponsoredInnerHashes(networkFeeSponsored() || candidates.some(item => item.fee.status === "available" && item.fee.feeBump) ? hashes : []),
  ]);
  // `amount` is what moved between the two wallets: the whole tip, or the organizer's part of a tip-router tip.
  const matches = (item: WalletActivityItem, tipper: unknown, organizer: unknown, asset: unknown, amount: unknown) =>
    asset === item.asset.code && amount === item.amountStroops
    && (item.direction === "sent" ? tipper === walletAddress && organizer === item.counterparty
      : organizer === walletAddress && tipper === item.counterparty);
  // A sponsored movement is matched to its review by the inner hash inside its fee-bump; until that is known, its review
  // cannot be told apart either.
  if (innerByOuter && !sentRead.error && !receivedRead.error && Array.isArray(sentRead.data) && Array.isArray(receivedRead.data)) {
    intentsRead = true;
    for (const tip of [...sentRead.data, ...receivedRead.data].flatMap(row => savedTip(row) ?? [])) {
      // A tip-router tip's transaction also pays two fee receivers, so the movement is picked by its ends
      // and amount, never by its hash alone; facts are kept per movement.
      const item = candidates.find(candidate => (innerByOuter.get(candidate.hash) ?? candidate.hash) === tip.hash
        && matches(candidate, tip.tipper, tip.organizer, tip.asset, tip.organizerUnits ?? tip.amountUnits));
      if (item) facts.set(item.id, { anonymous: !tip.showUsername, intent: tip, recorded: false, amountUnits: tip.amountUnits, organizerUnits: tip.organizerUnits });
    }
  }
  if (!rowsRead.error && Array.isArray(rowsRead.data)) {
    tipsRead = true;
    for (const row of rowsRead.data as Record<string, unknown>[]) {
      const organizerUnits = row?.organizer_units ?? null;
      if (typeof row?.amount_units !== "string" || !UNITS.test(row.amount_units)
        || !(organizerUnits === null || (typeof organizerUnits === "string" && UNITS.test(organizerUnits)))) continue;
      const item = typeof row.transaction_hash === "string" ? candidates.find(candidate => candidate.hash === row.transaction_hash
        && matches(candidate, row.tipper_wallet, row.organizer_wallet, row.asset, organizerUnits ?? row.amount_units)) : undefined;
      if (!item) continue;
      const known = facts.get(item.id);
      // Either source saying Anonymous wins: a name is shown only when nothing says otherwise.
      facts.set(item.id, { anonymous: row.show_username !== true || (known?.anonymous ?? false), intent: known?.intent ?? null, recorded: true,
        amountUnits: row.amount_units, organizerUnits });
    }
  }
  // The server-side reconcile: Horizon lists this movement as confirmed and its hash is a saved tip's own transaction,
  // so the missing row is written now (keyed by that hash, idempotent).
  if (tipsRead) {
    const missing = [...facts.entries()].filter(([, fact]) => !fact.recorded && fact.intent).slice(0, MAX_RECONCILES);
    await Promise.all(missing.map(async ([itemId, fact]) => {
      const tip = fact.intent!;
      const item = candidates.find(candidate => candidate.id === itemId)!;
      const createdAt = new Date(item.createdAt);
      await recordOrganizerTip({ intentId: tip.id, ownerId: tip.ownerId, tipperWallet: tip.tipper, organizerWallet: tip.organizer,
        asset: tip.asset, amountUnits: tip.amountUnits, organizerUnits: tip.organizerUnits, showUsername: tip.showUsername,
        transactionHash: item.hash, confirmedAt: Number.isFinite(createdAt.getTime()) ? createdAt : undefined }).catch(() => null);
    }));
  }
  // Without the saved reviews an Anonymous tip whose row is missing cannot be told apart: no incoming plain transfer on
  // this page is named or pictured.
  if (!intentsRead) for (const item of candidates) if (item.direction === "received" && !facts.has(item.id)) withheld.add(item.counterparty as string);
  const folded = new Set<string>();
  const marked = items.map(item => {
    const fact = item.context ? undefined : facts.get(item.id);
    if (!fact) return item;
    // The tipper's tip-router tip is one row: the whole amount that left the wallet, with its fee parts (Salapi's, and
    // the Disaster Vault's 1% of a tip before 25 Dec 2026), once both fee transfers of that same transaction are on the page with exactly those amounts.
    const routed = item.direction === "sent" && fact.organizerUnits !== null ? routedTipParts(items, item, fact) : null;
    if (routed) {
      for (const id of routed.siblings) folded.add(id);
      return { ...item, amountStroops: fact.amountUnits, tip: { anonymous: fact.anonymous, vaultUnits: routed.vaultUnits, salapiUnits: routed.salapiUnits } };
    }
    if (item.direction === "received" && fact.anonymous) {
      const { counterpartyMuxedId: _routing, ...rest } = item;
      void _routing;
      return { ...rest, counterparty: null, fee: { status: "unavailable" as const }, tip: { anonymous: true } };
    }
    return { ...item, tip: { anonymous: fact.anonymous } };
  });
  return { items: folded.size ? marked.filter(item => !folded.has(item.id)) : marked, withheld, unread: !tipsRead || !intentsRead };
}

/** The two fee transfers a tip router made beside the organizer's part, by that router's immutable config (Salapi's two fee
 *  wallets; for the first router the USDC vault and Salapi's former one) and the contract's own split; null unless both
 *  are there and the parts add up. `vaultUnits` is what the Disaster Vault got: 0 since 25 Dec 2026. */
function routedTipParts(items: WalletActivityItem[], tip: WalletActivityItem, fact: TipFact) {
  if (tip.asset.code !== "USDC" || !UNITS.test(fact.amountUnits)) return null;
  const split = tipRouterSplit(BigInt(fact.amountUnits));
  if (split.organizer.toString() !== tip.amountStroops || split.vault <= 0n) return null;
  const sibling = (to: string, units: bigint) => items.find(item => item.id !== tip.id && item.hash === tip.hash && item.direction === "sent"
    && !item.context && item.asset.code === "USDC" && item.counterparty === to && item.amountStroops === units.toString());
  const pair = (vaultTo: string, salapiTo: string) => {
    const first = sibling(vaultTo, split.vault), second = sibling(salapiTo, split.salapi);
    return first && second ? [first.id, second.id] : null;
  };
  const now = pair(SALAPI_SECOND_FEE_WALLET, USDC_WITHDRAWAL_FEE_WALLET);
  const siblings = now ?? pair(CONTRACTS.disasterV4Usdc, SALAPI_FORMER_FEE_WALLET);
  return siblings && { siblings, vaultUnits: (now ? 0n : split.vault).toString(), salapiUnits: (now ? split.vault + split.salapi : split.salapi).toString() };
}
