// Organizer tips (20261205120000_organizer_tips.sql): the migration is additive. These tests read the migration file
// only; no database is touched. Every statement it runs must be one of a short allowlist, in a fixed order; nothing
// existing is deleted or rewritten; clients read and write nothing directly (the public history is a server route);
// and the file carries its rollback notes in comments, never as executable SQL. (Scanner as in usdc-migrations.test.mts.)
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");
const TIPS = "20261205120000_organizer_tips.sql";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

/** The statements Postgres runs, in order, with comments removed and whitespace collapsed. String literals, quoted
 *  identifiers and $$ bodies stay whole; syntax this scanner does not model fails the test instead of being skipped. */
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

/** Every statement kind this file may run. A statement that matches none of these fails the suite. */
const KINDS: Record<string, RegExp> = {
  begin: /^begin$/,
  commit: /^commit$/,
  createTable: /^create table if not exists public\.organizer_tips \(.+\)$/,
  createIndex: /^create index if not exists organizer_tips_organizer_idx on public\.organizer_tips \(organizer_wallet, confirmed_at desc, id desc\)$/,
  createIntentIndex: /^create index if not exists wallet_confirmation_intents_tip_recipient_idx on public\.wallet_confirmation_intents \(\(payload ->> 'recipient'\)\) where action = 'username_send' and consumed_at is not null$/,
  enableRls: /^alter table public\.organizer_tips enable row level security$/,
  revoke: /^revoke all on public\.organizer_tips from public, anon, authenticated, service_role$/,
  grantWrite: /^grant select, insert on public\.organizer_tips to service_role$/,
  dropPolicy: /^drop policy if exists "organizer_tips_no_client_access" on public\.organizer_tips$/,
  restrictive: /^create policy "organizer_tips_no_client_access" on public\.organizer_tips as restrictive for all to anon, authenticated using \(false\) with check \(false\)$/,
};
const SEQUENCE = ["begin", "createTable", "createIndex", "createIntentIndex", "enableRls", "revoke", "grantWrite", "dropPolicy", "restrictive", "commit"];
const kindOf = (statement: string) => {
  const kinds = Object.keys(KINDS).filter(kind => KINDS[kind].test(statement));
  assert.equal(kinds.length, 1, `exactly one allowed kind: ${statement.slice(0, 160)}`);
  return kinds[0];
};
/** Destructive SQL in any form. "on delete set null" is a foreign-key action; nothing else may delete. */
const DESTRUCTIVE = [
  /\bdrop\s+(?!policy\s+if\s+exists\b)/i, /(?<!\bon )\bdelete\b/i, /\btruncate\b/i, /\binsert\s+into\b/i,
  /\bupdate\s+(only\s+)?[\w."]+\s+set\b/i, /\bcopy\b/i, /\balter\s+column\b/i, /\brename\b/i, /\bdisable\b/i,
  /\bowner\s+to\b/i, /\bexecute\b/i, /\bsecurity\s+definer\b/i, /\bperform\b/i, /\bfunction\b/i,
];

test("the file is a tracked migration with its own version, sorted after every earlier migration, in one transaction", () => {
  const all = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
  const versions = all.map(name => name.slice(0, 14));
  assert.equal(new Set(versions).size, versions.length, "schema_migrations needs one file per version");
  assert.ok(all.includes(TIPS));
  for (const earlier of ["20261204170000_organizer_follows.sql", "20261204170100_cause_v2_reviews.sql"])
    assert.ok(earlier < TIPS, `${TIPS} sorts after ${earlier}`);
  const statements = statementsOf(read(TIPS));
  assert.equal(statements[0], "begin");
  assert.equal(statements.at(-1), "commit");
  assert.equal(statements.filter(statement => statement === "begin" || statement === "commit").length, 2);
});

test("additive only: every statement is on the allowlist, in order, and nothing destructive runs", () => {
  const statements = statementsOf(read(TIPS));
  assert.deepEqual(statements.map(kindOf), SEQUENCE);
  // The only statement on an existing table is a new partial index (create index if not exists): nothing is altered.
  for (const statement of statements.filter(statement => statement.includes("wallet_confirmation_intents")))
    assert.equal(kindOf(statement), "createIntentIndex");
  for (const statement of statements) for (const pattern of DESTRUCTIVE)
    assert.doesNotMatch(statement, pattern, statement.slice(0, 160));
});

test("one row per confirmed tip transaction, exact amounts as text, and the display choice stored", () => {
  const table = statementsOf(read(TIPS))[1];
  assert.equal(table, normalize(`create table if not exists public.organizer_tips (
    id uuid primary key,
    organizer_wallet text not null check (organizer_wallet ~ '^G[A-Z2-7]{55}$'),
    tipper_owner_id uuid references auth.users (id) on delete set null,
    tipper_wallet text not null check (tipper_wallet ~ '^G[A-Z2-7]{55}$'),
    asset text not null check (asset in ('XLM', 'USDC')),
    amount_units text not null check (amount_units ~ '^[1-9][0-9]{0,38}$'),
    show_username boolean not null default false,
    transaction_hash text not null unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
    confirmed_at timestamptz not null,
    created_at timestamptz not null default now(),
    check (tipper_wallet <> organizer_wallet)
  )`));
  // Idempotent by hash: the server writes with on conflict (transaction_hash) do nothing.
  assert.match(table, /transaction_hash text not null unique/);
  // Anonymous unless explicitly chosen: a row written without the column stays Anonymous.
  assert.match(table, /show_username boolean not null default false/);
});

test("clients read and write nothing: only the service role may select and insert, and never update or delete", () => {
  const statements = statementsOf(read(TIPS));
  assert.deepEqual(statements.filter(statement => /^grant /.test(statement)), ["grant select, insert on public.organizer_tips to service_role"]);
  assert.ok(statements.includes("revoke all on public.organizer_tips from public, anon, authenticated, service_role"));
  assert.ok(statements.includes("alter table public.organizer_tips enable row level security"));
  assert.doesNotMatch(statements.join("\n"), /grant [^;]*(update|delete)/);
  assert.doesNotMatch(statements.join("\n"), /to (anon|authenticated)(?! *,? *authenticated using \(false\))/);
});

test("the migration carries its rollback (down) notes as comments, never as SQL that runs", () => {
  const sql = read(TIPS);
  const start = sql.indexOf("-- Rollback (down).");
  assert.ok(start > 0 && start < sql.indexOf("\nbegin;"), "rollback notes before begin;");
  const notes = sql.slice(start, sql.indexOf("\nbegin;"));
  for (const line of notes.trim().split("\n")) assert.match(line, /^--/);
  assert.match(notes, /drop table if exists public\.organizer_tips;/);
  assert.match(notes, /drop index if exists public\.wallet_confirmation_intents_tip_recipient_idx;/);
  assert.doesNotMatch(statementsOf(sql).join("\n"), /\bdrop table\b/);
});

// Tip router (20261213150000_organizer_tips_organizer_units.sql): one nullable column and its check, nothing else.
const UNITS_MIGRATION = "20261213150000_organizer_tips_organizer_units.sql";

test("organizer_units is additive: one nullable column for what reached the organizer, USDC only and below the tip", () => {
  const all = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
  assert.ok(all.includes(UNITS_MIGRATION) && TIPS < UNITS_MIGRATION);
  const sql = read(UNITS_MIGRATION);
  assert.deepEqual(statementsOf(sql), [
    "begin",
    "alter table public.organizer_tips add column if not exists organizer_units text",
    "alter table public.organizer_tips add constraint organizer_tips_organizer_units_check check (organizer_units is null or (asset = 'USDC' and organizer_units ~ '^[1-9][0-9]{0,38}$' and organizer_units::numeric < amount_units::numeric))",
    "commit",
  ]);
  // No grant, policy or data change: existing rows keep organizer_units null, which reads as sent whole.
  for (const statement of statementsOf(sql)) for (const pattern of DESTRUCTIVE) assert.doesNotMatch(statement, pattern, statement);
  const notes = sql.slice(sql.indexOf("-- Rollback (down)."), sql.indexOf("\nbegin;"));
  for (const line of notes.trim().split("\n")) assert.match(line, /^--/);
  assert.match(notes, /drop column if exists organizer_units;/);
});
