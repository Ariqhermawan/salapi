import "server-only";

import { after } from "next/server";
import { isLocalPreview } from "@/lib/local-preview";
import { rpc } from "@stellar/stellar-sdk";
import { addVolumeUnits, countLandingDonors, countSignups, sumDonationTips, sumSalapiUsdcSends, sumVaultContributions, summarizeLandingCauses, type LandingDonation, type LandingStats, type LandingStatsCause } from "@/lib/landing-stats";
import { teamIds } from "@/lib/server/accountSegments";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { publicCauseV1Catalog } from "@/lib/server/causeCampaignV1";
import { publicCauseV2Catalog } from "@/lib/server/causeCampaignV2";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { causeDeploymentByContract, causeDeploymentListed, pinnedCauseDeployments, type CauseDeployment } from "@/lib/server/causeDeployments";
import { publicCauseV5Catalog } from "@/lib/server/causeV5Lists";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { CONTRACTS, RPC_URL } from "@/lib/server/stellar";
import { publicVaultKey, vaultDeployment } from "@/lib/server/vaultDeployments";
import { usdcListedPublicly } from "@/lib/server/usdcRollout";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

// The landing reads its figures every 30 s while it is open (owner, 10 Dec 2026: a gift, a Send or a new cause shows
// within about a minute), so a server instance keeps them for 30 s, and 15 s after a failed read.
const FRESH_MS = 30_000;
const RETRY_MS = 15_000;
const MAX_PAGES = 50;
const HORIZON = "https://horizon-testnet.stellar.org";
const PAYMENTS_PAGE = 200;
const MAX_PAYMENT_PAGES = 50;
const SENDER_READS_AT_ONCE = 5;
const HORIZON_WAITS = 15;
const OPERATION_TABLES = ["cause_campaign_v1_operations", "cause_campaign_v2_operations"] as const;
const WALLET = /^G[A-Z2-7]{55}$/;
const NONE: LandingStats = { organizers: null, causes: null, raisedStroops: null, donors: null, signups: null };

let cached: { expires: number; value: Promise<LandingStatsAt> } | null = null;

/** Whether public lists show this deployment's causes, by phase only [C8]: Cause v5 by its own switch, the others by the
 *  USDC rollout. The full count and an amount added at once both ask it, so neither ever holds what the other does not. */
const counted = (deployment: CauseDeployment) => deployment.key === "v5" ? causeV5Phase() === "default" : causeDeploymentListed(deployment);

/** The catalogs the landing counts after Cause v1's: pinned and publicly listed. A USDC catalog's units are counted apart
 *  (`asset`), never added to an XLM figure. */
function landingCauseDeployments() {
  const deployments = pinnedCauseDeployments().filter(deployment => deployment.wasm !== 1 && counted(deployment));
  if (!deployments.length) throw new Error("The cause catalogs are unavailable.");
  return deployments;
}

/** Every public cause in the listed catalogs, as "See all" lists them (browse scope; unlisted causes are left out by
 *  the catalogs). Throws when any catalog cannot be read in full, so a partial read never becomes a figure. */
async function readPublicCauses(): Promise<LandingStatsCause[]> {
  const causes: LandingStatsCause[] = [];
  let before = "0";
  for (let page = 0; ; page += 1) {
    if (page >= MAX_PAGES) throw new Error("Cause v1 catalog is too long to count.");
    const result = await publicCauseV1Catalog(before, true);
    if (!result.ok) throw new Error("Cause v1 catalog unavailable.");
    for (const cause of result.page.causes) causes.push({ contractId: result.page.contractId, id: cause.id,
      creatorWallet: cause.creatorWallet, total: cause.total, donorCount: cause.donorCount });
    if (result.page.nextBefore === null) break;
    before = result.page.nextBefore;
  }
  for (const deployment of landingCauseDeployments()) {
    let offset = 0;
    for (let page = 0; ; page += 1) {
      if (page >= MAX_PAGES) throw new Error(`Cause ${deployment.key} catalog is too long to count.`);
      const result = await (deployment.key === "v5" ? publicCauseV5Catalog(offset, true) : publicCauseV2Catalog(offset, true, deployment));
      if (!result.ok || result.partial) throw new Error(`Cause ${deployment.key} catalog unavailable.`);
      for (const cause of result.page.causes) causes.push({ contractId: result.page.contractId, id: cause.id,
        creatorWallet: cause.creatorWallet, total: cause.total, donorCount: cause.donorCount,
        ...(deployment.asset === "USDC" ? { asset: "USDC" as const } : {}) });
      if (result.page.nextOffset === null) break;
      const next = Number(result.page.nextOffset);
      if (!Number.isSafeInteger(next) || next <= offset) throw new Error(`Cause ${deployment.key} catalog cursor did not advance.`);
      offset = next;
    }
  }
  return causes;
}

/** Confirmed donations recorded by Salapi's own donate flow (service role). Null when they cannot be read in full. */
async function readConfirmedDonations(): Promise<LandingDonation[] | null> {
  if (!supabaseAdminConfigured()) return null;
  try {
    const admin = createSupabaseAdmin();
    const tables = await Promise.all(OPERATION_TABLES.map(table => everyRow((from, to) => admin.from(table)
      .select("wallet_address, contract_id, campaign_id, tip:receipt->>tipStroops").eq("action", "donate").eq("status", "confirmed").order("operation_id").range(from, to))));
    const donations: LandingDonation[] = [];
    for (const row of tables.flat() as Array<Record<string, unknown>>) {
      if (typeof row.wallet_address !== "string" || typeof row.contract_id !== "string" || typeof row.campaign_id !== "string") return null;
      donations.push({ wallet: row.wallet_address, contractId: row.contract_id, campaignId: row.campaign_id, ...(typeof row.tip === "string" ? { tip: row.tip } : {}) });
    }
    return donations;
  } catch { return null; }
}

/** One wallet's whole confirmed payment history from Horizon, oldest first. Throws unless it is read to its end. */
async function readPayments(wallet: string): Promise<unknown[]> {
  const records: unknown[] = [];
  let cursor = "";
  for (let page = 0; page < MAX_PAYMENT_PAGES; page += 1) {
    const url = new URL(`/accounts/${wallet}/payments`, HORIZON);
    url.searchParams.set("order", "asc");
    url.searchParams.set("limit", String(PAYMENTS_PAGE));
    url.searchParams.set("include_failed", "false");
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000), headers: { Accept: "application/json" } });
    // A wallet Horizon has never seen sent nothing.
    if (response.status === 404 && page === 0) return records;
    if (!response.ok) throw new Error("Payments unavailable.");
    const body = await response.json() as { _embedded?: { records?: unknown } };
    const batch = body?._embedded?.records;
    if (!Array.isArray(batch) || batch.length > PAYMENTS_PAGE) throw new Error("Invalid payments page.");
    records.push(...batch);
    if (batch.length < PAYMENTS_PAGE) return records;
    const next = (batch.at(-1) as { paging_token?: unknown } | undefined)?.paging_token;
    if (typeof next !== "string" || !/^\d{1,20}$/.test(next) || next === cursor) throw new Error("Payments cursor did not advance.");
    cursor = next;
  }
  throw new Error("Payment history is too long to count.");
}

/** Every Salapi wallet, or null when they cannot all be read. */
async function readSalapiWallets(): Promise<ReadonlySet<string> | null> {
  if (!supabaseAdminConfigured()) return null;
  try {
    const admin = createSupabaseAdmin();
    const wallets = await everyRow((from, to) => admin.from("wallets").select("public_key").order("user_id").range(from, to));
    const salapi = new Set<string>();
    for (const row of wallets as Array<Record<string, unknown>>) {
      if (typeof row.public_key !== "string" || !WALLET.test(row.public_key)) return null;
      salapi.add(row.public_key);
    }
    return salapi;
  } catch { return null; }
}

/** User-to-user USDC Sends and organizer tips confirmed on Stellar Testnet, in exact units (owner decision, 10 Dec 2026).
 *  Every wallet that ever confirmed a USDC Send review is read from the chain, and what its Sends and tips brought to
 *  another Salapi wallet counts. Null when any part cannot be read in full. */
async function readConfirmedUsdcSends(salapi: ReadonlySet<string>): Promise<string | null> {
  try {
    const admin = createSupabaseAdmin();
    const reviews = await everyRow((from, to) => admin.from("wallet_confirmation_intents").select("wallet_address").eq("action", "username_send")
      .eq("payload->>asset", "USDC").not("consumed_at", "is", null).order("id").range(from, to));
    const senders = [...new Set((reviews as Array<Record<string, unknown>>).map(row => row.wallet_address))]
      .filter((wallet): wallet is string => typeof wallet === "string" && salapi.has(wallet));
    let total = 0n;
    // ponytail: a few senders today; past ~200 senders, keep a Send record at Confirm instead of reading every history.
    for (let start = 0; start < senders.length; start += SENDER_READS_AT_ONCE) {
      const sums = await Promise.all(senders.slice(start, start + SENDER_READS_AT_ONCE)
        .map(async sender => sumSalapiUsdcSends(await readPayments(sender), sender, salapi, [CONTRACTS.tipRouterUsdc, CONTRACTS.tipRouterUsdcV1])));
      for (const sum of sums) total += sum;
    }
    return total.toString();
  } catch { return null; }
}

/** What Salapi wallets gave the public USDC Disaster Vault directly, read from the vault itself (one ledger read per 200
 *  wallets), so nothing is recorded at Confirm. Null when the public vault is not the USDC one or a read fails. */
async function readVaultContributions(salapi: ReadonlySet<string>): Promise<string | null> {
  const vault = vaultDeployment(publicVaultKey());
  if (!vault?.contractId || vault.asset !== "USDC") return null;
  try {
    const server = new rpc.Server(RPC_URL, { timeout: 10_000 });
    return (await sumVaultContributions(vault.contractId, [...salapi], keys => server.getLedgerEntries(...keys))).toString();
  } catch { return null; }
}

/** Sign-ups, segmented as the admin panel and the daily digest segment them; only the count leaves this function.
 *  Null when the accounts cannot all be read. */
async function readSignups(): Promise<number | null> {
  if (!supabaseAdminConfigured()) return null;
  try {
    const { users } = await loadAdminDirectory({ wallets: false });
    return countSignups(users, teamIds());
  } catch { return null; }
}

async function computeLandingStats(): Promise<LandingStats> {
  // The Sends count only beside the USDC figure, so they are read only once the phase is `default` [C8].
  const usdc = usdcListedPublicly();
  const wallets = usdc ? readSalapiWallets() : Promise.resolve(null);
  const [causes, donations, sent, vault, signups] = await Promise.all([readPublicCauses().catch(() => null), readConfirmedDonations(),
    wallets.then(salapi => salapi && readConfirmedUsdcSends(salapi)), wallets.then(salapi => salapi && readVaultContributions(salapi)), readSignups()]);
  // Each figure stands on its own read: sign-ups survive a catalog that cannot be read, and the reverse.
  if (!causes) return { ...NONE, signups };
  const summary = summarizeLandingCauses(causes);
  const donors = donations ? countLandingDonors(causes, donations, summary.causeDonorFloor) : null;
  // Owner decision (7 Dec 2026): once the phase is `default` no figure is in XLM. The raised figure is then the USDC the
  // listed USDC causes raised, exact; the earlier XLM gifts are not converted into it. Phase only [C8].
  // A tip given with a v5 donation is held for the organizer, so it stands with the Sends and tips, never with donations.
  const tips = donations && sumDonationTips(causes, donations);
  if (usdc)
    return { organizers: summary.organizers, causes: summary.causes, raisedStroops: null, raisedUsdcUnits: summary.raisedUsdcUnits ?? "0", sentUsdcUnits: sent === null || tips === null ? null : (BigInt(sent) + tips).toString(), vaultUsdcUnits: vault, donors, signups };
  return {
    organizers: summary.organizers,
    causes: summary.causes,
    raisedStroops: summary.raisedStroops,
    donors,
    signups,
  };
}

/** One count of the figures and when it started: a landing keeps the newest count it has seen, wherever it came from. */
export type LandingStatsAt = { stats: LandingStats; asOf: number };

/** A fresh count, also handed to open landings (the one-row `landing_stats_snapshot`, followed over Supabase Realtime).
 *  The row only changes when a figure does and only moves forward in time; a figure this count could not read keeps
 *  its last value there. Best effort: a failed write leaves the landings on their 30 s read. */
function countNow(): Promise<LandingStatsAt> {
  const asOf = Date.now();
  return computeLandingStats().catch(() => NONE).then(async stats => {
    if (supabaseAdminConfigured()) {
      try { await createSupabaseAdmin().rpc("publish_landing_stats", { p_stats: stats, p_as_of: new Date(asOf).toISOString() }); } catch { /* best effort */ }
    }
    return { stats, asOf };
  });
}

function keep(value: Promise<LandingStatsAt>, now: number) {
  cached = { expires: now + FRESH_MS, value };
  void value.then(({ stats }) => {
    if (cached?.value === value && (stats.causes === null || stats.sentUsdcUnits === null || stats.signups === null)) cached.expires = now + RETRY_MS;
  });
}

/** The landing's figures with the time they were counted, kept for thirty seconds per server instance (fifteen after a
 *  failed read). */
export async function readLandingStatsAt(now = Date.now()): Promise<LandingStatsAt | null> {
  if (isLocalPreview) return null;
  if (!cached || cached.expires <= now) keep(countNow(), now);
  return cached!.value;
}

/** The landing's figures alone (the daily digest's). */
export async function readLandingStats(): Promise<LandingStats | null> {
  return (await readLandingStatsAt())?.stats ?? null;
}

/** Waits, at most 15 s, until Horizon has the confirmed transaction, so a Send it carries is in the count. */
async function horizonHas(hash: string) {
  if (!/^[0-9a-f]{64}$/.test(hash)) return;
  for (let tries = 0; tries < HORIZON_WAITS; tries += 1) {
    const response = await fetch(`${HORIZON}/transactions/${hash}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000) }).catch(() => null);
    if (response?.ok) return;
    await new Promise(resolve => setTimeout(resolve, 1_000));
  }
}

/** A confirmed amount that moves the landing's volume at once: a gift to a cause, a Vault contribution or a USDC Send. */
export type LandingVolumeAdd =
  | { kind: "gift"; contractId: string; campaignId: string; unlisted: boolean; units: bigint;
      /** The organizer's part of a tip in the same payment (Cause v5). */
      tip?: bigint }
  | { kind: "vault"; contractId: string; units: bigint }
  | { kind: "send"; from: string; to: string; units: bigint };

/** The figure an amount belongs to, only where the full count counts it too (a listed USDC cause, the public USDC
 *  Vault, a USDC Send), so a figure never rolls up and then back down. */
function volumeField(add: LandingVolumeAdd): "raisedUsdcUnits" | "vaultUsdcUnits" | "sentUsdcUnits" | null {
  // The volume is a USDC figure only once the phase is `default` [C8].
  if (!usdcListedPublicly()) return null;
  if (add.kind === "send") return "sentUsdcUnits";
  if (add.kind === "vault") {
    const vault = vaultDeployment(publicVaultKey());
    return vault?.asset === "USDC" && vault.contractId === add.contractId ? "vaultUsdcUnits" : null;
  }
  const deployment = causeDeploymentByContract(add.contractId);
  return deployment?.asset === "USDC" && counted(deployment) && !add.unlisted ? "raisedUsdcUnits" : null;
}

/** Adds a confirmed amount to the figure open landings show, about a second after the Thank you screen; the full count
 *  right after still replaces it with what Stellar and Supabase say. */
async function addToVolume(add: LandingVolumeAdd) {
  const field = volumeField(add);
  if (!field || !supabaseAdminConfigured()) return;
  const admin = createSupabaseAdmin();
  // The count holds only a Send to another Salapi wallet (sumSalapiUsdcSends).
  if (add.kind === "send") {
    if (add.to === add.from) return;
    const recipient = await admin.from("wallets").select("public_key").eq("public_key", add.to).limit(1).abortSignal(AbortSignal.timeout(3_000));
    if (recipient.error || !recipient.data?.length) return;
  }
  // ...and only a cause the public catalog lists, which needs its published row (publicCauseV2Catalog).
  if (add.kind === "gift" && (await readPublishedCausesByCampaign(add.contractId, [add.campaignId])).length !== 1) return;
  const { data, error } = await admin.from("landing_stats_snapshot").select("stats").eq("id", 1).abortSignal(AbortSignal.timeout(3_000)).maybeSingle();
  const stats: Record<string, unknown> = !error && data?.stats && typeof data.stats === "object" ? data.stats : {};
  const next = addVolumeUnits(stats[field], add.units);
  if (next === null) return;
  const tip = add.kind === "gift" && add.tip ? addVolumeUnits(stats.sentUsdcUnits, add.tip) : null;
  // ponytail: read, then write. Two amounts in the same instant can drop one, and a count that already holds this one
  // and lands first can show it twice; the full count just after corrects both. An atomic add in SQL if writes get busy.
  await admin.rpc("publish_landing_stats", { p_stats: { [field]: next, ...(tip === null ? {} : { sentUsdcUnits: tip }) }, p_as_of: new Date().toISOString() }).abortSignal(AbortSignal.timeout(3_000));
}

/** What a confirmed write tells the landing: an amount to add at once, and a Send's hash to wait for on Horizon. */
export type LandingChange = { add?: LandingVolumeAdd; sendHash?: string };

let refreshing: Promise<void> | null = null;
let refreshAgain = false;

async function refresh({ add, sendHash }: LandingChange = {}) {
  if (add) await addToVolume(add).catch(() => {});
  if (sendHash) await horizonHas(sendHash);
  if (refreshing) { refreshAgain = true; return refreshing; }
  refreshing = (async () => {
    // ponytail: one count at a time per instance and a burst folds into one more; a queue per figure if writes get busy.
    try {
      do {
        refreshAgain = false;
        const now = Date.now();
        const previous = cached;
        const value = countNow();
        keep(value, now);
        // A count that read nothing never replaces a good one.
        if (Object.values((await value).stats).every(figure => figure === null) && previous) cached = previous;
      } while (refreshAgain);
    } finally { refreshing = null; }
  })();
  return refreshing;
}

/**
 * After a write the app has confirmed (a gift, a Vault contribution, a USDC Send, a new cause, a new account), count the
 * figures again now, past the 30 s cache, and hand them to open landings (owner, 11 Dec 2026: "bikin jadi instan aja
 * angkanya"). It runs after the response, so it never slows or fails the write. Confirmed results trigger it; the
 * public read only when this instance has no count from the last 30 s. A Send's hash waits for Horizon, which its
 * figure reads.
 * A confirmed amount (`add`) moves the volume first, so it rolls about a second after the Thank you screen instead of
 * after the full count (4 to 10 s on Production, 11 Dec 2026).
 */
export function refreshLandingStatsAfter(change?: LandingChange): void {
  if (isLocalPreview) return;
  const run = () => refresh(change).catch(() => {});
  try { after(run); } catch { void run(); }
}

/** The figures the last count published (the snapshot row) and when it was counted; null while it holds none. */
async function readPublishedSnapshot(): Promise<LandingStatsAt | null> {
  if (!supabaseAdminConfigured()) return null;
  const { data, error } = await createSupabaseAdmin().from("landing_stats_snapshot").select("stats, as_of").eq("id", 1)
    .abortSignal(AbortSignal.timeout(3_000)).maybeSingle();
  const asOf = Date.parse(typeof data?.as_of === "string" ? data.as_of : "");
  if (error || !data?.stats || typeof data.stats !== "object" || !(asOf > 0)) return null;
  const stats: LandingStats = { ...NONE, ...data.stats };
  return Object.values(stats).some(figure => figure !== null) ? { stats, asOf } : null;
}

/**
 * The landing's public read (owner, 11 Dec 2026: the figures row sometimes never showed). It answers with the count
 * the server last published, one quick read, instead of counting while the page waits: a count takes 4 to 10 s, past
 * the page's 8 s limit on a cold instance. A published count older than 30 s is counted again after the response, at
 * most once per 30 s per instance (the bound the 30 s read had), and open landings get it over Realtime. With nothing
 * published yet, it counts now.
 */
export async function readPublishedLandingStatsAt(now = Date.now()): Promise<LandingStatsAt | null> {
  if (isLocalPreview) return null;
  const published = await readPublishedSnapshot().catch(() => null);
  if (!published) return readLandingStatsAt(now);
  if (now - published.asOf >= FRESH_MS && !(cached && cached.expires > now)) refreshLandingStatsAfter();
  return published;
}
