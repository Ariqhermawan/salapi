import "server-only";
import type { AdminCause, AdminCausesData, AdminCauseState, ChainCause } from "@/lib/admin-causes";
import { deskOf } from "@/lib/admin-money-desk";
import { giftsByCause } from "@/lib/admin-overview";
import { parseCauseV5Campaign, withdrawClosesAt } from "@/lib/cause-campaign-v5";
import { causeControlsNow, controlKey } from "@/lib/cause-controls";
import { causeReportCampaignId, causeReportDeployment } from "@/lib/cause-reports";
import { KYC_WINDOW_SECONDS, proofDeadline } from "@/lib/cause-v2-view";
import { ledgerMs } from "@/lib/ledger-time";
import { readAccounts } from "@/lib/server/accountSegments";
import { causeDeploymentByContract, causeDeploymentRole, pinnedCauseDeployments, type CauseDeployment } from "@/lib/server/causeDeployments";
import { readCauseControls, readControlRows } from "@/lib/server/causeControls";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { loadFeeLedger } from "@/lib/server/feeLedger";
import { memoizeSuccessByKey } from "@/lib/server/memoize-success";
import { readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { isOptimizableMedia, optimizedMediaUrl } from "@/lib/ui/optimized-media";

// Every cause of every pinned contract for the admin panel (?section=causes), hidden and ended ones too: the public lists
// leave those out, so this reads the contracts' own pages. Read-only. Each part is read beside the others and fails alone.

const PAGE = 20n, WAIT_MS = 5_000, LOG_ROWS = 30;
const record = (value: unknown): Record<string, unknown> => { if (value && typeof value === "object") return value as Record<string, unknown>; throw new Error("Not a cause."); };
const units = (value: unknown): bigint => { if (typeof value === "bigint" && value >= 0n) return value; throw new Error("Not a cause's figure."); };
/** The contract does not ask for UTF-8: text that is not arrives as bytes. */
const words = (value: unknown): string => { if (typeof value === "string") return value; if (value instanceof Uint8Array) return new TextDecoder().decode(value); throw new Error("Not a cause's text."); };
const iso = (seconds: bigint) => new Date(ledgerMs(seconds)).toISOString();

const OLD_STATE: Record<string, AdminCauseState> = { Funding: "funding", Scheduled: "ended", AwaitingProof: "ended", InReview: "ended", Approved: "ended", TestnetWaived: "ended",
  Released: "paid", Refundable: "refunding", Closed: "ended" };
/** The clock a contract before v5 runs on the money in it (its `effective_state`), and what stops that clock. An approved payout past
 *  its 30 days had its identity check in time, or the contract would answer Refundable: no clock runs on it any more. */
function refundsOf(state: string, raw: Record<string, unknown>, config: Record<string, unknown>): Pick<ChainCause, "refundsAt" | "refundsUnless"> {
  const seconds = (value: unknown) => String(units(value)), maybe = (value: unknown) => value == null ? null : seconds(value);
  try {
    const stages = (raw.stages as unknown[]).map(record), currentStage = Number(raw.current_stage) || 0;
    const [at, refundsUnless] = state === "Approved" ? [units(stages[currentStage].approved_at) + KYC_WINDOW_SECONDS, "cek identitas penerimanya sudah tercatat di kontrak"]
      : state === "InReview" ? [units(raw.review_deadline), "tiga donatur sudah menilai buktinya sebelum itu"]
      : state === "AwaitingProof" || state === "Scheduled" ? [proofDeadline({ currentStage, stages: stages.map(stage => ({ dueDate: seconds(stage.due_date) })), fundingClosedAt: maybe(raw.funding_closed_at), lastReleaseAt: maybe(raw.last_release_at),
        config: { fundingDeadline: seconds(config.funding_deadline), recurring: config.recurring === true } }), "buktinya sudah dikirim sebelum itu"] : [0n];
    return units(raw.escrow) && ledgerMs(at) > Date.now() ? { refundsAt: iso(at), refundsUnless } : { refundsAt: null };
  } catch { return { refundsAt: null }; } // Cause v1 has no clock on an approved payout, and a cause is not left out for its clock.
}
/** Only what this page shows. The strict readers of Cause v1 to v4 refuse a whole cause for a proof link or for an organizer
 *  with a contract wallet, and a list to moderate from must not leave one out for that. */
function causeOf(deployment: CauseDeployment, value: unknown): ChainCause {
  const { key, contractId, wasm, asset, tokenSac } = deployment;
  if (wasm === 5) {
    const cause = parseCauseV5Campaign(value), going = cause.pool > 0n && cause.state !== "Frozen" && cause.state !== "Refunding", done = cause.pool === 0n && cause.withdrawn > 0n ? "paid" : "ended";
    if (cause.token !== tokenSac) throw new Error("Another token.");
    return { routeId: `${key}-${cause.id}`, contractId: contractId!, campaignId: String(cause.id), title: cause.title, category: cause.category, asset, creator: cause.creator, unlisted: cause.unlisted,
      state: cause.frozenAt !== null ? "frozen" : cause.state === "Open" ? "funding" : cause.state === "Paused" ? "paused" : cause.state === "Refunding" && cause.pool > 0n ? "refunding" : done,
      goal: cause.goal, raised: cause.donated, withdrawn: cause.withdrawn, donors: cause.donorCount, organizerFeeBps: cause.organizerFeeBps, createdAt: iso(cause.createdAt), deadline: iso(cause.deadline), refundsAt: going ? iso(withdrawClosesAt(cause)) : null };
  }
  const raw = record(value), config = record(raw.config), id = units(raw.id), now = String(Array.isArray(raw.state) ? raw.state[0] : raw.state), state = OLD_STATE[now];
  if (!state || !id || config.token !== tokenSac || typeof config.creator !== "string" || !Array.isArray(raw.stages)) throw new Error("Not a cause.");
  return { routeId: `${key}-${id}`, contractId: contractId!, campaignId: String(id), title: words(raw.title), category: words(raw.category), asset, creator: config.creator, unlisted: raw.unlisted === true,
    state: state !== "funding" ? state : causeDeploymentRole(deployment, null) === "archive" ? "archived" : raw.paused === true ? "paused" : state, goal: units(raw.goal), raised: units(raw.total),
    withdrawn: raw.stages.map(record).reduce((total, stage) => stage.released === true ? total + units(stage.gross_funded) : total, 0n),
    donors: Number(raw.donor_count) || 0, organizerFeeBps: Number(config.organizer_fee_bps) || 0, createdAt: iso(units(raw.created_at)), deadline: iso(units(config.funding_deadline)),
    ...refundsOf(now, raw, config) };
}

/** One contract's causes, kept for a minute. `unread`: how many of them this page could not make out. */
const readCauses = memoizeSuccessByKey(async (contractId: string): Promise<{ causes: ChainCause[]; unread: number }> => {
  const deployment = causeDeploymentByContract(contractId)!;
  const page = async (before: bigint) => { const rows = await readContract(contractId, "campaigns", [sc.u64(before), sc.u32(Number(PAGE))], WAIT_MS); if (!Array.isArray(rows)) throw new Error("The causes are unavailable."); return rows as unknown[]; };
  const first = await page(0n), newest = first.length ? units(record(first[0]).id) : 0n, older: Promise<unknown[]>[] = [];
  // Their numbers run on from 1, so every older page is asked for at once.
  for (let before = newest - PAGE + 1n; before > 1n; before -= PAGE) older.push(page(before));
  const causes = [first, ...await Promise.all(older)].flat().flatMap(row => { try { return [causeOf(deployment, row)]; } catch { return []; } });
  return { causes, unread: Number(newest) - causes.length };
}, 60_000);

const addressOf = ({ contractId, campaignId }: { contractId: string; campaignId: string }) => `${causeDeploymentByContract(contractId)?.key ?? contractId.slice(0, 6)}-${campaignId}`;
const NEAR_DAYS = 7, DAY_MS = 86_400_000;
/** The held causes whose money turns into refunds within a week, for the daily digest: whole days left, null when the cause could
 *  not be read. A hold stops the organizer, not the contract's clock. Throws when the holds cannot be read. */
export async function heldNearRefunds(now: Date): Promise<{ causeId: string; days: number | null }[]> {
  const holds = [...(await readCauseControls()).values()].flatMap(({ held }) => held ?? []);
  return (await Promise.all(holds.map(async hold => {
    const cause = await readCauses(hold.contractId).then(({ causes }) => causes.find(({ campaignId }) => campaignId === hold.campaignId), () => undefined);
    return { causeId: addressOf(hold), days: !cause ? null : cause.refundsAt === null ? Infinity : Math.max(0, Math.floor((Date.parse(cause.refundsAt) - now.getTime()) / DAY_MS)) };
  }))).filter(({ days }) => days === null || days < NEAR_DAYS);
}

/** Each published cause's cover, small, by controlKey(). */
async function readCovers(): Promise<Map<string, string>> {
  const rows = (await Promise.all((["cause_campaign_v1_drafts", "cause_campaign_v2_drafts"] as const).map(table => everyRow((from, to) => createSupabaseAdmin().from(table)
    .select("contract_id, campaign_id, public_media").eq("status", "published").order("draft_id").range(from, to).abortSignal(AbortSignal.timeout(WAIT_MS)))))).flat() as Record<string, unknown>[];
  return new Map(rows.flatMap(row => {
    const photos = (Array.isArray(row.public_media) ? row.public_media as ({ type?: unknown; url?: unknown; cover?: unknown } | null)[] : []).filter(item => item?.type === "image" && typeof item.url === "string");
    const url = (photos.find(item => item!.cover === true) ?? photos[0])?.url as string | undefined;
    return isOptimizableMedia(url) ? [[controlKey(String(row.contract_id), String(row.campaign_id)), optimizedMediaUrl(url, 128)] as const] : [];
  }));
}

type Report = { id: string; cause_id: string; status: string; created_at: string };
const readOpenReports = async () => await everyRow((from, to) => createSupabaseAdmin().from("cause_reports").select("id, cause_id, status, created_at").in("status", ["received", "under_review"])
  .order("created_at").order("id").range(from, to).abortSignal(AbortSignal.timeout(WAIT_MS))) as Report[];

/** The cause a report names, by its address in the app. A report from before a Cause v5 was launched is about another one with
 *  that number (lib/server/causeV5Views.ts readCauseV5Reports); a day nobody can read is kept. */
function reportsOf(cause: ChainCause, reports: readonly Report[]): string[] {
  const own = (report: Report) => `${causeReportDeployment(report.cause_id)}-${causeReportCampaignId(report.cause_id)}` === cause.routeId;
  return reports.filter(report => own(report) && !(cause.routeId.startsWith("v5-") && Date.parse(report.created_at) < Date.parse(cause.createdAt))).map(report => report.id);
}

/** Every cause of every deployment, newest first, with its organizer, photo, open reports and what an admin did about it. */
export async function loadAdminCauses(): Promise<AdminCausesData> {
  const problems: string[] = [];
  /** null when it failed or took too long: then `problem` says so on the page. */
  const part = async <T,>(read: () => Promise<T>, problem: string): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([read(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("too slow")), WAIT_MS); })]); }
    catch (error) { problems.push(problem); console.error("[admin] causes:", problem, error instanceof Error ? error.message : "unknown error"); return null; }
    finally { clearTimeout(timer); }
  };
  const deployments = pinnedCauseDeployments();
  const [chains, accounts, covers, reports, controls, ledger] = await Promise.all([
    Promise.all(deployments.map(({ key, contractId }) => part(() => readCauses(contractId!), `Cause di kontrak ${key} belum terbaca dari Stellar, jadi tidak ada di daftar ini.`))),
    part(readAccounts, "Akun belum terbaca, jadi nama penggalang dan siapa yang orang asli belum diketahui."),
    part(readCovers, "Foto cause belum terbaca."),
    part(readOpenReports, "Laporan belum terbaca. Itu bukan berarti tidak ada laporan."),
    part(readControlRows, "Status ditahan dan disembunyikan belum terbaca, jadi daftar ini belum tahu cause mana yang sedang ditahan."),
    // What the table holds: the cron and the money pages keep it up to date, and this page does not wait for Horizon.
    part(() => loadFeeLedger({ stored: true }), "Donasi orang asli belum terbaca, jadi jumlah dan grafiknya menunggu."),
  ]);
  chains.forEach((chain, i) => { if (chain?.unread) problems.push(`${chain.unread} cause di kontrak ${deployments[i].key} tidak bisa dibaca dan tidak ada di daftar ini.`); });
  const now = controls && causeControlsNow(controls), actors = new Set(controls?.map(row => row.actorId.toLowerCase()));
  const causes = chains.flatMap(chain => chain?.causes ?? []).map(({ creator, ...cause }): AdminCause => {
    const key = controlKey(cause.contractId, cause.campaignId), { username = null, userId = null, segment = null } = accounts?.person(creator) ?? {};
    return { ...cause, photo: covers?.get(key) ?? null, organizer: { wallet: creator, username, userId, segment }, reports: reports && reportsOf({ creator, ...cause }, reports),
      control: now && (now.get(key) ?? { held: null, hidden: null }) };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const desk = ledger && accounts && deskOf({ ledger, accounts, causes: new Map(), now: new Date() }, ledger, accounts);
  // A hold stands whatever Stellar answers, so one that is not on the list is named above it.
  const holds = now && [...now.values()].flatMap(({ held }) => held ?? []), lost = holds?.filter(hold => !causes.some(cause => cause.contractId === hold.contractId && cause.campaignId === hold.campaignId)) ?? [];
  if (lost.length) problems.push(`Masih ditahan, walau cause-nya belum terbaca: ${lost.map(hold => `${addressOf(hold)} (${hold.reason})`).join(", ")}.`);
  return { causes: chains.some(Boolean) ? causes : null, partial: chains.some(chain => !chain || chain.unread > 0), held: holds && holds.length, problems, now: new Date(),
    reports: reports && { open: reports.length, review: reports.filter(report => report.status === "under_review").length },
    gifts: desk && { byCause: giftsByCause(desk), since: desk.rows.gas[0]?.day ?? null, readAt: desk.readAt },
    log: controls && controls.slice(-LOG_ROWS).reverse(),
    admins: new Map(accounts?.users.flatMap(({ id, wallet }) => actors.has(id.toLowerCase()) && wallet?.username ? [[id.toLowerCase(), wallet.username] as const] : [])) };
}
