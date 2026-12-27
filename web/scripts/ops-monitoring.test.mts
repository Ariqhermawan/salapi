import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import { adminFeedbackFilter, adminFeedbackUrl, renderFeedbackInbox, type AdminFeedbackRow } from "../lib/admin-feedback-view.ts";
import { causeReportAlert, escapeTelegram, feedbackAlert, formatDigest, units, type DigestStats, type HeldPayout } from "../lib/ops-messages.ts";
import { isNoise, parseClientError, safeUrl } from "../lib/client-errors.ts";
import type { CauseV5Campaign } from "../lib/cause-campaign-v5.ts";
import { proofBlock } from "../lib/cause-v5-view-model.ts";
import { pinnedUsdcIds } from "./usdc-registry-fixture.mts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const AT = new Date("2026-12-11T01:00:00Z");

test("Telegram text from users is escaped, so a message cannot add formatting or links", () => {
  assert.equal(escapeTelegram(`<b>"x" & <a href=y>`), "&lt;b&gt;&quot;x&quot; &amp; &lt;a href=y&gt;");
  const alert = feedbackAlert({ kind: "app_feedback", category: "bug", message: "<script>alert(1)</script> & more", username: "ari<q>", photos: 0, at: AT });
  assert.match(alert, /^<b>🐛 LAPOR BUG<\/b>/);
  assert.match(alert, /Dari: @ari&lt;q&gt;/);
  assert.match(alert, /"&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; more"/);
  assert.doesNotMatch(alert, /<script>/);
});

test("a rating reads as stars; a report names its cause and photos; no username says so", () => {
  const rating = feedbackAlert({ kind: "app_feedback", category: "suggestion", message: "Rating: 4/5. Mantap\n\nVersion: 4.2.0", username: null, photos: 0, at: AT });
  assert.match(rating, /⭐ RATING SALAPI/);
  assert.match(rating, /★★★★☆ \(4\/5\)/);
  assert.match(rating, /Dari: akun tanpa username/);
  const report = feedbackAlert({ kind: "campaign_report", category: "fraud", message: "Fake photos", username: "x", campaignId: "36", photos: 2, at: AT });
  assert.match(report, /🚩 LAPORAN CAUSE \(D4\)/);
  assert.match(report, /Cause: #36/);
  assert.match(report, /Foto bukti: 2/);
  const v2 = causeReportAlert({ reportId: "r-1", causeId: "v3-5", subjectType: "cause", reason: "scam", details: "x".repeat(900), username: "y", photos: 1, at: AT });
  assert.match(v2, /Cause: v3-5 · cause/);
  assert.ok(v2.length < 1200, "long details are cut");
});

const FULL: DigestStats = {
  windowHours: 24,
  signups: { real: 3, team: 1, totalReal: 33, totalTeam: 2, signedIn48h: 12 },
  volume: { totalUnits: "1802300000", previousUnits: "1522300000" },
  causes: 13, donors: 7,
  donations: { count: 4, donors: 3, usdcUnits: "125000000", xlmStroops: "0", unread: 0, split: { real: 3, team: 1, other: 0 } },
  gas: { availableStroops: "1234500000", paidStroops: "123000", paidTx: 15, unlanded: 0 },
  grantsPaid: 2, grants: { open: 0, failed: 0 },
  treasury: "readable",
  errors: { total: 5, identities: 3, top: "TypeError: <x> is undefined", topCount: 3, money: { total: 2, top: "[server] refund.confirm: fetch failed <x>", topCount: 2 } },
  feedback: { total: 2, byKind: { bug: 1, suggestion: 1 } },
  openFeedback: 5,
  reports: { received: 0, open: 1, held: [] },
  verifications: { approved: 2, retry: 1, waiting: 1 },
};

test("the digest states each figure, the change in volume since the last digest, and escapes error text", () => {
  const message = formatDigest(FULL, AT);
  assert.match(message, /📊 SALAPI DAILY DIGEST · Jumat, 11 Des 2026/);
  assert.match(message, /🟡 Ada log error/);
  assert.match(message, /Pendaftar baru: 3 asli · 1 tim\n   Total akun: 35 \(33 asli · 2 tim\)\n   Login 48 jam: 12 akun\n/);
  assert.match(message, /Total: \$180,23 · \+\$28,00 sejak digest sebelumnya/);
  assert.match(message, /Saldo di luar reserve: 123,45 XLM/);
  assert.match(message, /Dibayar untuk semua akun, termasuk tes: 0,0123 XLM · 15 transaksi/);
  // Error text comes from browsers: one line, in code style, so Telegram never turns part of it into a link.
  assert.match(message, /Top: <code>TypeError: &lt;x&gt; is undefined<\/code> ×3/);
  assert.match(formatDigest({ ...FULL, errors: { ...FULL.errors!, top: "Failed\n\n<b>🔴</b>\tloading  example.test/x" } }, AT),
    /\n   Top: <code>Failed &lt;b&gt;🔴&lt;\/b&gt; loading example\.test\/x<\/code> ×3\n/);
  // A money action that fails slowly never reaches the burst alert, so the digest names it even under many page errors.
  assert.match(message, /\n   Aksi uang gagal: 2 · Top: <code>\[server\] refund\.confirm: fetch failed &lt;x&gt;<\/code> ×2\n/);
  assert.match(message, /Feedback baru: 2 \(bug 1, saran\/rating 1\)\n   Belum ditangani: 5\n/);
  assert.match(message, /🔗 admin\.salapi\.app · <a href="https:\/\/admin\.salapi\.app\/\?section=feedback&amp;state=open">Feedback belum ditangani<\/a>$/);
  assert.match(formatDigest({ ...FULL, openFeedback: 0 }, AT), /Belum ditangani: 0\n/, "a read that found none is 0");
  assert.doesNotMatch(message, /🔴/);
  assert.doesNotMatch(message, /\n\n\n/);
});

test("data that could not be read is 'belum tersedia', never 0; problems lead the message", () => {
  const none: DigestStats = { windowHours: 24, signups: null, volume: null, causes: null, donors: null, donations: null, gas: null, grantsPaid: null, grants: null,
    treasury: null, errors: null, feedback: null, openFeedback: null, reports: null, verifications: null };
  const message = formatDigest(none, AT);
  for (const line of ["Log error aplikasi belum tersedia", "Pendaftar: belum tersedia", "Total: belum tersedia", "Donasi 24 jam: belum tersedia", "Dibayar 24 jam: belum tersedia · antrean: belum tersedia",
    "Treasury: belum tersedia", "Feedback: belum tersedia", "Belum ditangani: belum tersedia", "Laporan cause: belum tersedia", "Verifikasi identitas, semua akun: belum tersedia"]) assert.ok(message.includes(line), line);
  assert.doesNotMatch(message, /: 0\b/);
  const bad = formatDigest({ ...FULL, gas: "missing", grantsPaid: 0, grants: { open: 1, failed: 2 }, treasury: "unreadable",
    volume: { totalUnits: "100000000", previousUnits: "150000000" } }, AT);
  assert.match(bad, /^🔴 Akun sponsor gas tidak ada/);
  assert.match(bad, /🔴 2 grant USDC gagal/);
  assert.match(bad, /🔴 Treasury USDC tidak terbaca/);
  assert.match(bad, /Total: \$10,00 · -\$5,00 sejak digest sebelumnya/);
  assert.match(formatDigest(FULL, AT), /^🟠 Saldo sponsor gas di bawah 2\.000 XLM/, "123,45 XLM left");
  assert.doesNotMatch(formatDigest({ ...FULL, gas: { availableStroops: "20000000000", paidStroops: "0", paidTx: 0, unlanded: 0 } }, AT), /Saldo sponsor/);
  assert.match(formatDigest({ ...FULL, errors: { total: 0, identities: 0, top: null, topCount: 0, money: { total: 0, top: null, topCount: 0 } } }, AT), /🟢 Tidak ada error/);
});

test("a held cause whose money the contract soon opens to refunds leads the message; unread is said, and none is no line", () => {
  const first = (holds: DigestStats["holds"]) => formatDigest({ ...FULL, holds }, AT).split("\n").find(line => line.includes("ditahan"));
  assert.equal(first([{ causeId: "v3-5", days: 4 }, { causeId: "v5-2", days: 0 }, { causeId: "v4-1", days: null }]),
    '🔴 <a href="https://admin.salapi.app/?section=causes&amp;status=ditahan">Cause ditahan</a> yang uangnya segera jadi refund: v3-5 (4 hari lagi), v5-2 (kurang dari 1 hari lagi), v4-1 (belum tersedia).');
  assert.deepEqual([first(null), first([])], ["⚪ Cause yang ditahan: belum tersedia.", undefined]);
});

test("24-hour Cause gifts: USDC only, with XLM kept apart, none, and an unreadable account split", () => {
  const usdc = formatDigest(FULL, AT);
  assert.match(usdc, /Donasi 24 jam: 4 donasi · \$12,50 USDC · 3 donatur\n   Dari akun: 3 asli · 1 tim\n/);
  assert.doesNotMatch(usdc, /Donasi 24 jam:[^\n]*XLM|Tidak dihitung/);
  assert.match(usdc, /hanya Cause terkonfirmasi; kontribusi langsung ke Vault tidak termasuk/);
  const mixed = formatDigest({ ...FULL, donations: { count: 5, donors: 4, usdcUnits: "125000000", xlmStroops: "35000000", unread: 0,
    split: { real: 4, team: 1, other: 1 } } }, AT);
  assert.match(mixed, /Donasi 24 jam: 5 donasi · \$12,50 USDC · 3,50 XLM · 4 donatur/, "XLM on its own, never converted or added");
  assert.match(mixed, /Dari akun: 4 asli · 1 tim\n   Tidak dihitung: 1 donasi dari akun tes atau akun yang sudah dihapus\.\n/);
  const zero = formatDigest({ ...FULL, donations: { count: 0, donors: 0, usdcUnits: "0", xlmStroops: "0", unread: 0, split: { real: 0, team: 0, other: 0 } } }, AT);
  assert.match(zero, /Donasi 24 jam: 0 donasi · \$0,00 USDC · 0 donatur\n/, "a read that found none is 0");
  assert.doesNotMatch(zero, /Dari akun/);
  assert.match(formatDigest({ ...FULL, donations: { ...FULL.donations!, split: null } }, AT), /Dari akun: belum tersedia, jadi akun tes ikut terhitung\n/);
  assert.match(formatDigest({ ...FULL, donations: { ...FULL.donations!, unread: 2 } }, AT), /4 donasi · \$12,50 USDC · 3 donatur\n[^\n]*\n   2 donasi tidak terbaca, tidak masuk hitungan di atas\.\n/);
  assert.doesNotMatch(usdc, /tidak terbaca/);
  assert.match(formatDigest({ ...FULL, donations: null }, AT), /Donasi 24 jam: belum tersedia/);
});

test("an open report that holds a payout is named with the days left until day 23, the most urgent first", () => {
  const line = (reports: DigestStats["reports"]) => formatDigest({ ...FULL, reports }, AT).split("\n").find(text => text.includes("tertahan laporan"));
  const held = [{ causeId: "v3-12", days: 19 }, { causeId: "v4-3", days: 0 }, { causeId: "v4-9", days: -2 }, { causeId: "v2-1", days: null }];
  assert.equal(line({ received: 1, open: 5, held }), "   Pencairan yang tertahan laporan: v2-1 (belum tersedia), v4-9 (lewat hari ke-23, sudah bisa cair), v4-3 (kurang dari 1 hari lagi), v3-12 (19 hari lagi)");
  assert.equal(line({ received: 0, open: 1, held: [] }), "   Pencairan yang tertahan laporan: tidak ada");
  assert.equal(line({ received: 0, open: 1, held: null }), "   Pencairan yang tertahan laporan: belum tersedia");
  assert.equal(line({ received: 0, open: 0, held: [] }), undefined, "no open report, no line");
  assert.match(line({ received: 0, open: 12, held: Array.from({ length: 12 }, (_, id) => ({ causeId: `v4-${id + 1}`, days: 9 })) })!, /v4-10 \(9 hari lagi\), dan 2 lagi$/);
});

test("a Cause v5 report names the fee and tips it holds, and a withdrawal the review stopped", () => {
  const line = (held: HeldPayout[]) => formatDigest({ ...FULL, reports: { received: 0, open: held.length, held } }, AT).split("\n").find(text => text.includes("tertahan laporan"));
  assert.equal(line([{ causeId: "v5-1", days: 22, stopped: false }, { causeId: "v5-2", days: 0, stopped: true }, { causeId: "v5-3", days: -1, stopped: false }, { causeId: "v5-4", days: -1, stopped: true }]),
    "   Pencairan yang tertahan laporan: v5-3 (lewat hari ke-23, bukti sudah bisa diposting), v5-4 (penarikan dihentikan, lewat hari ke-23, bukti sudah bisa diposting), "
      + "v5-2 (penarikan dihentikan, fee dan tip tertahan kurang dari 1 hari lagi), v5-1 (fee dan tip tertahan 22 hari lagi)");
  // Only the review's stop is left, which no day ends: it stands first. What a proof already unlocked is never called held.
  assert.equal(line([{ causeId: "v5-1", days: 3, stopped: false, claimable: true }, { causeId: "v5-2", days: "none", stopped: true }, { causeId: "v5-3", days: "none", stopped: true, claimable: true }]),
    "   Pencairan yang tertahan laporan: v5-2 (penarikan dihentikan), v5-3 (penarikan dihentikan, fee dan tip yang sudah dibuka bukti tetap bisa diklaim ke Personal), "
      + "v5-1 (fee dan tip tertahan 3 hari lagi, fee dan tip yang sudah dibuka bukti tetap bisa diklaim ke Personal)");
});

/** The real digest over saved rows and v5 causes, at one fixed moment. A table that is not given is down. A cause has taken
 *  donations out since its last proof, so a proof is due, unless the test says otherwise. */
const PROOF_DUE = { state: "Open", withdrawn: 100n, feeBase: 100n, incomeHeld: 5n, incomeClaimable: 0n } as const;
type Row = Record<string, unknown>;
const NOW = Date.parse("2026-12-24T01:00:00Z"), DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();
async function runDigest(given: Record<string, Row[]>, campaigns: Record<string, Partial<CauseV5Campaign>> = {}, { at = NOW, telegram = true, volume = null as string | null, env = {} as Record<string, string>, users = null as Row[] | null } = {}) {
  const tables: Record<string, Row[]> = { monitoring_digests: [], ...given }, selected: string[] = [];
  const from = (table: string) => {
    const keep: ((row: Row) => boolean)[] = [];
    let head = false, first = 0, most = Infinity, by = "", sign = 1;
    const answer = () => {
      const rows = (tables[table] ?? []).filter(row => keep.every(passes => passes(row))).toSorted((a, b) => sign * String(a[by]).localeCompare(String(b[by])));
      return { data: head ? null : rows.slice(first, first + most), count: rows.length, error: tables[table] ? null : { message: "down" } };
    };
    const query = {
      select(columns: string, options?: { head?: boolean }) { selected.push(`${table}: ${columns}`); head = !!options?.head; return query; },
      eq(column: string, value: unknown) { keep.push(row => row[column] === value); return query; },
      in(column: string, values: unknown[]) { keep.push(row => values.includes(row[column])); return query; },
      // As Postgres: `->>` makes a JSON null no value, `->` leaves it one.
      not(path: string) { const [column, text, key] = path.split(/(->>?)/); keep.push(row => { const value = key ? (row[column] as Row)[key] : row[column]; return value !== undefined && (value !== null || text === "->"); }); return query; },
      range(from: number, to: number) { first = from; most = to - from + 1; return query; },
      gte(column: string, value: string) { keep.push(row => String(row[column]) >= value); return query; },
      lt(column: string, value: string) { keep.push(row => String(row[column]) < value); return query; },
      neq(column: string, value: unknown) { keep.push(row => row[column] !== value); return query; },
      or(filter: string) { const parts = filter.split(",").map(part => part.split(".")); keep.push(row => parts.some(([column, op, value]) => op === "is" ? row[column] === null : row[column] === value)); return query; },
      order(column: string, { ascending = true } = {}) { by = column; sign = ascending ? 1 : -1; return query; }, limit(count: number) { most = count; return query; },
      delete: () => query, abortSignal: () => query,
      async insert(row: Row) { tables[table].push(row); return { error: null }; },
      async maybeSingle() { return { data: answer().data?.[0] ?? null, error: null }; },
      then: (resolve: (value: unknown) => unknown) => resolve(answer()),
    };
    return query;
  };
  let message = "";
  class Clock extends Date {
    constructor(...args: unknown[]) { if (args.length) super(...args as [number]); else super(at); }
    static now() { return at; }
  }
  const load = appRequire({ globals: { process: { env }, Date: Clock }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
    "@/lib/server/causeCampaignV5": { async readCauseV5(id: bigint) {
      if (!campaigns[`v5-${id}`]) throw new Error("RPC down");
      return { contractId: "C", campaign: { id, createdAt: BigInt(NOW - 60 * DAY) / 1000n, ...PROOF_DUE, ...campaigns[`v5-${id}`] } };
    } },
    "@/lib/server/causeCampaignV2": { async readCauseV2Campaign() { throw new Error("RPC down"); } },
    "@/lib/server/landingStats": { readLandingStats: async () => volume && { raisedUsdcUnits: volume, sentUsdcUnits: "0", vaultUsdcUnits: "0" } },
    "@/lib/server/usdcGrants": { readUsdcGrantHealth: async () => null }, "@/lib/server/adminFeedback": { countOpenFeedback: async () => null }, "@/lib/server/adminGasFee": { loadGasFeeData: async () => null },
    "@/lib/server/adminDirectory": { loadAdminDirectory: async () => { if (!users) throw new Error("down"); return { users }; } },
    "@/lib/server/telegram": { async sendTelegram(text: string) { message = text; return { ok: telegram, configured: true }; } },
  } });
  const run = await load<typeof import("../lib/server/dailyDigest.ts")>("@/lib/server/dailyDigest").runDailyDigest(new Date(at));
  assert.equal(run.ok, true);
  return { message, selected, run };
}

test("the digest counts identity checks in one line, each result once, and only when there is something", async () => {
  const check = (status: string, days: number, didit_status = "In Review", environment: string | null = "live"): Row =>
    // `updated_at` moves whenever the app looks at the check again, so it never makes an old result news.
    ({ owner_id: "SECRET OWNER", status, didit_status, environment, last_event_at: daysAgo(days), updated_at: daysAgo(0.1), session_url: "SECRET LINK" });
  const rows = [check("approved", 0.2), check("approved", 0.9), check("approved", 3), check("retry", 0.5), check("retry", 2), check("rejected", 0.5), check("not_started", 0.5),
    check("pending", 1.2), check("pending", 0.8), check("pending", 5, "Awaiting User"), check("approved", 0.3, "Approved", "sandbox"), check("approved", 0.3, "Approved", null)];
  const line = async (rows: Row[] | undefined, env: Record<string, string>) => {
    const { message, selected } = await runDigest(rows ? { didit_kyc_sessions: rows } : {}, {}, { env });
    assert.doesNotMatch(message, /SECRET/);
    assert.ok(selected.filter(read => read.startsWith("didit_kyc_sessions")).every(read => read === "didit_kyc_sessions: owner_id"), "counts only");
    return message.split("\n").filter(text => text.includes("Verifikasi identitas"));
  };
  const live = { NEXT_PUBLIC_DIDIT_ENVIRONMENT: "live" };
  assert.deepEqual(await line(rows, live), ["   Verifikasi identitas, semua akun: 2 baru lolos · 1 perlu diulang · 1 menunggu lebih dari 24 jam"]);
  assert.deepEqual(await line(rows, {}), ["   Verifikasi identitas, semua akun: 2 baru lolos"], "Sandbox counts only its own, old rows without a mode included");
  assert.deepEqual(await line([check("approved", 3)], live), []);
  assert.deepEqual(await line(undefined, live), ["   Verifikasi identitas, semua akun: belum tersedia"], "a failed read is not a quiet day");
});

test("the digest names each reported Cause v5 cause with the days its fee and tips stay held, and never what a report says", async () => {
  const report = (cause_id: string, age: number, status = "received"): Row => ({ id: "r", cause_id, status, created_at: daysAgo(age), details: "SECRET STORY", reporter_id: "SECRET REPORTER", reason: "fraud" });
  const { message, selected } = await runDigest({ cause_reports: [
    report("v5-1", 1), report("v5-2", 22, "under_review"), report("v5-3", 23),
    // The oldest report still open starts the count; one the team closed starts nothing.
    report("v5-4", 2, "under_review"), report("v5-4", 10), report("v5-4", 21, "no_action"), report("v5-5", 3, "resolved"),
    // Nothing left to hold: the cause was stopped, or the report is about a cause from before this one was launched.
    report("v5-6", 4, "under_review"), report("v5-7", 61),
    report("v5-8", 5), report("v4-3", 5), report("9", 5),
  ] }, Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(id => [`v5-${id}`, id === 6 ? { state: "Frozen" as const } : {}])));
  assert.equal(message.split("\n").find(line => line.includes("tertahan laporan")), "   Pencairan yang tertahan laporan: v5-8 (belum tersedia), v4-3 (belum tersedia), "
    + "v5-3 (lewat hari ke-23, bukti sudah bisa diposting), v5-2 (penarikan dihentikan, fee dan tip tertahan 1 hari lagi), "
    + "v5-4 (penarikan dihentikan, fee dan tip tertahan 13 hari lagi), v5-1 (fee dan tip tertahan 22 hari lagi)");
  assert.doesNotMatch(message, /SECRET|fraud/);
  assert.deepEqual(selected.filter(read => read.startsWith("cause_reports") && /details|reason|reporter|evidence|\*/.test(read)), [], "the digest never reads them either");
  // The digest counts the days the way the server that refuses the proof does.
  for (const [id, age] of [[1, 1], [2, 22], [3, 23]] as const)
    assert.equal(proofBlock(PROOF_DUE as Partial<CauseV5Campaign> as CauseV5Campaign, { rows: [], passkey: false, nowSeconds: BigInt(NOW) / 1000n,
      reports: { oldest: BigInt(NOW - age * DAY) / 1000n, underReview: false } }) === "open_report", new RegExp(`v5-${id} \\([^)]*tertahan`).test(message), `day ${age}`);
});

test("the digest never calls money held that the organizer can claim, or that is not there yet", async () => {
  const nothingHeld = { feeBase: 0n, incomeHeld: 0n };
  const causes: Record<string, Partial<CauseV5Campaign>> = {
    // The photos are posted: nothing waits for a proof any more, and the claim never asks about reports.
    "v5-1": { ...nothingHeld, incomeClaimable: 5n }, "v5-2": { ...nothingHeld, incomeClaimable: 5n },
    // Nothing was ever taken out, without and with a tip: there is nothing to post a proof of.
    "v5-3": { ...nothingHeld, withdrawn: 0n }, "v5-4": { ...nothingHeld, withdrawn: 0n }, "v5-5": { feeBase: 0n, withdrawn: 0n },
    // Taken out again after a proof: the new part waits, the part before it does not.
    "v5-6": { incomeClaimable: 7n },
  };
  const report = (cause_id: string, age: number, status = "received"): Row => ({ cause_id, status, created_at: daysAgo(age) });
  const { message } = await runDigest({ cause_reports: [report("v5-1", 1), report("v5-2", 1, "under_review"), report("v5-3", 24), report("v5-4", 24, "under_review"), report("v5-5", 1), report("v5-6", 1)] }, causes);
  assert.equal(message.split("\n").find(line => line.includes("tertahan laporan")), "   Pencairan yang tertahan laporan: "
    + "v5-2 (penarikan dihentikan, fee dan tip yang sudah dibuka bukti tetap bisa diklaim ke Personal), v5-4 (penarikan dihentikan), "
    + "v5-6 (fee dan tip tertahan 22 hari lagi, fee dan tip yang sudah dibuka bukti tetap bisa diklaim ke Personal)");
});

test("the digest names orders of Add money and Withdraw only when one is stuck or failed", async () => {
  const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
  const order = (status: string, created: number, updated: number, sent_at: string | null = null): Row => ({ status, created_at: minutesAgo(created), updated_at: minutesAgo(updated), sent_at });
  const line = async (rows?: Row[]) => (await runDigest(rows ? { ramp_orders: rows } : {})).message.split("\n").find(text => text.includes("Tarik dana"));
  const link = '<a href="https://admin.salapi.app/?section=ramp">Isi saldo &amp; Tarik dana</a>';
  assert.equal(await line([order("done", 60, 59), order("review", 10, 9), order("cancelled", 90, 80), order("failed", 3000, 2990)]), undefined, "finished, new or told yesterday");
  assert.equal(await line([order("sent", 45, 44, minutesAgo(44)), order("processing", 5, 4), order("failed", 120, 100)]), `🟠 ${link}: 1 macet lebih dari 30 menit · 1 gagal.`);
  assert.equal(await line([order("failed", 120, 100, minutesAgo(110)), order("failed", 120, 100)]), `🔴 ${link}: 0 macet lebih dari 30 menit · 2 gagal (1 sesudah USDC keluar).`);
  assert.equal(await line(), "⚪ Isi saldo &amp; Tarik dana: belum tersedia.", "unread is never silence");
  assert.doesNotMatch(formatDigest(FULL, AT), /Tarik dana/, "no line while the table does not exist");
});

test("a gift to a Cause v5 counts in the digest's 24 hours, in USDC", async () => {
  const { message } = await runDigest({ cause_campaign_v1_operations: [], usdc_grants: [], cause_campaign_v2_operations: [gift(daysAgo(0.5)), gift(daysAgo(2))] });
  assert.match(message, /Donasi 24 jam: 1 donasi · \$5,00 USDC · 1 donatur/);
});

test("people and the team are in every figure of the digest, and a test account in none: sign-ups, accounts, sign-ins, gifts", async () => {
  const born = (id: string, over: Row = {}): Row => ({ id, created_at: daysAgo(0.5), last_sign_in_at: daysAgo(0.1), app_metadata: {}, user_metadata: {}, ...over });
  const admin = "00000000-0000-4000-8000-00000000000a", users = [born("real"), born(admin), born("qa", { email: "x@y.test" }), born("bot", { app_metadata: { synthetic: true } })];
  // Each gives another amount, so whoever slips in or out of the sum is seen. The last account is gone.
  const given = Object.entries({ real: "50000000", [admin]: "20000000", qa: "1000000000", bot: "1000000001", gone: "70000000" }).map(([owner_id, amount_stroops]) => ({ ...gift(daysAgo(0.5)), owner_id, amount_stroops }));
  const { message } = await runDigest({ cause_campaign_v1_operations: [], usdc_grants: [], cause_campaign_v2_operations: given }, {}, { users, env: { SALAPI_ADMIN_USER_IDS: admin } });
  assert.match(message, /Pendaftar baru: 1 asli · 1 tim\n   Total akun: 2 \(1 asli · 1 tim\)\n   Login 48 jam: 2 akun\n/);
  assert.match(message, /Donasi 24 jam: 2 donasi · \$7,00 USDC · 2 donatur\n   Dari akun: 1 asli · 1 tim\n   Tidak dihitung: 3 donasi dari akun tes atau akun yang sudah dihapus\.\n/);
});

/** A confirmed v5 gift of $5: when Salapi recorded it, and when Stellar took it. */
const gift = (updated_at: string, confirmed_at = updated_at): Row => ({ action: "donate", status: "confirmed", owner_id: "a", contract_id: pinnedUsdcIds().v5,
  amount_stroops: "50000000", confirmed_at, updated_at });
const grant = (updated_at: string, submitted_at = updated_at): Row => ({ user_id: "a", status: "paid", submitted_at, updated_at });
/** Hours after the first of these digests, 08.00 WIB. */
const hour = (hours: number) => NOW + hours * 3_600_000, time = (hours: number) => new Date(hour(hours)).toISOString();

test("every confirmed gift and grant is in exactly one digest: recorded late, a late run, one by hand", async () => {
  const tables = {
    monitoring_digests: [] as Row[],
    cause_campaign_v1_operations: [{ ...gift(time(3)), contract_id: pinnedUsdcIds().v3 }],
    cause_campaign_v2_operations: [
      gift(time(-5)),
      // On Stellar just before the first digest, or days before, and only found once the donor came back.
      gift(time(2), time(-0.1)), gift(time(4), time(-50)),
      // Recorded while a digest ran, between a day's 08.00 and the late run, and on either side of the one by hand.
      gift(time(0)), gift(time(24.05)), gift(time(29.9)), gift(time(30.1)),
      // Never confirmed.
      { ...gift(time(5)), status: "submitting" }, { ...gift(time(5)), status: "failed" },
    ],
    usdc_grants: [grant(time(-5)), grant(time(1), time(-0.1)), grant(time(26), time(23)), { ...grant(time(25)), status: "submitted" }],
  };
  const told: unknown[] = [];
  // 08.00, the next day 12 minutes late, by hand at 14.00, and the day after at 08.00.
  for (const at of [0, 24.2, 30, 48]) {
    const { run } = await runDigest(tables, {}, { at: hour(at) });
    told.push([run.stats!.windowHours, run.stats!.donations?.count, run.stats!.grantsPaid]);
  }
  assert.deepEqual(told, [[24, 1, 1], [24, 5, 1], [6, 1, 1], [18, 1, 0]]);
  // A second run within the hour sends nothing and moves nothing.
  assert.equal((await runDigest(tables, {}, { at: hour(48.5) })).run.telegram, "skipped");
  assert.deepEqual(tables.monitoring_digests.map(row => row.created_at), [0, 24.2, 30, 48].map(time));
});

test("a digest that never arrived, or could not read the payments, leaves them to the next one", async () => {
  const monitoring_digests: Row[] = [];
  const down = { monitoring_digests, cause_campaign_v1_operations: [], cause_campaign_v2_operations: [gift(time(-5)), gift(time(3)), gift(time(30))] };
  const all = { ...down, usdc_grants: [grant(time(3))] };
  const figures = async (at: number, tables: Record<string, Row[]>, more: { telegram?: boolean; volume?: string }) => {
    const { run: { stats }, message } = await runDigest(tables, {}, { at: hour(at), ...more });
    return { hours: stats!.windowHours, gifts: stats!.donations?.count ?? null, grants: stats!.grantsPaid, since: /([+-]\$\S+) sejak digest sebelumnya/.exec(message)?.[1] ?? null };
  };
  assert.deepEqual(await figures(0, all, { volume: "50000000" }), { hours: 24, gifts: 1, grants: 0, since: null });
  // Telegram refuses it; run again by hand, the same day is told in full.
  assert.deepEqual(await figures(24, all, { telegram: false, volume: "100000000" }), { hours: 24, gifts: 1, grants: 1, since: "+$5,00" });
  assert.deepEqual(await figures(26, all, { volume: "100000000" }), { hours: 26, gifts: 1, grants: 1, since: "+$5,00" });
  // The grants are down: neither payment is told, and the next digest tells both.
  assert.deepEqual(await figures(48, down, {}), { hours: 22, gifts: null, grants: null, since: null });
  assert.deepEqual(await figures(72, all, {}), { hours: 46, gifts: 1, grants: 0, since: null });
  // Off for longer than the column takes: the window is whole, and the row still fits.
  assert.equal((await figures(72 + 240, all, {})).hours, 240);
  assert.deepEqual(monitoring_digests.map(row => row.window_hours), [24, 24, 26, 22, 46, 168]);
});

test("no payment is left out after any number of failed digests, and one unreadable gift holds up nothing but itself", async () => {
  // A gift on a contract the app no longer knows, one without an amount, and 501 more than one read of the database answers.
  const tables = { monitoring_digests: [] as Row[], cause_campaign_v1_operations: [], usdc_grants: [grant(time(3)), grant(time(80))],
    cause_campaign_v2_operations: [{ ...gift(time(2)), contract_id: "C".repeat(56) }, { ...gift(time(80)), amount_stroops: null }, gift(time(3)), gift(time(27)), gift(time(51)), ...Array.from({ length: 501 }, () => gift(time(90)))] };
  const figures = async (at: number, telegram = true) => {
    const { stats } = (await runDigest(tables, {}, { at: hour(at), telegram })).run;
    return [stats!.windowHours, stats!.donations?.count, stats!.donations?.unread, stats!.donations?.usdcUnits, stats!.grantsPaid];
  };
  assert.deepEqual(await figures(0), [24, 0, 0, "0", 0]);
  for (const at of [24, 25.1, 26.2, 48, 49.5]) await figures(at, false);
  assert.deepEqual(await figures(72), [72, 3, 1, "150000000", 1], "five in a row that Telegram refused");
  assert.deepEqual(await figures(96), [24, 501, 1, "25050000000", 1]);
  assert.deepEqual(await figures(120), [24, 0, 0, "0", 0]);
});

test("amounts are exact seven-decimal integers, never floats", () => {
  assert.equal(units("12345678901234567"), "1.234.567.890,12");
  assert.equal(units("5"), "0,00");
  assert.equal(units("50000"), "0,01");
  assert.equal(units(-150_000_000n), "-15,00");
});

test("the error route stores only what it should: no noise, no tokens in the address, a flat short context", () => {
  assert.equal(parseClientError({ message: "ResizeObserver loop completed with undelivered notifications." }), null);
  assert.equal(parseClientError({ message: "x", source: "chrome-extension://abc/content.js" }), null);
  assert.equal(parseClientError({ message: "   " }), null);
  assert.equal(parseClientError([]), null);
  assert.ok(isNoise("Script error."));
  assert.equal(safeUrl("https://salapi.app/auth/google/callback?code=SECRET#access_token=abc"), "https://salapi.app/auth/google/callback");
  assert.equal(safeUrl("https://salapi.app/activity#top"), "https://salapi.app/activity#top");
  const row = parseClientError({
    message: "a".repeat(2000), stack: "s".repeat(5000), url: "https://salapi.app/cause/v3-5?ref=x", userAgent: "u".repeat(400),
    build: "dpl_abc", context: { line: 3, ok: true, nested: { no: 1 }, "bad key": 1, viewport: "390x844", big: "v".repeat(500) },
  })!;
  assert.equal(row.message.length, 1000);
  assert.equal(row.stack?.length, 4000);
  assert.equal(row.url, "https://salapi.app/cause/v3-5");
  assert.equal(row.user_agent?.length, 300);
  assert.equal(row.app_build, "dpl_abc");
  assert.deepEqual(Object.keys(row.context!), ["line", "ok", "viewport", "big"]);
  assert.equal((row.context!.big as string).length, 120);
});

test("wiring: alerts go out after a saved feedback or report, from the server, with the username and never the email", () => {
  const actions = source("../app/feedback-actions.ts");
  assert.match(actions, /if \(error \|\| data !== "saved"\) \{[\s\S]*?\n    \}\n[\s\S]*?alertTeamAbout\(ownerId, username => feedbackAlert\(/);
  const reports = source("../lib/server/causeReports.ts");
  assert.match(reports, /alertTeamAbout\(reporterId, username => causeReportAlert\([\s\S]*?\n    return \{ ok: true as const, reportId, status: "received" as const \};/);
  const telegram = source("../lib/server/telegram.ts");
  assert.match(telegram, /env\.VERCEL_ENV && env\.VERCEL_ENV !== "production"\) return false/, "Preview and local never send");
  assert.match(telegram, /select\("username"\)/);
  assert.doesNotMatch(telegram, /select\([^)]*email/);
  assert.match(telegram, /try \{ after\(send\); \}/, "sent after the response");
});

test("wiring: errors are stored server-side for the session's own account, production and same-origin only", () => {
  const route = source("../app/api/client-errors/route.ts");
  assert.match(route, /process\.env\.VERCEL_ENV !== "production"/);
  assert.match(route, /request\.headers\.get\("origin"\) !== new URL\(request\.url\)\.origin/);
  assert.match(route, /\{ \.\.\.row, user_id: await sessionUserId\(\) \}/);
  assert.doesNotMatch(route, /body\.user_id|row\.user_id/);
  const reporter = source("../components/ErrorReporter.tsx");
  assert.match(reporter, /window\.location\.hostname !== "salapi\.app"\) return/);
  assert.match(source("../app/layout.tsx"), /<ErrorReporter build=\{appBuild\(\)\} \/>/);
  const migration = source("../supabase/migrations/20261210160000_app_error_logs_and_digests.sql");
  for (const table of ["app_error_logs", "monitoring_digests"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security;\\nrevoke all on public\\.${table} from public, anon, authenticated, service_role;`));
  }
  assert.doesNotMatch(migration, /create policy/, "no browser access at all: only the server's service role");
});

test("wiring: the digest runs daily at 08:00 WIB behind the cron secret and the public log prints no figures", () => {
  const workflow = source("../../.github/workflows/daily-digest.yml");
  // Vercel Cron sends it at 01:00 UTC = 08:00 WIB; the workflow is the manual fallback.
  assert.equal((JSON.parse(source("../vercel.json")) as { crons: { path: string; schedule: string }[] }).crons.find(cron => cron.path === "/api/cron/daily-digest")?.schedule, "0 1 * * *");
  assert.doesNotMatch(workflow, /schedule:/);
  assert.match(workflow, /permissions: \{\}/);
  assert.doesNotMatch(workflow, /echo "\$response"|printf '%s' "\$response"\s*$/m);
  const route = source("../app/api/cron/daily-digest/route.ts");
  assert.match(route, /timingSafeEqual\(actual, expected\)/);
  const digest = source("../lib/server/dailyDigest.ts");
  assert.match(digest, /onlyCounted\(marked, accountSegment\)/, "simulation, load test and QA accounts are never counted");
  assert.match(digest, /from\("monitoring_digests"\)\.insert/);
  assert.doesNotMatch(digest, /select\([^)]*email/);
  // The window's gifts: confirmed donate records only, dated by when that was recorded, every page of them, BigInt sums.
  assert.match(digest, /\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)\.gte\("updated_at", since\)\.lt\("updated_at", until\)/);
  assert.match(digest, /DONATION_TABLES = \["cause_campaign_v1_operations", "cause_campaign_v2_operations"\]/);
  assert.match(digest, /causeDeploymentByContract\(row\.contract_id\)\?\.asset/);
  assert.doesNotMatch(digest, /Number\(row\.amount_stroops|parseFloat/);
});

// Feedback handling (20261211090000_app_feedback_status.sql). The server module runs against a small table fake.
const FEEDBACK_ID = "00000000-0000-4000-8000-0000000000f1";
const REPORTER = "00000000-0000-4000-8000-000000000001";
const ADMIN = "00000000-0000-4000-8000-0000000000aa";
const PHOTO_PATH = `${REPORTER}/36/00000000-0000-4000-8000-0000000000e1.jpg`;

function feedbackServer(options: { rows?: Record<string, unknown>[]; fail?: boolean; count?: number | null } = {}) {
  const calls: { table: string; ops: unknown[][] }[] = [];
  const builder = (table: string) => {
    const ops: unknown[][] = [];
    calls.push({ table, ops });
    const result = () => {
      if (options.fail) return { data: null, error: { message: "down" }, count: null };
      if (ops.some(op => op[0] === "update")) return { data: { id: FEEDBACK_ID }, error: null };
      if (table === "wallets") return { data: [{ user_id: REPORTER, username: "ana" }], error: null };
      if (ops.some(op => op[0] === "select" && (op[2] as { head?: boolean } | undefined)?.head)) return { data: null, error: null, count: options.count ?? 0 };
      return { data: options.rows ?? [], error: null };
    };
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq", "order", "range", "in", "abortSignal", "update"]) chain[name] = (...args: unknown[]) => { ops.push([name, ...args]); return chain; };
    chain.maybeSingle = async () => result();
    chain.then = (resolve: (value: unknown) => unknown) => resolve(result());
    return chain;
  };
  const fake = { from: builder, storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ error: null,
    data: paths.map(path => ({ path, signedUrl: `/storage/v1/object/sign/campaign-report-evidence/${path}?token=t` })) }) }) } };
  const exports = appRequire({ globals: { process: { env: {} } }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => fake },
    "@/lib/supabase/env": { SUPABASE_URL: "https://db.example.supabase.co", supabaseAdminConfigured: () => true },
  } })<Record<string, (...args: never[]) => Promise<unknown>>>("@/lib/server/adminFeedback");
  return { calls, list: exports.listFeedbackForModerators as (input?: object) => Promise<{ ok: boolean; rows?: AdminFeedbackRow[]; more?: boolean }>,
    set: exports.setFeedbackHandled as (input: object) => Promise<{ ok: boolean }>, count: exports.countOpenFeedback as () => Promise<number | null> };
}

test("feedback handling writes only status, handled_at and handled_by, for one valid id, and counts open rows", async () => {
  const server = feedbackServer();
  assert.deepEqual(JSON.parse(JSON.stringify(await server.set({ id: FEEDBACK_ID, handled: true, actorId: ADMIN }))), { ok: true });
  const [handle] = server.calls;
  const update = handle.ops.find(op => op[0] === "update")![1] as Record<string, unknown>;
  assert.deepEqual(Object.keys(update).sort(), ["handled_at", "handled_by", "status"]);
  assert.equal(update.status, "handled");
  assert.equal(update.handled_by, ADMIN);
  assert.ok(handle.ops.some(op => op[0] === "eq" && op[1] === "id" && op[2] === FEEDBACK_ID));
  await server.set({ id: FEEDBACK_ID, handled: false, actorId: ADMIN });
  assert.deepEqual(JSON.parse(JSON.stringify(server.calls[1].ops.find(op => op[0] === "update")![1])), { status: "open", handled_at: null, handled_by: null });
  for (const bad of [{ id: "nope", handled: true, actorId: ADMIN }, { id: FEEDBACK_ID, handled: "1", actorId: ADMIN }, { id: FEEDBACK_ID, handled: true, actorId: "x" }])
    assert.equal((await server.set(bad)).ok, false);
  assert.equal(server.calls.length, 2, "an invalid request reaches no table");
  assert.equal(await feedbackServer({ count: 3 }).count(), 3);
  assert.equal(await feedbackServer({ fail: true }).count(), null, "unreadable is null, never 0");
  const counted = feedbackServer({ count: 3 });
  await counted.count();
  assert.ok(counted.calls[0].ops.some(op => op[0] === "eq" && op[1] === "status" && op[2] === "open"));
});

test("the feedback list joins usernames, signs only the reporter's own photo paths, and fails closed", async () => {
  const row = { id: FEEDBACK_ID, user_id: REPORTER, kind: "campaign_report", category: "fraud", message: "Fake <b>photos</b>", campaign_id: "36",
    evidence_paths: [PHOTO_PATH, "someone-else/36/x.jpg"], created_at: "2026-12-10T03:00:00Z", status: "open", handled_at: null };
  const server = feedbackServer({ rows: [row] });
  const result = await server.list({ state: "open" });
  assert.ok(result.ok);
  const [first] = result.rows!;
  assert.equal(first.username, "ana");
  assert.equal(first.photos[0], `https://db.example.supabase.co/storage/v1/object/sign/campaign-report-evidence/${PHOTO_PATH}?token=t`);
  assert.equal(first.photos[1], null, "a path outside the reporter's folder is never signed");
  assert.ok(server.calls[0].ops.some(op => op[0] === "eq" && op[1] === "status" && op[2] === "open"));
  assert.equal((await feedbackServer({ fail: true }).list()).ok, false);
});

test("the feedback inbox escapes what users wrote and posts one id with the filter kept", () => {
  const viewer = { viewerId: ADMIN, viewerEmail: "admin@example.com", appUrl: "https://salapi.app" };
  const row: AdminFeedbackRow = { id: FEEDBACK_ID, userId: REPORTER, username: "a<b", kind: "campaign_report", category: "fraud",
    message: "<script>alert(1)</script>", campaignId: "36", createdAt: "2026-12-10T03:00:00Z", status: "open", handledAt: null,
    photos: ["https://db.example.supabase.co/storage/v1/object/sign/campaign-report-evidence/x.jpg?token=t&x=1", null] };
  const page = String(renderFeedbackInbox(viewer, { rows: [row], filter: { state: "open" } }));
  assert.doesNotMatch(page, /<script>/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(page, /@a&lt;b/);
  assert.match(page, /<form method="post" action="\/\?section=feedback&amp;state=open">/);
  assert.match(page, /name="feedbackId" value="00000000-0000-4000-8000-0000000000f1"/);
  assert.match(page, /name="handled" value="1">Tandai selesai</);
  assert.match(page, /token=t&amp;x=1" target="_blank" rel="noopener noreferrer">Foto 1</);
  assert.match(page, /Foto 2 tidak tersedia/);
  const handled = String(renderFeedbackInbox(viewer, { rows: [{ ...row, status: "handled", handledAt: "2026-12-10T05:00:00Z" }] }));
  assert.match(handled, /name="handled" value="0">Buka lagi</);
  assert.match(String(renderFeedbackInbox(viewer, { error: true })), /Feedback tidak tersedia/);
  assert.deepEqual(adminFeedbackFilter(new URLSearchParams("state=handled&offset=50")), { state: "handled", offset: 50 });
  assert.deepEqual(adminFeedbackFilter(new URLSearchParams("state=x&offset=-1")), {});
  assert.equal(adminFeedbackUrl({ state: "open", offset: 50 }, "updated"), "/?section=feedback&state=open&offset=50&notice=updated");
});

test("wiring: status is additive, server-only, and only an admin POST from the panel changes it", () => {
  const migration = source("../supabase/migrations/20261211090000_app_feedback_status.sql");
  assert.match(migration, /add column if not exists status text not null default 'open' check \(status in \('open', 'handled'\)\)/);
  assert.match(migration, /grant update \(status, handled_at, handled_by\) on public\.app_feedback to service_role;/);
  assert.doesNotMatch(migration, /\b(drop table|delete from|update public|truncate|to (anon|authenticated))\b/i, "additive, no client grant");
  assert.doesNotMatch(source("../app/feedback-actions.ts"), /status/, "the submit path never writes a status");
  const route = source("../app/admin/route.ts");
  assert.match(route, /const WRITES = new Set\(\[[^\]]*"feedback"/);
  assert.match(route, /setFeedbackHandled\(\{ id: ids\[0\], handled: handled\[0\] === "1", actorId: access\.userId \}\)/);
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf('if (access.status !== "admin")') < post.indexOf("setFeedbackHandled("), "the admin gate runs first");
  assert.ok(post.indexOf("origin !== requestUrl.origin") < post.indexOf("setFeedbackHandled("), "same-origin form posts only");
  assert.match(source("../lib/admin-view.ts"), /<a href="\/\?section=feedback&amp;state=open">Feedback<\/a>/);
  assert.match(source("../lib/server/dailyDigest.ts"), /settle\(\(\) => countOpenFeedback\(\)\)/);
});

// Telegram's HTML mode (Bot API "HTML style"): only its own tags, balanced, and every <, > and & outside a tag written as
// an entity. Telegram refuses the whole message otherwise, so every template is checked with hostile sample data.
const TELEGRAM_TAGS = new Set(["b", "i", "a", "code", "pre"]);
const ENTITY = /&(?:amp|lt|gt|quot|#\d{1,7}|#x[0-9a-f]{1,6});/gi;
function assertTelegramHtml(text: string, label: string) {
  const open: string[] = [];
  for (const token of text.matchAll(/<(\/?)([a-z]+)((?:\s+[a-z]+="[^"<>]*")*)>|[<>]|&[^;\s&<>]{0,10};?/gi)) {
    const [whole, closing, tag, attributes] = token;
    if (whole.startsWith("&")) { assert.match(whole, new RegExp(`^${ENTITY.source}$`, "i"), `${label}: bare & in "${whole}"`); continue; }
    assert.ok(tag, `${label}: bare ${whole}`);
    assert.ok(TELEGRAM_TAGS.has(tag), `${label}: <${tag}> is not a Telegram tag`);
    if (closing) { assert.equal(open.pop(), tag, `${label}: </${tag}> closes nothing`); continue; }
    for (const [, name, value] of (attributes ?? "").matchAll(/\s+([a-z]+)="([^"]*)"/gi)) {
      assert.ok(tag === "a" && name === "href", `${label}: attribute ${name} on <${tag}>`);
      assert.doesNotMatch(value.replace(ENTITY, ""), /&/, `${label}: bare & in href`);
    }
    open.push(tag);
  }
  assert.deepEqual(open, [], `${label}: unclosed tags`);
}

test("every Telegram template is valid Telegram HTML, whatever users and data put in it", () => {
  const hostile = `<b>x</b> & <a href="y">z</a> &amp "q" 5 > 4 &#xZZ;`;
  const digests: [string, DigestStats][] = [
    ["full", FULL],
    ["none", { windowHours: 24, signups: null, volume: null, causes: null, donors: null, donations: null, gas: null, grantsPaid: null, grants: null,
      treasury: null, errors: null, feedback: null, openFeedback: null, reports: null, verifications: null }],
    ["problems", { ...FULL, gas: "missing", grantsPaid: 0, grants: { open: 1, failed: 2 }, treasury: "unreadable",
      volume: { totalUnits: "100000000", previousUnits: "150000000" }, donations: { count: 2, donors: 2, usdcUnits: "1", xlmStroops: "35000000", unread: 3, split: null } }],
    ["hostile", { ...FULL, errors: { total: 1, identities: 1, top: hostile, topCount: 1, money: { total: 1, top: hostile, topCount: 1 } }, feedback: { total: 1, byKind: { [hostile]: 1 } } }],
  ];
  for (const [label, stats] of digests) assertTelegramHtml(formatDigest(stats, AT), `digest ${label}`);
  for (const kind of ["app_feedback", "campaign_feedback", "campaign_report"] as const)
    for (const message of [hostile, "Rating: 4/5. & <i>", "x".repeat(900)])
      assertTelegramHtml(feedbackAlert({ kind, category: hostile, message, username: hostile, campaignId: "36", photos: 2, at: AT }), `feedback ${kind}`);
  assertTelegramHtml(feedbackAlert({ kind: "app_feedback", category: "bug", message: "Rating: 5/5 ok", username: null, photos: 0, at: AT }), "rating");
  assertTelegramHtml(causeReportAlert({ reportId: hostile, causeId: hostile, subjectType: hostile, reason: hostile, details: hostile, username: hostile, photos: 1, at: AT }), "cause report");
  // The checker itself catches what Telegram refuses.
  for (const bad of ["<b>A & B</b>", "<b>open", "</b>", "<u>x</u>", "5 > 4", `<a href="x?a=1&b=2">l</a>`, `<b class="x">y</b>`])
    assert.throws(() => assertTelegramHtml(bad, "bad"), assert.AssertionError, bad);
});

function telegramModule(console: { error: (...args: unknown[]) => void }) {
  return appRequire({ globals: { console } })<{ sendTelegram: (html: string, env: Record<string, string>, fetcher: typeof fetch) => Promise<{ ok: boolean; configured: boolean }> }>("@/lib/server/telegram");
}

test("a refused Telegram send logs the status and Telegram's reason only, never the token, URL or chat id", async () => {
  const TOKEN = "123456789:AAEabcdefghijklmnopqrstuvwxyz012345";
  const env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "-1001234567890" };
  const logged: unknown[][] = [];
  const { sendTelegram } = telegramModule({ error: (...args) => logged.push(args) });
  let sentTo = "";
  const refused = await sendTelegram("<b>x</b>", env, (async (url: string) => { sentTo = url;
    return new Response(JSON.stringify({ ok: false, error_code: 400, description: `Bad Request: chat not found ${TOKEN}` }), { status: 400 }); }) as unknown as typeof fetch);
  assert.deepEqual({ ...refused }, { ok: false, configured: true });
  assert.ok(sentTo.includes(TOKEN), "the token is only in the request URL");
  assert.deepEqual(logged[0], ["[telegram] sendMessage rejected", 400, "Bad Request: chat not found [token]"]);
  await sendTelegram("x", env, (async () => new Response("<html>bad gateway</html>", { status: 502 })) as unknown as typeof fetch);
  assert.deepEqual(logged[1], ["[telegram] sendMessage rejected", 502, "unreadable response"]);
  await sendTelegram("x", env, (async (url: string) => { throw new TypeError(`fetch failed ${url}`); }) as unknown as typeof fetch);
  assert.deepEqual(logged[2], ["[telegram] sendMessage failed", "TypeError"]);
  const ok = await sendTelegram("x", env, (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch);
  assert.equal(ok.ok, true);
  assert.equal(logged.length, 3, "a sent message logs nothing");
  for (const line of logged.flat().map(String)) {
    assert.ok(!line.includes(TOKEN) && !line.includes("api.telegram.org") && !line.includes(env.TELEGRAM_CHAT_ID), line);
  }
});
