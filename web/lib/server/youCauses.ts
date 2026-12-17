import "server-only";

import { ORGANIZER_ACTIVITY_LIMIT, organizerActivityItems, type ActivityCause, type OrganizerActivityItem } from "@/lib/organizer-activity";
import { isLocalPreview } from "@/lib/local-preview";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { checkedCauseV2Campaign, projectCauseV2CatalogCause } from "@/lib/server/causeCampaignV2";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { publicEarlierCauseRows } from "@/lib/server/earlierCauseRows";
import { publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { causeDone, type YouCause, type YouTabsResult } from "@/lib/you-causes";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";
import { youStep } from "@/lib/server/youTiming";

/*
 * You's News, Supported and Saved tabs (board Y1v3): the causes, read and checked as the Causes catalog does (the
 * confirmed Stellar campaign, its verified published row, the same projection), and the News of the supported ones:
 * their organizers' published updates and confirmed proofs and payouts, checked by the organizer feed's own rules
 * (lib/organizer-activity.ts). Public data only.
 */


const timeout = () => AbortSignal.timeout(4_000);
type Read = { cause: YouCause; activity: ActivityCause; contractId: string };

type CardAnswer = { ok: true; card: Read | null } | { ok: false };

/**
 * One cause's row for You, checked as the Causes catalog checks it (its confirmed Stellar campaign, its verified
 * published row, the same projection), with its organizer's @username; `card: null` when Stellar and the stored row
 * answered and the cause is not one You shows. Kept in the shared public snapshot (lib/server/publicCatalogSnapshot.ts:
 * fresh for 60 s, then the stale copy answers at once while it refreshes), so You waits on Stellar only for a cause no
 * one opened lately (17 Dec 2026: a first visit waited ~1.3 s, one Stellar round of ~400 ms with a slow tail per cause).
 * Public data only: no viewer is read. A read that failed is never kept. Keyed by the contract too, since the data cache
 * outlives deployments.
 */
const causeCard = publicCatalogSnapshot(["you-cause-card", "1"], async (key: "v2" | "v3", contractId: string, id: string): Promise<CardAnswer> => {
  const deployment = causeDeployment(key);
  const campaignId = parseCauseV1Id(id);
  if (!deployment?.contractId || deployment.contractId !== contractId || campaignId === null) return { ok: true, card: null };
  try {
    const rows = readPublishedCausesByCampaign(deployment.contractId, [id]);
    // The organizer the published row names is only a hint: its @username is read alongside the campaign (one Stellar
    // round, not two) and shown only when the on-chain record confirms that organizer.
    const hint = rows.then(found => {
      const wallet = found[0] ? organizerWallet(found[0].metadataJson) : null;
      return wallet ? { wallet, handle: usernameOf(wallet) } : null;
    }).catch(() => null);
    const [checked, published] = await Promise.all([checkedCauseV2Campaign(campaignId, deployment), rows]);
    const row = published.find(item => item.campaignId === id);
    const projected = checked && row ? projectCauseV2CatalogCause(checked.campaign, row, checked.contractId) : null;
    if (!checked || !projected) return { ok: true, card: null };
    const named = await hint;
    const handle = await (named?.wallet === projected.creatorWallet ? named.handle : usernameOf(projected.creatorWallet));
    return { ok: true, card: {
      contractId: checked.contractId,
      cause: { route: `${key}-${projected.id}`, title: projected.title, coverSrc: projected.coverSrc ?? null,
        organizer: { wallet: projected.creatorWallet, handle }, done: causeDone(projected.state) },
      activity: { version: key, asset: deployment.asset, id: projected.id, title: projected.title, createdAt: projected.createdAt,
        stageFunded: checked.campaign.stages.map(stage => stage.funded) },
    } };
  } catch {
    return { ok: false };
  }
});

/** Saved Cause v1 causes, by the earlier-causes reader Saved already uses. */
async function causeV1Set(ids: string[]): Promise<YouCause[]> {
  if (!ids.length) return [];
  const result = await publicEarlierCauseRows({ v1: ids, v2: [] });
  if (!result.ok) throw new Error("Earlier causes are unavailable.");
  return result.sets.flatMap(set => set.causes.map(cause => ({ route: cause.id, title: cause.title, coverSrc: cause.coverSrc ?? null,
    organizer: { wallet: cause.creatorWallet, handle: cause.creatorUsername ?? null }, done: causeDone(cause.state) })));
}

/** The organizer wallet a published row's metadata names: only a hint for reading its @username early. */
function organizerWallet(metadataJson: string): string | null {
  try {
    const organizer = (JSON.parse(metadataJson) as { organizer?: { wallet?: unknown } }).organizer;
    return typeof organizer?.wallet === "string" ? organizer.wallet : null;
  } catch { return null; }
}

/** An organizer's @username from the registry; a failed read is no @username, never a failed card. */
async function usernameOf(wallet: string): Promise<string | null> {
  try {
    const value = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]);
    return typeof value === "string" && /^[a-z0-9_]{3,32}$/.test(value) ? value : null;
  } catch { return null; }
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
  const cards = routes.flatMap(route => {
    const match = /^(v2|v3)-(\d+)$/.exec(route);
    const contractId = match ? causeDeployment(match[1] as "v2" | "v3")?.contractId : null;
    return match && contractId ? [causeCard(match[1] as "v2" | "v3", contractId, match[2]).catch((): CardAnswer => ({ ok: false }))] : [];
  });
  const [answers, v1] = await Promise.all([Promise.all(cards), causeV1Set(routes.filter(route => /^\d+$/.test(route)))]);
  youStep("cards");
  // A cause whose card could not be read is left out, as one that cannot be shown is.
  const reads = answers.flatMap(answer => answer.ok && answer.card ? [answer.card] : []);
  return { reads, causes: [...reads.map(read => read.cause), ...v1] };
}

/** `supported` and `saved`: route ids, newest first (lib/you-causes.ts youCauseRoutes checks them). */
export async function readYouCauses(supported: string[], saved: string[]): Promise<YouTabsResult> {
  if (isLocalPreview) return { ok: false };
  try {
    const { reads, causes } = await causeReads([...new Set([...supported, ...saved])]);
    const wanted = new Set(supported);
    const items = await news(reads.filter(read => wanted.has(read.cause.route)));
    youStep("news");
    return { ok: true, causes, saved, news: items };
  } catch {
    return { ok: false };
  }
}

/** The cards of the causes an account chose to show on its public profile (board Y6v2); null when unreadable. */
export async function readCauseCards(routes: string[]): Promise<YouCause[] | null> {
  if (isLocalPreview || !routes.length) return isLocalPreview ? null : [];
  try { return (await causeReads(routes)).causes; } catch { return null; }
}
