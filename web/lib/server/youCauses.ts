import "server-only";

import { ORGANIZER_ACTIVITY_LIMIT, organizerActivityItems, type ActivityCause, type OrganizerActivityItem } from "@/lib/organizer-activity";
import { isLocalPreview } from "@/lib/local-preview";
import { projectCauseV2CatalogCause, publicCauseV2Detail, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { publicEarlierCauseRows } from "@/lib/server/earlierCauseRows";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { causeDone, type YouCause, type YouTabsResult } from "@/lib/you-causes";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * You's News, Supported and Saved tabs (board Y1v3): the causes, read and checked as the Causes catalog does (the
 * confirmed Stellar campaign, its verified published row, the same projection), and the News of the supported ones:
 * their organizers' published updates and confirmed proofs and payouts, checked by the organizer feed's own rules
 * (lib/organizer-activity.ts). Public data only.
 */


const timeout = () => AbortSignal.timeout(4_000);
type Read = { cause: YouCause; activity: ActivityCause; contractId: string };

async function causeSet(key: "v2" | "v3", ids: string[]): Promise<Read[]> {
  const deployment = causeDeployment(key);
  if (!ids.length || !deployment?.contractId) return [];
  const contractId = await verifiedCauseDeployment(deployment);
  const [details, published] = await Promise.all([
    Promise.all(ids.map(id => publicCauseV2Detail(id, { deployment }))),
    readPublishedCausesByCampaign(contractId, ids),
  ]);
  const stored = new Map(published.map(row => [row.campaignId, row]));
  return details.flatMap(detail => {
    if (!detail.ok || detail.contractId !== contractId) return [];
    const row = stored.get(detail.campaign.id);
    const projected = row && projectCauseV2CatalogCause(detail.campaign, row, contractId);
    if (!projected) return [];
    return [{
      contractId,
      cause: { route: `${key}-${projected.id}`, title: projected.title, coverSrc: projected.coverSrc ?? null, organizer: { wallet: projected.creatorWallet, handle: null },
        done: causeDone(projected.state) },
      activity: { version: key, asset: deployment.asset, id: projected.id, title: projected.title, createdAt: projected.createdAt,
        stageFunded: detail.campaign.stages.map(stage => stage.funded) },
    }];
  });
}

/** Saved Cause v1 causes, by the earlier-causes reader Saved already uses. */
async function causeV1Set(ids: string[]): Promise<YouCause[]> {
  if (!ids.length) return [];
  const result = await publicEarlierCauseRows({ v1: ids, v2: [] });
  if (!result.ok) throw new Error("Earlier causes are unavailable.");
  return result.sets.flatMap(set => set.causes.map(cause => ({ route: cause.id, title: cause.title, coverSrc: cause.coverSrc ?? null,
    organizer: { wallet: cause.creatorWallet, handle: cause.creatorUsername ?? null }, done: causeDone(cause.state) })));
}

async function handles(wallets: string[]): Promise<Map<string, string>> {
  const names = await Promise.all(wallets.map(wallet =>
    readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]).catch(() => null)));
  return new Map(wallets.flatMap((wallet, index) => typeof names[index] === "string" && /^[a-z0-9_]{3,32}$/.test(names[index] as string)
    ? [[wallet, names[index] as string] as const] : []));
}

/** The supported causes' News, newest first; null when a read fails, so the tab says so instead of a short list. */
async function news(reads: Read[]): Promise<OrganizerActivityItem[] | null> {
  if (!reads.length) return [];
  if (!supabaseAdminConfigured()) return null;
  const contracts = new Map(reads.map(read => [read.contractId, read.activity.version] as const));
  const campaigns = [...new Set(reads.map(read => read.activity.id))];
  try {
    const admin = createSupabaseAdmin();
    const [updates, operations] = await Promise.all([
      admin.from("cause_v2_updates").select("update_id,contract_id,campaign_id,author_wallet,title,body,media,status,created_at")
        .eq("status", "published").in("contract_id", [...contracts.keys()]).in("campaign_id", campaigns)
        .order("created_at", { ascending: false }).limit(ORGANIZER_ACTIVITY_LIMIT * 3).abortSignal(timeout()),
      admin.from("cause_campaign_v2_operations").select("contract_id,campaign_id,wallet_address,action,status,transaction_hash,receipt,confirmed_at")
        .eq("status", "confirmed").in("action", ["submit_proof", "release"]).in("contract_id", [...contracts.keys()]).in("campaign_id", campaigns)
        .order("confirmed_at", { ascending: false }).limit(ORGANIZER_ACTIVITY_LIMIT * 3).abortSignal(timeout()),
    ]);
    if (updates.error || operations.error || !Array.isArray(updates.data) || !Array.isArray(operations.data)) return null;
    let storageOrigin = "";
    try { storageOrigin = new URL(SUPABASE_URL).origin; } catch { /* No media without a known store. */ }
    // Each organizer's rows go through the organizer feed's checks: their own updates and their own signed operations.
    const byOrganizer = new Map<string, ActivityCause[]>();
    for (const read of reads) byOrganizer.set(read.cause.organizer.wallet, [...byOrganizer.get(read.cause.organizer.wallet) ?? [], read.activity]);
    const items = [...byOrganizer].flatMap(([wallet, causes]) => organizerActivityItems({
      wallet, causes, contracts, storageOrigin,
      updates: updates.data.filter(row => row.author_wallet === wallet),
      operations: operations.data.filter(row => row.wallet_address === wallet),
    }));
    return items.filter(item => item.kind !== "started").sort((a, b) => b.at.localeCompare(a.at)).slice(0, ORGANIZER_ACTIVITY_LIMIT);
  } catch { return null; }
}

/** The causes behind these route ids (checked ones, lib/you-causes.ts), with their organizers' @usernames. */
async function causeReads(routes: string[]): Promise<{ reads: Read[]; causes: YouCause[] }> {
  const ids = (key: string) => routes.filter(route => route.startsWith(`${key}-`)).map(route => route.slice(key.length + 1));
  const [v2, v3, v1] = await Promise.all([causeSet("v2", ids("v2")), causeSet("v3", ids("v3")), causeV1Set(routes.filter(route => /^\d+$/.test(route)))]);
  const reads = [...v2, ...v3];
  const names = await handles([...new Set(reads.map(read => read.cause.organizer.wallet))]);
  return { reads, causes: [...reads.map(read => ({ ...read.cause, organizer: { ...read.cause.organizer, handle: names.get(read.cause.organizer.wallet) ?? null } })), ...v1] };
}

/** `supported` and `saved`: route ids, newest first (lib/you-causes.ts youCauseRoutes checks them). */
export async function readYouCauses(supported: string[], saved: string[]): Promise<YouTabsResult> {
  if (isLocalPreview) return { ok: false };
  try {
    const { reads, causes } = await causeReads([...new Set([...supported, ...saved])]);
    const wanted = new Set(supported);
    return { ok: true, causes, saved, news: await news(reads.filter(read => wanted.has(read.cause.route))) };
  } catch {
    return { ok: false };
  }
}

/** The cards of the causes an account chose to show on its public profile (board Y6v2); null when unreadable. */
export async function readCauseCards(routes: string[]): Promise<YouCause[] | null> {
  if (isLocalPreview || !routes.length) return isLocalPreview ? null : [];
  try { return (await causeReads(routes)).causes; } catch { return null; }
}
