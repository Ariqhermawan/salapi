import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { loadGasFeeData } from "@/lib/server/adminGasFee";
import { readLandingStats } from "@/lib/server/landingStats";
import { readUsdcGrantHealth } from "@/lib/server/usdcGrants";
import { sendTelegram } from "@/lib/server/telegram";
import { accountSegment, markTeam, parseAdminIds } from "@/lib/admin-users";
import { formatDigest, type DigestStats } from "@/lib/ops-messages";

// The daily digest (Catatu's digest guide, adapted): one Telegram message at 08.00 WIB with the last 24 hours, read
// once by .github/workflows/daily-digest.yml through /api/cron/daily-digest. Each part is read on its own; a part that
// fails is "belum tersedia" in the message, never 0, and never fails the rest. The figures are stored with the message.

const WINDOW_HOURS = 24;
const HOUR_MS = 3_600_000;
const ERROR_RETENTION_DAYS = 90;
const ROWS = 1000;
/** A second run inside this window sends nothing (the cron secret already gates the route; this bounds a repeat). */
const COOLDOWN_MS = HOUR_MS;
const UNITS = /^\d{1,30}$/;

const settle = <T>(read: () => Promise<T>): Promise<T | null> => read().then(value => value, () => null);

async function signups(since: number): Promise<DigestStats["signups"]> {
  const { users } = await loadAdminDirectory();
  const team = new Set([...parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS), ...parseAdminIds(process.env.SALAPI_TEAM_USER_IDS)]);
  const marked = markTeam(users, team);
  const recent = (iso: string | null | undefined, from: number) => Boolean(iso) && Date.parse(iso!) >= from;
  const real = marked.filter(user => accountSegment(user) === "real");
  return {
    real: real.filter(user => recent(user.created_at, since)).length,
    team: marked.filter(user => accountSegment(user) === "team" && recent(user.created_at, since)).length,
    totalReal: real.length,
    signedIn48h: real.filter(user => recent(user.last_sign_in_at, since - WINDOW_HOURS * HOUR_MS)).length,
  };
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
  const { data, error } = await createSupabaseAdmin().from("app_error_logs").select("message, user_id, user_agent")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(ROWS);
  if (error || !data) return null;
  const byMessage = new Map<string, number>();
  for (const row of data) byMessage.set(String(row.message), (byMessage.get(String(row.message)) ?? 0) + 1);
  const [top, topCount] = [...byMessage.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return { total: data.length, identities: new Set(data.map(row => row.user_id ?? row.user_agent ?? "?")).size, top, topCount };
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

async function reports(since: string): Promise<DigestStats["reports"]> {
  const db = createSupabaseAdmin();
  const [received, open] = await Promise.all([
    db.from("cause_reports").select("id", { count: "exact", head: true }).gte("created_at", since),
    db.from("cause_reports").select("id", { count: "exact", head: true }).in("status", ["received", "under_review"]),
  ]);
  if (received.error || open.error || received.count === null || open.count === null) return null;
  return { received: received.count, open: open.count };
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
  const [users, landing, gasPart, health, errorPart, feedbackPart, reportPart] = await Promise.all([
    settle(() => signups(sinceMs)), settle(() => readLandingStats()), settle(() => gas(sinceMs)),
    settle(() => readUsdcGrantHealth()), settle(() => errors(since)), settle(() => feedback(since)), settle(() => reports(since)),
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
    gas: gasPart,
    grants: health?.grants.ok ? { paid24h: health.grants.paid24h, open: health.grants.open, failed: health.grants.failed } : null,
    treasury: !treasury ? null : !treasury.configured ? "not configured" : treasury.ok ? "readable" : "unreadable",
    errors: errorPart,
    feedback: feedbackPart,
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
