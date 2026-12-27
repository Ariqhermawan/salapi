// Pure admin-panel helpers (no I/O). The server loader and the HTML view both
// build on these, and scripts/admin-panel.test.mts covers them directly.
import { CHECK_STATUSES, type CheckStatus } from "./admin-identity.ts";

export type AdminSegment = "real" | "team" | "simulation" | "load_test" | "qa";
/** "counted": everyone the figures count (isCounted). */
export type AdminSegmentFilter = AdminSegment | "counted" | "all";
/** Directory order: newest signup, most recent sign-in, or most sent transactions (snapshot). */
/** "lama" = oldest signup first, reached from the Daftar column header. */
export type AdminSort = "daftar" | "masuk" | "tx" | "lama";

export interface AdminAuthUser {
  id: string;
  email?: string | null;
  created_at: string;
  last_sign_in_at?: string | null;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
  /** Set by the server from SALAPI_ADMIN_USER_IDS + SALAPI_TEAM_USER_IDS, never by users. */
  team?: boolean;
  /** Set by the server (loadAdminDirectory): the account's saved wallet, null when it has none, absent when unread. */
  wallet?: AccountWallet | null;
  /** Set by the server (markIdentity): the best identity check, and a wallet only its owner's passkey signs for. */
  check?: CheckStatus;
  passkey?: boolean;
}

export interface AccountWallet { address: string; username: string | null }
/** What the panel can say about an account (/?user=<id>); "real" takes the mark away. */
export const ACCOUNT_MARKS = ["real", "team", "qa"] as const;
export type AccountMark = (typeof ACCOUNT_MARKS)[number];

/**
 * month is a WIB calendar month ("2026-11") or "" for every month; from/to are
 * inclusive WIB signup days ("2026-11-01") or ""/absent for an open end.
 */
export interface AdminQuery { segment: AdminSegmentFilter; q: string; page: number; month: string; sort: AdminSort; from?: string; to?: string; check?: CheckFilter; baru?: NewTab; aktif?: ActiveTab; cari?: string }
/** The cards above the directory: whose sign-ups "Pengguna baru" lists, and who "Aktif dalam 48 jam" lists, with its own
 *  search. Absent = the first of each. */
export const NEW_TABS = ["hari-ini", "kemarin", "7-hari"] as const;
export type NewTab = (typeof NEW_TABS)[number];
export const ACTIVE_TABS = ["dihitung", "semua", "lain"] as const;
export type ActiveTab = (typeof ACTIVE_TABS)[number];
/** An identity check status, or accounts that never started one. */
export type CheckFilter = CheckStatus | "none";
export const CHECK_FILTERS: readonly CheckFilter[] = [...CHECK_STATUSES, "none"];
declare const COUNTED: unique symbol;
/** A row that only `onlyCounted` makes: headline figures and charts take nothing else, so a test account can't slip in. */
export type Counted<T> = T & { readonly [COUNTED]: true };
export type CountedUser = Counted<AdminAuthUser>;
export interface MonthlySignups { month: string; count: number }
export interface DailySignups { day: string; count: number }

/** "none" is a confirmed absence; "error" means the read failed and proves nothing. */
export type Lookup<T> = { status: "ok"; value: T } | { status: "none" } | { status: "error" };
/** One account in a daily snapshot: null = confirmed none (reads that failed are never stored). */
export interface AccountSnapshot { wallet: string | null; username: string | null; txSent: number }
export interface SnapshotState {
  day: string;
  capturedAt: string;
  latest: ReadonlyMap<string, AccountSnapshot>;
  /** The newest snapshot at least 7 days older than `day` and when it was taken, once history reaches that far. */
  weekAgoDay: string | null;
  weekAgoAt: string | null;
  weekAgo: ReadonlyMap<string, AccountSnapshot> | null;
}
export interface ActivationFunnel {
  registered: number;
  /** Accounts with a row in the latest snapshot (newer signups wait for the next run). */
  covered: number;
  username: number;
  transacted: number;
  regular: number;
  signedIn7: number;
  signedIn30: number;
  /** Accounts that sent a transaction (beyond their username) since weekAgoDay, or null without history. */
  transacting7: number | null;
}

export interface AdminAccountRow {
  user: AdminAuthUser;
  wallet: Lookup<string>;
  username: Lookup<string>;
  /** "later": the account has a wallet but joined after the last daily snapshot, so nothing was counted yet. */
  sentTx: Lookup<number> | { status: "later" };
  /** When the snapshot behind `sentTx` was taken; absent = read live from Horizon. */
  sentTxAt?: string;
}

export const ADMIN_PAGE_SIZE = 25;
export const SEGMENT_FILTERS: readonly AdminSegmentFilter[] = ["counted", "real", "team", "all", "simulation", "load_test", "qa"];
export const SEGMENT_LABEL: Record<AdminSegmentFilter, string> = { counted: "Asli dan tim", all: "Semua", real: "Asli", team: "Tim", simulation: "Simulasi", load_test: "Uji beban", qa: "Tes" };
/** The same in a sentence, wherever the panel says who is not counted. */
export const SEGMENT_WORDS: Record<AdminSegment, string> = { real: "orang asli", team: "akun tim", qa: "akun tes", simulation: "akun simulasi", load_test: "akun uji beban" };
/** The sort pills; "lama" is offered by the Daftar column header instead. */
export const SORTS: readonly AdminSort[] = ["daftar", "masuk", "tx"];
const SORT_KEYS: readonly string[] = [...SORTS, "lama"];

export function providerLabel(user: AdminAuthUser): string {
  const provider = user.app_metadata?.provider;
  return provider === "google" ? "Google" : provider === "email" ? "Email" : "Lainnya";
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_QUERY_LENGTH = 100;
/** The directory opens on whoever the figures above it count; test traffic is one click away. */
export const DEFAULT_SEGMENT: AdminSegmentFilter = "counted";

/**
 * Segment an account so test traffic never reads as traction, and our own accounts can be told apart.
 * - simulation: app_metadata.synthetic, set only by the service role (the
 *   closed 50-account Testnet simulation).
 * - load_test: user_metadata.is_load_test_user. Users can edit their own
 *   user_metadata, so this can only move an account OUT of "real", never in,
 *   and it means nothing on a Google account: the load test signed in by email.
 * - qa: reserved non-deliverable TLDs (.invalid, .test) can't belong to a person.
 * - team: admins and listed team accounts (server-side env, see markTeam).
 * - the mark an admin gave it in the panel comes last, so it can only take an account OUT of "real", never bring one in.
 */
export function accountSegment(user: AdminAuthUser): AdminSegment {
  return ruleSegment(user) ?? accountMark(user)?.as ?? "real";
}

/** The segment the account's own data or the server's settings decide. Null: the panel's mark decides (real without one). */
export function ruleSegment(user: AdminAuthUser): AdminSegment | null {
  if (user.app_metadata?.synthetic === true) return "simulation";
  if (user.user_metadata?.is_load_test_user === true && user.app_metadata?.provider !== "google") return "load_test";
  if (/\.(invalid|test)$/i.test(user.email ?? "")) return "qa";
  return user.team === true ? "team" : null;
}

/** The mark in app_metadata.salapi_segment (server-only metadata, written by setAccountMark): what, by whom and when. */
export function accountMark(user: AdminAuthUser): { as: "team" | "qa"; by: string; at: string } | null {
  const { as, by, at } = (user.app_metadata?.salapi_segment ?? {}) as { as?: unknown; by?: unknown; at?: unknown };
  return as === "team" || as === "qa" ? { as, by: String(by), at: String(at) } : null;
}

/** Who every figure and chart of Salapi counts: people, and the team with its admins (the owner's decision, 28 December 2026:
 *  what an admin gives is in the history, so a total without it does not add up). Tests, simulations, wallets without an
 *  account and Salapi's own wallets never count. The one place that decides it. */
export const isCounted = (segment: string | null | undefined): boolean => segment === "real" || segment === "team";

/** What a mark changes, wherever one is given. */
export const MARK_MEANS = "Orang asli dan akun tim ikut dihitung di semua angka dan grafik, juga di jumlah pendaftar di halaman depan salapi.app. Akun tes tidak. Riwayatnya tetap ada.";

/** Whether an account is in the directory's tab. */
export const inSegment = (user: AdminAuthUser, filter: AdminSegmentFilter): boolean => {
  const segment = accountSegment(user);
  return filter === "all" || (filter === "counted" ? isCounted(segment) : segment === filter);
};

/** The rows that count, by the segment `segmentOf` gives each. */
export function onlyCounted<T>(rows: readonly T[], segmentOf: (row: T) => string): Counted<T>[] {
  return rows.filter(row => isCounted(segmentOf(row))) as Counted<T>[];
}

/** Comma/space separated Supabase user IDs. Anything not a UUID is ignored. */
export function parseAdminIds(value: string | undefined): ReadonlySet<string> {
  return new Set((value ?? "").split(/[\s,]+/).filter(id => UUID.test(id)).map(id => id.toLowerCase()));
}

/** Flags team accounts (case-insensitive IDs); everyone else is left untouched. */
export function markTeam(users: readonly AdminAuthUser[], teamIds: ReadonlySet<string>): AdminAuthUser[] {
  return users.map(user => teamIds.has(user.id.toLowerCase()) ? { ...user, team: true } : user);
}

/** Calendar month in WIB (UTC+7, no DST), e.g. "2026-11". */
export function wibMonth(iso: string): string {
  return new Date(Date.parse(iso) + WIB_OFFSET_MS).toISOString().slice(0, 7);
}

/** Calendar day in WIB, e.g. "2026-11-20". */
export function wibDay(iso: string): string {
  return new Date(Date.parse(iso) + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

const countBy = (keys: readonly string[]) => keys.reduce((counts, key) => counts.set(key, (counts.get(key) ?? 0) + 1), new Map<string, number>());
const signupMonth = (user: AdminAuthUser) => Number.isFinite(Date.parse(user.created_at)) ? [wibMonth(user.created_at)] : [];

/** Every month from the first signup of these accounts through `now`, oldest first. */
export function signupMonths(users: readonly AdminAuthUser[], now: Date): string[] {
  const keys = [...new Set(users.flatMap(signupMonth))].sort();
  if (!keys.length) return [];
  // A clock-skewed future signup still shows, instead of silently vanishing.
  const last = [wibMonth(now.toISOString()), keys.at(-1) ?? ""].sort().at(-1) as string;
  const months: string[] = [];
  let [year, month] = keys[0].split("-").map(Number);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    months.push(key);
    if (key >= last || months.length >= 600) return months;
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
}

/** Sign-ups per month, zero-filled, oldest first. */
export function monthlySignups(users: readonly CountedUser[], now: Date): MonthlySignups[] {
  const counts = countBy(users.flatMap(signupMonth));
  return signupMonths(users, now).map(month => ({ month, count: counts.get(month) ?? 0 }));
}

/** Sign-ups on the last `days` WIB calendar days ending today, zero-filled, oldest first. */
export function dailySignups(users: readonly CountedUser[], now: Date, days = 30): DailySignups[] {
  const today = Date.parse(`${wibDay(now.toISOString())}T00:00:00Z`);
  const counts = countBy(users.filter(user => Number.isFinite(Date.parse(user.created_at))).map(user => wibDay(user.created_at)));
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(today - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10);
    return { day, count: counts.get(day) ?? 0 };
  });
}

/**
 * Transactions this account has submitted (as source), read from its sequence
 * number: a Testnet account starts at creationLedger << 32 and every included
 * transaction it sources, successful or failed, adds 1. Incoming payments do
 * not count. Assumes no BumpSequence ops, which Salapi never builds.
 */
export function sentTransactionCount(sequence: unknown): number | null {
  if (typeof sequence !== "string" || !/^\d{1,20}$/.test(sequence)) return null;
  return Number(BigInt(sequence) & 0xffffffffn);
}

export function parseAdminQuery(params: URLSearchParams): AdminQuery {
  const segment = params.get("segment") ?? DEFAULT_SEGMENT;
  const page = Number(params.get("page"));
  const month = params.get("month") ?? "";
  const sort = params.get("sort") ?? "daftar";
  let from = validDay(params.get("from")), to = validDay(params.get("to"));
  if (from && to && from > to) [from, to] = [to, from];
  const check = CHECK_FILTERS.find(status => status === params.get("check"));
  const baru = NEW_TABS.slice(1).find(tab => tab === params.get("baru")), aktif = ACTIVE_TABS.slice(1).find(tab => tab === params.get("aktif"));
  const cari = (params.get("cari") ?? "").trim().slice(0, MAX_QUERY_LENGTH);
  return {
    segment: (SEGMENT_FILTERS as readonly string[]).includes(segment) ? segment as AdminSegmentFilter : DEFAULT_SEGMENT,
    q: (params.get("q") ?? "").trim().slice(0, MAX_QUERY_LENGTH),
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    month: /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month) ? month : "",
    sort: SORT_KEYS.includes(sort) ? sort as AdminSort : "daftar",
    from,
    to,
    ...(check && { check }), ...(baru && { baru }), ...(aktif && { aktif }), ...(cari && { cari }),
  };
}

/** Pengguna (/?section=users), and every link to it from before it had a section of its own. */
export function asksForUsers(params: URLSearchParams): boolean {
  return params.has("section") ? params.get("section") === "users"
    : ["q", "segment", "month", "from", "to", "check", "sort", "page", "format"].some(key => params.has(key));
}

/** A real calendar day "YYYY-MM-DD" (2026-02-30 is rejected), else "". */
function validDay(value: string | null): string {
  if (!value || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return "";
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : "";
}

/** Accounts with the identity check the filter asks for (none asked: all of them). */
export function withCheck(users: readonly AdminAuthUser[], check: CheckFilter | undefined): AdminAuthUser[] {
  return check ? users.filter(user => (user.check ?? "none") === check) : [...users];
}

/** Signup month and WIB day-range filters together (each optional). */
export function inPeriod(users: readonly AdminAuthUser[], query: Pick<AdminQuery, "month" | "from" | "to">): AdminAuthUser[] {
  return inMonth(users, query.month).filter(user => {
    if (!query.from && !query.to) return true;
    if (!Number.isFinite(Date.parse(user.created_at))) return false;
    const day = wibDay(user.created_at);
    return (!query.from || day >= query.from) && (!query.to || day <= query.to);
  });
}

/** Users in a WIB signup month ("" keeps everyone). */
export function inMonth(users: readonly AdminAuthUser[], month: string): AdminAuthUser[] {
  return month ? users.filter(user => Number.isFinite(Date.parse(user.created_at)) && wibMonth(user.created_at) === month) : [...users];
}

/** Whether an e-mail, a username (with or without its @) or a user ID holds what was typed. */
export function matchesUser(user: AdminAuthUser, typed: string): boolean {
  const needle = typed.toLowerCase(), handle = needle.replace(/^@/, "");
  return !needle || !!user.email?.toLowerCase().includes(needle) || user.id.toLowerCase().includes(needle) || !!handle && !!user.wallet?.username?.toLowerCase().includes(handle);
}

const time = (iso: string | null | undefined): number => {
  const value = Date.parse(iso ?? "");
  return Number.isFinite(value) ? value : -Infinity;
};

/**
 * Filtered by signup month/day range, identity check, segment and what was searched (matchesUser), in the
 * requested order. "tx" sorts by the snapshot's sent count (no snapshot row = last).
 */
export function filterUsers(users: readonly AdminAuthUser[], query: AdminQuery, txById?: ReadonlyMap<string, number>): AdminAuthUser[] {
  const key = (user: AdminAuthUser) => query.sort === "tx" ? txById?.get(user.id) ?? -Infinity
    // Oldest first; an undated account still goes last.
    : query.sort === "lama" ? (Number.isFinite(time(user.created_at)) ? -time(user.created_at) : -Infinity)
    : time(query.sort === "masuk" ? user.last_sign_in_at : user.created_at);
  return withCheck(inPeriod(users, query), query.check)
    .filter(user => inSegment(user, query.segment))
    .filter(user => matchesUser(user, query.q))
    // Never signed in (or no date) goes last; ties fall back to newest signup.
    .sort((a, b) => (key(b) - key(a)) || (time(b.created_at) - time(a.created_at)) || 0);
}

/**
 * Transactions beyond the username claim: registering a username is itself one
 * sent transaction. An approximation (a failed attempt also counts), stated as such in the panel.
 */
export function activity(snapshot: AccountSnapshot): number {
  return Math.max(0, snapshot.txSent - (snapshot.username ? 1 : 0));
}

/** Whether an account had sent a transaction beyond its username claim by the last snapshot. Null: that snapshot does not say,
 *  because the account or its wallet is newer, or because it could not be read. */
export function transactedBy(user: AdminAuthUser, snapshot: SnapshotState | null | undefined): boolean | null {
  if (user.wallet === null) return false;
  const saved = snapshot?.latest.get(user.id);
  return saved && (!user.wallet || saved.wallet === user.wallet.address) ? activity(saved) > 0 : null;
}

const signedInWithin = (user: AdminAuthUser, now: Date, days: number) => {
  const at = Date.parse(user.last_sign_in_at ?? "");
  return Number.isFinite(at) && now.getTime() - at <= days * DAY_MS;
};

/** Activation of the accounts that count: on-chain steps from the snapshot, sign-ins live from Auth. */
export function activationFunnel(users: readonly CountedUser[], snapshot: SnapshotState | null, now: Date): ActivationFunnel {
  const rows = snapshot ? users.map(user => snapshot.latest.get(user.id)).filter((row): row is AccountSnapshot => !!row) : [];
  let transacting7: number | null = null;
  if (snapshot?.weekAgo) {
    const before = snapshot.weekAgo;
    transacting7 = users.filter(user => {
      const current = snapshot.latest.get(user.id);
      if (!current) return false;
      const earlier = before.get(user.id);
      return activity(current) > (earlier ? activity(earlier) : 0);
    }).length;
  }
  return {
    registered: users.length,
    covered: rows.length,
    username: rows.filter(row => row.username).length,
    transacted: rows.filter(row => activity(row) >= 1).length,
    regular: rows.filter(row => activity(row) >= 3).length,
    signedIn7: users.filter(user => signedInWithin(user, now, 7)).length,
    signedIn30: users.filter(user => signedInWithin(user, now, 30)).length,
    transacting7,
  };
}

/** Directory rows from what is stored: the saved wallet and username, and the last snapshot's sent count (null = no
 *  snapshot yet, undefined = it could not be read). A count of another wallet, replaced since, is not this wallet's. */
export function storedRows(users: readonly AdminAuthUser[], snapshot: SnapshotState | null | undefined): AdminAccountRow[] {
  const none = { status: "none" } as const, error = { status: "error" } as const;
  return users.map(user => {
    const { wallet } = user, saved = snapshot?.latest.get(user.id), sent = saved?.wallet === wallet?.address ? saved : undefined;
    if (wallet === undefined) return { user, wallet: error, username: error, sentTx: error };
    if (!wallet) return { user, wallet: none, username: none, sentTx: none };
    return {
      user, wallet: { status: "ok", value: wallet.address }, username: wallet.username ? { status: "ok", value: wallet.username } : none,
      sentTx: snapshot === undefined ? error : sent ? { status: "ok", value: sent.txSent } : { status: "later" },
      ...(snapshot ? { sentTxAt: snapshot.capturedAt } : {}),
    };
  });
}
