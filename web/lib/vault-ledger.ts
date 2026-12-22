import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import { wibMonth } from "./admin-users.ts";
import { publicAccountPhotoUrl } from "./public-account-photo.ts";

/*
 * The Disaster Vault's monthly ledger and the 1% Cause fees on their way to it (owner decisions, 13 Dec 2026). Pure and
 * network free, so the rules are tested on their own (scripts/vault-ledger.test.mts); lib/server/vaultLedger.ts does the
 * reads and writes. Amounts are the token's smallest unit (7 decimals): bigint here, decimal strings on the wire.
 *
 * - A month is a WIB calendar month (UTC+7, no DST): it starts at 00:00 WIB on the 1st.
 * - "Collected" counts only money that arrived in the vault: direct gifts, Cause fees the cause contract really moved
 *   to the vault (lib/server/disasterV4Activity.ts checks the transfer), tip fees (the tip router's 1%, owner decision
 *   13 Dec 2026, checked the same way and stored with no transaction hash), and the one-time `opening` row.
 * - `opening` is the vault's money from before the ledger started that the RPC window (7 days on Testnet) no longer
 *   shows, dated at the vault's deployment. At most one per vault (primary key (vault_key, 'opening')).
 */

export type VaultLedgerKind = "gift" | "cause_fee" | "tip_fee" | "payout" | "opening";
export type VaultLedgerRow = {
  eventId: string; kind: VaultLedgerKind; amountUnits: bigint; occurredAt: string; ledger: number | null; txHash: string | null;
};
export type VaultMonth = {
  /** WIB calendar month, e.g. "2026-12". */
  month: string;
  /** giftUnits + causeFeeUnits + tipFeeUnits + openingUnits: everything that arrived in the vault that month. */
  collectedUnits: string;
  giftUnits: string;
  causeFeeUnits: string;
  /** The tip router's 1% of tips. */
  tipFeeUnits: string;
  /** Money from before the ledger started, dated at the vault's deployment (0 in every other month). */
  openingUnits: string;
  /** How many direct gifts arrived. */
  gifts: number;
  paidOutUnits: string;
};
export type VaultMonths = { months: VaultMonth[]; partial: boolean };

export type CauseFeeStatus = "on_the_way" | "arrived" | "returned";
export type VaultCauseFee = {
  id: string; time: string; link: string; campaignId: string; causeTitle: string;
  /** "@name" only when the donor chose to show it (cause_v2_donor_display); null reads "Anonymous". */
  donor: string | null;
  /** That donor's public photo, only when the name is shown; an Anonymous gift has no face. */
  donorPhotoUrl: string | null;
  /** The cause's verified cover (the cause page's), drawn behind the row; null leaves it plain. */
  causeCover: string | null;
  vaultFeeUnits: string; status: CauseFeeStatus;
  /** K14: a gift to the split-claims deployment links to `/cause/v4-<id>`; absent = the vault's own `causeKey`. */
  causeKey?: "v4";
};
export type CauseDonation = { id: string; ledger: number; hash: string; time: string; campaignId: string; donor: string; vaultFeeUnits: bigint };
export type CauseRefund = { id: string; campaignId: string; donor: string };
export type CauseFeeCampaign = { title: string; state: string; refundStarted: boolean; stages: ReadonlyArray<{ vaultFee: string; released: boolean }>; cover?: string | null };

export const VAULT_MONTHS_MAX = 24;
export const CAUSE_FEES_MAX = 50;
export const OPENING_EVENT_ID = "opening";

const WIB_OFFSET_MS = 7 * 3_600_000;
const UNITS = /^[1-9]\d{0,38}$/;
const EVENT_ID = /^\d{19}-\d{10}$/;
const HASH = /^[a-f0-9]{64}$/;
const KINDS: readonly VaultLedgerKind[] = ["gift", "cause_fee", "tip_fee", "payout", "opening"];

const isoTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** The vault feed's events (readDisasterV4Activity) as ledger rows: a Cause release fee carries its `causeId`, a tip
 *  fee `tipFee` (and no hash). */
export function ledgerRowsFromActivity(events: ReadonlyArray<{
  id: string; kind: string; amount: string | null; causeId?: string; tipFee?: true; ledger: number; hash: string; time: string;
}>): VaultLedgerRow[] {
  return events.flatMap(event => {
    const kind: VaultLedgerKind | null = event.kind === "payout" ? "payout"
      : event.kind !== "contribution" ? null : event.causeId ? "cause_fee" : event.tipFee ? "tip_fee" : "gift";
    const occurredAt = isoTime(event.time);
    if (!kind || !event.amount || !UNITS.test(event.amount) || !EVENT_ID.test(event.id) || !occurredAt) return [];
    return [{ eventId: event.id, kind, amountUnits: BigInt(event.amount), occurredAt, ledger: event.ledger, txHash: HASH.test(event.hash) ? event.hash : null }];
  });
}

/** Stored rows (`amount_units::text`) that check out; anything else is dropped, never guessed. */
export function parseStoredLedgerRows(rows: unknown): VaultLedgerRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (!record(row)) return [];
    const kind = KINDS.find(value => value === row.kind);
    const occurredAt = isoTime(row.occurred_at);
    const amount = typeof row.amount_units === "string" ? row.amount_units : String(row.amount_units);
    if (!kind || typeof row.event_id !== "string" || !UNITS.test(amount) || !occurredAt
      || (kind === "opening") !== (row.event_id === OPENING_EVENT_ID)) return [];
    return [{ eventId: row.event_id, kind, amountUnits: BigInt(amount), occurredAt,
      ledger: Number.isSafeInteger(row.ledger) ? row.ledger as number : null,
      txHash: typeof row.tx_hash === "string" && HASH.test(row.tx_hash) ? row.tx_hash : null }];
  });
}

/** One row per event id, the first list winning (stored before live): a gift the cron already wrote counts once. */
export function mergeLedgerRows(...lists: ReadonlyArray<readonly VaultLedgerRow[]>): VaultLedgerRow[] {
  const byId = new Map<string, VaultLedgerRow>();
  for (const row of lists.flat()) if (!byId.has(row.eventId)) byId.set(row.eventId, row);
  return [...byId.values()];
}

/** 00:00 WIB on the 1st of the oldest month the history shows (`count` months including the current one). */
export function vaultMonthsSince(now: Date, count = VAULT_MONTHS_MAX): string {
  const [year, month] = wibMonth(now.toISOString()).split("-").map(Number);
  return new Date(Date.UTC(year, month - count, 1) - WIB_OFFSET_MS).toISOString();
}

/** Per WIB month, newest first, at most 24; the current month is always there (zeros before its first gift). */
export function bucketVaultMonths(rows: readonly VaultLedgerRow[], now: Date): VaultMonth[] {
  const current = wibMonth(now.toISOString());
  const zero = () => ({ gift: 0n, causeFee: 0n, tipFee: 0n, opening: 0n, payout: 0n, gifts: 0 });
  const totals = new Map([[current, zero()]]);
  for (const row of rows) {
    const month = wibMonth(row.occurredAt);
    // ponytail: a ledger that closed after this server's clock (skew at midnight) waits for the next read.
    if (month > current) continue;
    const total = totals.get(month) ?? zero();
    totals.set(month, total);
    if (row.kind === "gift") { total.gift += row.amountUnits; total.gifts += 1; }
    else if (row.kind === "cause_fee") total.causeFee += row.amountUnits;
    else if (row.kind === "tip_fee") total.tipFee += row.amountUnits;
    else if (row.kind === "opening") total.opening += row.amountUnits;
    else total.payout += row.amountUnits;
  }
  return [...totals].sort(([a], [b]) => b.localeCompare(a)).slice(0, VAULT_MONTHS_MAX).map(([month, total]) => ({
    month, collectedUnits: (total.gift + total.causeFee + total.tipFee + total.opening).toString(), giftUnits: total.gift.toString(),
    causeFeeUnits: total.causeFee.toString(), tipFeeUnits: total.tipFee.toString(), openingUnits: total.opening.toString(), gifts: total.gifts,
    paidOutUnits: total.payout.toString(),
  }));
}

/**
 * Stored rows merged with the live RPC window, so a gift confirmed a second ago counts before any cron run. A side that
 * could not be read is null: the other side still answers, marked `partial` (stored down = the window's 7 days only;
 * window down = the last cron run's view). Both down is the caller's to refuse, never a month of zeros.
 */
export function vaultMonthsFrom(stored: readonly VaultLedgerRow[] | null, live: readonly VaultLedgerRow[] | null, now: Date): VaultMonths {
  return { months: bucketVaultMonths(mergeLedgerRows(stored ?? [], live ?? []), now), partial: !stored || !live };
}

export type VaultOpening = { action: "exists" | "skip" | "none" } | { action: "insert" | "negative"; units: bigint };

/**
 * The one-time `opening` row: the vault's balance minus every inflow less every payout the ledger holds. Only when
 * no opening exists yet and the read is `settled` (the balance was the same before and after the scan, and the scan's
 * list was not cut short), so a gift landing mid-run never becomes history. A negative difference is reported, never
 * written. Money sent to the vault outside contribute() or a Cause release (a plain token transfer) has no event,
 * so until the opening exists it is folded into it.
 */
export function vaultOpening(rows: readonly VaultLedgerRow[], balance: bigint, settled: boolean): VaultOpening {
  if (rows.some(row => row.kind === "opening")) return { action: "exists" };
  if (!settled) return { action: "skip" };
  const held = rows.reduce((sum, row) => row.kind === "payout" ? sum - row.amountUnits : sum + row.amountUnits, 0n);
  const units = balance - held;
  return units === 0n ? { action: "none" } : { action: units > 0n ? "insert" : "negative", units };
}

function u64Text(value: unknown) {
  const id = typeof value === "bigint" ? value : typeof value === "number" && Number.isSafeInteger(value) ? BigInt(value) : -1n;
  return id >= 1n && id < 1n << 64n ? id.toString() : null;
}

/**
 * A Cause v2 contract's `donated` and `refunded` events. `donated` (id, donor) carries (amount, net, vault_fee,
 * salapi_fee, organizer_fee); only gifts with a positive vault fee are kept. `refunded` (id, donor) carries the gross.
 */
export function causeDonationEvents(events: readonly rpc.Api.EventResponse[]): { donations: CauseDonation[]; refunds: CauseRefund[] } {
  const donations: CauseDonation[] = [];
  const refunds: CauseRefund[] = [];
  for (const event of events) {
    try {
      if (event.topic.length !== 3 || event.inSuccessfulContractCall === false) continue;
      const action = String(scValToNative(event.topic[0]));
      const campaignId = u64Text(scValToNative(event.topic[1]));
      const donor = scValToNative(event.topic[2]);
      if (!campaignId || typeof donor !== "string") continue;
      if (action === "refunded") { refunds.push({ id: event.id, campaignId, donor }); continue; }
      const value = scValToNative(event.value);
      const time = isoTime(event.ledgerClosedAt);
      if (action !== "donated" || !Array.isArray(value) || value.length !== 5 || value.some(item => typeof item !== "bigint")
        || value[2] <= 0n || !time || !HASH.test(event.txHash)) continue;
      donations.push({ id: event.id, ledger: event.ledger, hash: event.txHash, time, campaignId, donor, vaultFeeUnits: value[2] });
    } catch { /* A malformed event is not a gift. */ }
  }
  return { donations: donations.sort((a, b) => b.id.localeCompare(a.id)), refunds };
}

/**
 * Where one gift's 1% Vault fee stands, from the cause's current stages (the contract keeps the fee per stage and moves
 * it to the vault only when that stage is released; a refund returns it gross).
 * - "returned": this donor was refunded after the gift, or the cause is open for refunds (or has started them).
 * - "arrived": every stage of the cause that holds a vault fee has been released.
 * - "on_the_way": otherwise.
 * What it cannot tell: the contract keeps fees per stage for all donors together, not per gift. So a gift whose share
 * sat only in an already released stage still reads "on_the_way" while a later stage holds other gifts' fees, and a
 * refund after some stages were released reads "returned" although those stages' share did arrive.
 */
// ponytail: Cause v2/v3 only (fees leave on release_stage). The withdraw-anytime Cause contract (owner, 13 Dec 2026)
// moves fees pro rata with each withdrawal: give it its own rule; the "arrived" side (the vault's transfer event) stays.
export function causeFeeStatus(campaign: CauseFeeCampaign, refunded: boolean): CauseFeeStatus {
  if (refunded) return "returned";
  const holding = campaign.stages.filter(stage => UNITS.test(stage.vaultFee));
  if (holding.length && holding.every(stage => stage.released)) return "arrived";
  return campaign.state === "Refundable" || campaign.refundStarted ? "returned" : "on_the_way";
}

/** The newest gifts first, at most 50; a gift whose cause could not be read is left out (no title, no status). */
export function causeFeeRows(input: {
  donations: readonly CauseDonation[]; refunds: readonly CauseRefund[];
  campaigns: ReadonlyMap<string, CauseFeeCampaign | null>; donors: ReadonlyMap<string, string>; link: (hash: string) => string;
  /** Public photos by donor wallet (lib/server/publicAccountPhoto.ts), read only for donors whose name is shown. */
  photos?: ReadonlyMap<string, string>;
}): VaultCauseFee[] {
  return input.donations.slice(0, CAUSE_FEES_MAX).flatMap(gift => {
    const campaign = input.campaigns.get(gift.campaignId);
    if (!campaign) return [];
    const refunded = input.refunds.some(refund => refund.campaignId === gift.campaignId && refund.donor === gift.donor && refund.id > gift.id);
    const donor = input.donors.get(gift.hash) ?? null;
    return [{ id: gift.id, time: gift.time, link: input.link(gift.hash), campaignId: gift.campaignId, causeTitle: campaign.title,
      donor, donorPhotoUrl: donor ? publicAccountPhotoUrl(input.photos?.get(gift.donor), gift.donor) : null,
      causeCover: campaign.cover ?? null, vaultFeeUnits: gift.vaultFeeUnits.toString(), status: causeFeeStatus(campaign, refunded) }];
  });
}
