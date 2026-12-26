import "server-only";

import { CAUSE_V2_CATALOG_PAGE_SIZE, type CauseV2CatalogCause, type CauseV2CatalogResult } from "@/lib/cause-v2-catalog";
import { controlKey } from "@/lib/cause-controls";
import { causeTrendStats } from "@/lib/cause-trending";
import { parseCauseV5Campaign, type CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { causeV5CardState } from "@/lib/cause-v5-card";
import { homeMoney } from "@/lib/cause-v5-money";
import type { CauseV5HomeRow } from "@/lib/cause-v5-view";
import { proofBlock, withdrawalsOver, withdrawBlock, type CauseV5Reports } from "@/lib/cause-v5-view-model";
import { withdrawalState, type CauseV5WithdrawalRow } from "@/lib/cause-v5-withdrawal";
import { ledgerMs } from "@/lib/ledger-time";
import { readCauseControls } from "@/lib/server/causeControls";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { hasLaunchedCauseV5 } from "@/lib/server/causeV5Launch";
import { causeV5PageOf, causeV5Pages } from "@/lib/server/causeV5Pages";
import { record } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { readOrganizerWithdrawals } from "@/lib/server/causeV5Withdrawals";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { readCauseV2Trending } from "@/lib/server/causeV2Trending";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The lists a Cause v5 cause is in: its organizer's own (Home and Your causes), and the public catalog once
 * SALAPI_CAUSE_V5 is `default`. Both read the contract, so a cause that holds money is never missing from its
 * organizer's list because a page about it could not be read.
 */

const PAGE = CAUSE_V2_CATALOG_PAGE_SIZE;

/** `campaigns(before, limit)`: newest first, their ids one after another. `newest` is the first one's id. `refused`: the
 *  rows that do not read as a cause of this contract. A public list leaves them out; their organizer's must not. */
async function readPage(contractId: string, before: bigint, limit = PAGE): Promise<{ newest: bigint; campaigns: CauseV5Campaign[]; refused: unknown[] }> {
  const rows = await readContract(contractId, "campaigns", [sc.u64(before), sc.u32(limit)]);
  if (!Array.isArray(rows)) throw new Error("The Cause v5 list is unavailable.");
  const [first] = rows as unknown[], newest = first === undefined ? 0n : record(first) && typeof first.id === "bigint" ? first.id : null;
  if (newest === null) throw new Error("The Cause v5 list is unavailable.");
  const token = causeDeployment("v5")?.tokenSac;
  const campaigns: CauseV5Campaign[] = [], refused: unknown[] = [];
  for (const row of rows as unknown[]) {
    let campaign: CauseV5Campaign | null = null;
    try { campaign = parseCauseV5Campaign(row); } catch { /* Counted below. */ }
    if (campaign && campaign.token === token) campaigns.push(campaign);
    else refused.push(row);
  }
  return { newest, campaigns, refused };
}

/** Whether a refused row is this wallet's cause, or may be: its creator cannot be told. */
const mayBeOwn = (row: unknown, wallet: string) => !record(row) || !record(row.config) || typeof row.config.creator !== "string" || row.config.creator === wallet;

/** Every cause this account launched, newest first, hidden and ended ones too: any of them may still hold money. Throws
 *  when one of them cannot be read, so that it is never missing without a word. */
export async function ownedCampaignsV5(ownerId: string, wallet: string): Promise<Array<{ contractId: string; campaign: CauseV5Campaign }>> {
  // Asked first, from the database: someone who never launched one costs no read on Stellar.
  if (!await hasLaunchedCauseV5(ownerId)) return [];
  const { contractId } = await verifiedCauseV5();
  const first = await readPage(contractId, 0n);
  // ponytail: one read per 20 causes ever launched, side by side; give the drafts table an index by organizer past a few hundred.
  const older: Array<ReturnType<typeof readPage>> = [];
  for (let before = first.newest - BigInt(PAGE) + 1n; before > 1n; before -= BigInt(PAGE)) older.push(readPage(contractId, before));
  const pages = [first, ...await Promise.all(older)];
  if (pages.some(page => page.refused.some(row => mayBeOwn(row, wallet)))) throw new Error("A Cause v5 cause of this organizer is unavailable.");
  return pages.flatMap(page => page.campaigns).flatMap(campaign => campaign.creator === wallet ? [{ contractId, campaign }] : []);
}

/** `rows` is newest first. A cause has one open withdrawal at a time, and the next one waits for "Yes, I see it". One that
 *  goes back to the donors asks nothing more of the organizer. */
function unsettled(rows: CauseV5WithdrawalRow[] | null, { id, frozenAt }: Pick<CauseV5Campaign, "id" | "frozenAt">): CauseV5HomeRow["unsettled"] {
  if (!rows) return { state: "unread", units: "0" };
  const last = rows.find(row => row.campaignId === id);
  if (!last || last.status === "returning" || (frozenAt !== null && last.status === "held")) return null;
  const state = withdrawalState(last);
  return state === "arrived" || state === "failed" ? null : { state, units: last.arrive.toString() };
}

const REPORT_ROWS = 500;
/** What the reports the team has not closed hold back on these causes, by the very rules each step is refused by, and asked
 *  only for the causes with a step a report could stop; and the causes an admin holds. One read for all of them, under the
 *  rules of readCauseV5Reports (lib/server/causeV5Views.ts, which reads one cause): a report from before a cause's launch is
 *  about another one. */
async function heldBack(contractId: string, campaigns: CauseV5Campaign[], controls: ReturnType<typeof readCauseControls>): Promise<Map<bigint, CauseV5HomeRow["held"]>> {
  const nowSeconds = BigInt(Date.now()) / 1000n;
  const blocks = (campaign: CauseV5Campaign, reports: CauseV5Reports) => { const input = { rows: [], passkey: false, reports, held: false, nowSeconds };
    return [withdrawBlock(campaign, input, null), proofBlock(campaign, input)]; };
  const asked = campaigns.filter(campaign => blocks(campaign, { underReview: false, oldest: null }).includes(null));
  try {
    const [{ data, error }, controlled] = await Promise.all([asked.length ? createSupabaseAdmin().from("cause_reports").select("cause_id, status, created_at").in("cause_id", asked.map(({ id }) => `v5-${id}`))
      .in("status", ["received", "under_review"]).order("created_at", { ascending: true }).limit(REPORT_ROWS).abortSignal(AbortSignal.timeout(3_000)) : { data: [], error: null }, controls]);
    if (error || !Array.isArray(data) || data.length >= REPORT_ROWS) throw new Error("Cause reports are unavailable.");
    const paused = ({ id }: CauseV5Campaign) => !!controlled.get(controlKey(contractId, id))?.held;
    return new Map(campaigns.filter(campaign => asked.includes(campaign) || paused(campaign)).map(campaign => {
      // A day nobody can read is kept, and is a RangeError below: never taken for "no report".
      const own = data.filter(row => row.cause_id === `v5-${campaign.id}` && !(Date.parse(String(row.created_at)) < ledgerMs(campaign.createdAt)));
      const [withdraw, proof] = blocks(campaign, { underReview: own.some(row => row.status === "under_review"),
        oldest: own.length ? BigInt(Date.parse(String(own[0].created_at))) / 1000n : null });
      return [campaign.id, { withdraw: paused(campaign) || withdraw === "under_review", proof: proof === "open_report", ...(paused(campaign) ? { paused: true as const } : {}) }];
    }));
  } catch { return new Map(campaigns.filter(campaign => asked.includes(campaign) || campaign.incomeClaimable > 0n).map(({ id }) => [id, "unread"])); }
}

/** The same, as the rows Home and Your causes draw. */
export async function ownedCausesV5(ownerId: string, wallet: string): Promise<CauseV5HomeRow[]> {
  const mine = await ownedCampaignsV5(ownerId, wallet);
  if (!mine.length) return [];
  const { contractId } = mine[0], everyone = causeV5Phase() === "default";
  const campaigns = mine.map(({ campaign }) => campaign), controls = readCauseControls();
  const [pages, rows, held, controlled] = await Promise.all([causeV5Pages(contractId, campaigns), readOrganizerWithdrawals(ownerId, contractId).catch(() => null),
    heldBack(contractId, campaigns, controls), controls.catch(() => null)]);
  // Null while the cause's page or an admin's hold on it could not be read: then nobody says whether the profile lists it.
  const onProfile = (campaign: CauseV5Campaign): boolean | null => {
    const page = pages.get(campaign.id);
    if (!everyone || !listed(campaign, true) || controlled?.get(controlKey(contractId, campaign.id))?.hidden || page === undefined || page?.photos.length === 0) return false;
    return page && controlled ? true : null;
  };
  return mine.map(({ campaign }) => ({ routeId: `v5-${campaign.id}`, title: campaign.title, photoUrl: pages.get(campaign.id)?.photos[0] ?? null,
    state: campaign.state, organizerFeeBps: campaign.organizerFeeBps, category: campaign.category, createdAt: ledgerMs(campaign.createdAt),
    donorCount: campaign.donorCount, unlisted: campaign.unlisted, donatedUnits: campaign.donated.toString(), goalUnits: campaign.goal.toString(),
    withdrawableUnits: (withdrawalsOver(campaign) ? 0n : campaign.pool).toString(), withdrawnUnits: campaign.withdrawn.toString(),
    poolUnits: campaign.pool.toString(), onProfile: onProfile(campaign),
    unsettled: unsettled(rows, campaign), money: homeMoney(campaign), held: held.get(campaign.id) }));
}

const open = (campaign: CauseV5Campaign) => campaign.state === "Open" || campaign.state === "Paused";

/** Whether a public list shows it. `browse` also keeps ended causes that raised something, as the earlier lists do. */
function listed(campaign: CauseV5Campaign, browse: boolean): boolean {
  if (campaign.unlisted || campaign.state === "Frozen") return false;
  return browse ? open(campaign) || campaign.donated > 0n : campaign.state === "Open";
}

/** The card row the Causes lists already draw. Raised is what donors gave: a v5 gift is whole, its fees come later. */
function catalogCause(campaign: CauseV5Campaign, row: Awaited<ReturnType<typeof readPublishedCausesByCampaign>>[number]): CauseV2CatalogCause | null {
  const page = causeV5PageOf(campaign, row);
  if (!page?.photos.length) return null;
  const donated = campaign.donated.toString();
  return { id: campaign.id.toString(), title: campaign.title, category: campaign.category, summary: campaign.summary,
    creatorWallet: campaign.creator, creatorUsername: null, location: page.location, coverSrc: page.photos[0],
    media: row.media.map(({ url, type, sha256, cover }) => ({ url, type, sha256, cover: cover === true })),
    createdAt: campaign.createdAt.toString(), fundingDeadline: campaign.deadline.toString(), goal: campaign.goal.toString(), goalUsdCents: null,
    total: donated, netTotal: donated, state: causeV5CardState(campaign.state, campaign.pool), paused: campaign.state === "Paused",
    donorCount: campaign.donorCount, recentDonorCount: null, recurring: false };
}

/** One cause's card wherever its organizer is shown in public: null for one the Causes list leaves out. */
export function publicCauseV5Card(campaign: CauseV5Campaign, row: Parameters<typeof catalogCause>[1]): CauseV2CatalogCause | null {
  return listed(campaign, true) ? catalogCause(campaign, row) : null;
}

/** One page of the public catalog, in the shape of the v3 and v4 ones. `offset` counts causes from the newest. */
export async function publicCauseV5Catalog(offset: number, browse: boolean): Promise<CauseV2CatalogResult> {
  try {
    const { contractId } = await verifiedCauseV5();
    const [now, first] = await Promise.all([readContract(contractId, "clock"), readPage(contractId, 0n, offset ? 1 : PAGE)]);
    if (typeof now !== "bigint" || now <= 0n) throw new Error("The Cause v5 clock is unavailable.");
    const before = first.newest - BigInt(offset) + 1n;
    const { campaigns } = offset === 0 ? first : before > 1n ? await readPage(contractId, before) : { campaigns: [] };
    const shown = campaigns.filter(campaign => listed(campaign, browse));
    const [published, trending] = shown.length ? await Promise.all([readPublishedCausesByCampaign(contractId, shown.map(campaign => campaign.id.toString())),
      readCauseV2Trending(contractId)]) : [[], null];
    const causes = shown.flatMap(campaign => {
      const row = published.find(item => item.campaignId === campaign.id.toString()), cause = row && catalogCause(campaign, row);
      return cause ? [cause] : [];
    });
    const names = new Map(await Promise.all([...new Set(causes.map(cause => cause.creatorWallet))].map(async wallet =>
      [wallet, await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]).catch(() => null)] as const)));
    return { ok: true, page: { contractId, now: now.toString(), nextOffset: before > BigInt(PAGE) + 1n ? String(offset + PAGE) : null,
      causes: causes.map(cause => {
        const name = names.get(cause.creatorWallet), trend = trending && cause.state === "Funding" && !cause.paused
          ? causeTrendStats(trending.donations.get(cause.id), cause.creatorWallet, +trending.asOf) : null;
        return { ...cause, creatorUsername: typeof name === "string" && /^[a-z0-9_]{3,32}$/.test(name) ? name : null,
          ...(trend ? { recentDonorCount: trend.donors7d, recentDonors72h: trend.donors72h, recentNetTotal: trend.raised7d, recentDonorHeat: trend.heat } : {}) };
      }) } };
  } catch { return { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." }; }
}
