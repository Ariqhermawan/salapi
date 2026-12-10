import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { causeReportAlert, escapeTelegram, feedbackAlert, formatDigest, units, type DigestStats } from "../lib/ops-messages.ts";
import { isNoise, parseClientError, safeUrl } from "../lib/client-errors.ts";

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
  signups: { real: 3, team: 1, totalReal: 33, signedIn48h: 12 },
  volume: { totalUnits: "1802300000", previousUnits: "1522300000" },
  causes: 13, donors: 7,
  donations: { count: 4, donors: 3, usdcUnits: "125000000", xlmStroops: "0", split: { real: 3, team: 1, other: 0 } },
  gas: { availableStroops: "1234500000", paidStroops: "123000", paidTx: 15, unlanded: 0 },
  grants: { paid24h: 2, open: 0, failed: 0 },
  treasury: "readable",
  errors: { total: 5, identities: 3, top: "TypeError: <x> is undefined", topCount: 3 },
  feedback: { total: 2, byKind: { bug: 1, suggestion: 1 } },
  reports: { received: 0, open: 1 },
};

test("the digest states each figure, the change in volume since the last digest, and escapes error text", () => {
  const message = formatDigest(FULL, AT);
  assert.match(message, /📊 SALAPI DAILY DIGEST · Jumat, 11 Des 2026/);
  assert.match(message, /🟡 Ada log error/);
  assert.match(message, /Pendaftar baru: 3 asli · 1 tim/);
  assert.match(message, /Total: \$180,23 · \+\$28,00 sejak digest sebelumnya/);
  assert.match(message, /Saldo di luar reserve: 123,45 XLM/);
  assert.match(message, /Dibayar: 0,0123 XLM · 15 transaksi/);
  assert.match(message, /Top: TypeError: &lt;x&gt; is undefined ×3/);
  assert.match(message, /Feedback baru: 2 \(bug 1, saran\/rating 1\)/);
  assert.doesNotMatch(message, /🔴/);
  assert.doesNotMatch(message, /\n\n\n/);
});

test("data that could not be read is 'belum tersedia', never 0; problems lead the message", () => {
  const none: DigestStats = { windowHours: 24, signups: null, volume: null, causes: null, donors: null, donations: null, gas: null, grants: null,
    treasury: null, errors: null, feedback: null, reports: null };
  const message = formatDigest(none, AT);
  for (const line of ["Log error aplikasi belum tersedia", "Pendaftar: belum tersedia", "Total: belum tersedia", "Donasi 24 jam: belum tersedia", "Grant: belum tersedia",
    "Treasury: belum tersedia", "Feedback: belum tersedia", "Laporan cause: belum tersedia"]) assert.ok(message.includes(line), line);
  assert.doesNotMatch(message, /: 0\b/);
  const bad = formatDigest({ ...FULL, gas: "missing", grants: { paid24h: 0, open: 1, failed: 2 }, treasury: "unreadable",
    volume: { totalUnits: "100000000", previousUnits: "150000000" } }, AT);
  assert.match(bad, /^🔴 Akun sponsor gas tidak ada/);
  assert.match(bad, /🔴 2 grant USDC gagal/);
  assert.match(bad, /🔴 Treasury USDC tidak terbaca/);
  assert.match(bad, /Total: \$10,00 · -\$5,00 sejak digest sebelumnya/);
  assert.match(formatDigest({ ...FULL, errors: { total: 0, identities: 0, top: null, topCount: 0 } }, AT), /🟢 Tidak ada error/);
});

test("24-hour Cause gifts: USDC only, with XLM kept apart, none, and an unreadable account split", () => {
  const usdc = formatDigest(FULL, AT);
  assert.match(usdc, /Donasi 24 jam: 4 donasi · \$12,50 USDC · 3 donatur\n   Dari akun: 3 asli · 1 tim\n/);
  assert.doesNotMatch(usdc, /Donasi 24 jam:[^\n]*XLM|lain/);
  assert.match(usdc, /hanya Cause terkonfirmasi; kontribusi langsung ke Vault tidak termasuk/);
  const mixed = formatDigest({ ...FULL, donations: { count: 6, donors: 4, usdcUnits: "125000000", xlmStroops: "35000000",
    split: { real: 4, team: 1, other: 1 } } }, AT);
  assert.match(mixed, /Donasi 24 jam: 6 donasi · \$12,50 USDC · 3,50 XLM · 4 donatur/, "XLM on its own, never converted or added");
  assert.match(mixed, /Dari akun: 4 asli · 1 tim · 1 lain/);
  const zero = formatDigest({ ...FULL, donations: { count: 0, donors: 0, usdcUnits: "0", xlmStroops: "0", split: { real: 0, team: 0, other: 0 } } }, AT);
  assert.match(zero, /Donasi 24 jam: 0 donasi · \$0,00 USDC · 0 donatur\n/, "a read that found none is 0");
  assert.doesNotMatch(zero, /Dari akun/);
  assert.match(formatDigest({ ...FULL, donations: { ...FULL.donations!, split: null } }, AT), /Dari akun: belum tersedia/);
  assert.match(formatDigest({ ...FULL, donations: null }, AT), /Donasi 24 jam: belum tersedia/);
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
  assert.match(workflow, /cron: '0 1 \* \* \*'/);
  assert.match(workflow, /permissions: \{\}/);
  assert.doesNotMatch(workflow, /echo "\$response"|printf '%s' "\$response"\s*$/m);
  const route = source("../app/api/cron/daily-digest/route.ts");
  assert.match(route, /timingSafeEqual\(actual, expected\)/);
  const digest = source("../lib/server/dailyDigest.ts");
  assert.match(digest, /accountSegment\(user\) === "real"/, "team, simulation, load test and QA accounts are not counted as real");
  assert.match(digest, /from\("monitoring_digests"\)\.insert/);
  assert.doesNotMatch(digest, /select\([^)]*email/);
  // 24-hour gifts: confirmed donate records only, dated by confirmation, all-or-nothing, BigInt sums.
  assert.match(digest, /\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)\.gte\("confirmed_at", since\)/);
  assert.match(digest, /DONATION_TABLES = \["cause_campaign_v1_operations", "cause_campaign_v2_operations"\]/);
  assert.match(digest, /data\.length >= ROWS\) throw/);
  assert.match(digest, /causeDeploymentByContract\(row\.contract_id\)\?\.asset/);
  assert.doesNotMatch(digest, /Number\(row\.amount_stroops|parseFloat/);
});
