/**
 * Tip the organizer (owner request, 5 Dec 2026; table `organizer_tips`, 20261205120000). "Tip" on an organizer profile
 * sends money straight to the organizer's personal wallet through the username Send path (app/actions.ts
 * prepareUsernameSend / confirmUsernameSend: Testnet XLM at today's quote while the USDC rollout is off, exact USDC for a
 * preview owner). The review binds a `context` into the saved intent payload, so the intent digest covers it and a tip
 * can never be confirmed as a plain Send (or a plain Send as a tip). A row is written only after the transfer is
 * confirmed on chain, once per transaction hash.
 *
 * Donor display rule (owner, 4 Dec 2026): a tip shows the tipper's @username by default; turned off, or for an account
 * without a username, the tip is Anonymous: the public history then carries no name, photo, wallet or hash for it.
 *
 * Pure and network free, so the client, the server and the tests share it.
 */

import { activityAmountText } from "./wallet-activity.ts";

export type TipAsset = "XLM" | "USDC";

/** What a tip's saved Send review carries besides the transfer itself. Part of the intent payload and its digest. */
export type TipContext = { kind: "tip"; organizerWallet: string; showUsername: boolean };

const WALLET = /^G[A-Z2-7]{55}$/;
const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const UNITS = /^[1-9]\d{0,38}$/;
// A Postgres timestamptz as PostgREST writes it ("2026-12-05T10:00:00.123456+00:00"), or an ISO string.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * What a USDC tip through the tip router (contracts/tip-router) moves, as the contract computes it: Cause v2's
 * `rounded_fee` (amount × 100 bps, plus 5,000, over 10,000) once for each fee receiver, the rest to the organizer. Both
 * are Salapi's own wallets since 25 Dec 2026; before, `vault` was the Disaster Vault. In the tip's own seven-decimal units; the three always sum to the amount.
 */
export function tipRouterSplit(amountUnits: bigint): { organizer: bigint; vault: bigint; salapi: bigint } {
  const fee = (amountUnits * 100n + 5_000n) / 10_000n;
  return { organizer: amountUnits - fee - fee, vault: fee, salapi: fee };
}

/** What reached the organizer, as a decimal string, for a USDC tip whose saved review named the tip router; null for a
 *  tip sent whole (every tip before the router, and any XLM one). */
export function tipOrganizerUnits(asset: unknown, amountUnits: unknown, tipRouter: unknown): string | null {
  if (asset !== "USDC" || typeof tipRouter !== "string" || typeof amountUnits !== "string" || !UNITS.test(amountUnits)) return null;
  const organizer = tipRouterSplit(BigInt(amountUnits)).organizer;
  // A tip so small that both fees round to 0 reached the organizer whole.
  return organizer > 0n && organizer < BigInt(amountUnits) ? organizer.toString() : null;
}

/** A stored or sent `organizer_units`: null (sent whole), or a positive amount below the tip's own. */
function organizerUnitsOf(value: unknown, amountUnits: string): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" && UNITS.test(value) && BigInt(value) < BigInt(amountUnits) ? value : undefined;
}

/** Rows per page of the public history. */
export const ORGANIZER_TIPS_PAGE_SIZE = 20;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export const tipWallet = (value: unknown): value is string => typeof value === "string" && WALLET.test(value);
export const tipHash = (value: unknown): value is string => typeof value === "string" && HASH.test(value);

/** The context a tip review binds: the organizer's wallet (the transfer's recipient) and how the tipper appears. */
export function tipContext(organizerWallet: string, showUsername: boolean): TipContext {
  if (!tipWallet(organizerWallet) || typeof showUsername !== "boolean") throw new Error("Invalid tip context");
  return { kind: "tip", organizerWallet, showUsername };
}

/**
 * A Send context read strictly: `undefined` for a plain Send, a TipContext, or null for anything else (refused).
 * Exactly three keys, so nothing unreviewed can ride along in the digest.
 */
export function parseSendContext(value: unknown): TipContext | undefined | null {
  if (value === undefined) return undefined;
  if (!record(value) || Object.keys(value).sort().join(",") !== "kind,organizerWallet,showUsername") return null;
  if (value.kind !== "tip" || !tipWallet(value.organizerWallet) || typeof value.showUsername !== "boolean") return null;
  return { kind: "tip", organizerWallet: value.organizerWallet, showUsername: value.showUsername };
}

/**
 * Whether the saved review's context is the one this confirm screen reviewed. A plain Send confirms only a plain Send
 * intent; a tip confirms only a tip to the same organizer with the same display choice, whose transfer goes to that
 * organizer. Anything else is refused before a signer is read.
 */
export function sendContextMatches(saved: unknown, reviewed: unknown, recipient: string): boolean {
  const left = parseSendContext(saved);
  const right = parseSendContext(reviewed);
  if (left === null || right === null) return false;
  if (left === undefined || right === undefined) return left === right;
  return left.organizerWallet === right.organizerWallet && left.showUsername === right.showUsername
    && left.organizerWallet === recipient;
}

/** One tip as the public history lists it. `tipper` and `transactionHash` are null for an Anonymous tip. */
export type OrganizerTipRow = {
  id: string;
  tipper: { username: string; wallet: string } | null;
  /** The tipper chose to be named, but no name could be read: neither Anonymous nor by the wallet. */
  nameUnread?: true;
  asset: TipAsset;
  /** What the tipper gave. */
  amountUnits: string;
  /** What reached the organizer when the tip router took its 2% fee; null for a tip
   *  sent whole, and for one given with a donation. */
  organizerUnits: string | null;
  confirmedAt: string;
  transactionHash: string | null;
  /** The Cause v5 this tip was given with a donation to. The contract holds it until the organizer posts photos, so it is
   *  never said to be in their wallet (lib/server/causeV5Tips.ts). Absent for a tip sent straight to the organizer. */
  cause?: { routeId: string; title: string };
};
/** Totals per asset (each in its own seven-decimal units: stroops or USDC units) and the number of tips. */
export type OrganizerTipTotals = { count: number; xlmStroops: string; usdcUnits: string; partial: boolean };
export type OrganizerTipsPage =
  | { ok: true; tips: OrganizerTipRow[]; totals: OrganizerTipTotals; nextCursor: string | null; /** Some tips could not be read. */ incomplete?: true }
  | { ok: false; code: "invalid" | "unavailable" };

export const tipCursor = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length > 120) return false;
  const at = value.lastIndexOf("_");
  return at > 0 && TIMESTAMP.test(value.slice(0, at)) && UUID.test(value.slice(at + 1));
};
export function splitTipCursor(value: string): { confirmedAt: string; id: string } | null {
  if (!tipCursor(value)) return null;
  const at = value.lastIndexOf("_");
  return { confirmedAt: value.slice(0, at), id: value.slice(at + 1) };
}

/** Microseconds: a Postgres timestamp has three digits more than Date.parse reads. */
const instant = (value: string) => Date.parse(value) * 1000 + Number((/\.\d{3}(\d{1,3})/.exec(value)?.[1] ?? "").padEnd(3, "0"));
/** The history's order, as its database query has it: newest first, then by id. Above 0: `row` comes after `other`. */
export function tipOrder(row: { at: unknown; id: unknown }, other: { at: unknown; id: unknown }): number {
  const later = instant(String(other.at)) - instant(String(row.at)), [id, otherId] = [String(row.id).toLowerCase(), String(other.id).toLowerCase()];
  return later || (id < otherId ? 1 : id > otherId ? -1 : 0);
}

const tipCause = (value: unknown): value is { routeId: string; title: string } => record(value) && typeof value.routeId === "string" && /^v5-[1-9]\d{0,19}$/.test(value.routeId)
  && typeof value.title === "string" && value.title.length > 0 && value.title.length <= 200;

/** A row the server stored, as the public sees it. A named tip needs a verified @username for its wallet. `handles` is null
 *  when the usernames could not be read. */
export function publicTipRow(row: unknown, handles: ReadonlyMap<string, string> | null): OrganizerTipRow | null {
  if (!record(row) || typeof row.id !== "string" || !UUID.test(row.id) || !tipWallet(row.tipper_wallet)
    || (row.asset !== "XLM" && row.asset !== "USDC") || typeof row.amount_units !== "string" || !UNITS.test(row.amount_units)
    || typeof row.confirmed_at !== "string" || !TIMESTAMP.test(row.confirmed_at) || typeof row.show_username !== "boolean"
    || !tipHash(row.transaction_hash)) return null;
  const organizerUnits = organizerUnitsOf(row.organizer_units, row.amount_units);
  if (organizerUnits === undefined) return null;
  const chosen = row.show_username === true && row.tipper_owner_id !== null, handle = handles?.get(row.tipper_wallet);
  // Shown only when the tipper chose it AND the account still has a verified @username; otherwise Anonymous, with
  // nothing that identifies the tipper or the transaction.
  const named = chosen && typeof handle === "string" && USERNAME.test(handle);
  return {
    id: row.id, asset: row.asset, amountUnits: row.amount_units, organizerUnits, confirmedAt: new Date(row.confirmed_at).toISOString(),
    tipper: named ? { username: handle, wallet: row.tipper_wallet } : null,
    transactionHash: named ? row.transaction_hash : null, ...(chosen && !handles ? { nameUnread: true as const } : {}),
    ...(tipCause(row.cause) ? { cause: { routeId: row.cause.routeId, title: row.cause.title } } : {}),
  };
}

/** Sum the stored amounts per asset. Unreadable rows are skipped; `partial` says these are not every row (the profile's
 *  page reads them all). */
export function organizerTipTotals(rows: readonly unknown[], partial = false): OrganizerTipTotals {
  let xlm = 0n, usdc = 0n, count = 0;
  for (const row of rows) {
    if (!record(row) || typeof row.amount_units !== "string" || !UNITS.test(row.amount_units)) continue;
    if (row.asset === "XLM") xlm += BigInt(row.amount_units);
    else if (row.asset === "USDC") usdc += BigInt(row.amount_units);
    else continue;
    count += 1;
  }
  return { count, xlmStroops: xlm.toString(), usdcUnits: usdc.toString(), partial };
}

/** The public API's answer, checked on the client: anything unexpected reads as unavailable (history hidden). */
export function parseOrganizerTipsPage(value: unknown): OrganizerTipsPage {
  const unavailable = { ok: false as const, code: "unavailable" as const };
  if (!record(value) || value.ok !== true || !Array.isArray(value.tips) || value.tips.length > ORGANIZER_TIPS_PAGE_SIZE
    || !record(value.totals) || !(value.nextCursor === null || tipCursor(value.nextCursor))) return unavailable;
  const totals = value.totals;
  if (typeof totals.count !== "number" || !Number.isSafeInteger(totals.count) || totals.count < 0
    || typeof totals.xlmStroops !== "string" || !/^(?:0|[1-9]\d{0,45})$/.test(totals.xlmStroops)
    || typeof totals.usdcUnits !== "string" || !/^(?:0|[1-9]\d{0,45})$/.test(totals.usdcUnits) || typeof totals.partial !== "boolean") return unavailable;
  const tips: OrganizerTipRow[] = [];
  for (const tip of value.tips) {
    if (!record(tip) || typeof tip.id !== "string" || !UUID.test(tip.id) || (tip.asset !== "XLM" && tip.asset !== "USDC")
      || typeof tip.amountUnits !== "string" || !UNITS.test(tip.amountUnits)
      || typeof tip.confirmedAt !== "string" || !Number.isFinite(Date.parse(tip.confirmedAt))) return unavailable;
    const organizerUnits = organizerUnitsOf(tip.organizerUnits, tip.amountUnits);
    if (organizerUnits === undefined) return unavailable;
    let tipper: OrganizerTipRow["tipper"] = null;
    if (tip.tipper !== null) {
      if (!record(tip.tipper) || typeof tip.tipper.username !== "string" || !USERNAME.test(tip.tipper.username) || !tipWallet(tip.tipper.wallet))
        return unavailable;
      tipper = { username: tip.tipper.username, wallet: tip.tipper.wallet };
    }
    // An Anonymous tip never carries a hash; a named one may.
    if (!(tip.transactionHash === null || (tipper && tipHash(tip.transactionHash)))) return unavailable;
    if (tip.cause !== undefined && !tipCause(tip.cause)) return unavailable;
    tips.push({ id: tip.id, tipper, asset: tip.asset, amountUnits: tip.amountUnits, organizerUnits, confirmedAt: tip.confirmedAt,
      transactionHash: tip.transactionHash as string | null, ...(!tipper && tip.nameUnread === true ? { nameUnread: true as const } : {}), ...(tip.cause ? { cause: { routeId: tip.cause.routeId, title: tip.cause.title } } : {}) });
  }
  return { ok: true, tips, totals: { count: totals.count, xlmStroops: totals.xlmStroops, usdcUnits: totals.usdcUnits, partial: totals.partial },
    nextCursor: value.nextCursor as string | null, ...(value.incomplete === true ? { incomplete: true as const } : {}) };
}

// ── The tip this tab just made ─────────────────────────────────────────────────────────────────────────────────────
// As the Cause v2 donation (lib/cause-v2-just-donated.ts, PR #204): the profile shown after Done can be the copy the
// router kept from before the tip, so the confirmed tip is handed over and listed at once, for the account that tipped
// only, and the server's rows replace it. Nothing unconfirmed is ever kept; signing out clears it.

/** A tip whose outcome the tab does not know is kept per account and organizer (`<prefix><owner>:<organizer wallet>`),
 *  so another account, or a tip to another organizer, is never blocked by it; signing out clears every one. */
export const UNRESOLVED_TIP_PREFIX = "salapi:testnet:unresolved-tip:v2:";
export function unresolvedTipKey(ownerId: string | null, organizerWallet: string): string {
  return `${UNRESOLVED_TIP_PREFIX}${ownerId && UUID.test(ownerId) ? ownerId : "unknown"}:${organizerWallet}`;
}
/** Signing out forgets every unresolved tip marker in this tab. */
export function forgetUnresolvedTips(storage: Pick<Storage, "length" | "key" | "removeItem">) {
  try {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(UNRESOLVED_TIP_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch { /* Nothing kept. */ }
}

export type OrganizerJustTipped = {
  /** The reviewed confirmation intent: the server writes the tip under this id, so the two are matched by it. */
  intentId: string;
  ownerId: string; organizerWallet: string; transactionHash: string; tipId: string | null;
  tipper: { username: string; wallet: string } | null; asset: TipAsset; amountUnits: string; confirmedAt: string;
  /** Through the tip router: what reached the organizer (absent or null: sent whole). */
  organizerUnits?: string | null;
};
type SessionStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const JUST_TIPPED_KEY = "salapi.organizer-just-tipped.v1";
export const JUST_TIPPED_MAX_AGE_MS = 15 * 60_000;

function parseJustTipped(value: string | null): OrganizerJustTipped | null {
  if (!value) return null;
  try {
    const row: unknown = JSON.parse(value);
    if (!record(row)) return null;
    const { intentId, ownerId, organizerWallet, transactionHash, tipId, tipper, asset, amountUnits, confirmedAt } = row;
    const organizerUnits = typeof amountUnits === "string" && UNITS.test(amountUnits) ? organizerUnitsOf(row.organizerUnits, amountUnits) : undefined;
    if (typeof intentId !== "string" || !UUID.test(intentId) || typeof ownerId !== "string" || !UUID.test(ownerId) || !tipWallet(organizerWallet) || !tipHash(transactionHash)
      || !(tipId === null || (typeof tipId === "string" && UUID.test(tipId))) || (asset !== "XLM" && asset !== "USDC")
      || typeof amountUnits !== "string" || !UNITS.test(amountUnits) || typeof confirmedAt !== "string" || !Number.isFinite(Date.parse(confirmedAt))
      || organizerUnits === undefined)
      return null;
    if (!(tipper === null || (record(tipper) && typeof tipper.username === "string" && USERNAME.test(tipper.username) && tipWallet(tipper.wallet))))
      return null;
    return { intentId, ownerId, organizerWallet, transactionHash, tipId: tipId as string | null,
      tipper: tipper === null ? null : { username: (tipper as { username: string }).username, wallet: (tipper as { wallet: string }).wallet },
      asset, amountUnits, confirmedAt, organizerUnits };
  } catch { return null; }
}

/** Confirm answered with a confirmed transfer: keep it for the organizer's profile. */
export function rememberOrganizerTip(storage: SessionStore, entry: OrganizerJustTipped) {
  const row = parseJustTipped(JSON.stringify(entry));
  try { if (row) storage.setItem(JUST_TIPPED_KEY, JSON.stringify(row)); } catch { /* Optional: the server read still lists it. */ }
}

/** The profile takes this organizer's record once, for the account that tipped. Another account's record is dropped. */
export function takeOrganizerTip(storage: SessionStore, organizerWallet: string, ownerId: string | null, now: number): OrganizerTipRow | null {
  try {
    const row = parseJustTipped(storage.getItem(JUST_TIPPED_KEY));
    if (!row || !ownerId) return null;
    if (row.ownerId !== ownerId) { storage.removeItem(JUST_TIPPED_KEY); return null; }
    if (row.organizerWallet !== organizerWallet) return null;
    storage.removeItem(JUST_TIPPED_KEY);
    const age = now - Date.parse(row.confirmedAt);
    if (age < 0 || age > JUST_TIPPED_MAX_AGE_MS) return null;
    return { id: row.tipId ?? row.intentId, tipper: row.tipper, asset: row.asset,
      amountUnits: row.amountUnits, organizerUnits: row.organizerUnits ?? null, confirmedAt: new Date(row.confirmedAt).toISOString(),
      transactionHash: row.tipper ? row.transactionHash : null };
  } catch { return null; }
}

/** The first page with the just-confirmed tip on top and in the totals, unless the server's rows already have it: matched
 *  by id (the server writes a tip under its review's id, which this row carries even when Confirm's write failed), or by
 *  hash for a named tip. An Anonymous server row has no hash, so the id is what keeps it from being counted twice. */
export function withJustTipped(page: Extract<OrganizerTipsPage, { ok: true }>, row: OrganizerTipRow | null): Extract<OrganizerTipsPage, { ok: true }> {
  if (!row || page.tips.some(tip => tip.id === row.id || (tip.transactionHash !== null && tip.transactionHash === row.transactionHash))) return page;
  const tips = [row, ...page.tips].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  const amount = BigInt(row.amountUnits);
  return { ...page, tips, totals: { ...page.totals, count: page.totals.count + 1,
    xlmStroops: row.asset === "XLM" ? (BigInt(page.totals.xlmStroops) + amount).toString() : page.totals.xlmStroops,
    usdcUnits: row.asset === "USDC" ? (BigInt(page.totals.usdcUnits) + amount).toString() : page.totals.usdcUnits } };
}

/** One tip's amount in its own asset, as Activity lists it: "$5.00" (USDC, rounded down to the cent), "12.5 XLM". */
export function tipAmountText(tip: Pick<OrganizerTipRow, "asset" | "amountUnits">): string {
  return activityAmountText({ amountStroops: tip.amountUnits, asset: { code: tip.asset } }, "list");
}

/** The totals per asset, joined: "$15.00", "20 XLM" or "$15.00 + 20 XLM" (never converted or added across assets). */
export function tipTotalText(totals: OrganizerTipTotals): string {
  const parts = [
    totals.usdcUnits !== "0" ? tipAmountText({ asset: "USDC", amountUnits: totals.usdcUnits }) : null,
    totals.xlmStroops !== "0" ? tipAmountText({ asset: "XLM", amountUnits: totals.xlmStroops }) : null,
  ].filter((part): part is string => part !== null);
  return parts.length ? parts.join(" + ") : "$0.00";
}
