// USDC migration PR-02: the schema is additive and dark. These tests read the migration files only; no
// database is touched. Every statement the files run must be one of a short allowlist, in a fixed order, and
// each one that matters is pinned in full: nothing is deleted or rewritten, every id stored today still passes
// the widened checks and "v3-N" now passes, the new tables are service-role only, and each file carries its
// rollback notes in comments, never as executable SQL.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { USDC_UNITS_PER_DOLLAR } from "../lib/usdc-money.ts";
import { USDC_TESTNET_ISSUER } from "../lib/wallet-activity.ts";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");

const CAUSE_IDS = "20261204120000_cause_ids_v3.sql";
const GRANTS = "20261204120100_usdc_grants.sql";
const PRICES = "20261204120200_market_price_history.sql";
const DONATE_INDEX = "20261204120300_cause_v2_ops_donate_idx.sql";
const PR02 = [CAUSE_IDS, GRANTS, PRICES, DONATE_INDEX];

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

/**
 * The statements Postgres runs, in order, with comments removed and whitespace collapsed. String literals,
 * quoted identifiers and $$ bodies stay whole, so a ";" or "--" inside them neither splits a statement nor hides
 * the rest of a line. Syntax this scanner does not model (block comments, $tag$ quotes, E'' strings) fails the
 * test instead of being skipped.
 */
function statementsOf(sql: string): string[] {
  const out: string[] = [];
  let current = "";
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
    } else if (sql.startsWith("$$", i)) {
      const end = sql.indexOf("$$", i + 2);
      assert.ok(end > i, "unterminated $$ body");
      current += sql.slice(i, end + 2);
      i = end + 2;
    } else if (sql[i] === "'" || sql[i] === "\"") {
      assert.doesNotMatch(current, /(^|\W)[eu]&?$/i, "E'' and U&'' strings are not modelled");
      const quote = sql[i];
      let end = i + 1;
      for (;;) {
        end = sql.indexOf(quote, end);
        assert.ok(end > i, "unterminated quote");
        if (sql[end + 1] !== quote) break;
        end += 2;
      }
      current += sql.slice(i, end + 1);
      i = end + 1;
    } else {
      assert.ok(!sql.startsWith("/*", i), "block comments are not modelled");
      assert.doesNotMatch(sql.slice(i, i + 65), /^\$\w+\$/, "$tag$ quotes are not modelled");
      if (sql[i] === ";") {
        out.push(normalize(current));
        current = "";
      } else current += sql[i];
      i += 1;
    }
  }
  assert.equal(current.trim(), "", "nothing runs after the last ;");
  return out;
}
/** The SQL that runs, one statement per line: comments (where the rollback notes live) removed. */
const executable = (sql: string) => statementsOf(sql).map(statement => `${statement};`).join("\n");

/** Every statement kind PR-02 may run. A statement that matches none of these fails the suite. */
const KINDS: Record<string, RegExp> = {
  begin: /^begin$/,
  commit: /^commit$/,
  createTable: /^create table if not exists public\.\w+ \(.+\)$/,
  createIndex: /^create index if not exists \w+ on public\.\w+ \([\w ,]+\)( where .+)?$/,
  dropCheck: /^alter table public\.\w+ drop constraint if exists \w+$/,
  addCheck: /^alter table public\.\w+ add constraint \w+ check \(.+\)$/,
  enableRls: /^alter table public\.\w+ enable row level security$/,
  revoke: /^revoke all on (function )?public\.\S.* from [\w, ]+$/,
  grantToServiceRole: /^grant (select, insert, update|execute) on (function )?public\.\S.* to service_role$/,
  dropPolicy: /^drop policy if exists "\w+" on public\.\w+$/,
  createPolicy: /^create policy "\w+" on public\.\w+ as restrictive for all to anon, authenticated using \(false\) with check \(false\)$/,
  submitCauseReport: /^create or replace function public\.submit_cause_report\(.+ as \$\$.+\$\$$/,
  guard: /^do \$\$.+\$\$$/,
};
/** The exact statement sequence of each file: one DO block and one function in all of PR-02, nothing else. */
const SEQUENCE: Record<string, string[]> = {
  [CAUSE_IDS]: ["begin", "dropCheck", "addCheck", "dropCheck", "addCheck", "guard", "submitCauseReport", "revoke",
    "grantToServiceRole", "commit"],
  [GRANTS]: ["begin", "createTable", "createIndex", "enableRls", "revoke", "grantToServiceRole", "dropPolicy",
    "createPolicy", "commit"],
  [PRICES]: ["begin", "createTable", "enableRls", "revoke", "grantToServiceRole", "dropPolicy", "createPolicy", "commit"],
  [DONATE_INDEX]: ["begin", "createIndex", "commit"],
};
const kindOf = (statement: string) => {
  const kinds = Object.keys(KINDS).filter(kind => KINDS[kind].test(statement));
  assert.equal(kinds.length, 1, `exactly one allowed kind: ${statement.slice(0, 160)}`);
  return kinds[0];
};
/** Destructive SQL in any form. Run over every statement except submit_cause_report, whose body is pinned below. */
const DESTRUCTIVE = [
  /\bdrop\s+(?!(constraint|policy)\s+if\s+exists\b)/i,
  /\bdelete\b/i, /\btruncate\b/i, /\binsert\s+into\b/i, /\bupdate\s+(only\s+)?[\w."]+\s+set\b/i, /\bcopy\b/i,
  /\balter\s+column\b/i, /\brename\b/i, /\bdisable\b/i, /\bno\s+force\b/i, /\bcascade\b/i, /\bowner\s+to\b/i,
  /\bexecute\s+(?!on\s+function\b)/i, /\bsecurity\s+definer\b/i, /\bperform\b/i,
];

test("the PR-02 files are tracked migrations that sort after everything they change", () => {
  const all = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
  const versions = all.map(name => name.slice(0, 14));
  assert.equal(new Set(versions).size, versions.length, "schema_migrations needs one file per version");
  for (const name of PR02) {
    assert.ok(all.includes(name), name);
    assert.match(name, /^\d{14}_[a-z0-9_]+\.sql$/);
    const statements = statementsOf(read(name));
    assert.equal(statements[0], "begin", `${name} runs in one transaction`);
    assert.equal(statements.at(-1), "commit", `${name} runs in one transaction`);
    assert.equal(statements.filter(statement => statement === "begin" || statement === "commit").length, 2, name);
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

test("additive only: every statement is on the allowlist, in order, and none changes or removes a row", () => {
  let guards = 0;
  let functions = 0;
  const redeclared: string[] = [];
  for (const name of PR02) {
    const statements = statementsOf(read(name));
    const kinds = statements.map(kindOf);
    assert.deepEqual(kinds, SEQUENCE[name], `${name} runs exactly the allowed statements`);
    guards += kinds.filter(kind => kind === "guard").length;
    functions += kinds.filter(kind => kind === "submitCauseReport").length;

    const created = statements.flatMap(statement => statement.match(/^create table if not exists (public\.\w+) \(/)?.[1] ?? []);
    statements.forEach((statement, index) => {
      const kind = kinds[index];
      if (kind !== "submitCauseReport")
        for (const pattern of DESTRUCTIVE) assert.doesNotMatch(statement, pattern, `${name}: ${statement.slice(0, 160)}`);
      // A dropped check is re-added under the same name by the very next statement.
      if (kind === "dropCheck") {
        const [, table, constraint] = statement.match(/^alter table (public\.\w+) drop constraint if exists (\w+)$/)!;
        assert.ok(statements[index + 1].startsWith(`alter table ${table} add constraint ${constraint} check (`), `${name} re-adds ${constraint}`);
        redeclared.push(constraint);
      }
      // A dropped policy is re-created by the very next statement, on a table this file creates.
      if (kind === "dropPolicy") {
        const [, policy, table] = statement.match(/^drop policy if exists ("\w+") on (public\.\w+)$/)!;
        assert.ok(statements[index + 1].startsWith(`create policy ${policy} on ${table} as restrictive `), `${name} re-creates ${policy}`);
      }
      // RLS, revokes, grants and policies only touch the tables this file creates (or submit_cause_report).
      if (["enableRls", "revoke", "grantToServiceRole", "dropPolicy", "createPolicy"].includes(kind) && !statement.includes(" function ")) {
        const table = statement.match(/(?:alter table| on) (public\.\w+)/)?.[1];
        assert.ok(table && created.includes(table), `${name}: ${statement} touches only a new table`);
      }
    });
  }
  assert.equal(guards, 1, "one DO block in all of PR-02");
  assert.equal(functions, 1, "one function in all of PR-02");
  assert.deepEqual(redeclared, ["saved_causes_cause_id_check", "cause_reports_cause_id_check"]);
});

test("the cause_id guard reads pg_constraint, can only raise, and runs after both checks are re-added", () => {
  const statements = statementsOf(read(CAUSE_IDS));
  assert.equal(statements[5], normalize(`do $$ begin
    if exists (
      select 1 from pg_constraint
      where contype = 'c'
        and conrelid in ('public.saved_causes'::regclass, 'public.cause_reports'::regclass)
        and conname not in ('saved_causes_cause_id_check', 'cause_reports_cause_id_check')
        and position('cause_id ~' in pg_get_constraintdef(oid)) > 0
    ) then
      raise exception 'saved_causes or cause_reports has another cause_id pattern check; inspect pg_constraint before applying 20261204120000.';
    end if;
  end $$`));
  assert.deepEqual(statements.map(kindOf).slice(1, 7), ["dropCheck", "addCheck", "dropCheck", "addCheck", "guard", "submitCauseReport"]);
  assert.equal(statements.at(-1), "commit");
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

  // Both re-declared checks are pinned in full, keep their names and refuse in the else branch, so the model
  // above is the whole check and the next widening can find them again.
  const statements = statementsOf(read(CAUSE_IDS));
  for (const [index, table] of [[2, "saved_causes"], [4, "cause_reports"]] as const)
    assert.equal(statements[index], normalize(`alter table public.${table}
      add constraint ${table}_cause_id_check check (
        case when cause_id ~ '^(v[23]-)?[1-9][0-9]{0,19}$'
          then regexp_replace(cause_id, '^v[23]-', '')::numeric <= 18446744073709551615
          else false end
      )`));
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
  // The function statement that runs is exactly this text.
  assert.equal(statementsOf(read(CAUSE_IDS))[6], normalize(after.slice(0, -1)));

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
  assert.deepEqual(statementsOf(read(CAUSE_IDS)).slice(7, 9), [
    "revoke all on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) from public, anon, authenticated",
    "grant execute on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) to service_role",
  ]);
});

test("usdc_grants: one 100 USDC grant per user and per wallet in each network epoch, server-only", () => {
  const statements = statementsOf(read(GRANTS));
  // The whole table, pinned. [C7] network_epoch is in both keys and has no default, so every insert names it.
  // user_id has no foreign key (no cascade can delete a paid row). Every hash in previous_hashes cost an attempt,
  // and submitted_at feeds the [C5] daily cap. Hash and XDR are saved before submission, so every submitted, paid
  // or failed row keeps its envelope.
  assert.equal(statements[1], normalize(`create table if not exists public.usdc_grants (
    user_id uuid not null,
    network_epoch smallint not null check (network_epoch between 1 and 100),
    wallet_public_key text not null check (wallet_public_key ~ '^G[A-Z2-7]{55}$'),
    network text not null default 'testnet' check (network = 'testnet'),
    asset_issuer text not null default '${USDC_TESTNET_ISSUER}'
      check (asset_issuer = '${USDC_TESTNET_ISSUER}'),
    amount_units text not null default '${100n * USDC_UNITS_PER_DOLLAR}' check (amount_units = '${100n * USDC_UNITS_PER_DOLLAR}'),
    origin text not null check (origin in ('signup', 'sweep', 'backfill', 'manual')),
    status text not null default 'pending'
      check (status in ('pending', 'preparing', 'submitted', 'paid', 'failed', 'skipped')),
    skip_reason text check (skip_reason is null or skip_reason in
      ('trustline_unauthorized', 'line_full', 'ineligible_user', 'wallet_invalid')),
    with_trustline boolean,
    attempt smallint not null default 0 check (attempt between 0 and 10),
    treasury_public_key text check (treasury_public_key is null or treasury_public_key ~ '^G[A-Z2-7]{55}$'),
    transaction_hash text unique check (transaction_hash is null or transaction_hash ~ '^[a-f0-9]{64}$'),
    transaction_xdr text check (transaction_xdr is null or octet_length(transaction_xdr) between 1 and 8192),
    previous_hashes text[] not null default '{}' check (cardinality(previous_hashes) <= 10),
    lease_token uuid,
    lease_until timestamptz,
    submitted_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint usdc_grants_pkey primary key (user_id, network_epoch),
    constraint usdc_grants_wallet_epoch unique (wallet_public_key, network_epoch),
    constraint usdc_grants_lease check ((lease_token is null) = (lease_until is null)),
    constraint usdc_grants_tx_state check (
      (status in ('pending', 'preparing', 'skipped') and transaction_hash is null and transaction_xdr is null
        and treasury_public_key is null)
      or (status in ('submitted', 'paid', 'failed') and transaction_hash is not null and transaction_xdr is not null
        and treasury_public_key is not null)
    ),
    constraint usdc_grants_skip check ((status = 'skipped') = (skip_reason is not null)),
    constraint usdc_grants_hashes_per_attempt check (cardinality(previous_hashes) <= attempt),
    constraint usdc_grants_submitted_at check (status not in ('submitted', 'paid', 'failed') or submitted_at is not null)
  )`));
  assert.equal(USDC_TESTNET_ISSUER, "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", "Circle Testnet USDC");
  assert.equal(100n * USDC_UNITS_PER_DOLLAR, 1_000_000_000n, "100 USDC in seven-decimal units");

  // Closed to every client role; the server writes with the service role and never deletes.
  assert.deepEqual(statements.slice(2, 8), [
    "create index if not exists usdc_grants_open_idx on public.usdc_grants (status, updated_at) where status in ('pending', 'preparing', 'submitted')",
    "alter table public.usdc_grants enable row level security",
    "revoke all on public.usdc_grants from public, anon, authenticated, service_role",
    "grant select, insert, update on public.usdc_grants to service_role",
    "drop policy if exists \"usdc_grants_no_client_access\" on public.usdc_grants",
    "create policy \"usdc_grants_no_client_access\" on public.usdc_grants as restrictive for all to anon, authenticated using (false) with check (false)",
  ]);

  // No second treasury lock: grants share referral_reward_treasury_lock (one treasury sequence).
  assert.doesNotMatch(executable(read(GRANTS)), /lock/i);
  const referral = read("20261127100500_referral_testnet_rewards.sql");
  assert.match(referral, /create table public\.referral_reward_treasury_lock \(/);
  assert.match(referral, /grant select, update on public\.referral_reward_treasury_lock to service_role;/);
});

test("market_price_history: one positive XLM/USD price per whole UTC hour, server-only", () => {
  const statements = statementsOf(read(PRICES));
  assert.deepEqual(statements.slice(1, 7), [
    normalize(`create table if not exists public.market_price_history (
      asset text not null check (asset = 'XLM'),
      bucket_start timestamptz not null
        check (date_trunc('hour', bucket_start at time zone 'UTC') = bucket_start at time zone 'UTC'),
      usd numeric(20, 10) not null check (usd > 0),
      source text not null default 'coingecko' check (source = 'coingecko'),
      fetched_at timestamptz not null default now(),
      constraint market_price_history_pkey primary key (asset, bucket_start)
    )`),
    "alter table public.market_price_history enable row level security",
    "revoke all on public.market_price_history from public, anon, authenticated, service_role",
    "grant select, insert, update on public.market_price_history to service_role",
    "drop policy if exists \"market_price_history_no_client_access\" on public.market_price_history",
    "create policy \"market_price_history_no_client_access\" on public.market_price_history as restrictive for all to anon, authenticated using (false) with check (false)",
  ]);
});

test("the optional donate index is a plain partial index on the confirmed-donation read", () => {
  assert.equal(statementsOf(read(DONATE_INDEX))[1], normalize(`create index if not exists cause_campaign_v2_operations_confirmed_donate_idx
    on public.cause_campaign_v2_operations (contract_id, campaign_id, confirmed_at desc)
    where action = 'donate' and status = 'confirmed'`));
});
