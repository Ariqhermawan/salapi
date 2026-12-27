import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { teamIds } from "@/lib/server/accountSegments";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { heldNearRefunds } from "@/lib/server/adminCauses";
import { loadGasFeeData } from "@/lib/server/adminGasFee";
import { readLandingStats } from "@/lib/server/landingStats";
import { readUsdcGrantHealth } from "@/lib/server/usdcGrants";
import { sendTelegram } from "@/lib/server/telegram";
import { readCauseV2Campaign } from "@/lib/server/causeCampaignV2";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { nowSeconds, readCauseV5Reports } from "@/lib/server/causeV5Views";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { causeDeployment, causeDeploymentByContract } from "@/lib/server/causeDeployments";
import { countOpenFeedback } from "@/lib/server/adminFeedback";
import { countVerifications } from "@/lib/server/adminIdentity";
import { rampAttention } from "@/lib/server/adminRamp";
import { accountSegment, isCounted, markTeam, onlyCounted, type AdminAuthUser } from "@/lib/admin-users";
import { causeReportCampaignId, causeReportDeployment, isCauseV2ReportId } from "@/lib/cause-reports";
import { causeV2ReportHoldDays, REPORT_HOLD_SECONDS } from "@/lib/cause-v2-manage";
import { proofBlock, takesProofs } from "@/lib/cause-v5-view-model";
import { formatDigest, type DigestStats, type HeldPayout } from "@/lib/ops-messages";

// The daily digest (Catatu's digest guide, adapted): one Telegram message at 08.00 WIB with what happened since the one
// before it, read once by Vercel Cron (web/vercel.json) through /api/cron/daily-digest. Each part is read on its own; a
// part that fails is "belum tersedia" in the message, never 0, and never fails the rest. The figures are stored with the message.

/** The first digest's window; every later one starts where the one before it stopped. */
const WINDOW_HOURS = 24;
/** The most `monitoring_digests.window_hours` takes. */
const MAX_WINDOW_HOURS = 168;
/** A server stamps a payment just before its row is saved, so a digest stops a minute before it runs and the next one starts
 *  right there. */
const SETTLE_MS = 60_000;
const HOUR_MS = 3_600_000;
const ERROR_RETENTION_DAYS = 90;
const ROWS = 1000;
/** A second run inside this window sends nothing (the cron secret already gates the route; this bounds a repeat). */
const COOLDOWN_MS = HOUR_MS;
const UNITS = /^\d{1,30}$/;
const DONATION_TABLES = ["cause_campaign_v1_operations", "cause_campaign_v2_operations"] as const;

/** What one digest counts: from `since` up to, and without, `until`. */
type Window = { since: string; until: string };
const within = ({ since, until }: Window, iso: string | null | undefined) =>
  Boolean(iso) && Date.parse(iso!) >= Date.parse(since) && Date.parse(iso!) < Date.parse(until);

const settle = <T>(read: () => Promise<T>): Promise<T | null> => read().then(value => value, () => null);

/** Every auth account, team marked, read once for the sign-ups and the donation split. */
async function accounts(): Promise<AdminAuthUser[]> {
  return markTeam((await loadAdminDirectory({ wallets: false })).users, teamIds());
}

async function signups(window: Window, directory: Promise<AdminAuthUser[]>): Promise<DigestStats["signups"]> {
  const marked = await directory, twoDaysAgo = Date.parse(window.until) - 2 * WINDOW_HOURS * HOUR_MS;
  const counted = onlyCounted(marked, accountSegment), [real, team] = ["real", "team"].map(segment => counted.filter(user => accountSegment(user) === segment));
  return {
    real: real.filter(user => within(window, user.created_at)).length,
    team: team.filter(user => within(window, user.created_at)).length,
    totalReal: real.length,
    totalTeam: team.length,
    signedIn48h: counted.filter(user => Date.parse(user.last_sign_in_at ?? "") >= twoDaysAgo).length,
  };
}

/** Confirmed Cause gifts in the window, from the donate records Salapi's Confirm writes (v1 table: v1; v2 table: v2
 *  to v5), dated by `updated_at`: when Salapi recorded the gift as confirmed, which nothing changes after that.
 *  `confirmed_at` is Stellar's own time on a Cause v5 gift, so one recorded late would fall in a window that was already
 *  counted. The asset comes from the pinned deployment of each row's contract. A row without one, or without a whole amount,
 *  is told apart in `unread`: failing the figure for it would keep every later digest from telling the others. */
async function donations({ since, until }: Window, directory: Promise<AdminAuthUser[]>): Promise<DigestStats["donations"]> {
  const db = createSupabaseAdmin();
  const rows = (await Promise.all(DONATION_TABLES.map(table => everyRow((from, to) => db.from(table).select("owner_id, contract_id, amount_stroops")
    .eq("action", "donate").eq("status", "confirmed").gte("updated_at", since).lt("updated_at", until).order("operation_id").range(from, to))))).flat();
  const users = await directory.catch(() => null);
  const segments = users && new Map(users.map(user => [user.id, accountSegment(user)]));
  let usdc = 0n, xlm = 0n, unread = 0, other = 0;
  const owners: string[] = [];
  for (const row of rows as Record<"owner_id" | "contract_id" | "amount_stroops", unknown>[]) {
    const asset = causeDeploymentByContract(row.contract_id)?.asset;
    if (!asset || typeof row.amount_stroops !== "string" || !UNITS.test(row.amount_stroops)) { unread++; continue; }
    // Nobody can be told apart: everybody is in the figure, and the message says so.
    if (segments && !isCounted(segments.get(String(row.owner_id)))) { other++; continue; }
    if (asset === "USDC") usdc += BigInt(row.amount_stroops); else xlm += BigInt(row.amount_stroops);
    owners.push(String(row.owner_id));
  }
  const real = owners.filter(owner => segments?.get(owner) === "real").length;
  return { count: owners.length, donors: new Set(owners).size, usdcUnits: usdc.toString(), xlmStroops: xlm.toString(), unread,
    split: segments && { real, team: owners.length - real, other } };
}

/** USDC grants recorded as paid in the window. `updated_at` for the same reason: `submitted_at` is when the payment was
 *  sent, and a paid row never changes again. */
async function grantsPaid({ since, until }: Window): Promise<number> {
  const { count, error } = await createSupabaseAdmin().from("usdc_grants").select("user_id", { count: "exact", head: true })
    .eq("status", "paid").gte("updated_at", since).lt("updated_at", until);
  if (error || typeof count !== "number") throw new Error("Paid grants unreadable.");
  return count;
}

async function gas(window: Window): Promise<DigestStats["gas"]> {
  const data = await loadGasFeeData();
  if (data.mode === "off") return "off";
  if (data.account === "missing") return "missing";
  if (!data.account || !data.history) return null;
  const paid = data.history.filter(tx => within(window, tx.at));
  return {
    availableStroops: data.account.availableStroops.toString(),
    paidStroops: paid.reduce((sum, tx) => sum + tx.feeStroops, 0n).toString(),
    paidTx: paid.length,
    unlanded: data.unlanded,
  };
}

async function errors({ since, until }: Window): Promise<DigestStats["errors"]> {
  // Pages and money actions ("[server]", lib/action-errors.ts) are read apart, so many of one never crowd out the other.
  const rows = () => createSupabaseAdmin().from("app_error_logs").select("message, user_id, user_agent").gte("created_at", since).lt("created_at", until);
  const [pages, actions] = await Promise.all([rows().not("message", "like", "[server] %"), rows().like("message", "[server] %")]
    .map(query => query.order("created_at", { ascending: false }).limit(ROWS)));
  if (pages.error || actions.error || !pages.data || !actions.data) return null;
  const data = [...pages.data, ...actions.data];
  const figures = (logged: typeof data) => {
    const byMessage = new Map<string, number>();
    for (const row of logged) byMessage.set(String(row.message), (byMessage.get(String(row.message)) ?? 0) + 1);
    const [top, topCount] = [...byMessage.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return { total: logged.length, top, topCount };
  };
  return { ...figures(data), identities: new Set(data.map(row => row.user_id ?? row.user_agent ?? "?")).size, money: figures(actions.data) };
}

async function feedback({ since, until }: Window): Promise<DigestStats["feedback"]> {
  const { data, error } = await createSupabaseAdmin().from("app_feedback").select("kind, category").gte("created_at", since).lt("created_at", until).limit(ROWS);
  if (error || !data) return null;
  const byKind: Record<string, number> = {};
  for (const row of data) {
    const key = row.kind === "app_feedback" ? String(row.category) : String(row.kind);
    byKind[key] = (byKind[key] ?? 0) + 1;
  }
  return { total: data.length, byKind };
}

/** A reported cause with a payout or a separate organizer fee to claim; null when it has none. */
async function heldPayout(causeId: string): Promise<HeldPayout | null> {
  try {
    const { campaign, now } = await readCauseV2Campaign(causeDeployment(causeReportDeployment(causeId)), causeReportCampaignId(causeId));
    const days = causeV2ReportHoldDays(campaign, now);
    return days === null ? null : { causeId, days };
  } catch { return { causeId, days: null }; }
}

/** A reported Cause v5 cause: its open reports hold the proof, so the fee and tips, and a review also stops withdrawals. Whether a
 *  proof waits for the report, can be posted again or has nothing to unlock is the server's own answer (proofBlock), asked for the
 *  report alone. Null when a report holds nothing: the cause was stopped or closed, no open report is about it, or no fee or tip
 *  waits for a proof and no review stops a withdrawal. */
async function heldProof(causeId: string): Promise<HeldPayout | null> {
  try {
    const read = await readCauseV5(BigInt(causeReportCampaignId(causeId)!));
    const reports = read && await readCauseV5Reports(read.campaign);
    if (!reports) return { causeId, days: null };
    if (reports.oldest === null || !takesProofs(read.campaign)) return null;
    const now = nowSeconds(), block = proofBlock(read.campaign, { rows: [], passkey: false, reports, nowSeconds: now });
    const days = block === "open_report" ? Number((reports.oldest + REPORT_HOLD_SECONDS - now) / 86_400n) : block === null ? -1 : "none";
    if (days === "none" && !reports.underReview) return null;
    return { causeId, days, stopped: reports.underReview, claimable: read.campaign.incomeClaimable > 0n };
  } catch { return { causeId, days: null }; }
}

/** ponytail: one Stellar read per reported cause, all at once; batch them once dozens are open. */
async function heldPayouts(): Promise<HeldPayout[]> {
  const { data, error } = await createSupabaseAdmin().from("cause_reports").select("cause_id").in("status", ["received", "under_review"]).limit(ROWS);
  if (error || !data || data.length >= ROWS) throw new Error("Open reports unreadable.");
  const causes = [...new Set(data.map(row => String(row.cause_id)))];
  return (await Promise.all(causes.map(id => causeReportDeployment(id) === "v5" ? heldProof(id) : isCauseV2ReportId(id) ? heldPayout(id) : null)))
    .filter(held => held !== null);
}

async function reports({ since, until }: Window): Promise<DigestStats["reports"]> {
  const db = createSupabaseAdmin();
  const [received, open, held] = await Promise.all([
    db.from("cause_reports").select("id", { count: "exact", head: true }).gte("created_at", since).lt("created_at", until),
    db.from("cause_reports").select("id", { count: "exact", head: true }).in("status", ["received", "under_review"]),
    settle(heldPayouts),
  ]);
  if (received.error || open.error || received.count === null || open.count === null) return null;
  return { received: received.count, open: open.count, held };
}

/** The last three digests, the newest first. `received`: Telegram took it. */
async function earlierDigests(): Promise<{ at: number; received: boolean; units: string | null }[]> {
  const { data, error } = await createSupabaseAdmin().from("monitoring_digests").select("created_at, telegram_ok, stats")
    .order("created_at", { ascending: false }).limit(3);
  if (error || !data) throw new Error("Digest history unreadable.");
  return data.map(row => {
    const units = (row.stats as { volume?: { totalUnits?: unknown } } | null)?.volume?.totalUnits;
    return { at: Date.parse(String(row.created_at)), received: row.telegram_ok === true, units: typeof units === "string" && UNITS.test(units) ? units : null };
  });
}

/** When the last digest that told the team its payments ran, however many failed since: Telegram took it and it could read
 *  them. `->>`, because an unread figure is saved as a JSON null, which `->` would call a value. */
async function lastTold(): Promise<number | null> {
  const { data, error } = await createSupabaseAdmin().from("monitoring_digests").select("created_at")
    .eq("telegram_ok", true).not("stats->>donations", "is", null).order("created_at", { ascending: false }).limit(1);
  if (error || !data) throw new Error("Digest history unreadable.");
  return data.length ? Date.parse(String(data[0].created_at)) : null;
}

export type DigestRun = { ok: true; sent: boolean; telegram: "sent" | "failed" | "not configured" | "skipped"; recent?: true; stats?: DigestStats };

export async function runDailyDigest(now = new Date()): Promise<DigestRun> {
  const [earlier, told] = await Promise.all([earlierDigests(), lastTold()]);
  if (earlier[0] && now.getTime() - earlier[0].at < COOLDOWN_MS) return { ok: true, sent: false, telegram: "skipped", recent: true };
  // A digest starts where the last one that told the team its payments stopped, so a late run or one by hand neither skips nor
  // repeats a payment, and any number that never arrived or could not read them leave them to the next.
  const untilMs = now.getTime() - SETTLE_MS, sinceMs = told !== null ? told - SETTLE_MS : untilMs - WINDOW_HOURS * HOUR_MS;
  const window: Window = { since: new Date(sinceMs).toISOString(), until: new Date(untilMs).toISOString() };
  const windowHours = Math.round((untilMs - sinceMs) / HOUR_MS);
  const directory = accounts();
  const [users, payments, landing, gasPart, health, errorPart, feedbackPart, openFeedback, reportPart, verifications, ramp, holds] = await Promise.all([
    // Gifts and grants are read together or not at all: the next digest then counts both again, never one of them twice.
    settle(() => signups(window, directory)), settle(() => Promise.all([donations(window, directory), grantsPaid(window)])),
    settle(() => readLandingStats()), settle(() => gas(window)), settle(() => readUsdcGrantHealth()), settle(() => errors(window)),
    settle(() => feedback(window)), settle(() => countOpenFeedback()), settle(() => reports(window)), settle(() => countVerifications(window)),
    settle(() => rampAttention(window)), settle(() => heldNearRefunds(now)),
  ]);
  // The landing's own rule: donations, Sends and vault contributions, each read in full, or no total at all.
  const parts = [landing?.raisedUsdcUnits, landing?.sentUsdcUnits, landing?.vaultUsdcUnits];
  const total = parts.every(part => typeof part === "string" && UNITS.test(part))
    ? parts.reduce((sum, part) => sum + BigInt(part as string), 0n).toString() : null;
  const treasury = health?.treasury;
  const stats: DigestStats = {
    windowHours,
    signups: users,
    volume: total === null ? null : { totalUnits: total, previousUnits: earlier.find(digest => digest.received)?.units ?? null },
    causes: landing?.causes ?? null,
    donors: landing?.donors ?? null,
    donations: payments?.[0] ?? null,
    gas: gasPart,
    grantsPaid: payments?.[1] ?? null,
    grants: health?.grants.ok ? { open: health.grants.open, failed: health.grants.failed } : null,
    treasury: !treasury ? null : !treasury.configured ? "not configured" : treasury.ok ? "readable" : "unreadable",
    errors: errorPart,
    feedback: feedbackPart,
    openFeedback,
    reports: reportPart,
    verifications,
    ramp,
    holds,
  };
  const message = formatDigest(stats, now);
  const result = await sendTelegram(message);
  const db = createSupabaseAdmin();
  // `created_at` is this run's own time, not the moment it is saved: the next digest starts from it.
  const saved = await db.from("monitoring_digests").insert({ created_at: now.toISOString(),
    window_hours: Math.min(windowHours, MAX_WINDOW_HOURS), stats, message, telegram_ok: result.ok });
  if (saved.error) console.error("[daily-digest] not saved, so the next digest counts this window again");
  // Retention: error rows older than 90 days go (the digest is the one daily job that reads them).
  await db.from("app_error_logs").delete().lt("created_at", new Date(now.getTime() - ERROR_RETENTION_DAYS * 24 * HOUR_MS).toISOString());
  return { ok: true, sent: result.ok, telegram: !result.configured ? "not configured" : result.ok ? "sent" : "failed", stats };
}
