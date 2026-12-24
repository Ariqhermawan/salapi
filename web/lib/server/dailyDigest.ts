import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { loadGasFeeData } from "@/lib/server/adminGasFee";
import { readLandingStats } from "@/lib/server/landingStats";
import { readUsdcGrantHealth } from "@/lib/server/usdcGrants";
import { sendTelegram } from "@/lib/server/telegram";
import { readCauseV2Campaign } from "@/lib/server/causeCampaignV2";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { nowSeconds, readCauseV5Reports } from "@/lib/server/causeV5Views";
import { causeDeployment, causeDeploymentByContract } from "@/lib/server/causeDeployments";
import { countOpenFeedback } from "@/lib/server/adminFeedback";
import { accountSegment, markTeam, parseAdminIds, type AdminAuthUser } from "@/lib/admin-users";
import { causeReportCampaignId, causeReportDeployment, isCauseV2ReportId } from "@/lib/cause-reports";
import { causeV2ReportHoldDays, REPORT_HOLD_SECONDS } from "@/lib/cause-v2-manage";
import { proofBlock, takesProofs } from "@/lib/cause-v5-view-model";
import { formatDigest, type DigestStats, type HeldPayout } from "@/lib/ops-messages";

// The daily digest (Catatu's digest guide, adapted): one Telegram message at 08.00 WIB with the last 24 hours, read
// once by Vercel Cron (web/vercel.json) through /api/cron/daily-digest. Each part is read on its own; a part that
// fails is "belum tersedia" in the message, never 0, and never fails the rest. The figures are stored with the message.

const WINDOW_HOURS = 24;
const HOUR_MS = 3_600_000;
const ERROR_RETENTION_DAYS = 90;
const ROWS = 1000;
/** A second run inside this window sends nothing (the cron secret already gates the route; this bounds a repeat). */
const COOLDOWN_MS = HOUR_MS;
const UNITS = /^\d{1,30}$/;
const DONATION_TABLES = ["cause_campaign_v1_operations", "cause_campaign_v2_operations"] as const;

const settle = <T>(read: () => Promise<T>): Promise<T | null> => read().then(value => value, () => null);

/** Every auth account, team marked, read once for the sign-ups and the donation split. */
async function accounts(): Promise<AdminAuthUser[]> {
  const { users } = await loadAdminDirectory();
  const team = new Set([...parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS), ...parseAdminIds(process.env.SALAPI_TEAM_USER_IDS)]);
  return markTeam(users, team);
}

async function signups(since: number, directory: Promise<AdminAuthUser[]>): Promise<DigestStats["signups"]> {
  const marked = await directory;
  const recent = (iso: string | null | undefined, from: number) => Boolean(iso) && Date.parse(iso!) >= from;
  const real = marked.filter(user => accountSegment(user) === "real");
  return {
    real: real.filter(user => recent(user.created_at, since)).length,
    team: marked.filter(user => accountSegment(user) === "team" && recent(user.created_at, since)).length,
    totalReal: real.length,
    signedIn48h: real.filter(user => recent(user.last_sign_in_at, since - WINDOW_HOURS * HOUR_MS)).length,
  };
}

/** Confirmed Cause gifts in the window, from the donate records Salapi's Confirm writes (v1 table: v1; v2 table: v2
 *  to v5), dated by confirmation. The asset comes from the pinned deployment of each row's contract; a row that cannot be
 *  read, or a full page, fails the whole figure rather than undercount it. */
async function donations(since: string, directory: Promise<AdminAuthUser[]>): Promise<DigestStats["donations"]> {
  const db = createSupabaseAdmin();
  const tables = await Promise.all(DONATION_TABLES.map(table => db.from(table).select("owner_id, contract_id, amount_stroops")
    .eq("action", "donate").eq("status", "confirmed").gte("confirmed_at", since).limit(ROWS)));
  let usdc = 0n, xlm = 0n;
  const owners: string[] = [];
  for (const { data, error } of tables) {
    if (error || !data || data.length >= ROWS) throw new Error("Donations unreadable.");
    for (const row of data) {
      const asset = causeDeploymentByContract(row.contract_id)?.asset;
      if (!asset || typeof row.amount_stroops !== "string" || !UNITS.test(row.amount_stroops)) throw new Error("Donation row unreadable.");
      if (asset === "USDC") usdc += BigInt(row.amount_stroops); else xlm += BigInt(row.amount_stroops);
      owners.push(String(row.owner_id));
    }
  }
  const users = await directory.catch(() => null);
  const segments = users && new Map(users.map(user => [user.id, accountSegment(user)]));
  const of = (segment: string) => owners.filter(owner => segments?.get(owner) === segment).length;
  const real = of("real"), team = of("team");
  return { count: owners.length, donors: new Set(owners).size, usdcUnits: usdc.toString(), xlmStroops: xlm.toString(),
    split: segments ? { real, team, other: owners.length - real - team } : null };
}

async function gas(since: number): Promise<DigestStats["gas"]> {
  const data = await loadGasFeeData(0);
  if (data.mode === "off") return "off";
  if (data.account === "missing") return "missing";
  if (!data.account || !data.history) return null;
  const paid = data.history.txs.filter(tx => Date.parse(tx.at) >= since);
  return {
    availableStroops: data.account.availableStroops.toString(),
    paidStroops: paid.reduce((sum, tx) => sum + tx.feeStroops, 0n).toString(),
    paidTx: paid.length,
    unlanded: data.unlanded,
  };
}

async function errors(since: string): Promise<DigestStats["errors"]> {
  // Pages and money actions ("[server]", lib/action-errors.ts) are read apart, so many of one never crowd out the other.
  const rows = () => createSupabaseAdmin().from("app_error_logs").select("message, user_id, user_agent").gte("created_at", since);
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

async function feedback(since: string): Promise<DigestStats["feedback"]> {
  const { data, error } = await createSupabaseAdmin().from("app_feedback").select("kind, category").gte("created_at", since).limit(ROWS);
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

async function reports(since: string): Promise<DigestStats["reports"]> {
  const db = createSupabaseAdmin();
  const [received, open, held] = await Promise.all([
    db.from("cause_reports").select("id", { count: "exact", head: true }).gte("created_at", since),
    db.from("cause_reports").select("id", { count: "exact", head: true }).in("status", ["received", "under_review"]),
    settle(heldPayouts),
  ]);
  if (received.error || open.error || received.count === null || open.count === null) return null;
  return { received: received.count, open: open.count, held };
}

async function previousVolume(): Promise<{ at: number; units: string | null } | null> {
  const { data, error } = await createSupabaseAdmin().from("monitoring_digests").select("created_at, stats")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("Digest history unreadable.");
  if (!data) return null;
  const units = (data.stats as { volume?: { totalUnits?: unknown } } | null)?.volume?.totalUnits;
  return { at: Date.parse(String(data.created_at)), units: typeof units === "string" && UNITS.test(units) ? units : null };
}

export type DigestRun = { ok: true; sent: boolean; telegram: "sent" | "failed" | "not configured" | "skipped"; recent?: true; stats?: DigestStats };

export async function runDailyDigest(now = new Date()): Promise<DigestRun> {
  const last = await previousVolume();
  if (last && now.getTime() - last.at < COOLDOWN_MS) return { ok: true, sent: false, telegram: "skipped", recent: true };
  const sinceMs = now.getTime() - WINDOW_HOURS * HOUR_MS, since = new Date(sinceMs).toISOString();
  const directory = accounts();
  const [users, gifts, landing, gasPart, health, errorPart, feedbackPart, openFeedback, reportPart] = await Promise.all([
    settle(() => signups(sinceMs, directory)), settle(() => donations(since, directory)), settle(() => readLandingStats()), settle(() => gas(sinceMs)),
    settle(() => readUsdcGrantHealth()), settle(() => errors(since)), settle(() => feedback(since)), settle(() => countOpenFeedback()), settle(() => reports(since)),
  ]);
  // The landing's own rule: donations, Sends and vault contributions, each read in full, or no total at all.
  const parts = [landing?.raisedUsdcUnits, landing?.sentUsdcUnits, landing?.vaultUsdcUnits];
  const total = parts.every(part => typeof part === "string" && UNITS.test(part))
    ? parts.reduce((sum, part) => sum + BigInt(part as string), 0n).toString() : null;
  const treasury = health?.treasury;
  const stats: DigestStats = {
    windowHours: WINDOW_HOURS,
    signups: users,
    volume: total === null ? null : { totalUnits: total, previousUnits: last?.units ?? null },
    causes: landing?.causes ?? null,
    donors: landing?.donors ?? null,
    donations: gifts,
    gas: gasPart,
    grants: health?.grants.ok ? { paid24h: health.grants.paid24h, open: health.grants.open, failed: health.grants.failed } : null,
    treasury: !treasury ? null : !treasury.configured ? "not configured" : treasury.ok ? "readable" : "unreadable",
    errors: errorPart,
    feedback: feedbackPart,
    openFeedback,
    reports: reportPart,
  };
  const message = formatDigest(stats, now);
  const result = await sendTelegram(message);
  const db = createSupabaseAdmin();
  await db.from("monitoring_digests").insert({ window_hours: WINDOW_HOURS, stats, message, telegram_ok: result.ok });
  // Retention: error rows older than 90 days go (the digest is the one daily job that reads them).
  await db.from("app_error_logs").delete().lt("created_at", new Date(now.getTime() - ERROR_RETENTION_DAYS * 24 * HOUR_MS).toISOString());
  return { ok: true, sent: result.ok, telegram: !result.configured ? "not configured" : result.ok ? "sent" : "failed", stats };
}
