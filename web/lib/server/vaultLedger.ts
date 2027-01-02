import "server-only";

import { nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { causeV2DonationRows } from "@/lib/cause-v2-activity";
import { isLocalPreview } from "@/lib/local-preview";
import type { VaultKey } from "@/lib/vault-key";
import {
  causeDonationEvents, causeFeeRows, CAUSE_FEES_MAX, ledgerRowsFromActivity, OPENING_EVENT_ID, parseStoredLedgerRows,
  vaultMonthsFrom, vaultMonthsSince, vaultOpening, type CauseDonation, type CauseFeeCampaign, type VaultCauseFee,
  type VaultLedgerRow, type VaultMonth,
} from "@/lib/vault-ledger";
import { readCauseV2Campaign, verifiedCauseDeployment, verifiedCauseV2Publication } from "@/lib/server/causeCampaignV2";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { readDisasterV4Activity, scanDisasterV4Activity, scanRange } from "@/lib/server/disasterV4Activity";
import { disasterV4Deployment, disasterV4DeploymentRead, validDisasterV4Status } from "@/lib/server/disasterV4Pool";
import { pinnedVaultDeployments, vaultDeploymentForAction, type VaultDeployment } from "@/lib/server/vaultDeployments";
import { RPC_URL, readContract, txLink } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * The Disaster Vault's monthly ledger (table disaster_vault_ledger, 20261213090000_disaster_vault_ledger.sql) and the
 * 1% Cause fees on their way to it. Rules: lib/vault-ledger.ts. The cron (app/api/cron/vault-ledger, once a
 * day, well inside the 7-day RPC window) writes; the public months GET reads, merging the live window so the current
 * month never waits for the cron.
 */

const TABLE = "disaster_vault_ledger";
const PAGE_ROWS = 1_000;
// ponytail: up to 20,000 rows per vault per read; past that, sum by month in SQL instead.
const MAX_PAGES = 20;
const CAMPAIGN_READS_AT_ONCE = 5;
const CACHE_MS = 20_000;
const timeout = () => AbortSignal.timeout(4_000);
const server = () => new rpc.Server(RPC_URL, { timeout: 15_000 });

// When each pinned vault contract was created (stellar.expert `created`; the USDC vault's matches
// docs/operations/deployments.md: ledger 6069842). The opening row is dated here. An unknown contract gets no opening.
const VAULT_DEPLOYED_AT: Readonly<Record<string, string>> = {
  CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK: "2026-11-30T14:39:35.000Z",
  CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75: "2026-12-04T08:27:37.000Z",
};

/** The scan triple the vault feed uses: the vault, the cause deployment whose 1% funds it, and its token. */
function scanIds(id: string, vault: VaultDeployment) {
  const causeV2Id = causeDeployment(vault.causeKey)?.contractId;
  if (!causeV2Id) throw new Error("Cause v2 is unavailable");
  const causeV4Id = (vault.splitCauseKey && causeDeployment(vault.splitCauseKey)?.contractId) || undefined;
  return { vaultId: id, causeV2Id, causeV4Id, sacId: vault.tokenSac, tipRouterId: vault.tipRouter };
}

async function vaultBalance(id: string) {
  const status = await readContract(id, "status");
  if (!validDisasterV4Status(status)) throw new Error("Vault status is unavailable.");
  return status.balance;
}

/** Every stored row of a vault (from `since`), oldest first. Throws when the table cannot be read. */
async function storedRows(vaultKey: VaultKey, since?: string): Promise<VaultLedgerRow[]> {
  if (!supabaseAdminConfigured()) throw new Error("Vault ledger is not configured.");
  const db = createSupabaseAdmin();
  const rows: VaultLedgerRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let query = db.from(TABLE).select("event_id,kind,amount_units::text,occurred_at,ledger,tx_hash").eq("vault_key", vaultKey);
    if (since) query = query.gte("occurred_at", since);
    const { data, error } = await query.order("occurred_at").order("event_id")
      .range(page * PAGE_ROWS, (page + 1) * PAGE_ROWS - 1).abortSignal(timeout());
    if (error || !Array.isArray(data)) throw new Error("Vault ledger is unavailable.");
    rows.push(...parseStoredLedgerRows(data));
    if (data.length < PAGE_ROWS) return rows;
  }
  throw new Error("Vault ledger is larger than one read.");
}

async function insertRows(vaultKey: VaultKey, rows: readonly VaultLedgerRow[]) {
  if (!rows.length) return;
  // ON CONFLICT DO NOTHING: an event is written once, and a second opening row can never replace the first.
  const { error } = await createSupabaseAdmin().from(TABLE).upsert(rows.map(row => ({
    vault_key: vaultKey, event_id: row.eventId, kind: row.kind, amount_units: row.amountUnits.toString(),
    occurred_at: row.occurredAt, ledger: row.ledger, tx_hash: row.txHash,
  })), { onConflict: "vault_key,event_id", ignoreDuplicates: true }).abortSignal(timeout());
  if (error) throw new Error("Vault ledger write failed.");
}

/**
 * The cron's run for one vault: writes every gift, Cause fee arrival and payout in the RPC window (idempotent by event
 * id), then the one-time opening row if the vault holds money the ledger has no event for. Reads the chain fresh
 * (no shared cache), and the balance before and after the scan, so a gift landing mid-run is never taken as history.
 */
export async function recordVaultLedger(vaultKey: VaultKey) {
  const { id, vault } = await disasterV4Deployment(vaultDeploymentForAction(vaultKey));
  const before = await vaultBalance(id);
  const activity = await scanDisasterV4Activity(server(), scanIds(id, vault));
  const after = await vaultBalance(id);
  const live = ledgerRowsFromActivity(activity.events);
  await insertRows(vaultKey, live);
  // The feed lists at most its newest 100 events; a longer window could hide older ones from this run.
  const whole = activity.counts.contributions + activity.counts.payouts <= activity.events.length;
  const opening = vaultOpening(await storedRows(vaultKey), before, before === after && whole);
  const deployedAt = VAULT_DEPLOYED_AT[id];
  if (opening.action === "insert" && deployedAt) {
    await insertRows(vaultKey, [{ eventId: OPENING_EVENT_ID, kind: "opening", amountUnits: opening.units, occurredAt: deployedAt, ledger: null, txHash: null }]);
    return { vault: vaultKey, recorded: live.length, opening: "inserted" as const };
  }
  if (opening.action === "insert") console.warn(`[vault-ledger] ${vaultKey}: no deployment time for its contract; no opening row.`);
  if (opening.action === "negative")
    console.warn(`[vault-ledger] ${vaultKey}: stored flows exceed the balance by ${-opening.units} units; no opening row.`);
  return { vault: vaultKey, recorded: live.length, opening: opening.action === "insert" ? "skip" as const : opening.action };
}

/** recordVaultLedger for every pinned vault, side by side; one vault failing never stops the other. */
export async function recordAllVaultLedgers() {
  const keys = pinnedVaultDeployments().map(entry => entry.key);
  const results = await Promise.allSettled(keys.map(key => recordVaultLedger(key)));
  return results.map((result, index) => {
    if (result.status === "fulfilled") return { ok: true as const, ...result.value };
    // The RPC rejects with a plain { code, message }, not an Error.
    console.error(`[vault-ledger] ${keys[index]} failed`, (result.reason as { message?: string } | null)?.message ?? "unknown error");
    return { ok: false as const, vault: keys[index] };
  });
}

/** The vault's events in the RPC window, through the feed's 20-second shared read (never one from before `since`). */
async function liveRows(vaultKey: VaultKey, since: number) {
  const { id, vault } = await disasterV4DeploymentRead(vaultDeploymentForAction(vaultKey));
  return ledgerRowsFromActivity((await readDisasterV4Activity(server(), scanIds(id, vault), since)).events);
}

/** Per WIB month, newest first (max 24). Never throws: a side that fails is left out and the answer says `partial`. */
export async function vaultMonths(vaultKey: VaultKey, now = new Date(), since = 0) {
  const [stored, live] = await Promise.all([
    storedRows(vaultKey, vaultMonthsSince(now)).catch(() => null),
    liveRows(vaultKey, since).catch(() => null),
  ]);
  return { ...vaultMonthsFrom(stored, live, now), available: !!stored || !!live };
}

/**
 * The donor of each gift by transaction hash, by the Cause Activity rule (lib/cause-v2-activity.ts): "@name" only when
 * that donation opted in and the owner's @username belongs to the wallet that donated, which must also be the event's
 * on-chain donor. Any read that fails leaves everyone Anonymous.
 */
async function donorNames(contractId: string, gifts: readonly CauseDonation[]) {
  const names = new Map<string, string>();
  if (!gifts.length || !supabaseAdminConfigured()) return names;
  try {
    const admin = createSupabaseAdmin();
    const byHash = new Map(gifts.map(gift => [gift.hash, gift]));
    const hashes = [...byHash.keys()];
    const [operations, shown] = await Promise.all([
      admin.from("cause_campaign_v2_operations")
        .select("owner_id,wallet_address,campaign_id,action,status,transaction_hash,receipt,confirmed_at")
        .eq("contract_id", contractId).eq("action", "donate").eq("status", "confirmed").in("transaction_hash", hashes).abortSignal(timeout()),
      admin.from("cause_v2_donor_display").select("transaction_hash,owner_id,show_username")
        .eq("contract_id", contractId).eq("show_username", true).in("transaction_hash", hashes).abortSignal(timeout()),
    ]);
    if (operations.error || shown.error || !Array.isArray(operations.data) || !Array.isArray(shown.data) || !shown.data.length) return names;
    const owners = [...new Set(shown.data.flatMap(row => typeof row.owner_id === "string" ? [row.owner_id] : []))];
    const wallets = await admin.from("wallets").select("user_id,public_key,username").in("user_id", owners).abortSignal(timeout());
    if (wallets.error || !Array.isArray(wallets.data)) return names;
    const onChain = operations.data.filter(row => {
      const gift = byHash.get(row.transaction_hash);
      return gift && gift.donor === row.wallet_address && gift.campaignId === row.campaign_id;
    });
    for (const campaignId of new Set(gifts.map(gift => gift.campaignId))) {
      for (const row of causeV2DonationRows(campaignId, onChain, shown.data, wallets.data)) if (row.donor) names.set(row.id, row.donor);
    }
  } catch { names.clear(); }
  return names;
}

async function readCauseFees(vaultKey: VaultKey): Promise<VaultCauseFee[]> {
  const vault = vaultDeploymentForAction(vaultKey);
  // K14: the split-claims deployment pays this vault too; its gifts join the list newest first, each linking to its own cause.
  const [main, split] = await Promise.all([readCauseFeesOf(vault.causeKey),
    vault.splitCauseKey ? readCauseFeesOf(vault.splitCauseKey) : []]);
  return [...main, ...split].sort((a, b) => b.time.localeCompare(a.time) || b.id.localeCompare(a.id)).slice(0, CAUSE_FEES_MAX);
}

async function readCauseFeesOf(key: "v2" | "v3" | "v4"): Promise<VaultCauseFee[]> {
  const deployment = causeDeployment(key);
  const contractId = await verifiedCauseDeployment(deployment);
  const provider = server();
  const { oldestLedger, latestLedger } = await provider.getHealth();
  const sym = (value: string) => nativeToScVal(value, { type: "symbol" }).toXDR("base64");
  const { events } = await scanRange(provider, [{ type: "contract", contractIds: [contractId],
    topics: [[sym("donated"), "*", "*"], [sym("refunded"), "*", "*"]] }], oldestLedger, latestLedger);
  const { donations, refunds } = causeDonationEvents(events);
  const newest = donations.slice(0, CAUSE_FEES_MAX);
  // One read per cause, a few at a time; a cause that cannot be read drops only its own gifts.
  const ids = [...new Set(newest.map(gift => gift.campaignId))];
  const campaigns = new Map<string, CauseFeeCampaign | null>();
  for (let start = 0; start < ids.length; start += CAMPAIGN_READS_AT_ONCE) {
    await Promise.all(ids.slice(start, start + CAMPAIGN_READS_AT_ONCE).map(async id => {
      // The cover is the cause page's own (its verified publication); a cause without one keeps a plain row.
      campaigns.set(id, await readCauseV2Campaign(deployment, id).then(async ({ campaign }) => ({ ...campaign,
        cover: await verifiedCauseV2Publication(campaign, contractId).then(found => found?.projected.coverSrc ?? null, () => null) }), () => null));
    }));
  }
  const donors = await donorNames(contractId, newest);
  // Photos only for donors who chose to show their name; a failed read leaves initials.
  const shown = [...new Set(newest.flatMap(gift => donors.has(gift.hash) ? [gift.donor] : []))];
  const photos = shown.length ? await readPublicAccountPhotos(shown).then(({ photos }) => photos, () => new Map<string, string>()) : new Map<string, string>();
  const rows = causeFeeRows({ donations: newest, refunds, campaigns, donors, photos, link: txLink });
  return key === "v4" ? rows.map(row => ({ ...row, causeKey: "v4" as const })) : rows;
}

const recentFees = new Map<string, { expiresAt: number; result: Promise<VaultCauseFee[]> }>();

/**
 * The newest gifts (max 50) in the RPC window to the cause deployment feeding this vault, each with its 1% Vault fee
 * and where it stands (lib/vault-ledger.ts causeFeeStatus). Cached for a few seconds like the vault feed.
 */
export function readCauseFeesOnTheWay(vaultKey: VaultKey) {
  const now = Date.now();
  const cached = recentFees.get(vaultKey);
  if (cached && cached.expiresAt > now) return cached.result;
  const result = readCauseFees(vaultKey);
  recentFees.set(vaultKey, { expiresAt: now + CACHE_MS, result });
  result.catch(() => { if (recentFees.get(vaultKey)?.result === result) recentFees.delete(vaultKey); });
  return result;
}

export type VaultMonthsFeed =
  | { ok: true; months: VaultMonth[]; partial: boolean; causeFees: VaultCauseFee[] | null }
  | { ok: false; error: string };

/**
 * The public months GET (app/api/public/disaster-vault/months): the same for every viewer. `partial` = the stored
 * history or the live window could not be read, so a figure may be low; `causeFees` null = could not be read. `since`:
 * the read after a gift (readDisasterV4Activity).
 */
export async function readVaultMonthsFeed(vaultKey: VaultKey, since = 0): Promise<VaultMonthsFeed> {
  const unavailable = { ok: false as const, error: "Monthly totals are unavailable. Contract state remains authoritative." };
  if (isLocalPreview) return unavailable;
  const [months, causeFees] = await Promise.all([vaultMonths(vaultKey, new Date(), since), readCauseFeesOnTheWay(vaultKey).catch(() => null)]);
  if (!months.available) return unavailable;
  return { ok: true, months: months.months, partial: months.partial, causeFees };
}
