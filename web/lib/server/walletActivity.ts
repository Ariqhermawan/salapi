import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured, supabaseAdminConfigured } from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { readActivityIdentities } from "./walletActivityIdentity";
import { attachActivityContexts, markArchivedVaultRows, resolveActivityContextTitles } from "./walletActivityContext";
import { attachConfirmedWalletWithdrawals } from "./walletActivityWithdrawal";
import { markSalapiGrants, readSalapiGrantTransactions } from "./walletActivityGrant";
import { markCauseReturns, readCauseReturns } from "./walletActivityReturn";
import { markRampOrders, readRampOrders } from "./walletActivityTopup";
import { attachOrganizerTips } from "./organizerTips";
import { activityValuesAtTime, withValuesAtTime } from "./marketPriceHistory";
import { usdcForUser } from "./usdcRollout";
import { currentVaultKey } from "./vaultDeployments";
import { viewerRolloutPhase } from "./vaultViewer";
import { normalizeMuxedContractActivity } from "./walletActivityMuxed";
import { cachedRead, READ_TTL } from "./shortReadCache";
import { isWalletActivityCursor, normalizeWalletActivity, normalizeWalletActivityFee, parseWalletActivityDetailId, WALLET_ACTIVITY_PAGE_SIZE, type WalletActivityItem, type WalletActivityPageResult, type WalletActivityResult } from "../wallet-activity";

const HORIZON_ACTIVITY = "https://horizon-testnet.stellar.org";
// Joined receipts contain XDR, so keep a bounded larger page envelope.
const MAX_RESPONSE_BYTES = 2_000_000;
const MAX_FEE_BUMP_READS = 8;
// Fee-bump receipts are optional detail (a row without one says "unavailable"), so they get a shorter wait than the
// history page itself.
const FEE_BUMP_DEADLINE_MS = 2_000;
const MAX_FEE_RECEIPTS = 512;
/** Outer (fee-bump) transaction hash → the fields of its confirmed receipt that normalizeWalletActivityFee reads. A
 *  successful Stellar transaction never changes, and the receipt is public, so it is kept per instance. */
const feeReceipts = new Map<string, Record<string, unknown>>();
function keepFeeReceipt(hash: string, receipt: unknown) {
  if (!receipt || typeof receipt !== "object") return;
  const raw = receipt as Record<string, unknown>;
  if (raw.successful !== true) return;
  const hashOnly = (value: unknown) => value && typeof value === "object" && "hash" in value ? { hash: (value as { hash: unknown }).hash } : value;
  if (feeReceipts.size >= MAX_FEE_RECEIPTS) feeReceipts.delete(feeReceipts.keys().next().value as string);
  feeReceipts.set(hash, { successful: true, hash: raw.hash, fee_charged: raw.fee_charged, fee_account: raw.fee_account,
    ...(raw.inner_transaction !== undefined ? { inner_transaction: hashOnly(raw.inner_transaction) } : {}),
    ...(raw.fee_bump_transaction !== undefined ? { fee_bump_transaction: hashOnly(raw.fee_bump_transaction) } : {}) });
}
const unavailable = (address: string | null): Extract<WalletActivityPageResult, { ok: false }> => ({ ok: false, address, code: "unavailable", error: "Wallet history is unavailable. Try again." });
const sessionUnavailable = (ownerId: string | null = null): WalletActivityResult => ({ ...unavailable(null), ownerId });
const unauthenticated = (): WalletActivityResult => ({ ok: false, ownerId: null, address: null, code: "unauthenticated", error: "Sign in to load your wallet history." });

async function limitedJson(response: Response, maximumBytes = MAX_RESPONSE_BYTES): Promise<unknown> {
  if (!response.body) throw new Error("Missing history response");
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, body = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maximumBytes) { await reader.cancel(); throw new Error("History response too large"); }
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();
    return JSON.parse(body);
  } finally { reader.releaseLock(); }
}

async function attachOuterFees(items: WalletActivityItem[], records: Record<string, unknown>[], address: string): Promise<WalletActivityItem[]> {
  const outerByInner = new Map<string, string>();
  for (const record of records) {
    const transaction = record.transaction as { hash?: unknown; fee_bump_transaction?: { hash?: unknown } } | undefined;
    const outer = transaction?.fee_bump_transaction?.hash;
    if (typeof record.transaction_hash === "string" && typeof outer === "string" && /^[a-f0-9]{64}$/i.test(outer) && outer.toLowerCase() !== transaction?.hash)
      outerByInner.set(record.transaction_hash.toLowerCase(), outer.toLowerCase());
  }
  const required = [...new Set(items.filter(item => item.fee.status === "unavailable").map(item => outerByInner.get(item.hash)).filter((hash): hash is string => !!hash))].slice(0, MAX_FEE_BUMP_READS);
  const receipts = new Map<string, unknown>();
  // A confirmed fee-bump receipt is public and never changes: one already read is answered from this instance.
  const unread = required.filter(hash => {
    const kept = feeReceipts.get(hash);
    if (kept) receipts.set(hash, kept);
    return !kept;
  });
  // Parallel independent reads, one shared deadline, fixed host, no _links.
  // Missing/limited fee reads never erase otherwise confirmed movements.
  const signal = AbortSignal.timeout(FEE_BUMP_DEADLINE_MS);
  await Promise.all(unread.map(async hash => {
    try {
      const response = await fetch(new URL(`/transactions/${hash}`, HORIZON_ACTIVITY), { method: "GET", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const receipt = await limitedJson(response, 512_000) as { hash?: unknown };
      if (receipt?.hash === hash) { receipts.set(hash, receipt); keepFeeReceipt(hash, receipt); }
    } catch { /* The row explicitly reports unavailable, never a zero fee. */ }
  }));
  return items.map(item => {
    const outer = outerByInner.get(item.hash);
    const fee = item.fee.status === "available" ? item.fee : normalizeWalletActivityFee(outer ? receipts.get(outer) : undefined, item.hash, address);
    return { ...item, fee: fee.status === "available" && StrKey.isValidEd25519PublicKey(fee.payer) ? fee : { status: "unavailable" } };
  });
}

/** Public on-chain reads only. Join fees with the page, never follow _links. `fees: false` skips the fee-bump receipt
 *  reads for a caller that never shows a fee (the inbox's donated-cause lookup), so it waits on the page alone. */
export async function readWalletActivityPage(address: string, cursor: string | null = null, options: { fees?: boolean } = {}): Promise<WalletActivityPageResult> {
  if (!StrKey.isValidEd25519PublicKey(address)) return { ok: false, address: null, code: "invalid-wallet", error: "Your saved wallet address is invalid." };
  if (cursor !== null && !isWalletActivityCursor(cursor)) return { ok: false, address, code: "invalid-cursor", error: "Invalid history page. Refresh your activity." };
  try {
    const url = new URL(`/accounts/${address}/payments`, HORIZON_ACTIVITY);
    url.searchParams.set("order", "desc");
    url.searchParams.set("limit", String(WALLET_ACTIVITY_PAGE_SIZE));
    url.searchParams.set("include_failed", "false");
    url.searchParams.set("join", "transactions");
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url, { method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000), headers: { Accept: "application/json" } });
    if (!response.ok) return unavailable(address);
    const result = await limitedJson(response) as { _embedded?: { records?: unknown } };
    const records = result?._embedded?.records;
    if (!Array.isArray(records) || records.length > WALLET_ACTIVITY_PAGE_SIZE) return unavailable(address);
    let previous = cursor ? BigInt(cursor) : null;
    for (const record of records) {
      if (!record || typeof record !== "object" || !isWalletActivityCursor(record.paging_token)) return unavailable(address);
      const current = BigInt(record.paging_token);
      if (previous !== null && current >= previous) return unavailable(address);
      previous = current;
    }
    const normalized = normalizeWalletActivity(normalizeMuxedContractActivity(records), address);
    const items = attachActivityContexts(options.fees === false ? normalized : await attachOuterFees(normalized, records, address), records, address);
    const nextCursor = records.length === WALLET_ACTIVITY_PAGE_SIZE ? records.at(-1).paging_token as string : null;
    return { ok: true, address, items, nextCursor };
  } catch { return unavailable(address); }
}

/** Resolve a confirmed movement by operation ID and match it to the signed-in wallet. Every movement of that operation
 *  for this wallet is returned: the tip fold (organizerTips.ts) needs a tip router tip's two fee transfers beside it.
 *  ownedActivity keeps only the opened movement afterwards. */
async function readWalletActivityDetail(address: string, detail: NonNullable<ReturnType<typeof parseWalletActivityDetailId>>): Promise<WalletActivityPageResult> {
  const empty: WalletActivityPageResult = { ok: true, address, items: [], nextCursor: null };
  try {
    const url = new URL(`/operations/${detail.operationId}`, HORIZON_ACTIVITY);
    url.searchParams.set("join", "transactions");
    const response = await fetch(url, { method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000), headers: { Accept: "application/json" } });
    if (response.status === 404) return empty;
    if (!response.ok) return unavailable(address);
    const record = await limitedJson(response, 512_000) as Record<string, unknown>;
    if (!record || record.id !== detail.operationId || record.transaction_hash !== detail.hash) return empty;
    const movements = normalizeWalletActivity(normalizeMuxedContractActivity([record]), address);
    if (!movements.some(item => item.id === detail.itemId)) return empty;
    const items = attachActivityContexts(await attachOuterFees(movements, [record], address), [record], address);
    return { ...empty, items };
  } catch { return unavailable(address); }
}

/**
 * Resolve only this request's verified user and saved public wallet. Deliberately
 * do not reuse currentWalletPublicKey's error-to-null behavior: an auth/DB outage
 * must not masquerade as a successfully loaded empty transaction list.
 */
export async function currentWalletActivity(cursor: unknown = null, detail?: NonNullable<ReturnType<typeof parseWalletActivityDetailId>>,
  display?: { fresh: boolean }): Promise<WalletActivityResult> {
  if (isLocalPreview) return { ok: false, ownerId: null, address: null, code: "local-preview", error: "Local preview cannot load actual wallet history." };
  if (cursor !== null && cursor !== undefined && !isWalletActivityCursor(cursor)) return { ok: false, ownerId: null, address: null, code: "invalid-cursor", error: "Invalid history page. Refresh your activity." };
  if (!supabaseConfigured()) return unauthenticated();
  let supabase: Awaited<ReturnType<typeof createSupabaseServer>>;
  // Constructing the client is not proof of a guest, even if setup happens to
  // throw a session-shaped error. Only the actual auth read can establish that.
  try { supabase = await createSupabaseServer(); }
  catch { return sessionUnavailable(); }
  let userId: string;
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error) return user === null && isAuthSessionMissingError(error) ? unauthenticated() : sessionUnavailable();
    if (user === null) return unauthenticated();
    if (typeof user?.id !== "string" || !user.id) return sessionUnavailable();
    userId = user.id;
  } catch (error) { return isAuthSessionMissingError(error) ? unauthenticated() : sessionUnavailable(); }
  if (!supabaseAdminConfigured()) return sessionUnavailable(userId);
  // `display` is the private Activity GET's only (app/api/account/activity): a loaded page for this verified account is
  // kept a few seconds (lib/server/shortReadCache.ts), so Activity and Notifications opened one after the other share
  // one read; `fresh` (sent once after the user's own write) reads again. A failure is never kept.
  if (display && !detail) {
    const verifiedOwner = userId;
    return cachedRead(`activity:${verifiedOwner}:${typeof cursor === "string" ? cursor : ""}`, READ_TTL.activity, async () => {
      const result = await ownedActivity(verifiedOwner, cursor, detail);
      if (!result.ok) throw new KeptFailure(result);
      return result;
    }, { fresh: display.fresh }).catch((error: unknown) => error instanceof KeptFailure ? error.result : sessionUnavailable(verifiedOwner));
  }
  return ownedActivity(userId, cursor, detail);
}

/** A failed read's answer, carried past the short cache so it is returned but never kept. */
class KeptFailure extends Error {
  constructor(readonly result: WalletActivityResult) { super("Activity unavailable"); }
}

/** The verified account's saved wallet and its history page, with every label the rows need. */
async function ownedActivity(userId: string, cursor: unknown, detail?: NonNullable<ReturnType<typeof parseWalletActivityDetailId>>): Promise<WalletActivityResult> {
  try {
    const { data, error } = await createSupabaseAdmin().from("wallets").select("public_key").eq("user_id", userId).maybeSingle();
    if (error) return sessionUnavailable(userId);
    if (data === null) return { ok: true, ownerId: userId, address: null, items: [], nextCursor: null };
    if (typeof data?.public_key !== "string" || !StrKey.isValidEd25519PublicKey(data.public_key)) return { ok: false, ownerId: userId, address: null, code: "invalid-wallet", error: "Your saved wallet address is invalid." };
    // The rollout phase for this request (the dev/CI harness cookie's, else the switch); unreadable reads as `off`, so
    // every row keeps today's display and links. Read beside the history page: it does not depend on it.
    const phaseRead = viewerRolloutPhase().catch(() => "off" as const);
    const page = detail ? await readWalletActivityDetail(data.public_key, detail) : await readWalletActivityPage(data.public_key, cursor as string | null ?? null);
    if (!page.ok) return { ...page, ownerId: userId };
    // Every lookup below starts as soon as the page is known. Names, photos, titles, values and grants depend only on
    // the page's own movements (counterparties, hashes, amounts, campaign/room contexts), never on the withdrawal or tip
    // labels, which only mark rows that have no campaign or room context.
    // PR-13: XLM rows valued at their transaction time, read beside the names (no added wait), for a viewer whose money
    // is USDC (usdcForUser: a preview owner, or everyone in `default`). Owner decision (Farrel, 7 Dec 2026): that viewer
    // sees those dollars only, never the rows' XLM. For anyone else nothing is read and the rows are returned as they
    // are. A failure here never fails the page: the XLM rows then show "Value unavailable".
    // Salapi's USDC sign-up grant names itself ("Welcome USDC" from Salapi) by this owner's own usdc_grants rows, read
    // beside the rest; an unreadable table leaves the row as a plain "Received".
    const lookups = Promise.all([
      readActivityIdentities(page.address, page.items),
      // A refund a stopped cause's own wallet paid gets its cause first, so its title is read with the others.
      readCauseReturns(page.address, page.items).then(async returns => {
        const titles = await resolveActivityContextTitles(markCauseReturns(page.items, returns), page.address);
        return (rows: WalletActivityItem[]) => titles(markCauseReturns(rows, returns));
      }).catch(() => (rows: WalletActivityItem[]) => rows),
      phaseRead.then(phase => activityValuesAtTime(userId, page.address, page.items, usdcForUser(userId, phase))).catch(() => null),
      readSalapiGrantTransactions(userId, page.address, page.items).catch(() => new Map<string, string>()),
      // Money added or withdrawn through the payment partner, by this owner's own orders.
      readRampOrders(userId, page.address, page.items).catch(() => null),
    ]);
    // Keep a rejected lookup from being reported unhandled while the labels below are read (each one already falls back).
    lookups.catch(() => {});
    const withdrawals = await attachConfirmedWalletWithdrawals(userId, page.address, page.items);
    // Organizer tips: "Tip to @organizer" / "Tip from @x". A received Anonymous tip comes back with no sender wallet, so
    // no surface can name it; when tips cannot be told apart, incoming senders' names and photos are withheld.
    const { items: tipped, withheld } = await attachOrganizerTips(page.address, withdrawals, userId)
      .catch(() => ({ items: withdrawals, withheld: new Set(withdrawals.filter(item => item.direction === "received" && !item.context && item.counterparty).map(item => item.counterparty as string)) }));
    // A receipt shows only the movement it opened, picked after the tip fold has seen the whole operation.
    const annotated = detail ? tipped.filter(item => item.id === detail.itemId) : tipped;
    const [[identities, applyTitles, values, grants, ramp], phase] = await Promise.all([lookups, phaseRead]);
    const titled = applyTitles(markRampOrders(annotated, ramp ?? new Map()));
    // The vault this viewer's `/vault` shows, decided as that page decides it (lib/server/vaultViewer.ts) for the
    // verified user: CB76 for everyone while the rollout is off, so no row changes. Once it is the USDC vault, CB76's
    // rows open its archive.
    const vault = currentVaultKey(userId, phase);
    const items = markArchivedVaultRows(titled, vault);
    // Names were read from the page before its labels: only this wallet's own and those its final rows still show go out.
    const shown = new Set([page.address, ...items.flatMap(item => [item.counterparty, item.fee.status === "available" ? item.fee.payer : null])]);
    return { ...page, items: markSalapiGrants(withValuesAtTime(items, values), grants), ownerId: userId, identities: identities.filter(identity => shown.has(identity.address) && !withheld.has(identity.address)),
      ...(ramp ? {} : { labelsUnread: true as const }) };
  } catch { return sessionUnavailable(userId); }
}
