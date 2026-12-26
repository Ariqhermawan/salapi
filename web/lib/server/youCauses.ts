import "server-only";

import { newestActivity, ORGANIZER_ACTIVITY_LIMIT, organizerActivityItems, type ActivityCause, type OrganizerActivityItem } from "@/lib/organizer-activity";
import { seedCauseCover } from "@/lib/i18n/cause-seed-content";
import { controlKey } from "@/lib/cause-controls";
import { parseCauseRouteId } from "@/lib/cause-deployment";
import { isLocalPreview } from "@/lib/local-preview";
import { parseCauseV1Id } from "@/lib/cause-v1-route";
import { checkedCauseV2Campaign, projectCauseV2CatalogCause } from "@/lib/server/causeCampaignV2";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { readCauseControls } from "@/lib/server/causeControls";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { causeV5Activity } from "@/lib/server/causeV5News";
import { causeV5Pages } from "@/lib/server/causeV5Pages";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { publicEarlierCauseRows } from "@/lib/server/earlierCauseRows";
import { publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { RECIPIENT_USERNAME_PATTERN, recipientLookupFailure } from "@/lib/recipient-review";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { causeDone, type YouCause, type YouTabsResult } from "@/lib/you-causes";
import { SUPABASE_URL, supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * You's News, Supported and Saved tabs (board Y1v3): the causes, read and checked as the Causes catalog does (the
 * confirmed Stellar campaign, its verified published row, the same projection), and the News of the supported ones:
 * their organizers' published updates and confirmed proofs and payouts, checked by the organizer feed's own rules
 * (lib/organizer-activity.ts), and a Cause v5's withdrawals and proofs as its page lists them. Public data only.
 */


const timeout = () => AbortSignal.timeout(4_000);
/** A cause as You lists it. `stages` is its stage count, never an amount: a payout's amount is read fresh (news). */
type Read = { cause: YouCause; activity: Omit<ActivityCause, "stageFunded">; contractId: string; stages: number };
/** `ok`: keep it in the shared snapshot. `card: null` with `ok` is a cause You does not show; without `ok`, one that
 *  could not be read. A card without `ok` is still shown: only its organizer's @username could not be read. */
type CardAnswer = { ok: boolean; card: Read | null };

/**
 * One cause's row for You, checked as the Causes catalog checks it (its confirmed Stellar campaign, its verified
 * published row, the same projection), with its organizer's @username; `card: null` when Stellar and the stored row
 * answered and the cause is not one You shows. Kept in the shared public snapshot (lib/server/publicCatalogSnapshot.ts:
 * fresh for 60 s, then the stale copy answers at once while it refreshes), so You waits on Stellar only for a cause no
 * one opened lately (17 Dec 2026: a first visit waited ~1.3 s, one Stellar round of ~400 ms with a slow tail per cause).
 * A kept copy can be older than 60 s (the first visit after a quiet spell), so it holds no amount. Public data only: no
 * viewer is read. A read that failed is never kept. Keyed by the contract too, since the data cache
 * outlives deployments.
 */
const causeCard = publicCatalogSnapshot(["you-cause-card", "1"], async (key: "v2" | "v3" | "v4", contractId: string, id: string): Promise<CardAnswer> => {
  const deployment = causeDeployment(key);
  const campaignId = parseCauseV1Id(id);
  if (!deployment?.contractId || deployment.contractId !== contractId || campaignId === null) return { ok: true, card: null };
  try {
    const rows = readPublishedCausesByCampaign(deployment.contractId, [id]);
    // The organizer the published row names is only a hint: its @username is read alongside the campaign (one Stellar
    // round, not two) and shown only when the on-chain record confirms that organizer.
    const hint = rows.then(found => {
      const wallet = found[0] ? organizerWallet(found[0].metadataJson) : null;
      if (!wallet) return null;
      const handle = usernameOf(wallet);
      handle.catch(() => undefined); // awaited only when Stellar confirms this organizer
      return { wallet, handle };
    }).catch(() => null);
    const [checked, published] = await Promise.all([checkedCauseV2Campaign(campaignId, deployment), rows]);
    const row = published.find(item => item.campaignId === id);
    const projected = checked && row ? projectCauseV2CatalogCause(checked.campaign, row, checked.contractId) : null;
    if (!checked || !projected) return { ok: true, card: null };
    const named = await hint;
    let handle: string | null = null, kept = true;
    try { handle = await (named?.wallet === projected.creatorWallet ? named.handle : usernameOf(projected.creatorWallet)); }
    catch { kept = false; } // shown without an @username, and not kept, so the next read asks the registry again
    return { ok: kept, card: {
      contractId: checked.contractId, stages: checked.campaign.stages.length,
      cause: { route: `${key}-${projected.id}`, title: projected.title, coverSrc: seedCauseCover({ routeId: `${key}-${projected.id}` }, projected.title, projected.coverSrc ?? null),
        organizer: { wallet: projected.creatorWallet, handle }, done: causeDone(projected.state) },
      activity: { version: key, asset: deployment.asset, id: projected.id, title: projected.title, createdAt: projected.createdAt },
    } };
  } catch {
    return { ok: false, card: null };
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

type ReadV5 = { cause: YouCause; read: NonNullable<Awaited<ReturnType<typeof readCauseV5>>> };
/** As CardAnswer: `card: null` with `ok` is a cause You does not show; without `ok`, one that could not be read. */
type V5Answer = { route: string; ok: boolean; card: ReadV5 | null };

/** The Cause v5 causes this account gave to or saved, while SALAPI_CAUSE_V5 is on. */
async function causeV5Set(ids: string[]): Promise<V5Answer[]> {
  if (causeV5Phase() === "off") return [];
  return Promise.all(ids.map(async (id): Promise<V5Answer> => {
    const route = `v5-${id}`;
    try {
      const read = await readCauseV5(BigInt(id));
      if (!read) return { route, ok: true, card: null };
      const { contractId, campaign } = read;
      const [pages, handle] = await Promise.all([causeV5Pages(contractId, [campaign]), usernameOf(campaign.creator).catch(() => null)]);
      return { route, ok: true, card: { read, cause: { route, title: campaign.title, coverSrc: pages.get(campaign.id)?.photos[0] ?? null,
        organizer: { wallet: campaign.creator, handle }, done: causeDone(campaign.state) } } };
    } catch { return { route, ok: false, card: null }; }
  }));
}

/** The organizer wallet a published row's metadata names: only a hint for reading its @username early. */
function organizerWallet(metadataJson: string): string | null {
  try {
    const organizer = (JSON.parse(metadataJson) as { organizer?: { wallet?: unknown } }).organizer;
    return typeof organizer?.wallet === "string" ? organizer.wallet : null;
  } catch { return null; }
}

/** An organizer's @username: null when the registry says they have none (its NotFound), a throw when it did not answer. */
async function usernameOf(wallet: string): Promise<string | null> {
  try {
    const value = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(wallet)]);
    return typeof value === "string" && RECIPIENT_USERNAME_PATTERN.test(value) ? value : null;
  } catch (error) {
    if (recipientLookupFailure(error) === "not_found") return null;
    throw error;
  }
}

/** Each stage's funded amount on Stellar now: what a payout of that stage moved. Throws when it cannot be read. */
async function fundedNow(read: Read): Promise<string[]> {
  const id = parseCauseV1Id(read.activity.id);
  const checked = id === null ? null : await checkedCauseV2Campaign(id, causeDeployment(read.activity.version));
  if (!checked || checked.contractId !== read.contractId) throw new Error("The cause's stages could not be read.");
  return checked.campaign.stages.map(stage => stage.funded);
}

/** The News of the supported causes before Cause v5, newest first; null when a read fails, so the tab says so instead of a short list. */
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
    // A payout's amount is read on Stellar now, never from a kept card (it may predate the payout). A cause without a
    // payout here needs only its stage count (a proof names its stage), so its amounts stay "0" and are never shown.
    const paid = new Set(operations.data.filter(row => row.action === "release").map(row => `${row.contract_id}:${row.campaign_id}`));
    const funded = await Promise.all(reads.map(read => paid.has(`${read.contractId}:${read.activity.id}`) ? fundedNow(read) : null));
    const activity = reads.map((read, index): ActivityCause => ({ ...read.activity,
      stageFunded: funded[index] ?? Array.from({ length: read.stages }, () => "0") }));
    let storageOrigin = "";
    try { storageOrigin = new URL(SUPABASE_URL).origin; } catch { /* No media without a known store. */ }
    // Each organizer's rows go through the organizer feed's checks: their own updates and their own signed operations.
    const byOrganizer = new Map<string, ActivityCause[]>();
    reads.forEach((read, index) => byOrganizer.set(read.cause.organizer.wallet, [...byOrganizer.get(read.cause.organizer.wallet) ?? [], activity[index]]));
    const items = [...byOrganizer].flatMap(([wallet, causes]) => organizerActivityItems({
      wallet, causes, contracts, storageOrigin,
      updates: updates.data.filter(row => row.author_wallet === wallet),
      operations: operations.data.filter(row => row.wallet_address === wallet),
    }));
    return items.filter(item => item.kind !== "started").sort((a, b) => b.at.localeCompare(a.at)).slice(0, ORGANIZER_ACTIVITY_LIMIT);
  } catch { return null; }
}

/** True when causes were asked for and not one of them could be read. */
const noneRead = (answers: ReadonlyArray<{ ok: boolean; card: unknown }>) => answers.length > 0 && answers.every(answer => !answer.ok && !answer.card);

/** The causes behind these route ids (checked ones, lib/you-causes.ts), with their organizers' @usernames. `unreadV5`: the
 *  Cause v5 ones that could not be read; there may be news in them. */
async function causeReads(routes: string[]): Promise<{ reads: Read[]; v5: ReadV5[]; unreadV5: string[]; causes: YouCause[] }> {
  const cards = routes.flatMap(route => {
    const match = /^(v2|v3|v4)-(\d+)$/.exec(route);
    const contractId = match ? causeDeployment(match[1] as "v2" | "v3" | "v4")?.contractId : null;
    return match && contractId ? [causeCard(match[1] as "v2" | "v3" | "v4", contractId, match[2]).catch((): CardAnswer => ({ ok: false, card: null }))] : [];
  });
  const [answers, v1, v5Answers] = await Promise.all([Promise.all(cards), causeV1Set(routes.filter(route => /^\d+$/.test(route))),
    causeV5Set(routes.flatMap(route => /^v5-(\d+)$/.exec(route)?.[1] ?? []))]);
  // Nothing could be read (Supabase or Stellar down): the tab says so, instead of listing every cause as one it cannot
  // show. A single cause that could not be read is left out, as before.
  if (noneRead(answers) || !answers.length && noneRead(v5Answers)) throw new Error("You's causes are unavailable.");
  const reads = answers.flatMap(answer => answer.card ? [answer.card] : []), v5 = v5Answers.flatMap(answer => answer.card ? [answer.card] : []);
  return { reads, v5, unreadV5: v5Answers.flatMap(answer => answer.ok ? [] : [answer.route]), causes: [...reads.map(read => read.cause), ...v5.map(read => read.cause), ...v1] };
}

/** `supported` and `saved`: route ids, newest first (lib/you-causes.ts youCauseRoutes checks them). */
export async function readYouCauses(supported: string[], saved: string[]): Promise<YouTabsResult> {
  if (isLocalPreview) return { ok: false };
  try {
    const { reads, v5, unreadV5, causes } = await causeReads([...new Set([...supported, ...saved])]);
    const wanted = new Set(supported), given = ({ cause }: { cause: YouCause }) => wanted.has(cause.route);
    // A cause that could not be read may hold a withdrawal or a proof, so News is unread too, not shorter by that cause.
    if (unreadV5.some(route => wanted.has(route))) return { ok: true, causes, saved, news: null };
    const [earlier, withdrawals] = await Promise.all([news(reads.filter(given)), Promise.all(v5.filter(given).map(({ read }) => causeV5Activity(read))).catch(() => null)]);
    return { ok: true, causes, saved, news: earlier && withdrawals && newestActivity([...earlier, ...withdrawals.flat()]) };
  } catch {
    return { ok: false };
  }
}

/** The cards of the causes an account chose to show on its public profile (board Y6v2), without those an admin hid; null when
 *  unreadable. */
export async function readCauseCards(routes: string[]): Promise<YouCause[] | null> {
  if (isLocalPreview || !routes.length) return isLocalPreview ? null : [];
  try {
    const [{ causes }, controls] = await Promise.all([causeReads(routes), readCauseControls()]);
    return causes.filter(({ route }) => {
      const named = parseCauseRouteId(route), [key, id] = !named ? [null, 0n] : "bare" in named ? ["v1", named.bare] : [named.key, named.id];
      return !controls.get(controlKey(causeDeployment(key)?.contractId ?? "", id))?.hidden;
    });
  } catch { return null; }
}
