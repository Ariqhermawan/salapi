import "server-only";
import { accountSegment, isCounted, markTeam } from "@/lib/admin-users";
import {
  CHECK_STATUSES, SETUP_STAGES, bestChecks, type AccountIdentity, type CheckStatus, type DirectoryIdentity, type IdentityCheck, type SetupStage,
} from "@/lib/admin-identity";
import type { AccountName, VerificationsData } from "@/lib/admin-verifications-view";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { diditEnvironment, readDiditWebhookSecret } from "@/lib/server/didit";
import { START_CHECK, diditKycReady } from "@/lib/server/diditKyc";
import { passkeyWalletAllowed } from "@/lib/server/passkeyWallet";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

// Identity checks (didit_kyc_sessions) and wallet custody (wallets.custody, passkey_wallet_setups) for the admin panel and
// the daily digest. Read-only, service role; the admin route checks the admin gate before calling anything here. Only
// Salapi's own rows are read: Didit is never asked, and session_url (the link that opens a person's check) is never selected.

const CHECKS = "didit_kyc_sessions";
const COLUMNS = "owner_id, applicant_type, status, didit_status, environment, session_id, approved_at, last_event_at, created_at, updated_at";
const DAY_MS = 86_400_000;
const AWAITING_USER = "Awaiting User";
/** How far back refused checks are counted. */
const REFUSED_DAYS = 7;
const timeout = () => AbortSignal.timeout(5_000);
const text = (value: unknown) => typeof value === "string" && value ? value : null;
const orNull = <T>(read: () => Promise<T>): Promise<T | null> => read().then(value => value, () => null);

/** The checks of the mode the app runs in: the other mode's never count (rows from before it was recorded were Sandbox). */
const inMode = () => diditEnvironment() === "live" ? "environment.eq.live" : "environment.is.null,environment.eq.sandbox";

/** As in the app, a status it does not know reads as under review, never as a pass. */
const toStatus = (value: unknown): CheckStatus => CHECK_STATUSES.find(known => known === value) ?? "pending";

function toCheck(row: Record<string, unknown>, now: number): IdentityCheck {
  const status = toStatus(row.status), diditStatus = text(row.didit_status);
  // When the status began; `updated_at` also moves when the app only looks again. A check with no answer yet has no other date.
  const changedAt = text(row.last_event_at) ?? String(row.updated_at);
  return {
    ownerId: String(row.owner_id), kind: row.applicant_type === "company" ? "company" : "individual", status,
    diditStatus, mode: row.environment === "live" ? "live" : "sandbox", session: text(row.session_id)?.slice(-6) ?? null,
    startedAt: String(row.created_at), changedAt, approvedAt: text(row.approved_at),
    // "Awaiting User" waits for the company's own people: nobody at Salapi can decide it.
    waiting: status === "pending" && diditStatus !== AWAITING_USER && now - Date.parse(changedAt) > DAY_MS,
  };
}

const newestFirst = (a: IdentityCheck, b: IdentityCheck) => Date.parse(b.changedAt) - Date.parse(a.changedAt);

/** What the overview marks on every account and says about wallets; each part fails on its own. */
export async function loadDirectoryIdentity(): Promise<DirectoryIdentity> {
  const db = createSupabaseAdmin();
  const [checks, passkeys, setups] = await Promise.all([
    orNull(async () => bestChecks((await everyRow((from, to) => db.from(CHECKS).select("owner_id, status").or(inMode())
      .order("owner_id").order("wallet_address").order("applicant_type").range(from, to).abortSignal(timeout())) as { owner_id: string; status: unknown }[])
      .map(row => ({ ownerId: row.owner_id, status: toStatus(row.status) })))),
    orNull(async () => new Set((await everyRow((from, to) => db.from("wallets").select("user_id").eq("custody", "turnkey")
      .order("user_id").range(from, to).abortSignal(timeout())) as { user_id: string }[]).map(row => row.user_id.toLowerCase()))),
    orNull(async () => {
      const counts = await Promise.all(SETUP_STAGES.map(async stage => {
        const { count, error } = await db.from("passkey_wallet_setups").select("owner_id", { count: "exact", head: true }).eq("stage", stage).abortSignal(timeout());
        if (error || typeof count !== "number") throw new Error("Passkey setups unreadable.");
        return [stage, count] as const;
      }));
      return Object.fromEntries(counts) as Record<SetupStage, number>;
    }),
  ]);
  // Asked of the app's own rule about one invented account, so the panel never sees who is on the list.
  return { checks, passkeys, setups, allowlist: passkeyWalletAllowed("anyone", { ...process.env, NONCUSTODIAL_WALLET_OWNERS: "anyone" }) };
}

/** One account's checks in both modes, its wallet type and its passkey setup; each part fails on its own. */
export async function loadAccountIdentity(userId: string, now = Date.now()): Promise<AccountIdentity> {
  const db = createSupabaseAdmin();
  const rows = (read: () => PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>) => orNull(async () => {
    const { data, error } = await read();
    if (error) throw new Error("Identity data unavailable.");
    return data ?? [];
  });
  const [checks, wallet, setup] = await Promise.all([
    rows(() => db.from(CHECKS).select(COLUMNS).eq("owner_id", userId).abortSignal(timeout())),
    rows(() => db.from("wallets").select("custody").eq("user_id", userId).abortSignal(timeout())),
    rows(() => db.from("passkey_wallet_setups").select("stage, created_at, updated_at").eq("owner_id", userId).abortSignal(timeout())),
  ]);
  const row = setup?.[0];
  return {
    checks: checks && checks.map(check => toCheck(check, now)).sort(newestFirst),
    passkey: wallet && wallet[0]?.custody === "turnkey",
    setup: !setup ? undefined : row ? { stage: SETUP_STAGES.find(stage => stage === row.stage) ?? "started", startedAt: String(row.created_at), changedAt: String(row.updated_at) } : null,
  };
}

/** The settings Didit still needs, by name and never by value: each is put to the app's own readiness check with the others
 *  filled in, so what counts as missing or wrong stays that check's decision. */
export function missingDiditSettings(env: Record<string, string | undefined> = process.env): string[] {
  const live = diditEnvironment(env) === "live", prefix = live ? "DIDIT_LIVE_" : "DIDIT_";
  const workflow = "00000000-0000-4000-8000-000000000000";
  const filled: Record<string, string> = { [`${prefix}API_KEY`]: live ? "any" : "sk_test_any", [`${prefix}KYC_WORKFLOW_ID`]: workflow, [`${prefix}KYB_WORKFLOW_ID`]: workflow };
  return [
    ...Object.keys(filled).filter(name => !diditKycReady({ ...env, ...filled, [name]: env[name] })),
    ...(readDiditWebhookSecret(env) ? [] : [`${prefix}WEBHOOK_SECRET`]),
  ];
}

/** Checks Didit did not open, from the app's own error log (lib/server/actionErrors.ts names the action that failed). */
async function refusedChecks(now: number): Promise<number> {
  const { count, error } = await createSupabaseAdmin().from("app_error_logs").select("id", { count: "exact", head: true })
    .like("message", `[server] ${START_CHECK}:%`).gte("created_at", new Date(now - REFUSED_DAYS * DAY_MS).toISOString()).abortSignal(timeout());
  if (error || typeof count !== "number") throw new Error("Error log unreadable.");
  return count;
}

/** Accounts (lowercase id) with a published cause: v1 has its own drafts, v2 to v5 share one table. */
async function launchedOwners(): Promise<Set<string>> {
  const db = createSupabaseAdmin();
  const rows = (await Promise.all(["cause_campaign_v1_drafts", "cause_campaign_v2_drafts"].map(table => everyRow((from, to) =>
    db.from(table).select("owner_id").eq("status", "published").order("draft_id").range(from, to).abortSignal(timeout()))))).flat();
  return new Set((rows as { owner_id: string }[]).map(row => row.owner_id.toLowerCase()));
}

async function usernames(owners: readonly string[]): Promise<Map<string, string>> {
  const chunks = Array.from({ length: Math.ceil(owners.length / 100) }, (_, i) => owners.slice(i * 100, i * 100 + 100));
  const found = await Promise.all(chunks.map(ids => createSupabaseAdmin().from("wallets").select("user_id, username").in("user_id", ids)
    .abortSignal(timeout()).then(({ data }) => data ?? [], () => [])));
  return new Map(found.flat().flatMap(row => text(row.username) ? [[String(row.user_id), String(row.username)] as const] : []));
}

/** The Verifikasi section: every check in both modes, who it belongs to, and whether Didit itself is well. */
export async function loadVerifications(teamIds: ReadonlySet<string>, now = Date.now()): Promise<VerificationsData> {
  const db = createSupabaseAdmin(), mode = diditEnvironment(), missing = missingDiditSettings();
  const [checks, users, refused, launched] = await Promise.all([
    orNull(async () => (await everyRow((from, to) => db.from(CHECKS).select(COLUMNS).order("owner_id")
      .order("wallet_address").order("applicant_type").range(from, to).abortSignal(timeout())) as Record<string, unknown>[]).map(row => toCheck(row, now)).sort(newestFirst)),
    orNull(async () => markTeam((await loadAdminDirectory({ wallets: false })).users, teamIds)),
    orNull(() => refusedChecks(now)),
    orNull(launchedOwners),
  ]);
  const owners = new Set((checks ?? []).map(check => check.ownerId));
  const handles = await usernames([...owners]);
  const accounts = new Map((users ?? []).map(user => [user.id, user]));
  const best = checks && bestChecks(checks.filter(check => check.mode === mode));
  const organizers = users && launched ? users.filter(user => isCounted(accountSegment(user)) && launched.has(user.id.toLowerCase())) : null;
  return {
    mode, connected: diditKycReady(), missing, checks, refused, accounts: users !== null,
    names: new Map([...owners].map((id): [string, AccountName] => {
      const user = accounts.get(id);
      return [id, { username: handles.get(id) ?? null, email: user?.email ?? null, segment: user ? accountSegment(user) : null }];
    })),
    organizers: organizers && best ? { launched: organizers.length, verified: organizers.filter(user => best.get(user.id.toLowerCase()) === "approved").length } : null,
  };
}

/** For the daily digest: what was decided in the window, and what still waits. Dated by `last_event_at`, when the
 *  status began: `updated_at` moves each time the app looks again, so one pass would be news every day.
 *  A result Didit could only deliver after the digest of its own hour is in no digest; the Verifikasi section has it. */
export async function countVerifications({ since, until }: { since: string; until: string }): Promise<{ approved: number; retry: number; waiting: number }> {
  const rows = (status: CheckStatus) => createSupabaseAdmin().from(CHECKS).select("owner_id", { count: "exact", head: true }).or(inMode()).eq("status", status);
  const [approved, retry, waiting] = (await Promise.all([
    rows("approved").gte("last_event_at", since).lt("last_event_at", until),
    rows("retry").gte("last_event_at", since).lt("last_event_at", until),
    rows("pending").neq("didit_status", AWAITING_USER).lt("last_event_at", new Date(Date.parse(until) - DAY_MS).toISOString()),
  ])).map(({ count, error }) => {
    if (error || typeof count !== "number") throw new Error("Identity checks unreadable.");
    return count;
  });
  return { approved, retry, waiting };
}
