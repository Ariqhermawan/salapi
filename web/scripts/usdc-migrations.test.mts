// USDC migration PR-02: the schema is additive and dark. These tests read the migration files only; no
// database is touched. They check that nothing is deleted or rewritten, that every id stored today still
// passes the widened checks and "v3-N" now passes, that the new tables are service-role only, and that each
// file carries its rollback notes in comments, never as executable SQL.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { USDC_UNITS_PER_DOLLAR } from "../lib/usdc-money.ts";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const CAUSE_IDS = "20261204120000_cause_ids_v3.sql";
const GRANTS = "20261204120100_usdc_grants.sql";
const PRICES = "20261204120200_market_price_history.sql";
const DONATE_INDEX = "20261204120300_cause_v2_ops_donate_idx.sql";
const PR02 = [CAUSE_IDS, GRANTS, PRICES, DONATE_INDEX];

/** The SQL that runs: line comments (where the rollback notes live) removed. */
const executable = (sql: string) => sql.split("\n").map(line => line.replace(/--.*$/, "")).join("\n");
/** Executable SQL with dollar-quoted bodies (functions, DO blocks) folded away: what the migration itself does. */
const statements = (sql: string) => executable(sql).replace(/\$\$[\s\S]*?\$\$/g, "$$$$");

test("the PR-02 files are tracked migrations that sort after everything they change", () => {
  const all = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
  const versions = all.map(name => name.slice(0, 14));
  assert.equal(new Set(versions).size, versions.length, "schema_migrations needs one file per version");
  for (const name of PR02) {
    assert.ok(all.includes(name), name);
    assert.match(name, /^\d{14}_[a-z0-9_]+\.sql$/);
    assert.match(executable(read(name)).trim(), /^begin;[\s\S]*\ncommit;$/, `${name} runs in one transaction`);
  }
  assert.deepEqual([...PR02].sort(), PR02, "applied in the order listed");
  for (const dependency of [
    "20261127100500_referral_testnet_rewards.sql", "20261130120000_cause_reports.sql", "20261130140000_cause_campaign_v2.sql",
    "20261202120000_cause_report_v2_ids.sql", "20261203100000_saved_causes.sql", "20261203120000_cause_v2_edit_cause.sql",
  ]) {
    assert.ok(all.includes(dependency), dependency);
    assert.ok(dependency < PR02[0], `${dependency} sorts before PR-02`);
  }
});

test("additive only: no row is changed or removed, and every drop is the re-declaration of the same name", () => {
  for (const name of PR02) {
    const sql = statements(read(name));
    assert.doesNotMatch(sql,
      /\b(drop\s+(table|column|index|function|view|type|schema|trigger)|delete\s+from|truncate|insert\s+into|update\s+public\.|alter\s+column|rename\s+(to|column))\b/i,
      name);
    for (const [, table, constraint] of sql.matchAll(/alter table (public\.\w+)\s+drop constraint if exists (\w+);/g))
      assert.match(sql, new RegExp(`alter table ${table.replace(".", "\\.")}\\s+add constraint ${constraint} check`), `${name} re-adds ${constraint}`);
    for (const [, policy, table] of sql.matchAll(/drop policy if exists ("\w+") on (public\.\w+);/g))
      assert.ok(sql.includes(`create policy ${policy} on ${table} as restrictive`), `${name} re-creates ${policy}`);
  }
  // The only DO block reads pg_constraint and can only raise.
  const guard = executable(read(CAUSE_IDS)).match(/do \$\$([\s\S]*?)\$\$;/);
  assert.ok(guard);
  assert.match(guard[1], /select 1 from pg_constraint/);
  assert.doesNotMatch(guard[1], /\b(insert|update|delete|drop|alter|truncate)\b/i);
});

test("each migration carries its rollback (down) notes as comments, never as SQL that runs", () => {
  const downs: Record<string, RegExp[]> = {
    [CAUSE_IDS]: [/select count\(\*\) from public\.saved_causes where cause_id like 'v3-%';/,
      /select count\(\*\) from public\.cause_reports where cause_id like 'v3-%';/,
      /re-run 20261202120000_cause_report_v2_ids\.sql/],
    [GRANTS]: [/select count\(\*\) from public\.usdc_grants;\s+-- must be 0/, /drop table if exists public\.usdc_grants;/,
      /never drop or truncate it/, /USDC_GRANT_MODE=off/],
    [PRICES]: [/drop table if exists public\.market_price_history;/, /addendum PR-19/],
    [DONATE_INDEX]: [/drop index if exists public\.cause_campaign_v2_operations_confirmed_donate_idx;/, /Safe at any time/],
  };
  for (const name of PR02) {
    const sql = read(name);
    const start = sql.indexOf("-- Rollback (down).");
    assert.ok(start > 0 && start < sql.indexOf("\nbegin;"), `${name} has rollback notes before begin;`);
    const notes = sql.slice(start, sql.indexOf("\nbegin;")).trimEnd();
    assert.ok(notes.split("\n").every(line => line.startsWith("--")), `${name} rollback notes are comments`);
    for (const pattern of downs[name]) assert.match(notes, pattern, `${name}: ${pattern}`);
  }
  // The saved_causes down step restores exactly the previous v2 rule.
  assert.match(read(CAUSE_IDS), /--\s+case when cause_id ~ '\^\(v2-\)\?\[1-9\]\[0-9\]\{0,19\}\$'\n--\s+then regexp_replace\(cause_id, '\^v2-', ''\)::numeric <= 18446744073709551615 else false end\);/);
});

type IdRule = { pattern: string; prefix: string; max: bigint };
/** Every "cause_id ~ pattern … regexp_replace(cause_id, prefix, '')::numeric <= max" rule in a file. */
function idRules(sql: string): IdRule[] {
  return [...executable(sql).matchAll(
    /(?:p_)?cause_id ~ '([^']+)'\s+(?:then|and) regexp_replace\((?:p_)?cause_id, '([^']+)', ''\)::numeric <= (\d+)/g,
  )].map(([, pattern, prefix, max]) => ({ pattern, prefix, max: BigInt(max) }));
}
/** What Postgres does with one rule (POSIX ARE and these JS patterns agree: anchored, no flags). */
const accepts = (rule: IdRule, id: string) =>
  new RegExp(rule.pattern).test(id) && BigInt(id.replace(new RegExp(rule.prefix), "")) <= rule.max;

const U64_MAX = "18446744073709551615";
const STORED_TODAY = ["1", "7", "12", "99", "100", "1234567890", U64_MAX, "v2-1", "v2-4", "v2-90001", `v2-${U64_MAX}`];
const V3 = ["v3-1", "v3-5", "v3-12", "v3-90001", `v3-${U64_MAX}`];
const REFUSED = ["", "0", "01", "v2-0", "v2-01", "v3-0", "v3-01", "v1-1", "v4-1", "v23-1", "v32-1", "v3-", "v3", "V3-1", "v3_1",
  "v3--1", "v3-v2-1", "v2-v3-1", " v3-1", "v3-1 ", "v3-1\n", "18446744073709551616", "v2-18446744073709551616",
  "v3-18446744073709551616", "v3-123456789012345678901", "mei", "https://evil.test", "1&x=2", "v3-1/../2"];

test("the widened checks keep every stored id, accept v3-N, and refuse everything else", () => {
  const widened = idRules(read(CAUSE_IDS));
  assert.equal(widened.length, 3, "saved_causes, cause_reports and submit_cause_report");
  for (const rule of widened) assert.deepEqual(rule, { pattern: "^(v[23]-)?[1-9][0-9]{0,19}$", prefix: "^v[23]-", max: BigInt(U64_MAX) });
  const previous = [...idRules(read("20261203100000_saved_causes.sql")), ...idRules(read("20261202120000_cause_report_v2_ids.sql"))];
  assert.equal(previous.length, 3);

  for (const rule of widened) {
    for (const id of [...STORED_TODAY, ...V3]) assert.equal(accepts(rule, id), true, `accepts ${JSON.stringify(id)}`);
    for (const id of REFUSED) assert.equal(accepts(rule, id), false, `refuses ${JSON.stringify(id)}`);
  }
  for (const rule of previous) {
    for (const id of STORED_TODAY) assert.equal(accepts(rule, id), true, `the v2 rule accepted ${id}, so stored rows hold it`);
    for (const id of V3) assert.equal(accepts(rule, id), false, `the v2 rule refused ${id}`);
  }
  // A strict superset: every id any earlier rule accepted is still accepted.
  for (let n = 1n; n < 2000n; n += 7n)
    for (const id of [`${n}`, `v2-${n}`])
      assert.ok(previous.every(rule => accepts(rule, id)) && widened.every(rule => accepts(rule, id)), id);

  // Both re-declared checks keep their names, so the next widening can find them again.
  const sql = executable(read(CAUSE_IDS));
  assert.match(sql, /alter table public\.saved_causes\s+add constraint saved_causes_cause_id_check check \(\s+case when cause_id ~/);
  assert.match(sql, /alter table public\.cause_reports\s+add constraint cause_reports_cause_id_check check \(\s+case when cause_id ~/);
  assert.match(sql, /conname not in \('saved_causes_cause_id_check', 'cause_reports_cause_id_check'\)/);
});

test("submit_cause_report is the v2 body with only its two id patterns widened, and stays service-role only", () => {
  const body = (sql: string) => {
    const start = sql.indexOf("create or replace function public.submit_cause_report(");
    const end = sql.indexOf("\n$$;", start);
    assert.ok(start >= 0 && end > start);
    return sql.slice(start, end + 4);
  };
  const before = body(read("20261202120000_cause_report_v2_ids.sql"));
  const after = body(read(CAUSE_IDS));
  assert.equal(before.split("^(v2-)?").length, 2);
  assert.equal(before.split("'^v2-'").length, 2);
  assert.equal(after, before.replace("^(v2-)?", "^(v[23]-)?").replace("'^v2-'", "'^v[23]-'"));

  // A v3 report's private evidence path passes the same path rule as a v2 one.
  const pathRule = after.match(/'\/(\[0-9a-f\][^']+)'\)/);
  assert.ok(pathRule);
  const reporter = "00000000-0000-4000-8000-000000000001";
  const evidence = (causeId: string) => new RegExp(`^${reporter}/${causeId}/${pathRule[1]}`);
  for (const causeId of ["7", "v2-7", "v3-7"])
    assert.ok(evidence(causeId).test(`${reporter}/${causeId}/00000000-0000-4000-8000-000000000002.jpg`), causeId);
  assert.equal(evidence("v3-7").test(`${reporter}/v2-7/00000000-0000-4000-8000-000000000002.jpg`), false);

  const grants = (sql: string) => sql.match(/^(revoke all|grant execute) on function public\.submit_cause_report\(.*$/gm);
  assert.deepEqual(grants(read(CAUSE_IDS)), grants(read("20261130120000_cause_reports.sql")));
});

test("usdc_grants: one 100 USDC grant per user and per wallet in each network epoch, server-only", () => {
  const sql = statements(read(GRANTS));
  assert.match(sql, /create table if not exists public\.usdc_grants \(/);
  assert.match(sql, /user_id uuid not null references auth\.users \(id\) on delete cascade,/);
  assert.match(sql, /network_epoch smallint not null default 1 check \(network_epoch between 1 and 100\),/);
  assert.match(sql, /wallet_public_key text not null check \(wallet_public_key ~ '\^G\[A-Z2-7\]\{55\}\$'\),/);
  assert.match(sql, /network text not null default 'testnet' check \(network = 'testnet'\),/);
  // [C7] Epoch in the key: a re-grant after a Testnet reset is a new row and the paid row stays.
  assert.match(sql, /constraint usdc_grants_pkey primary key \(user_id, network_epoch\),/);
  assert.match(sql, /constraint usdc_grants_wallet_epoch unique \(wallet_public_key, network_epoch\),/);

  // Amount and asset are fixed by the schema: 100 Circle Testnet USDC in seven-decimal units.
  const amount = sql.match(/amount_units text not null default '(\d+)' check \(amount_units = '(\d+)'\),/);
  assert.ok(amount);
  assert.equal(amount[1], amount[2]);
  assert.equal(BigInt(amount[1]), 100n * USDC_UNITS_PER_DOLLAR);
  const issuer = sql.match(/asset_issuer text not null default '(G[A-Z2-7]{55})'\s+check \(asset_issuer = '(G[A-Z2-7]{55})'\),/);
  assert.ok(issuer);
  assert.equal(issuer[1], issuer[2]);
  assert.equal(issuer[1], source("../lib/wallet-activity.ts").match(/USDC_TESTNET_ISSUER = "(G[A-Z2-7]{55})"/)?.[1]);
  assert.equal(issuer[1], source("../lib/server/referralPayouts.ts").match(/const USDC_ISSUER = "(G[A-Z2-7]{55})"/)?.[1]);

  // The state machine of DESIGN §1.6.
  assert.match(sql, /origin text not null check \(origin in \('signup', 'sweep', 'backfill', 'manual'\)\),/);
  assert.match(sql, /status text not null default 'pending'\s+check \(status in \('pending', 'preparing', 'submitted', 'paid', 'failed', 'skipped'\)\),/);
  assert.match(sql, /skip_reason text check \(skip_reason is null or skip_reason in\s+\('trustline_unauthorized', 'line_full', 'ineligible_user', 'wallet_invalid'\)\),/);
  assert.match(sql, /with_trustline boolean,/);
  assert.match(sql, /attempt smallint not null default 0 check \(attempt between 0 and 10\),/);
  assert.match(sql, /transaction_hash text unique check \(transaction_hash is null or transaction_hash ~ '\^\[a-f0-9\]\{64\}\$'\),/);
  assert.match(sql, /transaction_xdr text check \(transaction_xdr is null or octet_length\(transaction_xdr\) between 1 and 8192\),/);
  assert.match(sql, /previous_hashes text\[\] not null default '\{\}' check \(cardinality\(previous_hashes\) <= 10\),/);
  assert.match(sql, /constraint usdc_grants_lease check \(\(lease_token is null\) = \(lease_until is null\)\),/);
  // Hash and XDR are saved before submission, so every submitted, paid or failed row keeps its envelope.
  assert.match(sql, /constraint usdc_grants_tx_state check \(\s+\(status in \('pending', 'preparing', 'skipped'\) and transaction_hash is null and transaction_xdr is null\s+and treasury_public_key is null\)\s+or \(status in \('submitted', 'paid', 'failed'\) and transaction_hash is not null and transaction_xdr is not null\s+and treasury_public_key is not null\)\s+\),/);
  assert.match(sql, /constraint usdc_grants_skip check \(\(status = 'skipped'\) = \(skip_reason is not null\)\)/);
  assert.match(sql, /create index if not exists usdc_grants_open_idx on public\.usdc_grants \(status, updated_at\)\s+where status in \('pending', 'preparing', 'submitted'\);/);

  // Closed to every client role; the server writes with the service role and never deletes.
  assert.match(sql, /alter table public\.usdc_grants enable row level security;/);
  assert.match(sql, /revoke all on public\.usdc_grants from public, anon, authenticated, service_role;/);
  assert.match(sql, /grant select, insert, update on public\.usdc_grants to service_role;/);
  assert.equal(sql.match(/\bgrant\b/g)?.length, 1);
  assert.match(sql, /create policy "usdc_grants_no_client_access" on public\.usdc_grants as restrictive\nfor all to anon, authenticated using \(false\) with check \(false\);/);

  // No second treasury lock: grants share referral_reward_treasury_lock (one treasury sequence).
  assert.doesNotMatch(sql, /lock/i);
  const referral = read("20261127100500_referral_testnet_rewards.sql");
  assert.match(referral, /create table public\.referral_reward_treasury_lock \(/);
  assert.match(referral, /grant select, update on public\.referral_reward_treasury_lock to service_role;/);
});

test("market_price_history: one positive XLM/USD price per whole UTC hour, server-only", () => {
  const sql = statements(read(PRICES));
  assert.match(sql, /create table if not exists public\.market_price_history \(/);
  assert.match(sql, /asset text not null check \(asset = 'XLM'\),/);
  assert.match(sql, /bucket_start timestamptz not null\s+check \(date_trunc\('hour', bucket_start at time zone 'UTC'\) = bucket_start at time zone 'UTC'\),/);
  assert.match(sql, /usd numeric\(20, 10\) not null check \(usd > 0\),/);
  assert.match(sql, /source text not null default 'coingecko' check \(source = 'coingecko'\),/);
  assert.match(sql, /fetched_at timestamptz not null default now\(\),/);
  assert.match(sql, /constraint market_price_history_pkey primary key \(asset, bucket_start\)/);
  assert.doesNotMatch(sql, /\b(float|real|double precision)\b/i, "prices are numeric, never float");
  assert.match(sql, /alter table public\.market_price_history enable row level security;/);
  assert.match(sql, /revoke all on public\.market_price_history from public, anon, authenticated, service_role;/);
  assert.match(sql, /grant select, insert, update on public\.market_price_history to service_role;/);
  assert.equal(sql.match(/\bgrant\b/g)?.length, 1);
  assert.match(sql, /create policy "market_price_history_no_client_access" on public\.market_price_history as restrictive\nfor all to anon, authenticated using \(false\) with check \(false\);/);
});

test("the optional donate index serves the confirmed-donation reads exactly", () => {
  const sql = statements(read(DONATE_INDEX));
  assert.match(sql, /create index if not exists cause_campaign_v2_operations_confirmed_donate_idx\s+on public\.cause_campaign_v2_operations \(contract_id, campaign_id, confirmed_at desc\)\s+where action = 'donate' and status = 'confirmed';/);
  assert.doesNotMatch(sql, /\bunique\b/i, "a plain index, so it can never refuse a write");
  for (const reader of ["../lib/server/causeV2Activity.ts", "../lib/server/causeV2Ticker.ts"])
    assert.match(source(reader),
      /\.eq\("contract_id", contractId\)\.eq\("campaign_id", campaignId\)\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)\s+\.order\("confirmed_at", \{ ascending: false \}\)/,
      reader);
});
